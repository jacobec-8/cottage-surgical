-- 166: staff set the unit on every order, by hand.
--
-- Jacob's rule (2026-12-15): on every order screen, a staff New Order or an
-- incoming request being accepted, each piece of a unit-tracked product needs
-- the unit going out, scanned or typed (asset tag or serial) or chosen from the
-- list of this pharmacy's free units. Saving refuses until every unit is set.
-- Nothing picks "the oldest" for staff any more:
--   * create_staff_order takes item.unit_ids, one per piece.
--   * confirm_rental_request(order, units) takes the units going out. A website
--     order holds units from checkout (088) so stock stays reserved; a held
--     unit may be chosen, and any held unit not chosen goes back.
--   * allocate_line_item refuses unit-tracked lines (choose_unit); staff use
--     set_line_unit, which already takes a scanned or typed unit.
--   * reserve_equipment_unit (oldest unit, unused by the app) is closed to logins.
-- New for the screens: order_unit_choices (the list) and find_order_unit (a
-- scanned or typed code). Bulk items are unchanged.

-- Why a chosen unit can't go on this order, or NULL when it can: it is at this
-- pharmacy, of one of the given products, and free (or already held for this
-- order). Locks the unit row; callers hold the item's reserve lock first.
CREATE OR REPLACE FUNCTION public._chosen_unit_refusal(p_unit uuid, p_items uuid[], p_location uuid, p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_item UUID; v_location UUID; v_status TEXT; v_label TEXT; v_product TEXT;
  v_other UUID; v_no BIGINT;
BEGIN
  SELECT u.item_id, u.location_id, u.status, COALESCE(u.asset_tag, u.serial_number, 'That unit')
    INTO v_item, v_location, v_status, v_label
    FROM public.equipment_units u WHERE u.id = p_unit
   FOR UPDATE;
  IF NOT FOUND OR v_location IS DISTINCT FROM p_location THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'unit_not_found', 'unit_id', p_unit);
  END IF;
  IF NOT (v_item = ANY(COALESCE(p_items, '{}'))) THEN
    SELECT name INTO v_product FROM public.equipment_items WHERE id = v_item;
    RETURN jsonb_build_object('ok', false, 'reason', 'wrong_product', 'product', v_product, 'unit_label', v_label, 'unit_id', p_unit);
  END IF;
  IF v_status = 'available' THEN RETURN NULL; END IF;
  SELECT o.id, o.order_no INTO v_other, v_no
    FROM public.rental_line_items li JOIN public.rental_orders o ON o.id = li.order_id
   WHERE li.equipment_unit_id = p_unit AND li.is_active
   LIMIT 1;
  IF p_order IS NOT NULL AND v_status = 'reserved' AND v_other = p_order THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('ok', false, 'reason', 'unit_unavailable', 'unit_label', v_label,
    'status', v_status, 'order_no', v_no, 'unit_id', p_unit);
END;
$function$;

