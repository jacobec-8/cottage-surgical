-- 157: customers pay online or in store, never the delivery person.
--
-- 129 stopped new orders choosing the delivery person but kept old orders that
-- were already marked "paid delivery person". Those still showed the label on
-- the order card. The store took those payments, so:
--   * every order marked on_delivery becomes in_store (paid or not);
--   * enforce_delivery_online_payment turns any on_delivery a stale page still
--     sends into in_store, paid or not;
--   * the column no longer accepts on_delivery.
-- Money records are append-only and are not touched; the reports screen shows
-- an old on_delivery record as "In store".
--
-- Safe to re-run.

CREATE OR REPLACE FUNCTION public.enforce_delivery_online_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Nobody pays the driver (129, 157). Payment not taken online is taken by the
  -- store, in person or by phone. A page loaded before 129 may still send
  -- on_delivery; the store takes that payment.
  IF NEW.payment_preference = 'on_delivery' THEN
    NEW.payment_preference := 'in_store';
  END IF;
  RETURN NEW;
END;
$function$;

UPDATE public.rental_orders
   SET payment_preference = 'in_store'
 WHERE payment_preference = 'on_delivery';

ALTER TABLE public.rental_orders DROP CONSTRAINT IF EXISTS rental_orders_payment_preference_check;
ALTER TABLE public.rental_orders
  ADD CONSTRAINT rental_orders_payment_preference_check CHECK (payment_preference IN ('in_store', 'online'));
