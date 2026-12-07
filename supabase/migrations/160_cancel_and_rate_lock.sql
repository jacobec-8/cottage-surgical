-- 160: cancelling works again, and the rental's monthly rate is locked like prices.
--
-- * Cancelling an order cancels its stops. A stop that already had a driver
--   then looked like "a driver on an unpaid order" to the paid-before-hand-over
--   rule (140), and to the agreement rule (159), so the cancel was refused.
--   Both rules now skip cancelled stops, as 140 always meant to.
-- * Edit rental let staff change the monthly rate even where the owner has
--   "Change prices" off (Inventory greys prices out). update_rental_details
--   now refuses that (reason price_locked). Owners and admins are not held,
--   and switching pickup/delivery may still take the pharmacy's own price.
--
-- Safe to re-run.

CREATE OR REPLACE FUNCTION public.guard_unpaid_handover()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_leg text; v_driver_needed boolean; v_driver uuid; v_status text; v_paid text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  -- The row as the step left it, not as this event saw it.
  SELECT d.leg_type, d.requires_driver, d.driver_id, d.status, o.payment_status
    INTO v_leg, v_driver_needed, v_driver, v_status, v_paid
    FROM public.deliveries d JOIN public.rental_orders o ON o.id = d.order_id
   WHERE d.id = NEW.id;
  -- Cancelling or unassigning a stop is never a hand-over (160).
  IF NOT FOUND OR v_paid = 'paid' OR v_status = 'cancelled' THEN RETURN NULL; END IF;
  IF v_leg = 'delivery' AND (v_driver IS NOT NULL OR v_status IN ('scheduled', 'en_route', 'completed')) THEN
    RAISE EXCEPTION 'payment_required: This order isn''t paid yet. Take payment in store, by phone or online before a driver is assigned.';
  END IF;
  IF v_leg = 'pickup' AND NOT v_driver_needed AND v_status = 'completed' THEN
    RAISE EXCEPTION 'payment_required: This order isn''t paid yet. Take payment in store, by phone or online before the customer takes the equipment.';
  END IF;
  RETURN NULL;
