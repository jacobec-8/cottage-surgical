-- 168: the visitor's ZIP and pharmacy on the website (location chooser board, v7).
--
-- 1. Checkout routing: among pharmacies that can fill the whole cart, the
--    visitor's pharmacy (p_fulfillment.preferred_location_id) now wins before
--    distance. Delivery-area filters and "whole cart first" are unchanged, so
--    the order still goes to exactly one pharmacy. Without a preference,
--    routing is exactly as before.
-- 2. quote_storefront_cart also returns the pharmacy that would fill the cart
--    (id, name, phone), so the cart can say "from Arlo Drug".
-- 3. website_item_offer(item, zip, preferred): for one product, the pharmacy
--    that would deliver it to that ZIP, and every pharmacy on the website with
--    distance, delivery coverage, stock (yes/no only) and that pharmacy's
--    prices. Read-only, public data only.
-- 4. order_referrals: where each website order came from (a pharmacy's link,
--    its location page, or organic), the referring pharmacy and the visitor's
--    pharmacy. Written by the website's checkout wrappers only when the
--    location chooser is on (the checkout sends entry_source); a failure to
--    record never blocks a checkout. Owners and admins can read it.
--
-- Safe to re-run.

-- ── 1. Routing prefers the visitor's pharmacy ─────────────────────────
CREATE OR REPLACE FUNCTION public.validate_storefront_fulfillment(p_items jsonb, p_fulfillment jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_method TEXT := p_fulfillment->>'method';
  v_location UUID; v_item JSONB; v_item_id UUID; v_qty INTEGER;
  v_item_ids UUID[] := ARRAY[]::UUID[];
  v_zip TEXT; v_in_stock BOOLEAN; v_short JSONB; v_covered BOOLEAN := false;
  v_purchase BOOLEAN := COALESCE(p_fulfillment->>'order_type', '') = 'purchase';
  v_preferred UUID;
BEGIN
  -- The visitor's pharmacy wins among pharmacies that can fill the whole cart (168).
  BEGIN v_preferred := NULLIF(p_fulfillment->>'preferred_location_id', '')::uuid;
  EXCEPTION WHEN others THEN v_preferred := NULL; END;
  IF v_method NOT IN ('pickup', 'delivery') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_fulfillment'); END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_items'); END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    BEGIN
      v_item_id := (v_item->>'item_id')::uuid;
      v_qty := COALESCE(NULLIF(v_item->>'quantity', '')::integer, 1);
    EXCEPTION WHEN others THEN v_item_id := NULL; v_qty := NULL; END;
    IF v_item_id IS NULL OR v_qty IS NULL OR v_qty < 1 OR v_qty > 50 THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'invalid_item'); END IF;
    v_item_ids := array_append(v_item_ids, v_item_id);
  END LOOP;

  IF v_method = 'pickup' THEN
    BEGIN v_location := (p_fulfillment->>'pickup_location_id')::uuid;
    EXCEPTION WHEN others THEN v_location := NULL; END;
    IF v_location IS NULL OR NOT public.on_storefront(v_location)
    THEN RETURN jsonb_build_object('ok', false, 'reason', 'invalid_pickup_location'); END IF;
    IF v_purchase AND NOT public.online_retail_enabled(v_location) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'purchases_disabled'); END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
      v_item_id := (v_item->>'item_id')::uuid;
      IF NOT EXISTS (
        SELECT 1 FROM public.equipment_location_inventory li
        JOIN public.equipment_items i ON i.id = li.equipment_item_id
        WHERE li.location_id = v_location AND li.equipment_item_id = v_item_id
          AND li.pickup_enabled AND i.is_active
          -- Offered means priced at this pharmacy (136).
          AND CASE WHEN COALESCE(v_item->>'line', CASE WHEN v_purchase THEN 'purchase' ELSE 'rental' END) = 'purchase'
                   THEN COALESCE(li.sale_price, 0) > 0 ELSE COALESCE(li.pickup_rental_price, 0) > 0 END
      ) THEN RETURN jsonb_build_object('ok', false, 'reason', 'pickup_unavailable'); END IF;
    END LOOP;
  ELSE
    v_zip := substring(COALESCE(p_fulfillment->>'delivery_zip', '') FROM '^\s*([0-9]{5})');
    -- Delivery goes only to a store whose delivery area lists the customer's ZIP (100).
    -- Stores marked "delivers anywhere" are used only where no store lists the ZIP.
    v_covered := v_zip IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.pickup_locations l
       WHERE public.on_storefront(l.id) AND l.fulfillment_mode = 'pickup_and_delivery' AND v_zip = ANY(l.delivery_zips));
    SELECT c.location_id, c.in_stock INTO v_location, v_in_stock
    FROM (
      SELECT li.location_id, l.partner_type, l.created_at,
             bool_and(CASE WHEN i.is_serialized
                 THEN (SELECT count(*) FROM public.equipment_units u
                        WHERE u.item_id = i.id AND u.location_id = li.location_id AND u.status = 'available')
                 ELSE li.quantity_on_hand END
               >= (SELECT sum(GREATEST(COALESCE(NULLIF(e->>'quantity', '')::integer, 1), 1))
                     FROM jsonb_array_elements(p_items) e WHERE (e->>'item_id')::uuid = i.id)) AS in_stock
      FROM public.equipment_location_inventory li
      JOIN public.pickup_locations l ON l.id = li.location_id
      JOIN public.equipment_items i ON i.id = li.equipment_item_id
      WHERE li.equipment_item_id = ANY(v_item_ids)
        AND public.on_storefront(l.id) AND l.fulfillment_mode = 'pickup_and_delivery'
        AND i.is_active AND i.delivery_enabled
        AND (NOT v_purchase OR l.online_retail_enabled)
        -- A pharmacy that hasn't priced a line (delivery to rent, or the sale) isn't a candidate (136).
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) e
                         WHERE (e->>'item_id')::uuid = i.id
                           AND NOT CASE WHEN COALESCE(e->>'line', CASE WHEN v_purchase THEN 'purchase' ELSE 'rental' END) = 'purchase'
                                        THEN COALESCE(li.sale_price, 0) > 0 ELSE COALESCE(li.delivery_rental_price, 0) > 0 END)
        AND (v_zip IS NULL
             OR (v_covered AND v_zip = ANY(l.delivery_zips))
             OR (NOT v_covered AND l.delivers_anywhere))
      GROUP BY li.location_id, l.partner_type, l.created_at
      HAVING count(DISTINCT li.equipment_item_id) = cardinality(ARRAY(SELECT DISTINCT unnest(v_item_ids)))
    ) c
    ORDER BY c.in_stock DESC, (c.location_id IS NOT DISTINCT FROM v_preferred) DESC,
             public.storefront_route_rank(c.location_id, v_zip) NULLS LAST,
             CASE WHEN c.partner_type = 'owned' THEN 0 ELSE 1 END, c.created_at, c.location_id
    LIMIT 1;
    IF v_location IS NULL AND v_zip IS NOT NULL AND NOT v_covered AND NOT EXISTS (
      SELECT 1 FROM public.pickup_locations l
       WHERE public.on_storefront(l.id) AND l.fulfillment_mode = 'pickup_and_delivery' AND l.delivers_anywhere) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'outside_delivery_area', 'zip', v_zip); END IF;
    -- A store serves this ZIP but doesn't sell online: say so, not "no delivery" (101).
    IF v_location IS NULL AND v_purchase
       AND COALESCE((public.validate_storefront_fulfillment(p_items, p_fulfillment - 'order_type')->>'ok')::boolean, false) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'purchases_disabled'); END IF;
    IF v_location IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'delivery_unavailable'); END IF;
  END IF;

  -- The chosen store must cover every requested quantity right now.
  v_short := public._storefront_shortages(p_items, v_location);
  IF jsonb_array_length(v_short) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'out_of_stock', 'method', v_method, 'shortages', v_short);
  END IF;

  RETURN jsonb_build_object('ok', true, 'method', v_method, 'pickup_location_id', v_location);
