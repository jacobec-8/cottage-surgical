-- 164: a driver starts a stop only on its day (owner's delivery-day board, 2026-12-10).
--
-- A stop booked for a later day can't be started early, by anyone. If it is
-- going today, the store moves the date first, so the board, the driver's
-- list and the customer's emails all show the day it really happens. "Today"
-- is the store's day (America/New_York), as on the Delivery board. Late stops
-- (an earlier day) and stops with no date keep starting as before.
--
-- start_delivery keeps its signature, SECURITY DEFINER, search_path and
-- grants (CREATE OR REPLACE keeps them); the only change from 140 is the
-- not_stop_day refusal, which returns the stop's date for the message.
--
-- Safe to re-run.

CREATE OR REPLACE FUNCTION public.start_delivery(p_delivery_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_driver UUID;
  v_cdid   UUID;
  v_updated UUID;
  v_leg TEXT;
  v_order UUID;
  v_date DATE;
  v_unalloc INTEGER;
  v_no_address BOOLEAN;
  v_active UUID;
  v_active_no BIGINT;
  v_constraint TEXT;
BEGIN
  PERFORM set_config('app.section', 'delivery', true);  -- the section this action belongs to (139)
  SELECT driver_id, leg_type, order_id, scheduled_date,
         requires_driver AND (NULLIF(btrim(address_line1), '') IS NULL OR NULLIF(btrim(address_city), '') IS NULL)
    INTO v_driver, v_leg, v_order, v_date, v_no_address
    FROM public.deliveries WHERE id = p_delivery_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  v_cdid := public.current_driver_id();
  -- Driver-only (plus backend/service with a NULL uid). Staff/admin cannot start.
  IF NOT (auth.uid() IS NULL
          OR (v_driver IS NOT NULL AND v_cdid IS NOT NULL AND v_driver = v_cdid)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'driver_only');
  END IF;
  IF v_driver IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_driver');
  END IF;
  -- Not before the stop's day in store time; the store moves the date if it is going early (164).
  IF v_date IS NOT NULL AND v_date > (now() AT TIME ZONE 'America/New_York')::date THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_stop_day', 'scheduled_date', v_date);
  END IF;
  -- A driver cannot leave without somewhere to go (BUG-011).
  -- A driver never sets out with an unpaid delivery; drivers don't take payment (140).
  IF v_leg = 'delivery' AND auth.uid() IS NOT NULL AND (SELECT payment_status FROM public.rental_orders WHERE id = v_order) IS DISTINCT FROM 'paid' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'payment_required');
  END IF;
  IF v_no_address THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'address_required');
  END IF;
  IF v_leg = 'delivery' THEN
    v_unalloc := public.order_unallocated_count(v_order);
    IF v_unalloc > 0 THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'unallocated', 'unallocated', v_unalloc);
    END IF;
  END IF;

  -- Lock the driver so simultaneous starts queue; the partial unique
  -- index uq_deliveries_one_en_route_per_driver is the backstop.
  PERFORM 1 FROM public.drivers WHERE id = v_driver FOR UPDATE;
  SELECT x.id, o.order_no INTO v_active, v_active_no
    FROM public.deliveries x JOIN public.rental_orders o ON o.id = x.order_id
   WHERE x.driver_id = v_driver AND x.status = 'en_route' AND x.id <> p_delivery_id
   LIMIT 1;
  IF v_active IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'driver_busy',
      'active_delivery_id', v_active, 'active_order_no', v_active_no);
  END IF;

  BEGIN
  UPDATE public.deliveries
     SET status = 'en_route', started_at = NOW()
   WHERE id = p_delivery_id AND status NOT IN ('completed', 'cancelled')
   RETURNING id INTO v_updated;
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint IS DISTINCT FROM 'uq_deliveries_one_en_route_per_driver' THEN RAISE; END IF;
    RETURN jsonb_build_object('ok', false, 'reason', 'driver_busy');
  END;
  IF v_updated IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'bad_state');
  END IF;

  UPDATE public.drivers SET active_delivery_id = p_delivery_id WHERE id = v_driver;
  RETURN jsonb_build_object('ok', true);
END;
$function$;
