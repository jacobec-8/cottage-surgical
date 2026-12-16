-- 170: a cart whose items go different ways (cart per item board, 2026-12-15).
--
-- Each cart line keeps its own way: delivered, or picked up at one pharmacy.
-- A cart whose lines all go one way still uses today's checkout calls,
-- unchanged. A mixed cart sends its groups together:
--
--   create_stripe_groups_checkout_once: every group's orders (a rental order
--     and/or a purchase order per group, each at the pharmacy that fills it)
--     and their stock holds are made in one transaction, then ONE Stripe
--     payment covers them all. Paying, settling and cancelling already work
--     by Stripe session (128), so they cover every order of the payment.
--   submit_rental_request_groups_once: pay by phone. Each group becomes its
--     own rental request through today's request function; if any group is
--     refused, none is kept.
--
-- p_groups: [{ "method": "delivery"|"pickup", "pickup_location_id": uuid|null,
--              "rentals": [{item_id, quantity}], "purchases": [{item_id, quantity}] }]
-- p_extras: the visitor fields the website sends with every checkout (168).
--
-- Safe to re-run.

CREATE OR REPLACE FUNCTION public.create_stripe_groups_checkout(
  p_groups jsonb, p_customer jsonb, p_address jsonb, p_notes text, p_redirect_base text, p_extras jsonb
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_group JSONB; v_n INT := 0; v_rentals JSONB; v_purchases JSONB; v_f JSONB; v_addr JSONB;
  v_check JSONB; v_method TEXT; v_location UUID;
  v_plan JSONB := '[]'::jsonb; v_p JSONB;
  v_item JSONB; v_iid UUID; v_qty INT; v_price NUMERIC; v_name TEXT; v_rate NUMERIC; v_total NUMERIC := 0;
  v_rental_lines JSONB; v_purchase_lines JSONB; v_rec JSONB;
  v_lines TEXT := ''; v_i INT := 0; v_count INT := 0;
  v_cust UUID; v_order UUID; v_no BIGINT; v_ids UUID[] := ARRAY[]::uuid[]; v_nos BIGINT[] := ARRAY[]::bigint[];
  v_email TEXT := NULLIF(btrim(p_customer->>'email'), '');
  v_phone TEXT := NULLIF(btrim(p_customer->>'phone'), '');
  v_notes TEXT := NULLIF(btrim(p_notes), '');
  v_base TEXT := rtrim(trim(COALESCE(p_redirect_base, '')), '/');
  v_hold JSONB; v_detail TEXT; v_key RECORD; v_body TEXT; v_resp JSONB; v_url TEXT; v_sid TEXT; v_has_rent BOOLEAN := false; v_has_buy BOOLEAN := false;
BEGIN
  IF jsonb_typeof(p_groups) IS DISTINCT FROM 'array' OR jsonb_array_length(p_groups) NOT BETWEEN 1 AND 6 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_items'); END IF;
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'stripe_secret_key') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_configured'); END IF;
  IF NOT public.is_allowed_checkout_redirect(v_base) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_redirect'); END IF;
  IF COALESCE(btrim(p_customer->>'full_name'), '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'missing_name'); END IF;
  IF v_email IS NULL OR v_email !~* '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'missing_email'); END IF;

  -- 1. Each group: pick its pharmacy and price its lines, as today's cart checkout does (136).
  FOR v_group IN SELECT * FROM jsonb_array_elements(p_groups) LOOP
    v_n := v_n + 1;
    v_rentals := COALESCE(v_group->'rentals', '[]'::jsonb);
    v_purchases := COALESCE(v_group->'purchases', '[]'::jsonb);
    IF jsonb_typeof(v_rentals) IS DISTINCT FROM 'array' OR jsonb_typeof(v_purchases) IS DISTINCT FROM 'array'
       OR jsonb_array_length(v_rentals) + jsonb_array_length(v_purchases) = 0
       OR COALESCE(v_group->>'method', '') NOT IN ('delivery', 'pickup') THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_item', 'group', v_n); END IF;
    v_count := v_count + jsonb_array_length(v_rentals) + jsonb_array_length(v_purchases);
    IF v_count > 50 THEN RETURN jsonb_build_object('ok', false, 'reason', 'too_many_items'); END IF;
    v_addr := CASE WHEN v_group->>'method' = 'delivery' THEN COALESCE(p_address, '{}'::jsonb)
                   ELSE jsonb_build_object('line1', '', 'city', '', 'state', 'NY', 'zip', '') END;
    v_f := COALESCE(p_extras, '{}'::jsonb) || jsonb_build_object('method', v_group->>'method',
             'pickup_location_id', CASE WHEN v_group->>'method' = 'pickup' THEN v_group->>'pickup_location_id' END);
    v_check := public.validate_storefront_fulfillment(
      (SELECT COALESCE(jsonb_agg(e.item || '{"line": "rental"}'::jsonb), '[]'::jsonb) FROM jsonb_array_elements(v_rentals) AS e(item))
      || (SELECT COALESCE(jsonb_agg(e.item || '{"line": "purchase"}'::jsonb), '[]'::jsonb) FROM jsonb_array_elements(v_purchases) AS e(item)),
      CASE WHEN jsonb_array_length(v_purchases) > 0
        THEN jsonb_set(public.with_delivery_zip(v_f, v_addr), '{order_type}', '"purchase"')
        ELSE public.with_delivery_zip(v_f, v_addr) END);
    IF NOT COALESCE((v_check->>'ok')::boolean, false) THEN RETURN v_check || jsonb_build_object('group', v_n); END IF;
    v_method := v_check->>'method';
    v_location := NULLIF(v_check->>'pickup_location_id', '')::uuid;
    IF jsonb_array_length(v_purchases) > 0 AND NOT public.online_retail_enabled(v_location) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'purchases_disabled', 'group', v_n); END IF;

    v_rate := 0; v_rental_lines := '[]'::jsonb; v_purchase_lines := '[]'::jsonb;
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_rentals) LOOP
      BEGIN
        v_iid := (v_item->>'item_id')::uuid;
        v_qty := COALESCE(NULLIF(v_item->>'quantity', '')::int, 1);
      EXCEPTION WHEN others THEN v_iid := NULL; v_qty := NULL; END;
      IF v_iid IS NULL OR v_qty IS NULL OR v_qty < 1 OR v_qty > 20 THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'invalid_item', 'group', v_n); END IF;
      SELECT i.name, CASE WHEN v_method = 'pickup' THEN stock.pickup_rental_price ELSE stock.delivery_rental_price END
        INTO v_name, v_price
        FROM public.equipment_items i
        JOIN public.equipment_location_inventory stock ON stock.equipment_item_id = i.id AND stock.location_id = v_location
       WHERE i.id = v_iid AND i.is_active AND i.is_rentable
         AND ((v_method = 'pickup' AND stock.pickup_enabled) OR (v_method = 'delivery' AND i.delivery_enabled));
      IF NOT FOUND OR v_price IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'invalid_item', 'group', v_n); END IF;
      v_rental_lines := v_rental_lines || jsonb_build_array(jsonb_build_object('iid', v_iid, 'qty', v_qty, 'price', v_price));
      v_rate := v_rate + v_price * v_qty;
      v_lines := v_lines
        || '&line_items[' || v_i || '][price_data][currency]=usd'
        || '&line_items[' || v_i || '][price_data][product_data][name]=' || public.urlencode('First month rental - ' || v_name)
        || '&line_items[' || v_i || '][price_data][unit_amount]=' || round(v_price * 100)::int
        || '&line_items[' || v_i || '][quantity]=' || v_qty;
      v_i := v_i + 1;
    END LOOP;
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_purchases) LOOP
      BEGIN
        v_iid := (v_item->>'item_id')::uuid;
        v_qty := COALESCE(NULLIF(v_item->>'quantity', '')::int, 1);
      EXCEPTION WHEN others THEN v_iid := NULL; v_qty := NULL; END;
      IF v_iid IS NULL OR v_qty IS NULL OR v_qty < 1 OR v_qty > 20 THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'invalid_item', 'group', v_n); END IF;
      SELECT name, public.store_sale_price(id, v_location) INTO v_name, v_price
        FROM public.equipment_items
       WHERE id = v_iid AND is_active AND is_purchasable AND COALESCE(public.store_sale_price(id, v_location), 0) > 0;
      IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_item', 'group', v_n); END IF;
      v_purchase_lines := v_purchase_lines || jsonb_build_array(jsonb_build_object('iid', v_iid, 'qty', v_qty, 'price', v_price));
      v_total := v_total + v_price * v_qty;
      v_lines := v_lines
        || '&line_items[' || v_i || '][price_data][currency]=usd'
        || '&line_items[' || v_i || '][price_data][product_data][name]=' || public.urlencode(v_name)
        || '&line_items[' || v_i || '][price_data][unit_amount]=' || round(v_price * 100)::int
        || '&line_items[' || v_i || '][quantity]=' || v_qty;
      v_i := v_i + 1;
    END LOOP;
    v_total := v_total + v_rate;
    v_has_rent := v_has_rent OR jsonb_array_length(v_rental_lines) > 0;
    v_has_buy := v_has_buy OR jsonb_array_length(v_purchase_lines) > 0;
    v_plan := v_plan || jsonb_build_array(jsonb_build_object('n', v_n, 'method', v_method, 'location', v_location, 'address', v_addr,
      'rate', v_rate, 'rentals', v_rental_lines, 'purchases', v_purchase_lines,
      'items', (SELECT COALESCE(jsonb_agg(DISTINCT e->>'item_id'), '[]'::jsonb) FROM jsonb_array_elements(v_rentals || v_purchases) e)));
  END LOOP;
  IF v_total < 0.50 THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_amount'); END IF;

  -- 2. Every group's rows and stock holds commit together, or none do.
  BEGIN
    -- Same lock keys as _hold_checkout_stock, taken in one sorted order across all groups.
    FOR v_key IN SELECT DISTINCT (p->>'location') AS loc, (i.v)::uuid AS item_id
                   FROM jsonb_array_elements(v_plan) p, jsonb_array_elements_text(p->'items') AS i(v) ORDER BY 1, 2 LOOP
      PERFORM pg_advisory_xact_lock(hashtext('equip_reserve:' || v_key.loc || ':' || v_key.item_id::text));
    END LOOP;

    FOR v_p IN SELECT * FROM jsonb_array_elements(v_plan) LOOP
      v_location := (v_p->>'location')::uuid; v_method := v_p->>'method'; v_addr := v_p->'address';
      -- Same pharmacy, same name, same email or phone (112): each pharmacy keeps its own customer.
      v_cust := public.find_store_customer(v_location, p_customer->>'full_name', v_email, v_phone);
      IF v_cust IS NULL THEN
        INSERT INTO public.customers (full_name, phone, email, address_line1, address_city, address_state, address_zip, notes, location_id)
        VALUES (btrim(p_customer->>'full_name'), v_phone, v_email,
          NULLIF(btrim(v_addr->>'line1'), ''), NULLIF(btrim(v_addr->>'city'), ''),
          COALESCE(NULLIF(btrim(v_addr->>'state'), ''), 'NY'), NULLIF(btrim(v_addr->>'zip'), ''),
          'Storefront order - awaiting online payment', v_location)
        RETURNING id INTO v_cust;
      END IF;

      IF jsonb_array_length(v_p->'rentals') > 0 THEN
        INSERT INTO public.rental_orders (customer_id, order_type, status, source, payment_status, payment_preference,
            fulfillment_method, pickup_location_id, location_id, address_line1, address_city, address_state, address_zip,
            special_notes, monthly_rate)
        VALUES (v_cust, 'rental', 'pending_payment', 'storefront', 'unpaid', 'online',
            v_method, CASE WHEN v_method = 'pickup' THEN v_location END, v_location,
            NULLIF(btrim(v_addr->>'line1'), ''), NULLIF(btrim(v_addr->>'city'), ''),
            COALESCE(NULLIF(btrim(v_addr->>'state'), ''), 'NY'), NULLIF(btrim(v_addr->>'zip'), ''),
            v_notes, (v_p->>'rate')::numeric)
        RETURNING id, order_no INTO v_order, v_no;
        FOR v_rec IN SELECT * FROM jsonb_array_elements(v_p->'rentals') LOOP
          INSERT INTO public.rental_line_items (order_id, equipment_item_id, line_type, quantity, monthly_rate, sale_price, is_active)
          VALUES (v_order, (v_rec->>'iid')::uuid, 'rental', (v_rec->>'qty')::int, (v_rec->>'price')::numeric, NULL, FALSE);
        END LOOP;
        v_hold := public._hold_checkout_stock(v_order);
        IF NOT COALESCE((v_hold->>'ok')::boolean, false) THEN
          RAISE EXCEPTION 'checkout_out_of_stock' USING DETAIL = (v_hold || jsonb_build_object('group', (v_p->>'n')::int))::text;
        END IF;
        v_ids := v_ids || v_order; v_nos := v_nos || v_no;
      END IF;

      IF jsonb_array_length(v_p->'purchases') > 0 THEN
        INSERT INTO public.rental_orders (customer_id, order_type, status, source, payment_status, payment_preference,
            fulfillment_method, pickup_location_id, location_id, address_line1, address_city, address_state, address_zip,
            special_notes)
        VALUES (v_cust, 'purchase', 'pending_payment', 'storefront', 'unpaid', 'online',
            v_method, CASE WHEN v_method = 'pickup' THEN v_location END, v_location,
            NULLIF(btrim(v_addr->>'line1'), ''), NULLIF(btrim(v_addr->>'city'), ''),
            COALESCE(NULLIF(btrim(v_addr->>'state'), ''), 'NY'), NULLIF(btrim(v_addr->>'zip'), ''),
            v_notes)
        RETURNING id, order_no INTO v_order, v_no;
        FOR v_rec IN SELECT * FROM jsonb_array_elements(v_p->'purchases') LOOP
          INSERT INTO public.rental_line_items (order_id, equipment_item_id, line_type, quantity, sale_price, is_active)
          VALUES (v_order, (v_rec->>'iid')::uuid, 'purchase', (v_rec->>'qty')::int, (v_rec->>'price')::numeric, FALSE);
        END LOOP;
        v_hold := public._hold_checkout_stock(v_order);
        IF NOT COALESCE((v_hold->>'ok')::boolean, false) THEN
          RAISE EXCEPTION 'checkout_out_of_stock' USING DETAIL = (v_hold || jsonb_build_object('group', (v_p->>'n')::int))::text;
        END IF;
        v_ids := v_ids || v_order; v_nos := v_nos || v_no;
      END IF;
    END LOOP;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'checkout_out_of_stock' THEN RAISE; END IF;
    GET STACKED DIAGNOSTICS v_detail = PG_EXCEPTION_DETAIL;
    RETURN v_detail::jsonb;
  END;

  -- 3. One Stripe payment for every order.
  v_body := 'mode=payment'
    || '&expires_at=' || extract(epoch FROM now() + interval '31 minutes')::bigint
    || '&submit_type=pay'
    || '&client_reference_id=' || v_nos[1]
    || '&success_url=' || public.urlencode(v_base || '/checkout/success?ref=' || v_ids[1]::text)
    || '&cancel_url=' || public.urlencode(v_base || '/checkout?cancelled=' || v_ids[1]::text)
    || '&customer_email=' || public.urlencode(v_email)
    || '&metadata[order_id]=' || public.urlencode(v_ids[1]::text)
    || '&metadata[order_count]=' || cardinality(v_ids)
    || '&metadata[payment_for]=' || CASE WHEN NOT v_has_buy THEN 'first_month_rental'
         WHEN NOT v_has_rent THEN 'purchase' ELSE 'first_month_rental_and_purchase' END
    || '&metadata[fulfillment_method]=mixed'
    || v_lines;
  BEGIN
    v_resp := public._stripe_request('POST', 'checkout/sessions', v_body, 'groups-checkout-' || v_ids[1]::text);
  EXCEPTION WHEN others THEN
    FOR v_i IN 1..cardinality(v_ids) LOOP PERFORM public._abandon_checkout(v_ids[v_i]); END LOOP;
    RETURN jsonb_build_object('ok', false, 'reason', 'stripe_unreachable', 'order_no', v_nos[1]);
  END;
  v_url := v_resp->>'url'; v_sid := v_resp->>'id';
  IF v_url IS NULL OR v_sid IS NULL THEN
    FOR v_i IN 1..cardinality(v_ids) LOOP PERFORM public._abandon_checkout(v_ids[v_i]); END LOOP;
    RETURN jsonb_build_object('ok', false, 'reason', 'stripe_error', 'order_no', v_nos[1], 'detail', v_resp #>> '{error,message}');
  END IF;
  UPDATE public.rental_orders SET stripe_session_id = v_sid WHERE id = ANY(v_ids);
  RETURN jsonb_build_object('ok', true, 'order_id', v_ids[1], 'order_no', v_nos[1],
    'order_ids', to_jsonb(v_ids), 'order_nos', to_jsonb(v_nos), 'checkout_url', v_url);
END;
$$;
REVOKE ALL ON FUNCTION public.create_stripe_groups_checkout(jsonb, jsonb, jsonb, text, text, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_stripe_groups_checkout_once(
  p_request_key uuid, p_groups jsonb, p_customer jsonb, p_address jsonb, p_notes text, p_redirect_base text, p_extras jsonb
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_prior jsonb; v_result jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_groups) = 'array' THEN p_groups ELSE '[]'::jsonb END) g
              WHERE jsonb_typeof(g->'rentals') = 'array' AND jsonb_array_length(g->'rentals') > 0)
     AND (p_extras->>'agreement_accepted') IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'agreement_required');
  END IF;
  PERFORM set_config('app.rental_agreement', 'website', true);
  v_prior := public._claim_save(p_request_key, 'stripe_groups_checkout',
    md5(jsonb_build_array(p_groups, p_customer, p_address, p_notes, p_redirect_base, p_extras)::text));
  IF v_prior IS NOT NULL THEN RETURN v_prior; END IF;
  v_result := public.create_stripe_groups_checkout(p_groups, p_customer, p_address, p_notes, p_redirect_base, p_extras);
  PERFORM public._finish_save(p_request_key, v_result);
  PERFORM public._record_order_referral(v_result, p_extras);
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.create_stripe_groups_checkout_once(uuid, jsonb, jsonb, jsonb, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_stripe_groups_checkout_once(uuid, jsonb, jsonb, jsonb, text, text, jsonb) TO anon, authenticated, service_role;

-- Pay by phone: each group is today's rental request; all are kept or none.
CREATE OR REPLACE FUNCTION public.submit_rental_request_groups_once(
  p_request_key uuid, p_groups jsonb, p_customer jsonb, p_address jsonb, p_notes text, p_extras jsonb
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_prior jsonb; v_result jsonb; v_group jsonb; v_n int := 0; v_one jsonb; v_addr jsonb; v_f jsonb;
  v_ids uuid[] := ARRAY[]::uuid[]; v_nos bigint[] := ARRAY[]::bigint[]; v_detail text;
BEGIN
  IF (p_extras->>'agreement_accepted') IS DISTINCT FROM 'true' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'agreement_required');
  END IF;
  IF jsonb_typeof(p_groups) IS DISTINCT FROM 'array' OR jsonb_array_length(p_groups) NOT BETWEEN 1 AND 6 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_items');
  END IF;
  PERFORM set_config('app.rental_agreement', 'website', true);
  v_prior := public._claim_save(p_request_key, 'submit_rental_request_groups',
    md5(jsonb_build_array(p_groups, p_customer, p_address, p_notes, p_extras)::text));
  IF v_prior IS NOT NULL THEN RETURN v_prior; END IF;

  BEGIN
    FOR v_group IN SELECT * FROM jsonb_array_elements(p_groups) LOOP
      v_n := v_n + 1;
      IF COALESCE(v_group->>'method', '') NOT IN ('delivery', 'pickup') THEN
        RAISE EXCEPTION 'group_refused' USING DETAIL = jsonb_build_object('ok', false, 'reason', 'invalid_item', 'group', v_n)::text;
      END IF;
      v_addr := CASE WHEN v_group->>'method' = 'delivery' THEN COALESCE(p_address, '{}'::jsonb)
                     ELSE jsonb_build_object('line1', '', 'city', '', 'state', 'NY', 'zip', '') END;
      v_f := COALESCE(p_extras, '{}'::jsonb) || jsonb_build_object('method', v_group->>'method',
               'pickup_location_id', CASE WHEN v_group->>'method' = 'pickup' THEN v_group->>'pickup_location_id' END);
      v_one := public.submit_rental_request_with_fulfillment('rental', COALESCE(v_group->'rentals', '[]'::jsonb),
                 p_customer, v_addr, p_notes, public.with_delivery_zip(v_f, v_addr));
      IF NOT COALESCE((v_one->>'ok')::boolean, false) THEN
        RAISE EXCEPTION 'group_refused' USING DETAIL = (v_one || jsonb_build_object('group', v_n))::text;
      END IF;
      v_ids := v_ids || (v_one->>'order_id')::uuid;
      v_nos := v_nos || (v_one->>'order_no')::bigint;
    END LOOP;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'group_refused' THEN RAISE; END IF;
    GET STACKED DIAGNOSTICS v_detail = PG_EXCEPTION_DETAIL;
    v_result := v_detail::jsonb;
    PERFORM public._finish_save(p_request_key, v_result);
    RETURN v_result;
  END;

  v_result := jsonb_build_object('ok', true, 'order_id', v_ids[1], 'order_no', v_nos[1],
    'order_ids', to_jsonb(v_ids), 'order_nos', to_jsonb(v_nos));
  PERFORM public._finish_save(p_request_key, v_result);
  FOR v_n IN 1..cardinality(v_ids) LOOP
    PERFORM public._record_order_referral(jsonb_build_object('ok', true, 'order_id', v_ids[v_n]), p_extras);
  END LOOP;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_rental_request_groups_once(uuid, jsonb, jsonb, jsonb, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_rental_request_groups_once(uuid, jsonb, jsonb, jsonb, text, jsonb) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
