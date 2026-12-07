-- 159: every rental needs the customer to accept the rental agreement (Jacob, 2026-12-07).
--
-- * Website: a rental can't be sent from checkout until the customer ticks
--   "I have read and agree to the rental agreement". The three checkout entry
--   points refuse it (reason agreement_required) and the order is saved as
--   accepted on the website. Only a signed-out call counts (the website has no
--   login), so staff signed in can't pre-accept through those functions.
-- * Rentals staff create: the customer gets an email with a private link and
--   accepts there. Staff can't accept for them: the link is never shown to
--   staff (not in rental_agreements, not in the email outbox they can read).
--   The address each email went to is kept on the order for staff to see.
-- * Until it's accepted, nobody signed in can give the delivery a driver or
--   finish a counter pickup. Same place and shape as "paid before hand-over"
--   (140). Return pickups and system work are not held.
-- * Each order keeps the exact text accepted, the pharmacy named as rental
--   agent, who accepted, when, and how.
-- * Purchases need nothing. Rentals placed before 159 are not held.
--
-- Safe to re-run.

-- ── The agreement and the website address ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.rental_agreement_body()
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT $agreement$This is a contract of renting only and not of sale. The undersigned renter agrees that he has rented the item(s) herein described upon the express condition that it will at all times remain the property of the rental agent named above; that he has examined said item, found it to be in good condition and will return it in as good condition as when he received it, ordinary wear and tear excepted; that he will return at once to the rental agent any item not functioning normally; that he will pay promptly when due all charges which accrue because of this rental, including damages to said item. In the event the renter fails to return said item at the agreed time, or fails to abide by any of the other terms of this contract, the rental agent may repossess it without notice to the renter, and the rental agent is hereby released from all claims arising therefrom. All charges are based on the time item is in renter's possession whether in use or not. The rental agent is not responsible for accidents or injuries caused directly or indirectly in the use of the rented item.$agreement$::text
$function$;
REVOKE ALL ON FUNCTION public.rental_agreement_body() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.website_base_url()
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT 'https://www.cottagesurgical.com'::text
$function$;
REVOKE ALL ON FUNCTION public.website_base_url() FROM PUBLIC, anon, authenticated;

-- ── One agreement row per rental ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.rental_agreements (
  order_id uuid PRIMARY KEY REFERENCES public.rental_orders(id) ON DELETE CASCADE,
  token uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  required boolean NOT NULL DEFAULT true,
  accepted_at timestamptz,
  accepted_name text,
  accepted_via text CHECK (accepted_via IN ('website', 'email_link')),
  agreement_text text,
  agent_name text,
  emailed_at timestamptz,
  emailed_to text,
  email_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rental_agreements_accepted_complete CHECK (
    (accepted_at IS NULL AND accepted_via IS NULL)
    OR (accepted_at IS NOT NULL AND accepted_via IS NOT NULL AND agreement_text IS NOT NULL))
);
ALTER TABLE public.rental_agreements ENABLE ROW LEVEL SECURITY;
-- Staff read everything but the private link; nobody writes except the functions below.
REVOKE ALL ON public.rental_agreements FROM PUBLIC, anon, authenticated;
GRANT SELECT (order_id, required, accepted_at, accepted_name, accepted_via, agreement_text, agent_name, emailed_at, emailed_to, email_count, created_at)
  ON public.rental_agreements TO authenticated;
DROP POLICY IF EXISTS rental_agreements_read_with_order ON public.rental_agreements;
-- Whoever can see the order can see its agreement (the order's own rules apply inside).
CREATE POLICY rental_agreements_read_with_order ON public.rental_agreements FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.rental_orders o WHERE o.id = rental_agreements.order_id));

-- Rentals placed before 159 are not held.
INSERT INTO public.rental_agreements (order_id, required)
SELECT o.id, false FROM public.rental_orders o
 WHERE o.order_type = 'rental'
   AND NOT EXISTS (SELECT 1 FROM public.rental_agreements a WHERE a.order_id = o.id);

-- ── New rentals get their row; a website checkout saves it as accepted ────
-- Only a signed-out checkout counts as the customer's tick: the website calls with
-- no login, so staff calling the same functions while signed in can't pre-accept.
CREATE OR REPLACE FUNCTION public.create_rental_agreement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_website boolean := current_setting('app.rental_agreement', true) = 'website' AND auth.uid() IS NULL;
BEGIN
  INSERT INTO public.rental_agreements (order_id, accepted_at, accepted_name, accepted_via, agreement_text, agent_name)
  SELECT NEW.id,
         CASE WHEN v_website THEN now() END,
         CASE WHEN v_website THEN (SELECT c.full_name FROM public.customers c WHERE c.id = NEW.customer_id) END,
         CASE WHEN v_website THEN 'website' END,
         CASE WHEN v_website THEN public.rental_agreement_body() END,
         CASE WHEN v_website THEN (SELECT l.name FROM public.pickup_locations l WHERE l.id = NEW.location_id) END
  ON CONFLICT (order_id) DO NOTHING;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_rental_agreement() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_rental_agreement_row ON public.rental_orders;