REVOKE ALL ON FUNCTION public._chosen_unit_refusal(uuid, uuid[], uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._chosen_unit_refusal(uuid, uuid[], uuid, uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public._chosen_unit_refusal(uuid, uuid[], uuid, uuid) TO service_role;

-- create_staff_order: every unit-tracked piece arrives with the unit staff set.
CREATE OR REPLACE FUNCTION public.create_staff_order(p_customer_id uuid, p_order_type text, p_items jsonb, p_delivery jsonb, p_deposit numeric DEFAULT NULL::numeric, p_new_customer jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cust UUID; v_order UUID; v_no BIGINT; v_item JSONB; v_iid UUID; v_qty INTEGER; i INTEGER;
  v_rate NUMERIC := 0; v_item_rate NUMERIC; v_unit UUID; v_held BOOLEAN; v_serialized BOOLEAN;
  v_location UUID;
  v_addr JSONB; v_sched DATE; v_driver UUID; v_ws TIME; v_we TIME;
  v_status TEXT; v_deliv_status TEXT; v_customer_location UUID;
  v_validated JSONB := '[]'::jsonb; v_rec JSONB; v_unalloc INTEGER := 0;
  v_method TEXT := COALESCE(NULLIF(p_delivery->>'method', ''), 'delivery');
  v_store_addr JSONB;
  v_short JSONB;
  v_paid NUMERIC; v_pay JSONB;
  v_name TEXT; v_units JSONB; v_all_units UUID[] := '{}'; v_u UUID; v_refusal JSONB;
BEGIN
  PERFORM set_config('app.section', 'new_order', true);  -- the section this action belongs to (139)
  IF v_method NOT IN ('delivery', 'pickup') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_method');
  END IF;
  IF NOT (auth.uid() IS NULL OR public.is_staff_or_admin()) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'forbidden');
  END IF;
  BEGIN v_location := NULLIF(p_delivery->>'location_id', '')::uuid;
  EXCEPTION WHEN others THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_location'); END;
  v_location := COALESCE(v_location, public.current_location_id());
  IF v_location IS NULL AND auth.uid() IS NULL THEN
    SELECT id INTO v_location FROM public.pickup_locations
    WHERE is_active AND fulfillment_mode = 'pickup_and_delivery'
    ORDER BY created_at LIMIT 1;
  END IF;
  IF v_location IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.pickup_locations
    WHERE id = v_location AND is_active AND (v_method = 'pickup' OR fulfillment_mode = 'pickup_and_delivery')
  ) THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_location'); END IF;
  IF auth.uid() IS NOT NULL AND NOT public.can_access_location(v_location) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'forbidden');
  END IF;
  IF p_order_type NOT IN ('rental', 'purchase') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_order_type');
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_items');
  END IF;

  IF p_customer_id IS NULL THEN
    IF p_new_customer IS NULL OR COALESCE(p_new_customer->>'full_name', '') = '' THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'missing_customer');
    END IF;
  ELSE
    SELECT location_id INTO v_customer_location FROM public.customers WHERE id = p_customer_id;
    IF NOT FOUND OR v_customer_location IS DISTINCT FROM v_location THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_customer');
    END IF;
  END IF;
  IF p_deposit IS NOT NULL AND (p_deposit < 0 OR p_deposit > 100000) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_deposit');
  END IF;
  -- A delivery is paid before it is saved; a pickup pays at the counter (130).
  BEGIN v_paid := NULLIF(p_delivery->>'payment_amount', '')::numeric;
  EXCEPTION WHEN others THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_amount'); END;
  IF v_method = 'delivery' AND v_paid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'payment_required');
  END IF;
  IF v_paid IS NOT NULL AND (v_paid <= 0 OR v_paid > 100000) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_amount');
  END IF;
  IF v_paid IS NOT NULL AND auth.uid() IS NOT NULL AND NOT public.staff_may(v_location, 'billing') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'payment_forbidden');
  END IF;

  BEGIN v_sched := NULLIF(p_delivery->>'scheduled_date', '')::date;
  EXCEPTION WHEN others THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_date'); END;
  BEGIN
    v_ws := NULLIF(p_delivery->>'window_start', '')::time;
    v_we := NULLIF(p_delivery->>'window_end', '')::time;
  EXCEPTION WHEN others THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_time'); END;
  IF v_we IS NOT NULL AND (v_ws IS NULL OR v_we <= v_ws) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_time');
  END IF;
  BEGIN v_driver := CASE WHEN v_method = 'pickup' THEN NULL ELSE NULLIF(p_delivery->>'driver_id', '')::uuid END;
  EXCEPTION WHEN others THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_driver'); END;
  IF v_driver IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.drivers WHERE id = v_driver AND status = 'active'
  ) OR (v_driver IS NOT NULL AND NOT public.driver_serves_location(v_driver, v_location))
  THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_driver'); END IF;
  IF v_driver IS NOT NULL AND v_sched IS NOT NULL AND v_ws IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.deliveries x
     WHERE x.driver_id = v_driver AND x.status IN ('pending', 'scheduled', 'en_route')
       AND x.window_start IS NOT NULL
       AND public.delivery_slot(x.scheduled_date, x.window_start, x.window_end)
           && public.delivery_slot(v_sched, v_ws, v_we)
  ) THEN RETURN jsonb_build_object('ok', false, 'reason', 'driver_busy'); END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    BEGIN v_iid := (v_item->>'item_id')::uuid;
    EXCEPTION WHEN others THEN v_iid := NULL; END;
    IF v_iid IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_item'); END IF;
    BEGIN v_qty := GREATEST(LEAST(COALESCE(NULLIF(v_item->>'quantity', '')::integer, 1), 20), 1);
    EXCEPTION WHEN others THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_quantity'); END;
    SELECT CASE WHEN p_order_type <> 'rental' THEN li.sale_price
                WHEN v_method = 'pickup' THEN li.pickup_rental_price
                ELSE li.delivery_rental_price END, ei.is_serialized, ei.name
    INTO v_item_rate, v_serialized, v_name
    FROM public.equipment_items ei
    JOIN public.equipment_location_inventory li
      ON li.equipment_item_id = ei.id AND li.location_id = v_location
    WHERE ei.id = v_iid AND ei.is_active
      -- Counter pickup needs the store's pickup switch on (104); delivery needs the product to offer delivery.
      AND ((v_method = 'pickup' AND li.pickup_enabled) OR (v_method = 'delivery' AND ei.delivery_enabled))
      AND ((p_order_type = 'rental' AND ei.is_rentable
            AND (CASE WHEN v_method = 'pickup' THEN li.pickup_rental_price
                      ELSE li.delivery_rental_price END) IS NOT NULL)
        OR (p_order_type = 'purchase' AND ei.is_purchasable AND li.sale_price IS NOT NULL));
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_item'); END IF;
    -- 166: staff set every unit themselves (scan, type or choose from the list):
    -- one unit id per piece of a unit-tracked product. The oldest is never picked for them.
    v_units := '[]'::jsonb;
    IF v_serialized THEN
      v_units := CASE WHEN jsonb_typeof(v_item->'unit_ids') = 'array' THEN v_item->'unit_ids' ELSE '[]'::jsonb END;
      IF jsonb_array_length(v_units) <> v_qty THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'unit_needed', 'item_id', v_iid, 'name', v_name,
          'needed', v_qty, 'given', jsonb_array_length(v_units));
      END IF;
      BEGIN
        v_all_units := v_all_units || ARRAY(SELECT x::uuid FROM jsonb_array_elements_text(v_units) x);
      EXCEPTION WHEN others THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'unit_needed', 'item_id', v_iid, 'name', v_name,
          'needed', v_qty, 'given', 0);
      END;
    END IF;
    v_validated := v_validated || jsonb_build_array(
      jsonb_build_object('iid', v_iid, 'qty', v_qty, 'rate', v_item_rate, 'ser', v_serialized, 'units', v_units));
  END LOOP;

  -- Only what this pharmacy has can be ordered (116). Take the per-item stock
  -- lock for every item, unit-tracked or bulk, in item order: the same keys and
  -- order as the checkout hold and request approval (088), so none of them can
  -- deadlock with this. Then check: two staff can't both take the last unit,
  -- and nothing is written when the store is short.
  FOR v_iid IN SELECT DISTINCT (e->>'iid')::uuid FROM jsonb_array_elements(v_validated) e ORDER BY 1 LOOP
    PERFORM pg_advisory_xact_lock(hashtext('equip_reserve:' || v_location::text || ':' || v_iid::text));
  END LOOP;
  -- 166: each chosen unit once, at this pharmacy, of the product it was chosen for,
  -- and free. Checked under the item locks above, and each unit row stays locked.
  IF cardinality(v_all_units) <> (SELECT count(DISTINCT u) FROM unnest(v_all_units) u) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'unit_repeated');
  END IF;
  FOR v_rec IN SELECT * FROM jsonb_array_elements(v_validated) LOOP
    FOR v_u IN SELECT x::uuid FROM jsonb_array_elements_text(v_rec->'units') x LOOP
      v_refusal := public._chosen_unit_refusal(v_u, ARRAY[(v_rec->>'iid')::uuid], v_location, NULL);
      IF v_refusal IS NOT NULL THEN RETURN v_refusal; END IF;
    END LOOP;
  END LOOP;
  v_short := public._storefront_shortages(
    (SELECT jsonb_agg(jsonb_build_object('item_id', e->>'iid', 'quantity', e->>'qty')) FROM jsonb_array_elements(v_validated) e),
    v_location);
  IF jsonb_array_length(v_short) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'out_of_stock', 'shortages', v_short);
  END IF;

  IF p_customer_id IS NULL THEN
    v_cust := public.find_store_customer(v_location, p_new_customer->>'full_name',
      p_new_customer->>'email', p_new_customer->>'phone');  -- 112
  END IF;
  IF p_customer_id IS NULL AND v_cust IS NOT NULL THEN
    -- Staff typed this person again: keep one record and take what they typed.
    UPDATE public.customers SET
      phone = COALESCE(NULLIF(p_new_customer->>'phone', ''), phone),
      email = COALESCE(NULLIF(p_new_customer->>'email', ''), email),
      date_of_birth = COALESCE(CASE WHEN p_new_customer->>'dob' ~ '^\d{4}-\d{2}-\d{2}$' THEN (p_new_customer->>'dob')::date END, date_of_birth),
      address_line1 = CASE WHEN COALESCE(p_new_customer->>'line1', '') <> '' THEN p_new_customer->>'line1' ELSE address_line1 END,
      address_city = CASE WHEN COALESCE(p_new_customer->>'line1', '') <> '' THEN NULLIF(p_new_customer->>'city', '') ELSE address_city END,
      address_state = CASE WHEN COALESCE(p_new_customer->>'line1', '') <> '' THEN COALESCE(NULLIF(p_new_customer->>'state', ''), 'NY') ELSE address_state END,
      address_zip = CASE WHEN COALESCE(p_new_customer->>'line1', '') <> '' THEN NULLIF(p_new_customer->>'zip', '') ELSE address_zip END
    WHERE id = v_cust;
  ELSIF p_customer_id IS NULL THEN
    INSERT INTO public.customers (
      full_name, phone, email, date_of_birth,
      address_line1, address_city, address_state, address_zip, created_by, location_id
    ) VALUES (
      p_new_customer->>'full_name', NULLIF(p_new_customer->>'phone', ''),
      NULLIF(p_new_customer->>'email', ''),
      CASE WHEN p_new_customer->>'dob' ~ '^\d{4}-\d{2}-\d{2}$' THEN (p_new_customer->>'dob')::date END,
      NULLIF(p_new_customer->>'line1', ''), NULLIF(p_new_customer->>'city', ''),
      COALESCE(NULLIF(p_new_customer->>'state', ''), 'NY'), NULLIF(p_new_customer->>'zip', ''),
      auth.uid(), v_location
    ) RETURNING id INTO v_cust;
  ELSE
    v_cust := p_customer_id;
  END IF;

  v_addr := COALESCE(p_delivery->'address', '{}'::jsonb);
  IF COALESCE(v_addr->>'line1', '') = '' THEN
    SELECT jsonb_build_object('line1', address_line1, 'city', address_city,
      'state', address_state, 'zip', address_zip)
    INTO v_addr FROM public.customers WHERE id = v_cust;
  END IF;
  v_status := CASE WHEN v_sched IS NOT NULL THEN 'scheduled' ELSE 'open' END;
  v_deliv_status := CASE WHEN v_driver IS NOT NULL THEN 'scheduled' ELSE 'pending' END;

  INSERT INTO public.rental_orders (
    customer_id, order_type, status, source, fulfillment_method, pickup_location_id, location_id,
    address_line1, address_city, address_state, address_zip, deposit_amount, created_by
  ) VALUES (
    v_cust, p_order_type, v_status, 'staff', v_method, CASE WHEN v_method = 'pickup' THEN v_location END, v_location,
    v_addr->>'line1', v_addr->>'city', COALESCE(NULLIF(v_addr->>'state', ''), 'NY'),
    v_addr->>'zip', p_deposit, auth.uid()
  ) RETURNING id, order_no INTO v_order, v_no;

  FOR v_rec IN SELECT * FROM jsonb_array_elements(v_validated) LOOP
    v_iid := (v_rec->>'iid')::uuid;
    v_item_rate := (v_rec->>'rate')::numeric;
    FOR i IN 1..(v_rec->>'qty')::integer LOOP
      v_unit := NULL;
      v_held := FALSE;
      IF (v_rec->>'ser')::boolean THEN
        -- 166: the unit staff chose for this piece (checked and locked above).
        v_unit := (v_rec->'units'->>(i - 1))::uuid;
        UPDATE public.equipment_units SET status = 'reserved' WHERE id = v_unit AND status = 'available';
        IF NOT FOUND THEN v_unit := NULL; END IF;
      ELSE
        v_held := public.take_bulk_stock(v_location, v_iid, 1);
      END IF;
      INSERT INTO public.rental_line_items (
        order_id, equipment_item_id, equipment_unit_id, bulk_stock, line_type,
        quantity, monthly_rate, sale_price, is_active
      ) VALUES (
        v_order, v_iid, v_unit, CASE WHEN v_held THEN 'held' END, p_order_type, 1,
        CASE WHEN p_order_type = 'rental' THEN v_item_rate END,
        CASE WHEN p_order_type = 'purchase' THEN v_item_rate END,
        v_unit IS NOT NULL OR v_held
      );
      -- Checked above under the same locks; never leave a line with nothing behind it.
      IF v_unit IS NULL AND NOT v_held THEN RAISE EXCEPTION 'stock_changed' USING DETAIL = v_iid::text, HINT = 'Stock changed while the order was being saved. Try again.'; END IF;
      IF p_order_type = 'rental' THEN v_rate := v_rate + v_item_rate; END IF;
    END LOOP;
  END LOOP;

  IF p_order_type = 'rental' THEN
    UPDATE public.rental_orders SET monthly_rate = v_rate WHERE id = v_order;
    INSERT INTO public.recurring_charges(order_id, customer_id, amount, status)
    VALUES (v_order, v_cust, v_rate, 'paused');
  END IF;
  IF p_deposit IS NOT NULL AND p_deposit > 0 THEN
    INSERT INTO public.deposits(order_id, customer_id, amount, status)
    VALUES (v_order, v_cust, p_deposit, 'held');
  END IF;
  IF v_method = 'pickup' THEN
    -- The customer collects at the counter: a store-collection leg (063), no driver.
    SELECT jsonb_build_object('line1', address_line1, 'city', address_city, 'state', address_state, 'zip', address_zip)
      INTO v_store_addr FROM public.pickup_locations WHERE id = v_location;
    INSERT INTO public.deliveries (
      order_id, leg_type, requires_driver, driver_id, status, scheduled_date, window_start, window_end,
      address_line1, address_city, address_state, address_zip, notes, created_by, location_id
    ) VALUES (
      v_order, 'pickup', FALSE, NULL, CASE WHEN v_sched IS NOT NULL THEN 'scheduled' ELSE 'pending' END, v_sched, v_ws, v_we,
      v_store_addr->>'line1', v_store_addr->>'city', COALESCE(NULLIF(v_store_addr->>'state', ''), 'NY'),
      v_store_addr->>'zip', NULLIF(p_delivery->>'notes', ''), auth.uid(), v_location
    );
  ELSE
    INSERT INTO public.deliveries (
      order_id, leg_type, driver_id, status, scheduled_date, window_start, window_end,
      address_line1, address_city, address_state, address_zip, notes, created_by, location_id
    ) VALUES (
      v_order, 'delivery', v_driver, v_deliv_status, v_sched, v_ws, v_we,
      v_addr->>'line1', v_addr->>'city', COALESCE(NULLIF(v_addr->>'state', ''), 'NY'),
      v_addr->>'zip', NULLIF(p_delivery->>'notes', ''), auth.uid(), v_location
    );
  END IF;
  -- The payment staff took is recorded with the order, the same way as "Paid in store"
  -- on the order (money record, deposit taken); if it can't be, nothing is saved.
  IF v_paid IS NOT NULL THEN
    v_pay := public.set_order_payment_state(v_order, 'paid_in_store', v_paid, NULLIF(p_deposit, 0));
    IF NOT COALESCE((v_pay->>'ok')::boolean, false) THEN
      RAISE EXCEPTION 'staff_order_payment_failed: %', v_pay->>'reason';
    END IF;
  END IF;
  RETURN jsonb_build_object('ok', true, 'order_id', v_order, 'order_no', v_no,
    'customer_id', v_cust, 'unallocated', v_unalloc, 'location_id', v_location, 'method', v_method,
    'paid', v_paid);
