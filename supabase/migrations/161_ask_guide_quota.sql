-- 161: a usage cap for "Ask about your situation" on blog guides.
--
-- The guide chat answers with MiniMax on a plan shared with other products;
-- Cottage may use 10% of it: 450 requests per five-hour window and 4,500 per
-- Monday-to-Sunday week (the provider's own windows), plus 5 a minute and 30
-- a day per visitor. Nothing people type is stored: only counters, keyed by
-- an anonymous visitor hash, which expire within eight days.
--
-- Only Cottage's server may reserve a request: it passes a secret whose
-- SHA-256 is kept in ask_guide_settings (set once, outside this file).
-- Neither table is readable or writable by anon or signed-in users.
--
-- Safe to re-run.

CREATE TABLE IF NOT EXISTS public.ask_guide_usage (
  bucket text PRIMARY KEY,
  used integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL
);
ALTER TABLE public.ask_guide_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ask_guide_usage FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.ask_guide_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  secret_hash text NOT NULL CHECK (secret_hash ~ '^[0-9a-f]{64}$')
);
ALTER TABLE public.ask_guide_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ask_guide_settings FROM PUBLIC, anon, authenticated;

-- Returns 'ok' (one request reserved), 'visitor_minute', 'visitor_day',
-- 'busy' (Cottage's share of the plan is used up for now) or 'forbidden'.
CREATE OR REPLACE FUNCTION public.reserve_ask_guide_request(p_secret text, p_visitor text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  c_visitor_per_minute constant integer := 5;
  c_visitor_per_day constant integer := 30;
  c_per_five_hours constant integer := 450;
  c_per_week constant integer := 4500;
  v_hash text;
  v_now timestamptz := now();
  v_epoch bigint := floor(extract(epoch FROM now()));
  v_monday date := (date_trunc('week', now() AT TIME ZONE 'UTC'))::date;
  k_minute text; k_day text; k_five text; k_week text;
  n_minute integer; n_day integer; n_five integer; n_week integer;
BEGIN
  SELECT secret_hash INTO v_hash FROM public.ask_guide_settings WHERE id;
  IF v_hash IS NULL OR p_secret IS NULL
     OR encode(extensions.digest(p_secret, 'sha256'), 'hex') <> v_hash THEN
    RETURN 'forbidden';
  END IF;
  IF p_visitor IS NULL OR p_visitor !~ '^[0-9a-f]{16,64}$' THEN
    RETURN 'forbidden';
  END IF;

  -- One reservation at a time, so the caps hold under concurrent questions.
  PERFORM pg_advisory_xact_lock(hashtext('ask_guide_quota'));
  DELETE FROM public.ask_guide_usage WHERE expires_at < v_now;

  k_minute := 'v:' || p_visitor || ':m:' || (v_epoch / 60);
  k_day := 'v:' || p_visitor || ':d:' || to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD');
  k_five := 'g:5h:' || (v_epoch / 18000);
  k_week := 'g:w:' || v_monday;

  SELECT COALESCE((SELECT used FROM public.ask_guide_usage WHERE bucket = k_minute), 0),
         COALESCE((SELECT used FROM public.ask_guide_usage WHERE bucket = k_day), 0),
         COALESCE((SELECT used FROM public.ask_guide_usage WHERE bucket = k_five), 0),
         COALESCE((SELECT used FROM public.ask_guide_usage WHERE bucket = k_week), 0)
    INTO n_minute, n_day, n_five, n_week;

  IF n_minute >= c_visitor_per_minute THEN RETURN 'visitor_minute'; END IF;
  IF n_day >= c_visitor_per_day THEN RETURN 'visitor_day'; END IF;
  IF n_five >= c_per_five_hours OR n_week >= c_per_week THEN RETURN 'busy'; END IF;

  INSERT INTO public.ask_guide_usage (bucket, used, expires_at) VALUES
    (k_minute, 1, v_now + interval '2 minutes'),
    (k_day, 1, v_now + interval '2 days'),
    (k_five, 1, v_now + interval '6 hours'),
    (k_week, 1, v_now + interval '8 days')
  ON CONFLICT (bucket) DO UPDATE SET used = public.ask_guide_usage.used + 1;
  RETURN 'ok';
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_ask_guide_request(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reserve_ask_guide_request(text, text) TO anon, authenticated;