END;
$function$;

-- ── 2. The cart quote names the pharmacy ───────────────────────────────
CREATE OR REPLACE FUNCTION public.quote_storefront_cart(p_rentals jsonb, p_purchases jsonb, p_fulfillment jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rentals JSONB := COALESCE(p_rentals, '[]'::jsonb);
  v_purchases JSONB := COALESCE(p_purchases, '[]'::jsonb);
  v_check JSONB; v_method TEXT; v_location UUID; v_prices JSONB; v_sale JSONB;
BEGIN
  IF jsonb_typeof(v_rentals) IS DISTINCT FROM 'array' OR jsonb_typeof(v_purchases) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_items'); END IF;
  v_check := public.validate_storefront_fulfillment(
    (SELECT COALESCE(jsonb_agg(e.item || '{"line": "rental"}'::jsonb), '[]'::jsonb) FROM jsonb_array_elements(v_rentals) AS e(item))
    || (SELECT COALESCE(jsonb_agg(e.item || '{"line": "purchase"}'::jsonb), '[]'::jsonb) FROM jsonb_array_elements(v_purchases) AS e(item)),
    CASE WHEN jsonb_array_length(v_purchases) > 0
      THEN jsonb_set(COALESCE(p_fulfillment, '{}'::jsonb), '{order_type}', '"purchase"') ELSE p_fulfillment END);
  IF NOT COALESCE((v_check->>'ok')::boolean, false) THEN RETURN v_check; END IF;
  v_method := v_check->>'method';
  v_location := NULLIF(v_check->>'pickup_location_id', '')::uuid;

  SELECT COALESCE(jsonb_object_agg(i.id, CASE WHEN v_method = 'pickup'
      THEN stock.pickup_rental_price
      ELSE stock.delivery_rental_price END), '{}'::jsonb)
    INTO v_prices
    FROM public.equipment_items i
    JOIN public.equipment_location_inventory stock
      ON stock.equipment_item_id = i.id AND stock.location_id = v_location
   WHERE i.id IN (SELECT (e->>'item_id')::uuid FROM jsonb_array_elements(v_rentals) e);

  SELECT COALESCE(jsonb_object_agg(i.id, public.store_sale_price(i.id, v_location)), '{}'::jsonb)
    INTO v_sale
    FROM public.equipment_items i
   WHERE i.id IN (SELECT (e->>'item_id')::uuid FROM jsonb_array_elements(v_purchases) e);

  -- Which pharmacy fills it, so the cart can name it (168).
  RETURN jsonb_build_object('ok', true, 'method', v_method, 'prices', v_prices, 'sale_prices', v_sale,
    'location_id', v_location,
    'location_name', (SELECT l.name FROM public.pickup_locations l WHERE l.id = v_location),
    'location_phone', (SELECT l.phone FROM public.pickup_locations l WHERE l.id = v_location));
END;
$function$;

-- ── 3. One product's pharmacies for a ZIP ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.website_item_offer(p_item uuid, p_zip text, p_preferred uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_zip text := substring(COALESCE(p_zip, '') FROM '^\s*([0-9]{5})');
  v_known boolean; v_covered boolean;
  v_item public.equipment_items%ROWTYPE; v_listed boolean := false;
  v_route jsonb; v_delivery jsonb; v_pharmacies jsonb;
BEGIN
  v_known := v_zip IS NOT NULL AND EXISTS (SELECT 1 FROM public.zip_centres z WHERE z.zip = v_zip);
  v_covered := v_zip IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.pickup_locations l
     WHERE public.on_storefront(l.id) AND l.fulfillment_mode = 'pickup_and_delivery' AND v_zip = ANY(l.delivery_zips));

  IF p_item IS NOT NULL THEN
    SELECT * INTO v_item FROM public.equipment_items WHERE id = p_item;
    v_listed := FOUND AND v_item.is_active AND public.storefront_listed(v_item);
  END IF;

  -- The pharmacy checkout would use to deliver one of it here (same routing as checkout).
  IF v_listed AND v_zip IS NOT NULL AND v_item.delivery_enabled THEN
    v_route := public.validate_storefront_fulfillment(
      jsonb_build_array(jsonb_build_object('item_id', p_item, 'quantity', 1,
        'line', CASE WHEN v_item.is_rentable THEN 'rental' ELSE 'purchase' END)),
      jsonb_strip_nulls(jsonb_build_object('method', 'delivery', 'delivery_zip', v_zip,
        'preferred_location_id', p_preferred,
        'order_type', CASE WHEN v_item.is_rentable THEN NULL ELSE 'purchase' END)));
    v_delivery := CASE WHEN COALESCE((v_route->>'ok')::boolean, false)
      THEN jsonb_build_object('location_id', v_route->>'pickup_location_id')
      ELSE jsonb_build_object('reason', v_route->>'reason') END;
  END IF;

  SELECT jsonb_agg(x.row ORDER BY x.dist NULLS LAST, x.name, x.id)
    INTO v_pharmacies
    FROM (
      SELECT l.id, l.name,
             round(public.zip_distance_km(v_zip, l.address_zip) * 0.621371, 1) AS dist,
             jsonb_build_object(
               'id', l.id, 'slug', l.slug, 'name', l.name, 'city', l.address_city, 'phone', l.phone,
               'distance_mi', round(public.zip_distance_km(v_zip, l.address_zip) * 0.621371, 1),
               'delivers_here', l.fulfillment_mode = 'pickup_and_delivery'
                 AND (v_zip IS NULL OR (v_covered AND v_zip = ANY(l.delivery_zips)) OR (NOT v_covered AND l.delivers_anywhere)),
               'stocks', v_listed AND li.location_id IS NOT NULL,
               'in_stock', v_listed AND li.location_id IS NOT NULL AND CASE WHEN v_item.is_serialized
                   THEN EXISTS (SELECT 1 FROM public.equipment_units u
                                 WHERE u.item_id = p_item AND u.location_id = l.id AND u.status = 'available')
                   ELSE li.quantity_on_hand > 0 END,
               -- Offered for pickup means priced for it: the rent, or for a buy-only product the sale (136).
               'pickup', v_listed AND li.location_id IS NOT NULL AND li.pickup_enabled AND v_item.pickup_enabled
                 AND CASE WHEN v_item.is_rentable THEN COALESCE(li.pickup_rental_price, 0) > 0
                          ELSE l.online_retail_enabled AND COALESCE(li.sale_price, 0) > 0 END,
               'pickup_price', CASE WHEN v_listed THEN li.pickup_rental_price END,
               'delivery_price', CASE WHEN v_listed AND l.fulfillment_mode = 'pickup_and_delivery' THEN li.delivery_rental_price END,
               'sale_price', CASE WHEN v_listed AND v_item.is_purchasable AND l.online_retail_enabled
                                  AND COALESCE(li.sale_price, 0) > 0 THEN li.sale_price END
             ) AS row
        FROM public.pickup_locations l
        LEFT JOIN public.equipment_location_inventory li
          ON v_listed AND li.location_id = l.id AND li.equipment_item_id = p_item
             AND (v_item.location_id IS NULL OR v_item.location_id = l.id)
       WHERE l.is_active AND public.on_storefront(l.id)
    ) x;

  RETURN jsonb_build_object('ok', true, 'zip', v_zip, 'zip_known', v_known,
    'delivery', v_delivery, 'pharmacies', COALESCE(v_pharmacies, '[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.website_item_offer(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.website_item_offer(uuid, text, uuid) TO anon, authenticated, service_role;

-- ── 4. Where each website order came from ─────────────────────────────────
CREATE TABLE IF NOT EXISTS public.order_referrals (
  order_id uuid PRIMARY KEY REFERENCES public.rental_orders(id) ON DELETE CASCADE,
  entry_source text NOT NULL CHECK (entry_source IN ('organic', 'pharmacy_link', 'location_page')),
  referred_location_id uuid REFERENCES public.pickup_locations(id) ON DELETE SET NULL,
  preferred_location_id uuid REFERENCES public.pickup_locations(id) ON DELETE SET NULL,
  visitor_zip text CHECK (visitor_zip IS NULL OR visitor_zip ~ '^[0-9]{5}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.order_referrals IS
  'Where a website order came from (168). Fulfilling pharmacy = rental_orders.location_id.';
ALTER TABLE public.order_referrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_referrals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_referrals TO authenticated;
GRANT ALL ON public.order_referrals TO service_role;
DROP POLICY IF EXISTS order_referrals_read ON public.order_referrals;
CREATE POLICY order_referrals_read ON public.order_referrals FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_owner() AND EXISTS (
    SELECT 1 FROM public.rental_orders o WHERE o.id = order_id AND public.can_access_location(o.location_id))));

CREATE OR REPLACE FUNCTION public._record_order_referral(p_result jsonb, p_fulfillment jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_order uuid; v_session text; v_source text; v_ref uuid; v_pref uuid; v_zip text;
BEGIN
  IF NOT COALESCE((p_result->>'ok')::boolean, false) THEN RETURN; END IF;
  -- Only checkouts from the website's location chooser carry this; with it off nothing is recorded.
  IF NOT (COALESCE(p_fulfillment, '{}'::jsonb) ? 'entry_source') THEN RETURN; END IF;
  -- Recording is a side note: it must never stop a checkout.
  BEGIN
    v_order := NULLIF(p_result->>'order_id', '')::uuid;
    IF v_order IS NULL THEN RETURN; END IF;
    v_ref := NULLIF(p_fulfillment->>'referred_location_id', '')::uuid;
    v_pref := NULLIF(p_fulfillment->>'preferred_location_id', '')::uuid;
    IF v_ref IS NOT NULL AND NOT public.on_storefront(v_ref) THEN v_ref := NULL; END IF;
    IF v_pref IS NOT NULL AND NOT public.on_storefront(v_pref) THEN v_pref := NULL; END IF;
    v_source := CASE WHEN v_ref IS NOT NULL AND p_fulfillment->>'entry_source' IN ('pharmacy_link', 'location_page')
                     THEN p_fulfillment->>'entry_source' ELSE 'organic' END;
    IF v_source = 'organic' THEN v_ref := NULL; END IF;
    v_zip := substring(COALESCE(p_fulfillment->>'visitor_zip', '') FROM '^\s*([0-9]{5})');
    SELECT o.stripe_session_id INTO v_session FROM public.rental_orders o WHERE o.id = v_order;
    -- A one-payment cart makes up to two orders under one Stripe session (128).
    INSERT INTO public.order_referrals (order_id, entry_source, referred_location_id, preferred_location_id, visitor_zip)
    SELECT o.id, v_source, v_ref, v_pref, v_zip
      FROM public.rental_orders o
     WHERE o.id = v_order OR (v_session IS NOT NULL AND o.stripe_session_id = v_session)
    ON CONFLICT (order_id) DO NOTHING;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'order referral not recorded for %: %', v_order, SQLERRM;
  END;
END;
$$;
REVOKE ALL ON FUNCTION public._record_order_referral(jsonb, jsonb) FROM PUBLIC, anon, authenticated;

-- ── 5. The website's checkout wrappers record it ──────────────────────────
-- Unchanged from 159 / 118 except for the one PERFORM line after _finish_save.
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
  PERFORM public._record_order_referral(v_result, p_fulfillment);
  RETURN v_result;
END;
$$;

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
  PERFORM public._record_order_referral(v_result, p_fulfillment);
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_stripe_checkout_once(
  p_request_key uuid, p_items jsonb, p_customer jsonb, p_address jsonb, p_redirect_base text, p_fulfillment jsonb
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_prior jsonb; v_result jsonb;
BEGIN
  v_prior := public._claim_save(p_request_key, 'stripe_checkout',
    md5(jsonb_build_array(p_items, p_customer, p_address, p_redirect_base, p_fulfillment)::text));
  IF v_prior IS NOT NULL THEN RETURN v_prior; END IF;
  v_result := public.create_stripe_checkout_with_fulfillment(p_items, p_customer, p_address, p_redirect_base, p_fulfillment);
  PERFORM public._finish_save(p_request_key, v_result);
  PERFORM public._record_order_referral(v_result, p_fulfillment);
  RETURN v_result;
END;
$$;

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
  PERFORM public._record_order_referral(v_result, p_fulfillment);
  RETURN v_result;
END;
$$;

-- Make the new function callable through the API right away.
NOTIFY pgrst, 'reload schema';