END;
$function$;


-- confirm_rental_request: the units going out come with the acceptance.
DROP FUNCTION IF EXISTS public.confirm_rental_request(uuid);

CREATE OR REPLACE FUNCTION public.confirm_rental_request(p_order_id uuid, p_units jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_status TEXT; v_otype TEXT; v_cust UUID; v_monthly NUMERIC; v_location UUID;
  v_lines JSONB; v_rec JSONB; v_iid UUID; v_qty INTEGER; i INTEGER;
  v_unit UUID; v_held BOOLEAN; v_unalloc INTEGER := 0; v_short JSONB := '[]'::jsonb;
  v_need RECORD; v_avail INTEGER; v_prepaid_hold BOOLEAN;
  v_chosen UUID[]; v_order_items UUID[]; v_u UUID; v_refusal JSONB; v_given INTEGER; v_line RECORD;
BEGIN
  PERFORM set_config('app.section', 'requests', true);  -- the section this action belongs to (139)
  IF NOT (auth.uid() IS NULL OR public.is_staff_or_admin()) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'forbidden'); END IF;
  SELECT status, order_type, customer_id, monthly_rate, location_id
  INTO v_status, v_otype, v_cust, v_monthly, v_location
  FROM public.rental_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF auth.uid() IS NOT NULL AND NOT public.can_access_location(v_location) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'forbidden'); END IF;
  IF v_status <> 'requested' THEN RETURN jsonb_build_object('ok', false, 'reason', 'bad_state'); END IF;

  -- An online checkout already holds every unit and bulk count (088): keep it.
  v_prepaid_hold := EXISTS (SELECT 1 FROM public.rental_line_items WHERE order_id = p_order_id)
    AND NOT EXISTS (SELECT 1 FROM public.rental_line_items WHERE order_id = p_order_id
      AND NOT (is_active AND (equipment_unit_id IS NOT NULL OR bulk_stock = 'held')));

  -- 166: staff set every unit going out (scan, type or choose from the list) before the
  -- request is accepted: one unit per piece of each unit-tracked product. A website
  -- order's held unit may be chosen; anything held and not chosen goes back.
  BEGIN
    SELECT COALESCE(array_agg(x::uuid ORDER BY n), '{}') INTO v_chosen
      FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p_units) = 'array' THEN p_units ELSE '[]'::jsonb END)
      WITH ORDINALITY AS t(x, n);
  EXCEPTION WHEN others THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'unit_not_found');
  END;
  IF cardinality(v_chosen) <> (SELECT count(DISTINCT u) FROM unnest(v_chosen) u) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'unit_repeated');
  END IF;
  -- The same per-item lock keys as checkout, New Order and the units' own edits (088), in item order.
  FOR v_iid IN SELECT DISTINCT equipment_item_id FROM public.rental_line_items WHERE order_id = p_order_id ORDER BY 1 LOOP
    PERFORM pg_advisory_xact_lock(hashtext('equip_reserve:' || v_location::text || ':' || v_iid::text));
  END LOOP;
  SELECT COALESCE(array_agg(DISTINCT li.equipment_item_id), '{}') INTO v_order_items
    FROM public.rental_line_items li JOIN public.equipment_items ei ON ei.id = li.equipment_item_id
   WHERE li.order_id = p_order_id AND ei.is_serialized;
  FOREACH v_u IN ARRAY v_chosen LOOP
    v_refusal := public._chosen_unit_refusal(v_u, v_order_items, v_location, p_order_id);
    IF v_refusal IS NOT NULL THEN RETURN v_refusal; END IF;
  END LOOP;
  FOR v_need IN
    SELECT li.equipment_item_id AS item_id, ei.name,
      sum(GREATEST(COALESCE(li.quantity, 1), 1))::integer AS requested
    FROM public.rental_line_items li
    JOIN public.equipment_items ei ON ei.id = li.equipment_item_id
    WHERE li.order_id = p_order_id AND ei.is_serialized
    GROUP BY li.equipment_item_id, ei.name
    ORDER BY ei.name
  LOOP
    SELECT count(*)::integer INTO v_given FROM public.equipment_units
     WHERE id = ANY(v_chosen) AND item_id = v_need.item_id;
    IF v_given <> v_need.requested THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'unit_needed', 'item_id', v_need.item_id,
        'name', v_need.name, 'needed', v_need.requested, 'given', v_given);
    END IF;
  END LOOP;
  IF NOT v_prepaid_hold THEN
  FOR v_need IN
    SELECT li.equipment_item_id AS item_id, ei.name, ei.is_serialized,
      sum(GREATEST(COALESCE(li.quantity, 1), 1))::integer AS requested
    FROM public.rental_line_items li
    JOIN public.equipment_items ei ON ei.id = li.equipment_item_id
    WHERE li.order_id = p_order_id
    GROUP BY li.equipment_item_id, ei.name, ei.is_serialized
    ORDER BY ei.name
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext('equip_reserve:' || v_location::text || ':' || v_need.item_id::text));
    IF v_need.is_serialized THEN
      -- 166: a unit this order already holds counts too; it may be one of the chosen.
      SELECT count(*)::integer INTO v_avail FROM public.equipment_units u
      WHERE u.item_id = v_need.item_id AND u.location_id = v_location
        AND (u.status = 'available' OR (u.status = 'reserved' AND EXISTS (
          SELECT 1 FROM public.rental_line_items x WHERE x.order_id = p_order_id AND x.equipment_unit_id = u.id)));
    ELSE
      SELECT COALESCE(max(quantity_on_hand), 0)::integer INTO v_avail
        FROM public.equipment_location_inventory
       WHERE equipment_item_id = v_need.item_id AND location_id = v_location;
    END IF;
    IF v_avail < v_need.requested THEN
      v_short := v_short || jsonb_build_object(
        'item_id', v_need.item_id, 'name', v_need.name,
        'requested', v_need.requested, 'available', v_avail);
    END IF;
  END LOOP;
  IF jsonb_array_length(v_short) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'out_of_stock', 'shortages', v_short); END IF;

  SELECT jsonb_agg(jsonb_build_object(
    'iid', li.equipment_item_id, 'lt', li.line_type, 'mr', li.monthly_rate,
    'sp', li.sale_price, 'qty', li.quantity, 'ser', ei.is_serialized))
  INTO v_lines
  FROM public.rental_line_items li
  JOIN public.equipment_items ei ON ei.id = li.equipment_item_id
  WHERE li.order_id = p_order_id;
  -- 166: a unit a line already held goes back before the lines are rebuilt; it
  -- can still be one of the chosen units.
  UPDATE public.equipment_units u SET status = 'available'
    FROM public.rental_line_items li
   WHERE li.order_id = p_order_id AND li.equipment_unit_id = u.id AND u.status = 'reserved';
  DELETE FROM public.rental_line_items WHERE order_id = p_order_id;

  FOR v_rec IN SELECT * FROM jsonb_array_elements(COALESCE(v_lines, '[]'::jsonb)) LOOP
    v_iid := (v_rec->>'iid')::uuid;
    v_qty := GREATEST(COALESCE((v_rec->>'qty')::integer, 1), 1);
    FOR i IN 1..v_qty LOOP
      v_unit := NULL;
      v_held := FALSE;
      IF (v_rec->>'ser')::boolean THEN
        -- 166: the next unit staff chose for this product (checked and locked above).
        SELECT id INTO v_unit FROM public.equipment_units
         WHERE id = ANY(v_chosen) AND item_id = v_iid AND status = 'available'
         ORDER BY array_position(v_chosen, id) LIMIT 1;
        IF v_unit IS NULL THEN
          RAISE EXCEPTION 'stock_changed' USING DETAIL = v_iid::text, HINT = 'Stock changed while the request was being accepted. Try again.';
        END IF;
        UPDATE public.equipment_units SET status = 'reserved' WHERE id = v_unit;
      ELSE
        v_held := public.take_bulk_stock(v_location, v_iid, 1);
      END IF;
      INSERT INTO public.rental_line_items(
        order_id, equipment_item_id, equipment_unit_id, bulk_stock, line_type,
        quantity, monthly_rate, sale_price, is_active
      ) VALUES (
        p_order_id, v_iid, v_unit, CASE WHEN v_held THEN 'held' END, v_rec->>'lt', 1,
        NULLIF(v_rec->>'mr', '')::numeric, NULLIF(v_rec->>'sp', '')::numeric,
        v_unit IS NOT NULL OR v_held
      );
      IF v_unit IS NULL AND NOT v_held THEN v_unalloc := v_unalloc + 1; END IF;
    END LOOP;
  END LOOP;

  ELSE
    -- 166: a website order holds units from checkout. Each line whose held unit wasn't
    -- chosen gives it back and takes a chosen unit no line has yet.
    FOR v_line IN
      SELECT li.id, li.equipment_item_id, li.equipment_unit_id
        FROM public.rental_line_items li
        JOIN public.equipment_items ei ON ei.id = li.equipment_item_id
       WHERE li.order_id = p_order_id AND ei.is_serialized
         AND NOT (li.equipment_unit_id = ANY(v_chosen))
       ORDER BY li.id
       FOR UPDATE OF li
    LOOP
      UPDATE public.equipment_units SET status = 'available'
       WHERE id = v_line.equipment_unit_id AND status = 'reserved';
      SELECT u.id INTO v_u FROM public.equipment_units u
       WHERE u.id = ANY(v_chosen) AND u.item_id = v_line.equipment_item_id AND u.status = 'available'
         AND NOT EXISTS (SELECT 1 FROM public.rental_line_items x
                          WHERE x.order_id = p_order_id AND x.equipment_unit_id = u.id)
       ORDER BY array_position(v_chosen, u.id) LIMIT 1;
      IF v_u IS NULL THEN
        RAISE EXCEPTION 'stock_changed' USING DETAIL = v_line.equipment_item_id::text, HINT = 'Stock changed while the request was being accepted. Try again.';
      END IF;
      UPDATE public.equipment_units SET status = 'reserved' WHERE id = v_u;
      UPDATE public.rental_line_items SET equipment_unit_id = v_u WHERE id = v_line.id;
    END LOOP;
  END IF;

  INSERT INTO public.deliveries(
    order_id, leg_type, status, address_line1, address_city,
    address_state, address_zip, created_by, location_id
  ) SELECT p_order_id, 'delivery', 'pending', address_line1, address_city,
    address_state, address_zip, auth.uid(), v_location
  FROM public.rental_orders WHERE id = p_order_id;
  IF v_otype = 'rental' THEN
    INSERT INTO public.recurring_charges(order_id, customer_id, amount, status)
    SELECT p_order_id, v_cust, COALESCE(v_monthly, 0), 'paused'
    WHERE NOT EXISTS (SELECT 1 FROM public.recurring_charges WHERE order_id = p_order_id);
  END IF;
  UPDATE public.rental_orders SET status = 'open' WHERE id = p_order_id;
  RETURN jsonb_build_object('ok', true, 'unallocated', v_unalloc);
