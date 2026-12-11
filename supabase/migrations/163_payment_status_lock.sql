-- 163: a paid order's payment status locks (owner's board, 2026-12-10, item 9).
--
-- Once an order is paid, online or in store, nobody can change it back to not
-- paid or switch how it was paid, by any route: the order view, an RPC
-- (set_order_payment_state), a direct table update, or the service role.
--   * paid      -> unpaid               refused
--   * paid      -> paid, other method   refused (online <-> in store)
--   * paid      -> refunded             allowed (cancel_order's refund paths),
--                                       as long as the method stays the same
--   * refunded  -> anything else        refused (a refund is final), method too
-- Not paid stays editable. Writing the same values again is not a change.
--
-- The trigger is named zz_ so it fires after enforce_delivery_online_payment
-- (157), which may turn a stale page's on_delivery into in_store first.
-- Money records are append-only and are not touched. record_rental_payment
-- (139) still marks an unpaid rental paid; it never runs on a refunded order,
-- because cancel_order ends the monthly charges when it refunds.
--
-- Safe to re-run.

CREATE OR REPLACE FUNCTION public.lock_paid_payment_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'auth', 'extensions'
AS $function$
BEGIN
  -- How it was paid never changes once paid, refund or not.
  IF OLD.payment_status = 'paid' AND (
       (NEW.payment_status IS DISTINCT FROM OLD.payment_status AND NEW.payment_status IS DISTINCT FROM 'refunded')
    OR NEW.payment_preference IS DISTINCT FROM OLD.payment_preference
  ) THEN
    RAISE EXCEPTION 'payment_locked: This order is paid. Its payment status can''t be changed.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.payment_status = 'refunded' AND (
       NEW.payment_status IS DISTINCT FROM 'refunded'
    OR NEW.payment_preference IS DISTINCT FROM OLD.payment_preference
  ) THEN
    RAISE EXCEPTION 'payment_locked: This order was refunded. Its payment status can''t be changed.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.lock_paid_payment_status() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zz_payment_status_lock ON public.rental_orders;
CREATE TRIGGER zz_payment_status_lock
  BEFORE UPDATE OF payment_status, payment_preference ON public.rental_orders
  FOR EACH ROW EXECUTE FUNCTION public.lock_paid_payment_status();
