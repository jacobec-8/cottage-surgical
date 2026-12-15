-- 167: the website's location pages (/our-locations and /our-locations/<slug>).
--
-- The website reads pharmacies only through `website_locations` (same rule as
-- website_products, 133): one row per active pharmacy on the website, with
-- the details a customer needs and the listed products that pharmacy has in
-- stock right now, at that pharmacy's own prices. Stock counts stay private;
-- only "in stock here" is shown.
--
-- Each pharmacy also gets opening hours (free text, one line per day range).
-- Cottage's hours are the ones already on the website footer. A pharmacy
-- without hours simply shows none.
--
-- Safe to re-run.

ALTER TABLE public.pickup_locations ADD COLUMN IF NOT EXISTS opening_hours text;

DO $$
BEGIN
  ALTER TABLE public.pickup_locations ADD CONSTRAINT pickup_locations_opening_hours_check
    CHECK (opening_hours IS NULL OR length(opening_hours) <= 300);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

UPDATE public.pickup_locations
   SET opening_hours = E'Mon–Fri 9 AM – 6 PM\nSaturday 10 AM – 5 PM\nSunday 9 AM – 12 PM'
 WHERE slug = 'cottage-surgical-woodbury' AND opening_hours IS NULL;

CREATE OR REPLACE FUNCTION public.website_location_rows()
RETURNS TABLE (
  id uuid, slug text, name text,
  address_line1 text, address_line2 text, address_city text, address_state text, address_zip text,
  phone text, instructions text, fulfillment_mode text, review_url text, opening_hours text,
  products jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT l.id, l.slug, l.name,
         l.address_line1, l.address_line2, l.address_city, l.address_state, l.address_zip,
         l.phone, l.instructions, l.fulfillment_mode, l.review_url, l.opening_hours,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
                    'id', i.id, 'name', i.name, 'category', i.category,
                    'image_url', i.image_url, 'shopify_handle', i.shopify_handle,
                    'is_rentable', i.is_rentable, 'is_purchasable', i.is_purchasable,
                    'pickup', li.pickup_enabled AND i.pickup_enabled,
                    'delivery', i.delivery_enabled AND l.fulfillment_mode = 'pickup_and_delivery',
                    'pickup_rental_price', li.pickup_rental_price,
                    'delivery_rental_price', li.delivery_rental_price,
                    'sale_price', CASE WHEN l.online_retail_enabled AND i.is_purchasable THEN li.sale_price END)
                  ORDER BY i.category, i.name, i.id)
             FROM public.equipment_location_inventory li
             JOIN public.equipment_items i ON i.id = li.equipment_item_id
            WHERE li.location_id = l.id
              AND i.is_active AND public.storefront_listed(i)
              AND (i.location_id IS NULL OR i.location_id = l.id)
              AND CASE WHEN i.is_serialized
                    THEN EXISTS (SELECT 1 FROM public.equipment_units u
                                  WHERE u.item_id = i.id AND u.location_id = l.id AND u.status = 'available')
                    ELSE li.quantity_on_hand > 0 END), '[]'::jsonb)
    FROM public.pickup_locations l
   WHERE l.is_active AND public.on_storefront(l.id);
$$;
REVOKE ALL ON FUNCTION public.website_location_rows() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.website_location_rows() TO anon, authenticated, service_role;

CREATE OR REPLACE VIEW public.website_locations WITH (security_invoker = true) AS
  SELECT * FROM public.website_location_rows();
REVOKE ALL ON public.website_locations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.website_locations TO anon, authenticated, service_role;
COMMENT ON VIEW public.website_locations IS
  'Pharmacies on the website, for the location pages (167): public details and listed products in stock there, at that pharmacy''s prices. Never counts.';