END $$;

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
  -- Cancelling or unassigning a stop is never a hand-over (160).
  IF NOT FOUND OR NOT v_waiting OR v_status = 'cancelled' THEN RETURN NULL; END IF;
  IF v_leg = 'delivery' AND (v_driver IS NOT NULL OR v_status IN ('scheduled', 'en_route', 'completed')) THEN
    RAISE EXCEPTION 'agreement_required: The customer hasn''t accepted the rental agreement yet. You can assign a driver once it''s accepted.';
  END IF;
  IF v_leg = 'pickup' AND NOT v_driver_needed AND v_status = 'completed' THEN
    RAISE EXCEPTION 'agreement_required: The customer hasn''t accepted the rental agreement yet. Hand the equipment over once it''s accepted.';
  END IF;
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_rental_details(p_order_id uuid, p_full_name text, p_phone text, p_email text, p_address_line1 text, p_address_city text, p_address_state text, p_address_zip text, p_start_date date, p_end_date date, p_monthly_rate numeric, p_deposit_amount numeric, p_special_notes text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_customer UUID; v_type TEXT; v_status TEXT; v_location UUID; v_rate NUMERIC; v_method TEXT;
BEGIN
  PERFORM set_config('app.section', 'orders', true);  -- the section this action belongs to (139)
  IF NOT public.is_staff_or_admin() THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'forbidden');
  END IF;
  IF COALESCE(btrim(p_full_name), '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'missing_name');
  END IF;
  IF p_monthly_rate IS NOT NULL AND p_monthly_rate < 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_rate');
  END IF;
  IF p_deposit_amount IS NOT NULL AND p_deposit_amount < 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_deposit');
  END IF;
  IF p_start_date IS NOT NULL AND p_end_date IS NOT NULL AND p_end_date < p_start_date THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_dates');
  END IF;

  SELECT customer_id, order_type, status, location_id, monthly_rate, fulfillment_method
    INTO v_customer, v_type, v_status, v_location, v_rate, v_method
    FROM public.rental_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  IF NOT public.can_access_location(v_location) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'forbidden');
  END IF;
  IF v_type <> 'rental' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_rental');
  END IF;
  IF v_status IN ('closed', 'cancelled') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'closed');
  END IF;
  -- The monthly rate is a price: staff change it only with "Change prices" on, as in
  -- Inventory (160). Switching pickup/delivery may still take the pharmacy's own price.
  IF p_monthly_rate IS DISTINCT FROM v_rate
     AND NOT public.staff_may(v_location, 'edit_prices')
     AND p_monthly_rate IS DISTINCT FROM public.order_rate_for_method(p_order_id, v_method) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'price_locked');
  END IF;

  UPDATE public.customers
     SET full_name = btrim(p_full_name),
         phone = NULLIF(btrim(p_phone), ''),
         email = NULLIF(lower(btrim(p_email)), ''),
         address_line1 = NULLIF(btrim(p_address_line1), ''),
         address_city = NULLIF(btrim(p_address_city), ''),
         address_state = COALESCE(NULLIF(upper(btrim(p_address_state)), ''), 'NY'),
         address_zip = NULLIF(btrim(p_address_zip), '')
   WHERE id = v_customer;

  UPDATE public.rental_orders
     SET address_line1 = NULLIF(btrim(p_address_line1), ''),
         address_city = NULLIF(btrim(p_address_city), ''),
         address_state = COALESCE(NULLIF(upper(btrim(p_address_state)), ''), 'NY'),
         address_zip = NULLIF(btrim(p_address_zip), ''),
         start_date = p_start_date,
         end_date = p_end_date,
         monthly_rate = p_monthly_rate,
         deposit_amount = p_deposit_amount,
         special_notes = NULLIF(btrim(p_special_notes), '')
   WHERE id = p_order_id;

  -- The order's deposit is the held deposit record (create_staff_order writes
  -- both), so an edit keeps them equal. Clearing it while money is held must go
  -- through close-out (refund/forfeit), never a silent delete.
  IF COALESCE(p_deposit_amount, 0) > 0 THEN
    UPDATE public.deposits SET amount = p_deposit_amount, updated_at = now()
     WHERE id = (SELECT id FROM public.deposits
                  WHERE order_id = p_order_id AND status = 'held'
                  ORDER BY created_at DESC LIMIT 1);
    IF NOT FOUND THEN
      INSERT INTO public.deposits (order_id, customer_id, amount, status)
      VALUES (p_order_id, v_customer, p_deposit_amount, 'held');
    END IF;
  ELSIF EXISTS (SELECT 1 FROM public.deposits WHERE order_id = p_order_id AND status = 'held') THEN
    RAISE EXCEPTION 'deposit_held' USING ERRCODE = 'check_violation',
      HINT = 'Refund or forfeit the held deposit before removing it.';
  END IF;

  -- Keep billing at the edited order rate. This updates the record only; it
  -- never charges Stripe or records a payment.
  UPDATE public.recurring_charges
     SET amount = COALESCE(p_monthly_rate, 0)
   WHERE order_id = p_order_id AND status <> 'ended';

  -- A future driver stop should follow an edited service address. Never rewrite
  -- a completed/cancelled stop, a driver already en route, or a counter pickup
  -- (which stays at the store's address, 111).
  UPDATE public.deliveries
     SET address_line1 = NULLIF(btrim(p_address_line1), ''),
         address_city = NULLIF(btrim(p_address_city), ''),
         address_state = COALESCE(NULLIF(upper(btrim(p_address_state)), ''), 'NY'),
         address_zip = NULLIF(btrim(p_address_zip), '')
   WHERE order_id = p_order_id AND status IN ('pending', 'scheduled') AND requires_driver;

  RETURN jsonb_build_object('ok', true);
END;
$function$;