END;
$function$;


-- allocate_line_item: bulk lines only; unit-tracked lines go through set_line_unit.
CREATE OR REPLACE FUNCTION public.allocate_line_item(p_line_item_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order UUID; v_item UUID; v_location UUID; v_status TEXT; v_unit UUID;
  v_serialized BOOLEAN; v_current_unit UUID; v_bulk TEXT; v_qty INTEGER;
BEGIN
  PERFORM set_config('app.section', 'orders', true);  -- the section this action belongs to (139)
  IF NOT (auth.uid() IS NULL OR public.is_staff_or_admin()) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'forbidden');
  END IF;

  SELECT li.order_id, li.equipment_item_id, li.equipment_unit_id, li.bulk_stock,
         GREATEST(COALESCE(li.quantity, 1), 1), o.location_id, o.status, ei.is_serialized
    INTO v_order, v_item, v_current_unit, v_bulk, v_qty, v_location, v_status, v_serialized
    FROM public.rental_line_items li
    JOIN public.rental_orders o ON o.id = li.order_id
    JOIN public.equipment_items ei ON ei.id = li.equipment_item_id
   WHERE li.id = p_line_item_id
   FOR UPDATE OF li;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF auth.uid() IS NOT NULL AND NOT public.can_access_location(v_location) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'forbidden');
  END IF;
  IF v_current_unit IS NOT NULL OR v_bulk IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_allocated');
  END IF;
  IF v_status IN ('requested', 'cancelled', 'closed') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'bad_state');
  END IF;

  IF NOT v_serialized THEN
    IF NOT public.take_bulk_stock(v_location, v_item, v_qty) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'no_units_available');
    END IF;
    UPDATE public.rental_line_items SET bulk_stock = 'held', is_active = TRUE
     WHERE id = p_line_item_id;
    RETURN jsonb_build_object('ok', true, 'unit_id', NULL,
      'unallocated', public.order_unallocated_count(v_order));
  END IF;

  -- 166: a unit-tracked line takes the unit staff scan, type or choose (set_line_unit);
  -- nothing picks one for them.
  RETURN jsonb_build_object('ok', false, 'reason', 'choose_unit');
