-- Every rental needs the customer to accept the rental agreement (159).
-- Runs in its own disposable database (scripts/test-customer-email.sh).
\set ON_ERROR_STOP on
CREATE OR REPLACE FUNCTION public.test_assert(ok boolean, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT COALESCE(ok, false) THEN RAISE EXCEPTION 'FAILED: %', message; END IF; END $$;
CREATE OR REPLACE FUNCTION public.test_as(p_user text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', COALESCE(p_user, ''), false);
$$;

-- ── Fixture: two pharmacies, a staff login at each, a driver, a wheelchair ──
INSERT INTO public.businesses (id, name, slug) VALUES ('e0000000-0000-0000-0000-00000000000a', 'Agreement Owner', 'agreement-owner');
INSERT INTO public.pickup_locations (id, name, business_id, slug, address_line1, address_city, address_zip) VALUES
 ('e1000000-0000-0000-0000-000000000001', 'Woodbury Pharmacy', 'e0000000-0000-0000-0000-00000000000a', 'woodbury', '1 Main St', 'Woodbury', '11797'),
 ('e1000000-0000-0000-0000-000000000002', 'Hauppauge Pharmacy', 'e0000000-0000-0000-0000-00000000000a', 'hauppauge', '2 Main St', 'Hauppauge', '11788');
SELECT set_config('cottage.login_create', '1', false);
INSERT INTO auth.users (id, email) VALUES
 ('e2000000-0000-0000-0000-000000000001', 'agreement-staff@example.invalid'),
 ('e2000000-0000-0000-0000-000000000002', 'other-staff@example.invalid'),
 ('e2000000-0000-0000-0000-000000000003', 'agreement-driver@example.invalid');
SELECT set_config('cottage.login_create', '', false);
INSERT INTO public.memberships (user_id, scope_type, scope_id, role) VALUES
 ('e2000000-0000-0000-0000-000000000001', 'location', 'e1000000-0000-0000-0000-000000000001', 'staff'),
 ('e2000000-0000-0000-0000-000000000002', 'location', 'e1000000-0000-0000-0000-000000000002', 'staff'),
 ('e2000000-0000-0000-0000-000000000003', 'location', 'e1000000-0000-0000-0000-000000000001', 'driver');
INSERT INTO public.drivers (id, user_id, location_id, first_name, last_name) VALUES
 ('e3000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001', 'Dana', 'Driver');
INSERT INTO public.equipment_items (id, name, category, business_id, is_serialized, is_rentable, is_purchasable, delivery_enabled, delivery_rental_price, pickup_rental_price) VALUES
 ('e7000000-0000-0000-0000-000000000001', 'Wheelchair', 'mobility', 'e0000000-0000-0000-0000-00000000000a', true, true, false, true, 125, 100);
INSERT INTO public.equipment_location_inventory (equipment_item_id, location_id, pickup_enabled) VALUES
 ('e7000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', true);
INSERT INTO public.equipment_units (item_id, asset_tag, location_id)
SELECT 'e7000000-0000-0000-0000-000000000001', 'AG-' || n, 'e1000000-0000-0000-0000-000000000001' FROM generate_series(1, 8) n;
INSERT INTO public.staff_module_access (location_id, module_key, enabled)
SELECT l, k, true FROM unnest(ARRAY['e1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000002']::uuid[]) l,
                       unnest(ARRAY['orders', 'billing', 'delivery', 'new_order', 'customers']) k
ON CONFLICT DO NOTHING;
UPDATE public.staff_module_access SET enabled = true
 WHERE location_id IN ('e1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000002');

\set staff 'e2000000-0000-0000-0000-000000000001'
\set other 'e2000000-0000-0000-0000-000000000002'
\set driver 'e3000000-0000-0000-0000-000000000001'
\set loc 'e1000000-0000-0000-0000-000000000001'
-- Staff set each unit by hand (166): one Wheelchair with the oldest free unit chosen.
CREATE FUNCTION test_one() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_array(jsonb_build_object('item_id', 'e7000000-0000-0000-0000-000000000001'::uuid, 'quantity', 1, 'unit_ids',
    (SELECT jsonb_agg(id) FROM (SELECT id FROM equipment_units
      WHERE item_id = 'e7000000-0000-0000-0000-000000000001' AND location_id = 'e1000000-0000-0000-0000-000000000001' AND status = 'available'
      ORDER BY created_at, id LIMIT 1) s)))
$$;
GRANT EXECUTE ON FUNCTION test_one() TO PUBLIC;

CREATE OR REPLACE FUNCTION public.test_order(p_name text) RETURNS uuid LANGUAGE sql AS $$
  SELECT o.id FROM public.rental_orders o JOIN public.customers c ON c.id = o.customer_id WHERE c.full_name = p_name;
$$;
CREATE OR REPLACE FUNCTION public.test_token(p_name text) RETURNS uuid LANGUAGE sql AS $$
  SELECT a.token FROM public.rental_agreements a WHERE a.order_id = public.test_order(p_name);
$$;
CREATE OR REPLACE FUNCTION public.test_new(p_name text, p_email boolean DEFAULT true) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('full_name', p_name, 'phone', '5165550100',
    'email', CASE WHEN p_email THEN lower(replace(p_name, ' ', '.')) || '@example.invalid' END,
    'line1', '2 Oak St', 'city', 'Woodbury', 'state', 'NY', 'zip', '11797');
$$;

-- ── The agreement on its own page ──────────────────────────────────────────
SET ROLE anon;
SELECT rental_agreement_terms(:'loc') AS t, rental_agreement_terms(NULL) AS plain \gset
RESET ROLE;
SELECT test_assert(:'t'::jsonb->>'text' LIKE 'This is a contract of renting only and not of sale.%'
  AND :'t'::jsonb->>'text' LIKE '%in the use of the rented item.' AND :'t'::jsonb->>'agent' = 'Woodbury Pharmacy',
  'the public reads the agreement, with the pharmacy as rental agent');
SELECT test_assert(:'plain'::jsonb->>'agent' IS NULL AND :'plain'::jsonb->>'text' = rental_agreement_body(),
  'without a pharmacy, the agreement alone');

-- ── A rental staff create waits for the customer ───────────────────────────
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT create_staff_order(NULL, 'rental', test_one(), jsonb_build_object('location_id', :'loc', 'method', 'pickup'), NULL, test_new('Pia Pickup')) AS r \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_order('Pia Pickup') AS pickup_order, test_token('Pia Pickup') AS pickup_token \gset
SELECT test_assert((:'r'::jsonb->>'ok')::boolean
  AND (SELECT required AND accepted_at IS NULL AND email_count = 1 AND emailed_at IS NOT NULL AND emailed_to = 'pia.pickup@example.invalid'
         FROM rental_agreements WHERE order_id = :'pickup_order'),
  'a staff rental is saved waiting for the agreement, and the customer is emailed');
SELECT test_assert((SELECT count(*) = 1 AND bool_and(recipient = 'pia.pickup@example.invalid'
    AND subject = 'Please accept your rental agreement for order #' || (SELECT order_no FROM rental_orders WHERE id = :'pickup_order')
    AND html_body LIKE '%href="https://www.cottagesurgical.com/agreement/' || :'pickup_token' || '"%Review and accept%'
    AND text_body LIKE '%Review and accept: https://www.cottagesurgical.com/agreement/' || :'pickup_token' || '%'
    AND text_body LIKE '%Wheelchair x 1%')
  FROM customer_email_outbox WHERE order_id = :'pickup_order' AND event_key = 'rental_agreement_1'),
  'the email carries the private link as a button and in the text, with the order details');

-- Staff see where it stands, never the link, and can't accept for the customer.
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT required AS staff_sees_required FROM rental_agreements WHERE order_id = :'pickup_order' \gset
SELECT count(*) AS staff_sees_link_mail FROM customer_email_outbox WHERE order_id = :'pickup_order' AND event_key LIKE 'rental_agreement%' \gset
DO $$ BEGIN
  PERFORM token FROM rental_agreements;
  RAISE EXCEPTION 'FAILED: staff read the private link';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  UPDATE rental_agreements SET accepted_at = now(), accepted_via = 'website', agreement_text = 'x';
  RAISE EXCEPTION 'FAILED: staff accepted for the customer';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert(:'staff_sees_required'::boolean, 'staff see that the agreement is still needed');
SELECT test_assert(:'staff_sees_link_mail' = 0, 'staff can''t read the email that carries the link');
SET ROLE anon;
DO $$ BEGIN
  PERFORM 1 FROM rental_agreements;
  RAISE EXCEPTION 'FAILED: the public read rental agreements';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;

-- ── No hand-over until it's accepted ───────────────────────────────────────
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT set_order_payment_state(:'pickup_order', 'paid_in_store', 100, NULL) AS paid \gset
SELECT id AS counter_leg FROM deliveries WHERE order_id = :'pickup_order' AND leg_type = 'pickup' AND NOT requires_driver \gset
DO $$ BEGIN
  SET CONSTRAINTS ALL IMMEDIATE;
  PERFORM complete_store_pickup((SELECT id FROM deliveries WHERE order_id = test_order('Pia Pickup') AND leg_type = 'pickup' AND NOT requires_driver));
  RAISE EXCEPTION 'FAILED: staff handed over a rental with no accepted agreement';
EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'agreement_required:%' THEN RAISE; END IF; END $$;
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert((:'paid'::jsonb->>'ok')::boolean AND (SELECT status <> 'completed' FROM deliveries WHERE id = :'counter_leg'),
  'a paid counter pickup still waits for the agreement');

-- ── The customer accepts from the link ─────────────────────────────────────
SET ROLE anon;
SELECT rental_agreement_for_link(:'pickup_token') AS page, rental_agreement_for_link(gen_random_uuid()) AS nope \gset
SELECT accept_rental_agreement(:'pickup_token') AS accepted \gset
SELECT accept_rental_agreement(:'pickup_token') AS again, accept_rental_agreement(gen_random_uuid()) AS bad \gset
RESET ROLE;
SELECT test_assert((:'page'::jsonb->>'ok')::boolean AND :'page'::jsonb->>'agent' = 'Woodbury Pharmacy'
  AND :'page'::jsonb->'items' = '["Wheelchair"]'::jsonb AND :'page'::jsonb->>'accepted_at' IS NULL
  AND :'page'::jsonb->>'location_id' = :'loc',
  'the link shows what is rented and from whom: ' || :'page');
SELECT test_assert(:'nope'::jsonb->>'reason' = 'not_found' AND :'bad'::jsonb->>'reason' = 'not_found', 'an unknown link finds nothing');
SELECT test_assert((:'accepted'::jsonb->>'ok')::boolean
  AND (SELECT accepted_via = 'email_link' AND accepted_name = 'Pia Pickup' AND agreement_text = rental_agreement_body()
         AND agent_name = 'Woodbury Pharmacy' AND accepted_at IS NOT NULL FROM rental_agreements WHERE order_id = :'pickup_order'),
  'accepting keeps the exact text, the pharmacy, who and how');
SELECT test_assert((:'again'::jsonb->>'ok')::boolean AND :'again'::jsonb->>'accepted_at' = :'accepted'::jsonb->>'accepted_at',
  'accepting twice changes nothing');
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT complete_store_pickup(:'counter_leg') AS handed \gset
SELECT send_rental_agreement(:'pickup_order') AS resend_after \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert((:'handed'::jsonb->>'ok')::boolean, 'once accepted and paid, staff hand it over: ' || :'handed');
SELECT test_assert(:'resend_after'::jsonb->>'reason' = 'already_accepted', 'an accepted agreement isn''t sent again');

-- ── Deliveries: no driver until it's accepted ──────────────────────────────
SELECT test_as(:'staff'); SET ROLE authenticated;
DO $$ BEGIN
  SET CONSTRAINTS ALL IMMEDIATE;
  PERFORM create_staff_order(NULL, 'rental', test_one(),
    jsonb_build_object('location_id', 'e1000000-0000-0000-0000-000000000001', 'method', 'delivery', 'payment_amount', 125,
                       'driver_id', 'e3000000-0000-0000-0000-000000000001'), NULL, test_new('Dina Driver Now'));
  RAISE EXCEPTION 'FAILED: New Order gave an unaccepted rental a driver';
EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'agreement_required:%' THEN RAISE; END IF; END $$;
SELECT create_staff_order(NULL, 'rental', test_one(), jsonb_build_object('location_id', :'loc', 'method', 'delivery', 'payment_amount', 125), NULL, test_new('Del Ivery')) AS r \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert(test_order('Dina Driver Now') IS NULL, 'a refused New Order leaves nothing behind');
SELECT test_order('Del Ivery') AS delivery_order, test_token('Del Ivery') AS delivery_token \gset
SELECT id AS out_leg FROM deliveries WHERE order_id = :'delivery_order' AND leg_type = 'delivery' \gset
SELECT test_as(:'staff'); SET ROLE authenticated;
DO $$ BEGIN
  SET CONSTRAINTS ALL IMMEDIATE;
  UPDATE deliveries SET driver_id = 'e3000000-0000-0000-0000-000000000001' WHERE order_id = test_order('Del Ivery') AND leg_type = 'delivery';
  RAISE EXCEPTION 'FAILED: staff assigned a driver before the agreement was accepted';
EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'agreement_required:%' THEN RAISE; END IF; END $$;
UPDATE deliveries SET scheduled_date = CURRENT_DATE + 3 WHERE id = :'out_leg';
SELECT send_rental_agreement(:'delivery_order') AS resend \gset
RESET ROLE; SELECT test_as(:'other'); SET ROLE authenticated;
SELECT send_rental_agreement(:'delivery_order') AS foreign_send \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert((SELECT scheduled_date = CURRENT_DATE + 3 AND driver_id IS NULL FROM deliveries WHERE id = :'out_leg'),
  'staff can still pick the date while they wait');
SELECT test_assert((:'resend'::jsonb->>'ok')::boolean
  AND (SELECT email_count = 2 FROM rental_agreements WHERE order_id = :'delivery_order')
  AND EXISTS (SELECT 1 FROM customer_email_outbox WHERE order_id = :'delivery_order' AND event_key = 'rental_agreement_2'),
  '"Email again" sends a fresh email');
SELECT test_assert(:'foreign_send'::jsonb->>'reason' = 'forbidden', 'staff of another pharmacy can''t send it');
SET ROLE anon; SELECT accept_rental_agreement(:'delivery_token') AS ok \gset
RESET ROLE;
SELECT test_as(:'staff'); SET ROLE authenticated;
UPDATE deliveries SET driver_id = :'driver' WHERE id = :'out_leg';
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert((SELECT driver_id = :'driver' FROM deliveries WHERE id = :'out_leg'), 'once accepted, staff assign the driver');

-- ── What isn't held ────────────────────────────────────────────────────────
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT create_staff_order(NULL, 'rental', test_one(), jsonb_build_object('location_id', :'loc', 'method', 'pickup'), NULL, test_new('Nomi Nomail', false)) AS r \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_order('Nomi Nomail') AS nomail_order \gset
SELECT test_assert((SELECT required AND email_count = 0 AND emailed_at IS NULL FROM rental_agreements WHERE order_id = :'nomail_order')
  AND NOT EXISTS (SELECT 1 FROM customer_email_outbox WHERE order_id = :'nomail_order' AND event_key LIKE 'rental_agreement%'),
  'no email on the customer: nothing is sent, and the agreement is still needed');
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT send_rental_agreement(:'nomail_order') AS nomail_send \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert(:'nomail_send'::jsonb->>'reason' = 'no_email', 'staff are told to add an email first');

-- A driver collecting equipment back needs nothing.
INSERT INTO deliveries (id, order_id, leg_type, requires_driver, status, location_id, address_line1, address_city, scheduled_date) VALUES
 ('e6000000-0000-0000-0000-000000000001', :'nomail_order', 'pickup', true, 'pending', :'loc', '2 Oak St', 'Woodbury', CURRENT_DATE + 30);
SELECT test_as(:'staff'); SET ROLE authenticated;
UPDATE deliveries SET driver_id = :'driver' WHERE id = 'e6000000-0000-0000-0000-000000000001';
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert((SELECT driver_id = :'driver' FROM deliveries WHERE id = 'e6000000-0000-0000-0000-000000000001'),
  'a return pickup is not held');

-- Rentals placed before 159 are not held.
INSERT INTO rental_orders (id, customer_id, location_id, status, source, order_type, fulfillment_method, payment_status)
SELECT 'e5000000-0000-0000-0000-000000000001', customer_id, :'loc', 'open', 'staff', 'rental', 'delivery', 'paid'
  FROM rental_orders WHERE id = :'nomail_order';
UPDATE rental_agreements SET required = false WHERE order_id = 'e5000000-0000-0000-0000-000000000001';
INSERT INTO deliveries (id, order_id, leg_type, requires_driver, status, location_id, address_line1, address_city, scheduled_date) VALUES
 ('e6000000-0000-0000-0000-000000000002', 'e5000000-0000-0000-0000-000000000001', 'delivery', true, 'pending', :'loc', '2 Oak St', 'Woodbury', CURRENT_DATE + 5);
SELECT test_as(:'staff'); SET ROLE authenticated;
UPDATE deliveries SET driver_id = :'driver' WHERE id = 'e6000000-0000-0000-0000-000000000002';
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert((SELECT driver_id = :'driver' FROM deliveries WHERE id = 'e6000000-0000-0000-0000-000000000002'),
  'an order from before the agreement step is not held');

-- Purchases need no agreement.
INSERT INTO rental_orders (id, customer_id, location_id, status, source, order_type)
SELECT 'e5000000-0000-0000-0000-000000000002', customer_id, :'loc', 'open', 'staff', 'purchase' FROM rental_orders WHERE id = :'nomail_order';
SELECT test_assert(NOT EXISTS (SELECT 1 FROM rental_agreements WHERE order_id = 'e5000000-0000-0000-0000-000000000002'),
  'a purchase has no agreement');

-- A cancelled order can't be accepted.
SELECT test_token('Nomi Nomail') AS nomail_token \gset
UPDATE rental_orders SET status = 'cancelled' WHERE id = :'nomail_order';
SET ROLE anon; SELECT accept_rental_agreement(:'nomail_token') AS closed \gset
RESET ROLE;
SELECT test_assert(:'closed'::jsonb->>'reason' = 'order_closed', 'a cancelled order''s link no longer accepts');
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT send_rental_agreement(:'nomail_order') AS closed_send \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert(:'closed_send'::jsonb->>'reason' = 'order_closed', 'a cancelled order''s agreement isn''t sent');

-- The website's tick counts only from the signed-out website: staff signed in can't pre-accept through it.
-- (The checkout functions set app.rental_agreement = website for the order they create.)
BEGIN;
SELECT test_as(:'staff');
SELECT set_config('app.rental_agreement', 'website', true);
INSERT INTO rental_orders (id, customer_id, location_id, status, source, order_type)
SELECT 'e5000000-0000-0000-0000-000000000003', customer_id, :'loc', 'requested', 'storefront', 'rental' FROM rental_orders WHERE id = :'nomail_order';
SELECT test_as(NULL);
COMMIT;
BEGIN;
SELECT set_config('app.rental_agreement', 'website', true);
INSERT INTO rental_orders (id, customer_id, location_id, status, source, order_type)
SELECT 'e5000000-0000-0000-0000-000000000004', customer_id, :'loc', 'requested', 'storefront', 'rental' FROM rental_orders WHERE id = :'nomail_order';
COMMIT;
SELECT test_assert((SELECT required AND accepted_at IS NULL FROM rental_agreements WHERE order_id = 'e5000000-0000-0000-0000-000000000003'),
  'a signed-in call through the website checkout is saved waiting for the customer');
SELECT test_assert((SELECT accepted_via = 'website' AND accepted_name = 'Nomi Nomail' AND agent_name = 'Woodbury Pharmacy'
                      AND agreement_text = rental_agreement_body() FROM rental_agreements WHERE order_id = 'e5000000-0000-0000-0000-000000000004')
  AND NOT EXISTS (SELECT 1 FROM customer_email_outbox WHERE order_id = 'e5000000-0000-0000-0000-000000000004' AND event_key LIKE 'rental_agreement%'),
  'the signed-out website checkout saves it accepted, and sends no link');

-- ── 160: cancelling a stop that has a driver is never a hand-over ───────────
INSERT INTO rental_orders (id, customer_id, location_id, status, source, order_type, fulfillment_method, payment_status)
SELECT 'e5000000-0000-0000-0000-000000000005', customer_id, :'loc', 'scheduled', 'staff', 'rental', 'delivery', 'unpaid'
  FROM rental_orders WHERE id = :'nomail_order';
INSERT INTO deliveries (id, order_id, leg_type, requires_driver, status, location_id, driver_id, address_line1, address_city, scheduled_date) VALUES
 ('e6000000-0000-0000-0000-000000000005', 'e5000000-0000-0000-0000-000000000005', 'delivery', true, 'scheduled', :'loc', :'driver', '2 Oak St', 'Woodbury', CURRENT_DATE + 2);
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT cancel_order('e5000000-0000-0000-0000-000000000005', 'Never came to pick up') AS cancelled \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert((:'cancelled'::jsonb->>'ok')::boolean
  AND (SELECT status = 'cancelled' FROM deliveries WHERE id = 'e6000000-0000-0000-0000-000000000005')
  AND (SELECT status = 'cancelled' FROM rental_orders WHERE id = 'e5000000-0000-0000-0000-000000000005'),
  'an unpaid order with a driver on its stop, its agreement not accepted, still cancels: ' || :'cancelled');

-- ── 160: Edit rental's monthly rate is locked like Inventory prices ────────
UPDATE staff_module_access SET enabled = false WHERE location_id = :'loc' AND module_key = 'edit_prices';
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT update_rental_details(:'delivery_order', 'Del Ivery', '5165550100', 'del.ivery@example.invalid', '2 Oak St', 'Woodbury', 'NY', '11797',
  NULL, NULL, 1, NULL, NULL) AS cheaper,
       update_rental_details(:'delivery_order', 'Del Ivery', '5165550199', 'del.ivery@example.invalid', '2 Oak St', 'Woodbury', 'NY', '11797',
  NULL, NULL, (SELECT monthly_rate FROM rental_orders WHERE id = :'delivery_order'), NULL, NULL) AS same \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert(:'cheaper'::jsonb->>'reason' = 'price_locked' AND (SELECT monthly_rate <> 1 FROM rental_orders WHERE id = :'delivery_order'),
  'staff without Change prices can''t change the monthly rate');
SELECT test_assert((:'same'::jsonb->>'ok')::boolean AND (SELECT phone = '5165550199' FROM customers WHERE full_name = 'Del Ivery'),
  'the rest of the rental still saves when the rate is left alone: ' || :'same');
UPDATE staff_module_access SET enabled = true WHERE location_id = :'loc' AND module_key = 'edit_prices';
INSERT INTO staff_module_access (location_id, module_key, enabled) SELECT :'loc', 'edit_prices', true
 WHERE NOT EXISTS (SELECT 1 FROM staff_module_access WHERE location_id = :'loc' AND module_key = 'edit_prices');
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT update_rental_details(:'delivery_order', 'Del Ivery', '5165550199', 'del.ivery@example.invalid', '2 Oak St', 'Woodbury', 'NY', '11797',
  NULL, NULL, 110, NULL, NULL) AS allowed \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert((:'allowed'::jsonb->>'ok')::boolean AND (SELECT monthly_rate = 110 FROM rental_orders WHERE id = :'delivery_order')
  AND (SELECT amount = 110 FROM recurring_charges WHERE order_id = :'delivery_order'),
  'with Change prices on, staff change the rate and billing follows: ' || :'allowed');

SELECT 'PASS rental-agreement' AS result;
