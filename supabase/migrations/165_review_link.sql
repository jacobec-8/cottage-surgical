-- 165: "Please leave us a review." in the delivered / picked-up email.
--
-- Each pharmacy has its own review link (pickup_locations.review_url), set by
-- the owner or an admin on the pharmacy's Location details. When a rental is
-- delivered or picked up (status -> active, email 'rental_active') or a sale
-- is delivered or picked up (status -> closed, email 'order_completed'), the
-- email that already goes out gets one line with that link, just above
-- "Questions? Call" (or at the end of the message when there is no phone).
-- No link: the email is exactly as before. Returns, cancellations and every
-- other email are unchanged.
--
-- The line is added to the queued email after it is built, so the branded
-- template (142) and the status email trigger (129) are not touched.
--
-- Safe to re-run.

ALTER TABLE public.pickup_locations ADD COLUMN IF NOT EXISTS review_url text;

-- Same rule as the form: a full https:// link, no spaces or quotes, under 500 characters.
DO $$
BEGIN
  ALTER TABLE public.pickup_locations ADD CONSTRAINT pickup_locations_review_url_check
    CHECK (review_url IS NULL OR (length(review_url) <= 500 AND review_url ~* '^https://[^[:space:]<>"]+$'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- An empty box saves as no link.
CREATE OR REPLACE FUNCTION public.tidy_review_url()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  NEW.review_url := NULLIF(btrim(NEW.review_url), '');
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS tidy_review_url ON public.pickup_locations;
CREATE TRIGGER tidy_review_url BEFORE INSERT OR UPDATE OF review_url ON public.pickup_locations
  FOR EACH ROW EXECUTE FUNCTION public.tidy_review_url();

CREATE OR REPLACE FUNCTION public.add_review_line()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_event text; v_url text; v_line text;
  -- The template's own markup (142): the "Questions? Call" line and the start of the footer.
  c_call CONSTANT text := '<p style="font-size:14px;line-height:1.6;color:#475569;margin:22px 0 0">Questions? Call ';
  c_footer CONSTANT text := '</td></tr><tr><td style="background:#f8fafc;border-top:1px solid #e2e8f0;';
  c_text_call CONSTANT text := E'\n\nQuestions? Call ';
  c_text_footer CONSTANT text := E'\n\n-- \n';
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
  v_event := CASE
    WHEN NEW.status = 'active' AND NEW.order_type = 'rental' THEN 'rental_active'
    WHEN NEW.status = 'closed' AND NEW.order_type = 'purchase' THEN 'order_completed'
  END;
  IF v_event IS NULL THEN RETURN NEW; END IF;

  SELECT l.review_url INTO v_url FROM public.pickup_locations l WHERE l.id = NEW.location_id;
  IF v_url IS NULL THEN RETURN NEW; END IF;

  v_line := '<p style="font-size:14px;line-height:1.6;color:#475569;margin:22px 0 0">Please <a href="'
    || public.email_html_escape(v_url) || '" style="color:#16294d;font-weight:700">leave us a review</a>.</p>';

  -- Only an unsent email, and only once (a rebuilt email arrives without the line).
  UPDATE public.customer_email_outbox x SET
    html_body = CASE WHEN position(c_call IN x.html_body) > 0
      THEN replace(x.html_body, c_call, v_line || replace(c_call, 'margin:22px 0 0', 'margin:8px 0 0'))
      ELSE replace(x.html_body, c_footer, v_line || c_footer) END,
    text_body = CASE WHEN position(c_text_call IN x.text_body) > 0
      THEN replace(x.text_body, c_text_call, E'\n\nPlease leave us a review: ' || v_url || c_text_call)
      ELSE replace(x.text_body, c_text_footer, E'\n\nPlease leave us a review: ' || v_url || c_text_footer) END
   WHERE x.dedupe_key = 'order_' || NEW.id::text || '_' || v_event
     AND x.status IN ('pending', 'failed')
     AND position('>leave us a review</a>' IN x.html_body) = 0;
  RETURN NEW;
EXCEPTION WHEN others THEN
  -- Like the status email itself, never block the hand-over; the email goes without the line.
  RAISE WARNING 'add_review_line(%): %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.add_review_line() FROM PUBLIC, anon, authenticated;

-- Named to run after trg_queue_order_status_email / trg_queue_customer_order_insert_email
-- (same event, triggers fire in name order), so the email is already queued.
DROP TRIGGER IF EXISTS trg_queue_order_status_email_review ON public.rental_orders;
CREATE TRIGGER trg_queue_order_status_email_review AFTER INSERT OR UPDATE OF status ON public.rental_orders
  FOR EACH ROW EXECUTE FUNCTION public.add_review_line();
