-- Staff set the unit on every order by hand (166): New Order and accepting a
-- request refuse until each unit-tracked piece has its unit; nothing picks the
-- oldest for them. Runs in its own disposable database (scripts/test-customer-email.sh).
\set ON_ERROR_STOP on
CREATE OR REPLACE FUNCTION public.test_assert(ok boolean, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT COALESCE(ok, false) THEN RAISE EXCEPTION 'FAILED: %', message; END IF; END $$;
CREATE OR REPLACE FUNCTION public.test_as(p_user text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', COALESCE(p_user, ''), false);
$$;

-- ── Fixture: two pharmacies of one owner; wheelchairs, a bed, bulk pads ───
INSERT INTO public.businesses (id, name, slug) VALUES ('b0000000-0000-0000-0000-00000000000a', 'Unit Owner', 'unit-owner');
INSERT INTO public.pickup_locations (id, name, business_id, slug, address_line1, address_city, address_zip) VALUES
 ('b1000000-0000-0000-0000-000000000001', 'Woodbury Pharmacy', 'b0000000-0000-0000-0000-00000000000a', 'woodbury-u', '1 Main St', 'Woodbury', '11797'),
 ('b1000000-0000-0000-0000-000000000002', 'Syosset Pharmacy', 'b0000000-0000-0000-0000-00000000000a', 'syosset-u', '9 Jericho Tpke', 'Syosset', '11791');
SELECT set_config('cottage.login_create', '1', false);
INSERT INTO auth.users (id, email) VALUES ('b2000000-0000-0000-0000-000000000001', 'unit-staff@example.invalid');
SELECT set_config('cottage.login_create', '', false);
INSERT INTO public.memberships (user_id, scope_type, scope_id, role) VALUES
 ('b2000000-0000-0000-0000-000000000001', 'location', 'b1000000-0000-0000-0000-000000000001', 'staff');
INSERT INTO public.equipment_items (id, name, category, business_id, is_serialized, is_rentable, is_purchasable, delivery_enabled, delivery_rental_price, pickup_rental_price) VALUES
 ('b7000000-0000-0000-0000-000000000001', 'Wheelchair', 'mobility', 'b0000000-0000-0000-0000-00000000000a', true, true, false, true, 125, 100),
 ('b7000000-0000-0000-0000-000000000002', 'Hospital Bed', 'bedroom', 'b0000000-0000-0000-0000-00000000000a', true, true, false, true, 300, 250),
 ('b7000000-0000-0000-0000-000000000003', 'Bed Rail Pads', 'bedroom', 'b0000000-0000-0000-0000-00000000000a', false, true, false, true, 15, 10);
INSERT INTO public.equipment_location_inventory (equipment_item_id, location_id, pickup_enabled, quantity_on_hand, delivery_rental_price, pickup_rental_price)
SELECT i, l, true, 10, 125, 100
  FROM unnest(ARRAY['b7000000-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000002', 'b7000000-0000-0000-0000-000000000003']::uuid[]) i,
       unnest(ARRAY['b1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002']::uuid[]) l;
-- Oldest first: WC-1 .. WC-5 at Woodbury (WC-1 carries a serial), WC-9 at Syosset, BED-1 at Woodbury.
INSERT INTO public.equipment_units (id, item_id, asset_tag, serial_number, location_id, created_at) VALUES
 ('b8000000-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000001', 'WC-1', 'SN-111', 'b1000000-0000-0000-0000-000000000001', now() - interval '5 days'),
 ('b8000000-0000-0000-0000-000000000002', 'b7000000-0000-0000-0000-000000000001', 'WC-2', NULL, 'b1000000-0000-0000-0000-000000000001', now() - interval '4 days'),
 ('b8000000-0000-0000-0000-000000000003', 'b7000000-0000-0000-0000-000000000001', 'WC-3', NULL, 'b1000000-0000-0000-0000-000000000001', now() - interval '3 days'),
 ('b8000000-0000-0000-0000-000000000004', 'b7000000-0000-0000-0000-000000000001', 'WC-4', NULL, 'b1000000-0000-0000-0000-000000000001', now() - interval '2 days'),
 ('b8000000-0000-0000-0000-000000000005', 'b7000000-0000-0000-0000-000000000001', 'WC-5', NULL, 'b1000000-0000-0000-0000-000000000001', now() - interval '1 day'),
 ('b8000000-0000-0000-0000-000000000009', 'b7000000-0000-0000-0000-000000000001', 'WC-9', NULL, 'b1000000-0000-0000-0000-000000000002', now() - interval '9 days'),
 ('b8000000-0000-0000-0000-0000000000b1', 'b7000000-0000-0000-0000-000000000002', 'BED-1', NULL, 'b1000000-0000-0000-0000-000000000001', now() - interval '9 days');
INSERT INTO public.staff_module_access (location_id, module_key, enabled)
SELECT 'b1000000-0000-0000-0000-000000000001', k, true FROM unnest(ARRAY['orders', 'billing', 'requests', 'new_order']) k
ON CONFLICT DO NOTHING;
UPDATE public.staff_module_access SET enabled = true
 WHERE location_id = 'b1000000-0000-0000-0000-000000000001' AND module_key IN ('orders', 'billing', 'requests', 'new_order');
INSERT INTO public.customers (id, full_name, phone, location_id, address_line1, address_city, address_state, address_zip) VALUES
 ('b4000000-0000-0000-0000-000000000001', 'Rita Request', '5165550123', 'b1000000-0000-0000-0000-000000000001', '4 Elm St', 'Woodbury', 'NY', '11797');

\set staff 'b2000000-0000-0000-0000-000000000001'
\set loc 'b1000000-0000-0000-0000-000000000001'
\set far 'b1000000-0000-0000-0000-000000000002'
\set chair 'b7000000-0000-0000-0000-000000000001'
\set bed 'b7000000-0000-0000-0000-000000000002'
\set pads 'b7000000-0000-0000-0000-000000000003'
\set wc1 'b8000000-0000-0000-0000-000000000001'
\set wc2 'b8000000-0000-0000-0000-000000000002'
\set wc3 'b8000000-0000-0000-0000-000000000003'
\set wc4 'b8000000-0000-0000-0000-000000000004'
\set wc5 'b8000000-0000-0000-0000-000000000005'
\set wc9 'b8000000-0000-0000-0000-000000000009'
\set bed1 'b8000000-0000-0000-0000-0000000000b1'

CREATE OR REPLACE FUNCTION public.test_new(p_name text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('full_name', p_name, 'phone', '5165550100', 'line1', '2 Oak St', 'city', 'Woodbury', 'state', 'NY', 'zip', '11797');
$$;
CREATE OR REPLACE FUNCTION public.test_pickup() RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('location_id', 'b1000000-0000-0000-0000-000000000001', 'method', 'pickup');
$$;
CREATE OR REPLACE FUNCTION public.test_chairs(VARIADIC p_units uuid[]) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_array(jsonb_build_object('item_id', 'b7000000-0000-0000-0000-000000000001', 'quantity', cardinality(p_units), 'unit_ids', to_jsonb(p_units)));
$$;

-- ── New Order refuses until every unit is set ─────────────────────────────
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT create_staff_order(NULL, 'rental', jsonb_build_array(jsonb_build_object('item_id', :'chair', 'quantity', 1)), test_pickup(), NULL, test_new('No Unit')) AS none \gset
SELECT create_staff_order(NULL, 'rental', jsonb_build_array(jsonb_build_object('item_id', :'chair', 'quantity', 2, 'unit_ids', jsonb_build_array(:'wc2'))), test_pickup(), NULL, test_new('Short Unit')) AS short \gset
SELECT create_staff_order(NULL, 'rental', test_chairs(:'wc9'), test_pickup(), NULL, test_new('Far Unit')) AS far_unit \gset
SELECT create_staff_order(NULL, 'rental', test_chairs(:'bed1'), test_pickup(), NULL, test_new('Bed Unit')) AS wrong \gset
SELECT create_staff_order(NULL, 'rental', test_chairs(:'wc2', :'wc2'), test_pickup(), NULL, test_new('Twice Unit')) AS twice \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert(:'none'::jsonb->>'reason' = 'unit_needed' AND :'none'::jsonb->>'name' = 'Wheelchair'
  AND (:'none'::jsonb->>'needed')::int = 1 AND (:'none'::jsonb->>'given')::int = 0,
  'New Order with no unit set is refused, naming the product: ' || :'none');
SELECT test_assert(:'short'::jsonb->>'reason' = 'unit_needed' AND (:'short'::jsonb->>'needed')::int = 2,
  'two wheelchairs need two units: ' || :'short');
SELECT test_assert(:'far_unit'::jsonb->>'reason' = 'unit_not_found', 'another pharmacy''s unit can''t go on the order: ' || :'far_unit');
SELECT test_assert(:'wrong'::jsonb->>'reason' = 'wrong_product' AND :'wrong'::jsonb->>'product' = 'Hospital Bed',
  'a bed''s unit can''t go on a wheelchair: ' || :'wrong');
SELECT test_assert(:'twice'::jsonb->>'reason' = 'unit_repeated', 'one unit can''t go out twice: ' || :'twice');
SELECT test_assert(NOT EXISTS (SELECT 1 FROM customers WHERE full_name IN ('No Unit', 'Short Unit', 'Far Unit', 'Bed Unit', 'Twice Unit'))
  AND NOT EXISTS (SELECT 1 FROM equipment_units WHERE status <> 'available'),
  'a refused New Order writes nothing and holds nothing');

-- The units staff chose go out, not the oldest; bulk items need no unit.
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT create_staff_order(NULL, 'rental', test_chairs(:'wc3', :'wc2') || jsonb_build_array(jsonb_build_object('item_id', :'pads', 'quantity', 1)),
  test_pickup(), NULL, test_new('Chosen Units')) AS made \gset
RESET ROLE; SELECT test_as(NULL);
SELECT (:'made'::jsonb->>'order_id') AS made_order, (:'made'::jsonb->>'order_no') AS made_no \gset
SELECT test_assert((:'made'::jsonb->>'ok')::boolean, 'New Order saves once every unit is set: ' || :'made');
SELECT test_assert((SELECT array_agg(equipment_unit_id ORDER BY equipment_unit_id) FROM rental_line_items
                     WHERE order_id = :'made_order' AND equipment_item_id = :'chair') = ARRAY[:'wc2', :'wc3']::uuid[],
  'the order holds exactly the chosen units');
SELECT test_assert((SELECT bool_and(status = 'reserved') FROM equipment_units WHERE id IN (:'wc2', :'wc3'))
  AND (SELECT status = 'available' FROM equipment_units WHERE id = :'wc1'),
  'the chosen units are held and the oldest stays free');
SELECT test_assert(EXISTS (SELECT 1 FROM rental_line_items WHERE order_id = :'made_order' AND equipment_item_id = :'pads' AND bulk_stock = 'held'),
  'a bulk item is held from the count, with no unit');

SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT create_staff_order(NULL, 'rental', test_chairs(:'wc3'), test_pickup(), NULL, test_new('Taken Unit')) AS taken \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert(:'taken'::jsonb->>'reason' = 'unit_unavailable' AND :'taken'::jsonb->>'unit_label' = 'WC-3'
  AND :'taken'::jsonb->>'order_no' = :'made_no',
  'a unit already on an order is refused, naming that order: ' || :'taken');

-- ── The scan box and the list ─────────────────────────────────────────────
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT find_order_unit(:'loc', :'chair', '  sn-111 ') AS by_serial \gset
SELECT find_order_unit(:'loc', :'chair', 'wc-3') AS busy \gset
SELECT find_order_unit(:'loc', :'chair', 'BED-1') AS bed_code \gset
SELECT find_order_unit(:'loc', :'chair', 'WC-9') AS far_code \gset
SELECT find_order_unit(:'loc', :'chair', '') AS blank \gset
SELECT find_order_unit(:'far', :'chair', 'WC-9') AS other_store \gset
CREATE TEMP TABLE choices AS SELECT * FROM order_unit_choices(:'loc', :'chair');
CREATE TEMP TABLE far_choices AS SELECT * FROM order_unit_choices(:'far', :'chair');
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert((:'by_serial'::jsonb->>'ok')::boolean AND :'by_serial'::jsonb->>'unit_id' = :'wc1' AND :'by_serial'::jsonb->>'unit_label' = 'WC-1',
  'a typed serial finds its unit, any case and spacing: ' || :'by_serial');
SELECT test_assert(:'busy'::jsonb->>'reason' = 'unit_unavailable' AND :'busy'::jsonb->>'order_no' = :'made_no',
  'scanning a unit on another order says which order: ' || :'busy');
SELECT test_assert(:'bed_code'::jsonb->>'reason' = 'wrong_product' AND :'bed_code'::jsonb->>'product' = 'Hospital Bed',
  'scanning another product''s unit names that product: ' || :'bed_code');
SELECT test_assert(:'far_code'::jsonb->>'reason' = 'unit_not_found', 'another pharmacy''s tag is unknown here: ' || :'far_code');
SELECT test_assert(:'blank'::jsonb->>'reason' = 'no_code', 'an empty scan asks for a code');
SELECT test_assert(:'other_store'::jsonb->>'reason' = 'forbidden', 'staff can''t look up another pharmacy''s units');
SELECT test_assert((SELECT array_agg(unit_label ORDER BY ord) FROM (SELECT unit_label, row_number() OVER () ord FROM choices) c) = ARRAY['WC-1', 'WC-4', 'WC-5'],
  'the list shows only free units at this pharmacy, oldest first: ' || (SELECT string_agg(unit_label, ',') FROM choices));
SELECT test_assert((SELECT serial_number = 'SN-111' AND in_since = (now() - interval '5 days')::date AND NOT held_here FROM choices WHERE unit_label = 'WC-1'),
  'each choice carries its serial and when it came in');
SELECT test_assert(NOT EXISTS (SELECT 1 FROM far_choices), 'another pharmacy''s list is empty for this login');

-- ── Accepting a request: the units going out come with it ─────────────────
-- A pay-at-the-store request (nothing held yet).
INSERT INTO rental_orders (id, customer_id, location_id, status, source, order_type, fulfillment_method, payment_status, payment_preference, address_line1, address_city, address_state, address_zip)
VALUES ('b5000000-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000001', :'loc', 'requested', 'storefront', 'rental', 'delivery', 'unpaid', 'in_store', '4 Elm St', 'Woodbury', 'NY', '11797');
INSERT INTO rental_line_items (order_id, equipment_item_id, line_type, quantity, monthly_rate, is_active) VALUES
 ('b5000000-0000-0000-0000-000000000001', :'chair', 'rental', 1, 125, false),
 ('b5000000-0000-0000-0000-000000000001', :'pads', 'rental', 1, 15, false);
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT confirm_rental_request('b5000000-0000-0000-0000-000000000001') AS bare \gset
SELECT confirm_rental_request('b5000000-0000-0000-0000-000000000001', jsonb_build_array(:'wc3')) AS busy_accept \gset
SELECT confirm_rental_request('b5000000-0000-0000-0000-000000000001', jsonb_build_array(:'wc4')) AS accepted \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert(:'bare'::jsonb->>'reason' = 'unit_needed' AND :'bare'::jsonb->>'name' = 'Wheelchair',
  'a request can''t be accepted without its units: ' || :'bare');
SELECT test_assert(:'busy_accept'::jsonb->>'reason' = 'unit_unavailable', 'nor with a unit on another order: ' || :'busy_accept');
SELECT test_assert((:'accepted'::jsonb->>'ok')::boolean
  AND (SELECT status = 'open' FROM rental_orders WHERE id = 'b5000000-0000-0000-0000-000000000001')
  AND (SELECT equipment_unit_id = :'wc4' AND is_active FROM rental_line_items WHERE order_id = 'b5000000-0000-0000-0000-000000000001' AND equipment_item_id = :'chair')
  AND (SELECT status = 'reserved' FROM equipment_units WHERE id = :'wc4')
  AND (SELECT status = 'available' FROM equipment_units WHERE id = :'wc1'),
  'with its unit set, the request is accepted on exactly that unit: ' || :'accepted');

-- A paid website order holds a unit from checkout (088); staff choose another.
INSERT INTO rental_orders (id, customer_id, location_id, status, source, order_type, fulfillment_method, payment_status, payment_preference, address_line1, address_city, address_state, address_zip)
VALUES ('b5000000-0000-0000-0000-000000000002', 'b4000000-0000-0000-0000-000000000001', :'loc', 'requested', 'storefront', 'rental', 'delivery', 'unpaid', 'in_store', '4 Elm St', 'Woodbury', 'NY', '11797'),
       ('b5000000-0000-0000-0000-000000000003', 'b4000000-0000-0000-0000-000000000001', :'loc', 'requested', 'storefront', 'rental', 'delivery', 'unpaid', 'in_store', '4 Elm St', 'Woodbury', 'NY', '11797');
UPDATE equipment_units SET status = 'reserved' WHERE id = :'wc1';
INSERT INTO rental_line_items (order_id, equipment_item_id, equipment_unit_id, line_type, quantity, monthly_rate, is_active) VALUES
 ('b5000000-0000-0000-0000-000000000002', :'chair', :'wc1', 'rental', 1, 125, true);
SELECT test_as(:'staff'); SET ROLE authenticated;
CREATE TEMP TABLE held_choices AS SELECT * FROM order_unit_choices(:'loc', :'chair', 'b5000000-0000-0000-0000-000000000002');
SELECT find_order_unit(:'loc', :'chair', 'WC-1', 'b5000000-0000-0000-0000-000000000002') AS held_scan \gset
SELECT confirm_rental_request('b5000000-0000-0000-0000-000000000002', '[]'::jsonb) AS held_bare \gset
SELECT confirm_rental_request('b5000000-0000-0000-0000-000000000002', jsonb_build_array(:'wc5')) AS swapped \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert((SELECT unit_label FROM held_choices LIMIT 1) = 'WC-1' AND (SELECT held_here FROM held_choices WHERE unit_label = 'WC-1'),
  'the unit held for this order is listed first, marked as held');
SELECT test_assert((:'held_scan'::jsonb->>'ok')::boolean AND (:'held_scan'::jsonb->>'held_here')::boolean,
  'scanning the held unit is accepted for its own order: ' || :'held_scan');
SELECT test_assert(:'held_bare'::jsonb->>'reason' = 'unit_needed', 'a held unit alone does not accept the request: ' || :'held_bare');
SELECT test_assert((:'swapped'::jsonb->>'ok')::boolean
  AND (SELECT equipment_unit_id = :'wc5' FROM rental_line_items WHERE order_id = 'b5000000-0000-0000-0000-000000000002')
  AND (SELECT status = 'reserved' FROM equipment_units WHERE id = :'wc5')
  AND (SELECT status = 'available' FROM equipment_units WHERE id = :'wc1'),
  'the chosen unit replaces the held one, which goes back: ' || :'swapped');

-- Choosing the held unit itself keeps it.
UPDATE equipment_units SET status = 'reserved' WHERE id = :'wc1';
INSERT INTO rental_line_items (order_id, equipment_item_id, equipment_unit_id, line_type, quantity, monthly_rate, is_active) VALUES
 ('b5000000-0000-0000-0000-000000000003', :'chair', :'wc1', 'rental', 1, 125, true);
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT confirm_rental_request('b5000000-0000-0000-0000-000000000003', jsonb_build_array(:'wc1')) AS kept \gset
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert((:'kept'::jsonb->>'ok')::boolean
  AND (SELECT equipment_unit_id = :'wc1' FROM rental_line_items WHERE order_id = 'b5000000-0000-0000-0000-000000000003')
  AND (SELECT status = 'reserved' FROM equipment_units WHERE id = :'wc1'),
  'choosing the held unit keeps it on the order: ' || :'kept');

-- ── Allocate never picks a unit; the old picker is closed ─────────────────
INSERT INTO rental_orders (id, customer_id, location_id, status, source, order_type, fulfillment_method, payment_status, address_line1, address_city, address_state, address_zip)
VALUES ('b5000000-0000-0000-0000-000000000004', 'b4000000-0000-0000-0000-000000000001', :'loc', 'open', 'staff', 'rental', 'delivery', 'unpaid', '4 Elm St', 'Woodbury', 'NY', '11797');
INSERT INTO rental_line_items (id, order_id, equipment_item_id, line_type, quantity, monthly_rate, is_active) VALUES
 ('b6000000-0000-0000-0000-000000000004', 'b5000000-0000-0000-0000-000000000004', :'chair', 'rental', 1, 125, false);
SELECT test_as(:'staff'); SET ROLE authenticated;
SELECT allocate_line_item('b6000000-0000-0000-0000-000000000004') AS alloc \gset
DO $$ BEGIN
  PERFORM reserve_equipment_unit('b5000000-0000-0000-0000-000000000004', 'b7000000-0000-0000-0000-000000000001', 'rental');
  RAISE EXCEPTION 'FAILED: a login reached the oldest-unit picker';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE; SELECT test_as(NULL);
SELECT test_assert(:'alloc'::jsonb->>'reason' = 'choose_unit'
  AND (SELECT equipment_unit_id IS NULL FROM rental_line_items WHERE id = 'b6000000-0000-0000-0000-000000000004'),
  'Allocate on a unit-tracked line asks staff to choose the unit: ' || :'alloc');

SELECT test_as(''); SET ROLE anon;
DO $$ BEGIN
  PERFORM find_order_unit('b1000000-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000001', 'WC-1');
  RAISE EXCEPTION 'FAILED: the public key looked up a unit';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  PERFORM * FROM order_unit_choices('b1000000-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000001');
  RAISE EXCEPTION 'FAILED: the public key listed units';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  PERFORM confirm_rental_request('b5000000-0000-0000-0000-000000000004', '[]'::jsonb);
  RAISE EXCEPTION 'FAILED: the public key accepted a request';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;

SELECT 'PASS unit-set-by-hand' AS result;