CREATE TRIGGER zz_rental_agreement_row AFTER INSERT ON public.rental_orders
  FOR EACH ROW WHEN (NEW.order_type = 'rental') EXECUTE FUNCTION public.create_rental_agreement();

-- ── The email with the private link ───────────────────────────────────────
-- Built on the branded order email (142); the button goes just above the order details.
CREATE OR REPLACE FUNCTION public._queue_rental_agreement_email(p_order_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_token uuid; v_count integer; v_no bigint; v_id uuid; v_url text;
  c_message CONSTANT text := 'Before we hand over your equipment, please read and accept the rental agreement.';
  c_details CONSTANT text := '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;background:#f8fafc';
BEGIN
  -- Locked, so two quick resends number their emails one after the other.
  SELECT a.token, a.email_count, o.order_no INTO v_token, v_count, v_no
    FROM public.rental_agreements a JOIN public.rental_orders o ON o.id = a.order_id
   WHERE a.order_id = p_order_id AND a.required AND a.accepted_at IS NULL
   FOR UPDATE OF a;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_url := public.website_base_url() || '/agreement/' || v_token::text;
  v_id := public.queue_customer_status_email(p_order_id, 'rental_agreement_' || (v_count + 1),
    'Please accept your rental agreement for order #' || v_no, 'Please accept your rental agreement', c_message);
  IF v_id IS NULL THEN RETURN NULL; END IF;  -- no usable email on the customer
  UPDATE public.customer_email_outbox
     SET html_body = replace(html_body, c_details,
           '<p style="margin:0 0 24px"><a href="' || public.email_html_escape(v_url) || '" style="display:inline-block;background:#c1683a;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:12px 22px;border-radius:8px">Review and accept</a></p>'
           || c_details),
         text_body = replace(text_body, c_message, c_message || E'\n\nReview and accept: ' || v_url)
   WHERE id = v_id;
  -- Keep the address it went to: staff see it on the card, and it stays if the customer's email changes.
  UPDATE public.rental_agreements a
     SET emailed_at = now(), email_count = a.email_count + 1,
         emailed_to = (SELECT x.recipient FROM public.customer_email_outbox x WHERE x.id = v_id)
   WHERE a.order_id = p_order_id;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public._queue_rental_agreement_email(uuid) FROM PUBLIC, anon, authenticated;

-- A rental staff create emails the customer when it's saved (at commit, once its lines exist).
CREATE OR REPLACE FUNCTION public.email_new_rental_agreement()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF (SELECT o.source FROM public.rental_orders o WHERE o.id = NEW.order_id) = 'staff' THEN
    PERFORM public._queue_rental_agreement_email(NEW.order_id);
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.email_new_rental_agreement() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_rental_agreement_email ON public.rental_agreements;
CREATE CONSTRAINT TRIGGER zz_rental_agreement_email AFTER INSERT ON public.rental_agreements
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.required AND NEW.accepted_at IS NULL)
  EXECUTE FUNCTION public.email_new_rental_agreement();

-- Staff can't read agreement emails: they carry the customer's private link.
DROP POLICY IF EXISTS customer_email_outbox_hide_agreement_links ON public.customer_email_outbox;
CREATE POLICY customer_email_outbox_hide_agreement_links ON public.customer_email_outbox
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (event_key NOT LIKE 'rental\_agreement\_%');

