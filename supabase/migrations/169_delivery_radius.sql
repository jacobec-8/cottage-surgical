-- 169: delivery radius per pharmacy (radius board, approved 2026-12-15).
--
-- pickup_locations.delivery_radius_miles: "Delivers within __ miles" on
-- Location details. A pharmacy covers a ZIP when the ZIP is within its miles
-- (ZIP centre to ZIP centre) or on its ZIP list; empty miles means no limit.
-- Website delivery goes only to pharmacies that cover the ZIP; "Default
-- delivery location" pharmacies take ZIPs that no pharmacy covers; with none,
-- checkout says the ZIP is outside the delivery area. Pickup is not affected.
--
-- Among pharmacies that cover the ZIP, one that lists it still ranks before
-- the nearest (after "whole cart" and the visitor's pharmacy).
--
-- Empty miles means no distance limit: the pharmacy covers every ZIP, and its
-- ZIP list adds nothing (board rule 4). Existing rows start empty; new rows
-- start at 15. The 9 pharmacies on the website were set to 15 miles with
-- "Default delivery location" off right after this ran. Safe to re-run.

ALTER TABLE public.pickup_locations ADD COLUMN IF NOT EXISTS delivery_radius_miles numeric(5,1);
DO $$
BEGIN
  ALTER TABLE public.pickup_locations ADD CONSTRAINT pickup_locations_delivery_radius_check
    CHECK (delivery_radius_miles IS NULL OR (delivery_radius_miles >= 1 AND delivery_radius_miles <= 200));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
ALTER TABLE public.pickup_locations ALTER COLUMN delivery_radius_miles SET DEFAULT 15;
COMMENT ON COLUMN public.pickup_locations.delivery_radius_miles IS
  'Delivers within this many miles of the pharmacy''s ZIP (169). NULL: no distance limit.';

CREATE OR REPLACE FUNCTION public.location_covers_zip(p_location uuid, p_zip text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT l.fulfillment_mode = 'pickup_and_delivery'
     AND (l.delivery_radius_miles IS NULL
          OR p_zip = ANY(l.delivery_zips)
          OR COALESCE(public.zip_distance_km(p_zip, l.address_zip) <= l.delivery_radius_miles * 1.609344, false))
    FROM public.pickup_locations l
   WHERE l.id = p_location;
$$;
REVOKE ALL ON FUNCTION public.location_covers_zip(uuid, text) FROM PUBLIC, anon, authenticated;

-- ── Checkout routing: areas cover by miles or ZIP list ──────────────────────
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
    -- Delivery goes only to a store whose area covers the customer's ZIP: within its
    -- miles or on its ZIP list (169). "Default delivery location" stores take ZIPs
    -- no store covers.
    v_covered := v_zip IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.pickup_locations l
       WHERE public.on_storefront(l.id) AND l.fulfillment_mode = 'pickup_and_delivery' AND public.location_covers_zip(l.id, v_zip));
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
             OR (v_covered AND public.location_covers_zip(l.id, v_zip))
             OR (NOT v_covered AND l.delivers_anywhere))
      GROUP BY li.location_id, l.partner_type, l.created_at
      HAVING count(DISTINCT li.equipment_item_id) = cardinality(ARRAY(SELECT DISTINCT unnest(v_item_ids)))
    ) c
    -- Whole cart, then the visitor's pharmacy, then one that lists the ZIP, then nearest (board v7 rule 4).
    ORDER BY c.in_stock DESC, (c.location_id IS NOT DISTINCT FROM v_preferred) DESC,
             COALESCE((SELECT v_zip = ANY(z.delivery_zips) FROM public.pickup_locations z WHERE z.id = c.location_id), false) DESC,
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

-- ── The product lookup uses the same coverage ───────────────────────────
CREATE OR REPLACE FUNCTION public.website_item_offer(p_item uuid, p_zip text, p_preferred uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_zip text := substring(COALESCE(p_zip, '') FROM '^\s*([0-9]{5})');
  v_known boolean; v_covered boolean;
  v_item public.equipment_items%ROWTYPE; v_listed boolean := false;
  v_route jsonb; v_delivery jsonb; v_pharmacies jsonb;
BEGIN
  v_known := v_zip IS NOT NULL AND EXISTS (SELECT 1 FROM public.zip_centres z WHERE z.zip = v_zip);
  v_covered := v_zip IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.pickup_locations l
     WHERE public.on_storefront(l.id) AND l.fulfillment_mode = 'pickup_and_delivery' AND public.location_covers_zip(l.id, v_zip));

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
                 AND (v_zip IS NULL OR (v_covered AND public.location_covers_zip(l.id, v_zip)) OR (NOT v_covered AND l.delivers_anywhere)),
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
$function$;