END;
$function$;


REVOKE ALL ON FUNCTION public.confirm_rental_request(uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirm_rental_request(uuid, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.confirm_rental_request(uuid, jsonb) TO authenticated, service_role;

-- The list under "Choose from list": this product's units at this pharmacy that
-- are free, plus (when accepting a request) the ones already held for it,
-- listed first, then oldest first.
CREATE OR REPLACE FUNCTION public.order_unit_choices(p_location uuid, p_item uuid, p_order uuid DEFAULT NULL::uuid)
 RETURNS TABLE(unit_id uuid, asset_tag text, serial_number text, unit_label text, in_since date, condition_notes text, held_here boolean)
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT u.id, u.asset_tag, u.serial_number,
         COALESCE(u.asset_tag, u.serial_number, 'Unit without a tag'),
         COALESCE(u.acquired_on, u.created_at::date), u.condition_notes,
         u.status = 'reserved'
    FROM public.equipment_units u
   WHERE u.item_id = p_item AND u.location_id = p_location
     AND (auth.uid() IS NULL OR (public.is_staff_or_admin() AND public.can_access_location(p_location)))
     AND (u.status = 'available'
          OR (p_order IS NOT NULL AND u.status = 'reserved' AND EXISTS (
                SELECT 1 FROM public.rental_line_items li
                 WHERE li.equipment_unit_id = u.id AND li.order_id = p_order AND li.is_active)))
   ORDER BY u.status = 'reserved' DESC, u.created_at, u.id;
$function$;

REVOKE ALL ON FUNCTION public.order_unit_choices(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.order_unit_choices(uuid, uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.order_unit_choices(uuid, uuid, uuid) TO authenticated, service_role;

-- A scanned or typed code for one product at one pharmacy, before the order is
-- saved: the unit it names, or why it can't go on the order. Matches the way
-- set_line_unit reads codes: a tag beats a serial; a product code is refused.
CREATE OR REPLACE FUNCTION public.find_order_unit(p_location uuid, p_item uuid, p_code text, p_order uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_code TEXT := lower(btrim(COALESCE(p_code, '')));
  v_unit UUID; v_status TEXT; v_tag TEXT; v_serial TEXT; v_label TEXT;
  v_held BOOLEAN; v_product TEXT; v_no BIGINT; v_other UUID;
BEGIN
  IF NOT (auth.uid() IS NULL OR (public.is_staff_or_admin() AND public.can_access_location(p_location))) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'forbidden');
  END IF;
  IF v_code = '' THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_code'); END IF;

  SELECT u.id, u.status, u.asset_tag, u.serial_number, COALESCE(u.asset_tag, u.serial_number)
    INTO v_unit, v_status, v_tag, v_serial, v_label
    FROM public.equipment_units u
   WHERE u.item_id = p_item AND u.location_id = p_location
     AND (lower(u.asset_tag) = v_code OR lower(btrim(u.serial_number)) = v_code)
   ORDER BY lower(u.asset_tag) = v_code DESC NULLS LAST, u.status = 'available' DESC, u.created_at
   LIMIT 1;

  IF v_unit IS NULL THEN
    SELECT ei.name INTO v_product
      FROM public.equipment_units u JOIN public.equipment_items ei ON ei.id = u.item_id
     WHERE u.location_id = p_location
       AND (lower(u.asset_tag) = v_code OR lower(btrim(u.serial_number)) = v_code)
     LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'wrong_product', 'product', v_product);
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.equipment_items ei
        LEFT JOIN public.equipment_location_inventory eli
          ON eli.equipment_item_id = ei.id AND eli.location_id = p_location
       WHERE ei.id = p_item AND (lower(ei.sku) = v_code OR lower(eli.scan_code) = v_code)
    ) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'product_code');
    END IF;
    RETURN jsonb_build_object('ok', false, 'reason', 'unit_not_found');
  END IF;

  SELECT o.id, o.order_no INTO v_other, v_no
    FROM public.rental_line_items li JOIN public.rental_orders o ON o.id = li.order_id
   WHERE li.equipment_unit_id = v_unit AND li.is_active
   LIMIT 1;
  v_held := p_order IS NOT NULL AND v_status = 'reserved' AND v_other = p_order;
  IF v_status <> 'available' AND NOT v_held THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'unit_unavailable', 'unit_label', v_label,
      'status', v_status, 'order_no', v_no);
  END IF;
  RETURN jsonb_build_object('ok', true, 'unit_id', v_unit, 'unit_label', v_label,
    'asset_tag', v_tag, 'serial_number', v_serial, 'held_here', v_held);
END;
$function$;

REVOKE ALL ON FUNCTION public.find_order_unit(uuid, uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.find_order_unit(uuid, uuid, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.find_order_unit(uuid, uuid, text, uuid) TO authenticated, service_role;

-- The oldest-unit picker nothing in the app calls: closed to logins.
REVOKE ALL ON FUNCTION public.reserve_equipment_unit(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reserve_equipment_unit(uuid, uuid, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_equipment_unit(uuid, uuid, text) TO service_role;