-- Staff: "Email agreement" / "Email again".
CREATE OR REPLACE FUNCTION public.send_rental_agreement(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_location uuid; v_status text; v_required boolean; v_accepted timestamptz; v_email text;
BEGIN
  SELECT o.location_id, o.status, a.required, a.accepted_at, NULLIF(btrim(c.email), '')
    INTO v_location, v_status, v_required, v_accepted, v_email
    FROM public.rental_orders o
    JOIN public.rental_agreements a ON a.order_id = o.id
    LEFT JOIN public.customers c ON c.id = o.customer_id
   WHERE o.id = p_order_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF NOT (public.is_staff_or_admin() AND public.can_access_location(v_location)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'forbidden');
  END IF;
  IF NOT v_required THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_required'); END IF;
  IF v_accepted IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_accepted'); END IF;
  IF v_status IN ('cancelled', 'closed') THEN RETURN jsonb_build_object('ok', false, 'reason', 'order_closed'); END IF;
  IF v_email IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_email'); END IF;
  IF public._queue_rental_agreement_email(p_order_id) IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_email');
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.send_rental_agreement(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_rental_agreement(uuid) TO authenticated;

-- ── The customer's page ───────────────────────────────────────────────────
-- The agreement on its own page; with a pharmacy, it's named as the rental agent.
CREATE OR REPLACE FUNCTION public.rental_agreement_terms(p_location_id uuid DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object('text', public.rental_agreement_body(),
    'agent', (SELECT l.name FROM public.pickup_locations l WHERE l.id = p_location_id));
$function$;
REVOKE ALL ON FUNCTION public.rental_agreement_terms(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rental_agreement_terms(uuid) TO anon, authenticated;

-- The emailed link: what the customer is agreeing to rent, from whom.
CREATE OR REPLACE FUNCTION public.rental_agreement_for_link(p_token uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT jsonb_build_object('ok', true, 'order_no', o.order_no, 'status', o.status,
      'location_id', o.location_id, 'agent', l.name, 'monthly_rate', o.monthly_rate,
      'accepted_at', a.accepted_at,
      'items', COALESCE((SELECT jsonb_agg(DISTINCT ei.name) FROM public.rental_line_items li
                          JOIN public.equipment_items ei ON ei.id = li.equipment_item_id
                         WHERE li.order_id = o.id), '[]'::jsonb))
      FROM public.rental_agreements a
      JOIN public.rental_orders o ON o.id = a.order_id
      LEFT JOIN public.pickup_locations l ON l.id = o.location_id
     WHERE a.token = p_token AND a.required),
    jsonb_build_object('ok', false, 'reason', 'not_found'));
$function$;
REVOKE ALL ON FUNCTION public.rental_agreement_for_link(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rental_agreement_for_link(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.accept_rental_agreement(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_order uuid; v_status text; v_accepted timestamptz;
BEGIN
  SELECT a.order_id, o.status, a.accepted_at INTO v_order, v_status, v_accepted
    FROM public.rental_agreements a JOIN public.rental_orders o ON o.id = a.order_id
   WHERE a.token = p_token AND a.required
   FOR UPDATE OF a;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF v_accepted IS NOT NULL THEN RETURN jsonb_build_object('ok', true, 'accepted_at', v_accepted); END IF;
  IF v_status IN ('cancelled', 'closed') THEN RETURN jsonb_build_object('ok', false, 'reason', 'order_closed'); END IF;
  UPDATE public.rental_agreements a
     SET accepted_at = now(), accepted_via = 'email_link',
         accepted_name = (SELECT c.full_name FROM public.rental_orders o JOIN public.customers c ON c.id = o.customer_id WHERE o.id = a.order_id),
         agreement_text = public.rental_agreement_body(),
         agent_name = (SELECT l.name FROM public.rental_orders o JOIN public.pickup_locations l ON l.id = o.location_id WHERE o.id = a.order_id)
   WHERE a.order_id = v_order
   RETURNING accepted_at INTO v_accepted;
  RETURN jsonb_build_object('ok', true, 'accepted_at', v_accepted);
END;
$function$;
REVOKE ALL ON FUNCTION public.accept_rental_agreement(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_rental_agreement(uuid) TO anon, authenticated;

-- ── Website checkout: no rental without the tick ──────────────────────────
-- From 118. One change: a rental needs p_fulfillment.agreement_accepted (159).
CREATE OR REPLACE FUNCTION public.submit_rental_request_once(
  p_request_key uuid, p_order_type text, p_items jsonb, p_customer jsonb, p_address jsonb, p_notes text, p_fulfillment jsonb
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_prior jsonb; v_result jsonb;
BEGIN
  IF p_order_type = 'rental' AND (p_fulfillment->>'agreement_accepted') IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'agreement_required');
  END IF;
  PERFORM set_config('app.rental_agreement', 'website', true);
  v_prior := public._claim_save(p_request_key, 'submit_rental_request',
    md5(jsonb_build_array(p_order_type, p_items, p_customer, p_address, p_notes, p_fulfillment)::text));
  IF v_prior IS NOT NULL THEN RETURN v_prior; END IF;
  v_result := public.submit_rental_request_with_fulfillment(p_order_type, p_items, p_customer, p_address, p_notes, p_fulfillment);
  PERFORM public._finish_save(p_request_key, v_result);
  RETURN v_result;
END;
$$;

-- From 118. One change: a rental needs p_fulfillment.agreement_accepted (159).
CREATE OR REPLACE FUNCTION public.create_stripe_rental_checkout_once(
  p_request_key uuid, p_items jsonb, p_customer jsonb, p_address jsonb, p_notes text, p_redirect_base text, p_fulfillment jsonb
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_prior jsonb; v_result jsonb;
BEGIN
  IF (p_fulfillment->>'agreement_accepted') IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'agreement_required');
  END IF;
  PERFORM set_config('app.rental_agreement', 'website', true);
  v_prior := public._claim_save(p_request_key, 'stripe_rental_checkout',
    md5(jsonb_build_array(p_items, p_customer, p_address, p_notes, p_redirect_base, p_fulfillment)::text));
  IF v_prior IS NOT NULL THEN RETURN v_prior; END IF;
  v_result := public.create_stripe_rental_checkout_with_fulfillment(p_items, p_customer, p_address, p_notes, p_redirect_base, p_fulfillment);
  PERFORM public._finish_save(p_request_key, v_result);
  RETURN v_result;
END;
$$;

-- From 128. One change: a cart with a rental needs p_fulfillment.agreement_accepted (159).
CREATE OR REPLACE FUNCTION public.create_stripe_cart_checkout_once(
  p_request_key uuid, p_rentals jsonb, p_purchases jsonb, p_customer jsonb, p_address jsonb, p_notes text, p_redirect_base text, p_fulfillment jsonb
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_prior jsonb; v_result jsonb;
BEGIN
  IF jsonb_typeof(p_rentals) = 'array' AND jsonb_array_length(p_rentals) > 0
     AND (p_fulfillment->>'agreement_accepted') IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'agreement_required');
  END IF;
  PERFORM set_config('app.rental_agreement', 'website', true);
  v_prior := public._claim_save(p_request_key, 'stripe_cart_checkout',
    md5(jsonb_build_array(p_rentals, p_purchases, p_customer, p_address, p_notes, p_redirect_base, p_fulfillment)::text));
  IF v_prior IS NOT NULL THEN RETURN v_prior; END IF;
  v_result := public.create_stripe_cart_checkout(p_rentals, p_purchases, p_customer, p_address, p_notes, p_redirect_base, p_fulfillment);
  PERFORM public._finish_save(p_request_key, v_result);
  RETURN v_result;
END;
$$;

-- ── No hand-over before it's accepted ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.guard_unaccepted_agreement_handover()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_leg text; v_driver_needed boolean; v_driver uuid; v_status text; v_waiting boolean;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  -- The row as the step left it, not as this event saw it.
  SELECT d.leg_type, d.requires_driver, d.driver_id, d.status, a.required AND a.accepted_at IS NULL
    INTO v_leg, v_driver_needed, v_driver, v_status, v_waiting
    FROM public.deliveries d JOIN public.rental_agreements a ON a.order_id = d.order_id
   WHERE d.id = NEW.id;
  IF NOT FOUND OR NOT v_waiting THEN RETURN NULL; END IF;
  IF v_leg = 'delivery' AND (v_driver IS NOT NULL OR v_status IN ('scheduled', 'en_route', 'completed')) THEN
    RAISE EXCEPTION 'agreement_required: The customer hasn''t accepted the rental agreement yet. You can assign a driver once it''s accepted.';
  END IF;
  IF v_leg = 'pickup' AND NOT v_driver_needed AND v_status = 'completed' THEN
    RAISE EXCEPTION 'agreement_required: The customer hasn''t accepted the rental agreement yet. Hand the equipment over once it''s accepted.';
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_unaccepted_agreement_handover() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zz_agreement_before_handover_new ON public.deliveries;
DROP TRIGGER IF EXISTS zz_agreement_before_handover_change ON public.deliveries;
CREATE CONSTRAINT TRIGGER zz_agreement_before_handover_new AFTER INSERT ON public.deliveries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.guard_unaccepted_agreement_handover();
CREATE CONSTRAINT TRIGGER zz_agreement_before_handover_change AFTER UPDATE ON public.deliveries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.driver_id IS DISTINCT FROM NEW.driver_id OR OLD.status IS DISTINCT FROM NEW.status
        OR OLD.leg_type IS DISTINCT FROM NEW.leg_type OR OLD.requires_driver IS DISTINCT FROM NEW.requires_driver)
  EXECUTE FUNCTION public.guard_unaccepted_agreement_handover();
