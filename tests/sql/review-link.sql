-- "Please leave us a review." in the delivered / picked-up email (165).
-- Runs in its own disposable database (scripts/test-customer-email.sh).
\set ON_ERROR_STOP on
CREATE OR REPLACE FUNCTION public.test_assert(ok boolean, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT COALESCE(ok, false) THEN RAISE EXCEPTION 'FAILED: %', message; END IF; END $$;
CREATE OR REPLACE FUNCTION public.test_mail(p_order uuid, p_event text) RETURNS public.customer_email_outbox
LANGUAGE sql AS $$ SELECT * FROM public.customer_email_outbox WHERE order_id = p_order AND event_key = p_event $$;

-- ── Fixture: three pharmacies of one owner ──
-- A: phone + review link. B: no phone, a link with & in it. C: no review link.
INSERT INTO public.businesses (id, name, slug) VALUES ('f0000000-0000-0000-0000-00000000000a', 'Review Owner', 'review-owner');
INSERT INTO public.pickup_locations (id, name, business_id, slug, address_line1, address_city, address_zip, phone, review_url) VALUES
 ('f1000000-0000-0000-0000-000000000001', 'Woodbury Pharmacy', 'f0000000-0000-0000-0000-00000000000a', 'rv-woodbury', '1 Main St', 'Woodbury', '11797', '516-555-0100', 'https://g.page/r/woodbury/review'),
 ('f1000000-0000-0000-0000-000000000002', 'Hauppauge Pharmacy', 'f0000000-0000-0000-0000-00000000000a', 'rv-hauppauge', '2 Main St', 'Hauppauge', '11788', NULL, 'https://search.google.com/local/writereview?placeid=X&hl=en'),
 ('f1000000-0000-0000-0000-000000000003', 'Melville Pharmacy', 'f0000000-0000-0000-0000-00000000000a', 'rv-melville', '3 Main St', 'Melville', '11747', '631-555-0100', NULL);
INSERT INTO public.customers (id, full_name, email, location_id) VALUES
 ('f2000000-0000-0000-0000-000000000001', 'Review Customer', 'review@example.invalid', 'f1000000-0000-0000-0000-000000000001'),
 ('f2000000-0000-0000-0000-000000000002', 'Review Customer', 'review@example.invalid', 'f1000000-0000-0000-0000-000000000002'),
 ('f2000000-0000-0000-0000-000000000003', 'Review Customer', 'review@example.invalid', 'f1000000-0000-0000-0000-000000000003');
INSERT INTO public.rental_orders (id, customer_id, location_id, status, source, order_type, fulfillment_method) VALUES
 ('f3000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'scheduled', 'staff', 'rental', 'delivery'),
 ('f3000000-0000-0000-0000-000000000002', 'f2000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'open', 'staff', 'purchase', 'pickup'),
 ('f3000000-0000-0000-0000-000000000003', 'f2000000-0000-0000-0000-000000000002', 'f1000000-0000-0000-0000-000000000002', 'open', 'staff', 'rental', 'pickup'),
 ('f3000000-0000-0000-0000-000000000004', 'f2000000-0000-0000-0000-000000000003', 'f1000000-0000-0000-0000-000000000003', 'scheduled', 'staff', 'rental', 'delivery'),
 ('f3000000-0000-0000-0000-000000000005', 'f2000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', 'open', 'staff', 'purchase', 'delivery');

-- ── Rental delivered: the line sits just above "Questions? Call" ──
UPDATE public.rental_orders SET status = 'active' WHERE id = 'f3000000-0000-0000-0000-000000000001';
SELECT test_assert((SELECT html_body LIKE '%Please <a href="https://g.page/r/woodbury/review" style="color:#16294d;font-weight:700">leave us a review</a>.</p><p style="font-size:14px;line-height:1.6;color:#475569;margin:8px 0 0">Questions? Call %'
  FROM public.test_mail('f3000000-0000-0000-0000-000000000001', 'rental_active')), 'delivered rental: review line right above Questions? Call');
SELECT test_assert((SELECT text_body LIKE E'%Payment: %\n\nPlease leave us a review: https://g.page/r/woodbury/review\n\nQuestions? Call 516-555-0100.%'
  FROM public.test_mail('f3000000-0000-0000-0000-000000000001', 'rental_active')), 'delivered rental: plain text has the link before Questions? Call');
SELECT test_assert((SELECT (length(html_body) - length(replace(html_body, 'leave us a review', ''))) / length('leave us a review') = 1
  FROM public.test_mail('f3000000-0000-0000-0000-000000000001', 'rental_active')), 'one review line');

-- Back to active from overdue while the email is still unsent: the rebuilt email gets one line, not two.
UPDATE public.rental_orders SET status = 'overdue' WHERE id = 'f3000000-0000-0000-0000-000000000001';
UPDATE public.rental_orders SET status = 'active' WHERE id = 'f3000000-0000-0000-0000-000000000001';
SELECT test_assert((SELECT (length(html_body) - length(replace(html_body, 'leave us a review', ''))) / length('leave us a review') = 1
  AND (length(text_body) - length(replace(text_body, 'leave us a review', ''))) / length('leave us a review') = 1
  FROM public.test_mail('f3000000-0000-0000-0000-000000000001', 'rental_active')), 'requeued email still has exactly one line');

-- A sent email is never touched again.
UPDATE public.customer_email_outbox SET status = 'sent', html_body = 'SENT', text_body = 'SENT'
 WHERE order_id = 'f3000000-0000-0000-0000-000000000001' AND event_key = 'rental_active';
UPDATE public.rental_orders SET status = 'overdue' WHERE id = 'f3000000-0000-0000-0000-000000000001';
UPDATE public.rental_orders SET status = 'active' WHERE id = 'f3000000-0000-0000-0000-000000000001';
SELECT test_assert((SELECT html_body = 'SENT' AND text_body = 'SENT' FROM public.test_mail('f3000000-0000-0000-0000-000000000001', 'rental_active')), 'sent email untouched');

-- The rental comes back (closed): no review line on the return email.
UPDATE public.rental_orders SET status = 'closed' WHERE id = 'f3000000-0000-0000-0000-000000000001';
SELECT test_assert((SELECT html_body NOT LIKE '%review%' AND text_body NOT LIKE '%review%'
  FROM public.test_mail('f3000000-0000-0000-0000-000000000001', 'order_completed')), 'return email has no review line');

-- ── Sale picked up at the pharmacy: the line too ──
UPDATE public.rental_orders SET status = 'closed' WHERE id = 'f3000000-0000-0000-0000-000000000002';
SELECT test_assert((SELECT html_body LIKE '%>leave us a review</a>.</p><p style="font-size:14px;line-height:1.6;color:#475569;margin:8px 0 0">Questions? Call %'
  AND text_body LIKE '%Please leave us a review: https://g.page/r/woodbury/review%'
  FROM public.test_mail('f3000000-0000-0000-0000-000000000002', 'order_completed')), 'completed sale: review line');

-- ── Rental picked up at a pharmacy with no phone: the line closes the body, link escaped ──
UPDATE public.rental_orders SET status = 'active' WHERE id = 'f3000000-0000-0000-0000-000000000003';
SELECT test_assert((SELECT html_body LIKE '%Please <a href="https://search.google.com/local/writereview?placeid=X&amp;hl=en" style="color:#16294d;font-weight:700">leave us a review</a>.</p></td></tr><tr><td style="background:#f8fafc;border-top:1px solid #e2e8f0%'
  AND html_body NOT LIKE '%Questions? Call%'
  AND text_body LIKE E'%Payment: %\n\nPlease leave us a review: https://search.google.com/local/writereview?placeid=X&hl=en\n\n-- \n%'
  FROM public.test_mail('f3000000-0000-0000-0000-000000000003', 'rental_active')), 'no phone: line above the footer, & escaped in HTML');

-- ── A pharmacy with no review link: the email is exactly as before ──
UPDATE public.rental_orders SET status = 'active' WHERE id = 'f3000000-0000-0000-0000-000000000004';
SELECT test_assert((SELECT html_body NOT LIKE '%review%' AND text_body NOT LIKE '%review%' AND html_body LIKE '%margin:22px 0 0">Questions? Call %'
  FROM public.test_mail('f3000000-0000-0000-0000-000000000004', 'rental_active')), 'no link: no line, Questions? Call unchanged');

-- ── A cancelled sale gets no line ──
UPDATE public.rental_orders SET status = 'cancelled' WHERE id = 'f3000000-0000-0000-0000-000000000005';
SELECT test_assert(NOT EXISTS (SELECT 1 FROM public.customer_email_outbox
  WHERE order_id = 'f3000000-0000-0000-0000-000000000005' AND html_body LIKE '%leave us a review%'), 'cancelled sale: no line');

-- ── The database keeps the link a full https:// link ──
DO $$
DECLARE v_bad text;
BEGIN
  FOREACH v_bad IN ARRAY ARRAY['javascript:alert(1)', 'http://g.page/r/x/review', 'g.page/r/x', 'https://a b', 'https://x"onmouseover', 'https://' || repeat('a', 500)] LOOP
    BEGIN
      UPDATE public.pickup_locations SET review_url = v_bad WHERE id = 'f1000000-0000-0000-0000-000000000003';
      RAISE EXCEPTION 'FAILED: review link % was accepted', v_bad;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END LOOP;
END $$;
UPDATE public.pickup_locations SET review_url = 'https://g.page/r/melville/review' WHERE id = 'f1000000-0000-0000-0000-000000000003';
SELECT test_assert((SELECT review_url = 'https://g.page/r/melville/review' FROM public.pickup_locations WHERE id = 'f1000000-0000-0000-0000-000000000003'), 'good link saved');
