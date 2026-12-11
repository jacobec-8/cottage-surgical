import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { functionBody, latestFunctions, openTo } from './schemaText.ts'

// 164: a driver can only start a stop on its day (store time). If it is going
// early, the store moves the date first. Reads the schema, so a later rebuild
// that drops the rule fails here.

const MIGRATION = '164_start_on_stop_day.sql'
const SQL = readFileSync(join(import.meta.dirname, '..', '..', 'supabase', 'migrations', MIGRATION), 'utf8')

test('start_delivery is redefined in 164 with its signature, security and search path unchanged', () => {
  assert.equal(latestFunctions().get('start_delivery')?.file, MIGRATION)
  assert.match(SQL, /CREATE OR REPLACE FUNCTION public\.start_delivery\(p_delivery_id uuid\)\s+RETURNS jsonb\s+LANGUAGE plpgsql\s+SECURITY DEFINER\s+SET search_path TO 'public'\s/)
  assert.doesNotMatch(SQL, /DROP FUNCTION/i)
  assert.deepEqual(openTo('start_delivery', ['PUBLIC', 'anon', 'authenticated']), ['authenticated'])
})

test('a stop dated after today in store time is refused with its date', () => {
  const body = functionBody('start_delivery')
  assert.match(body, /v_date > \(now\(\) AT TIME ZONE 'America\/New_York'\)::date/)
  assert.match(body, /'reason', 'not_stop_day', 'scheduled_date', v_date/)
})

test('the day check runs before anything changes, and the earlier rules stay', () => {
  const body = functionBody('start_delivery')
  const refuse = body.indexOf("'not_stop_day'")
  assert.ok(refuse > 0 && refuse < body.indexOf('UPDATE public.deliveries'))
  for (const reason of ['not_found', 'driver_only', 'no_driver', 'payment_required', 'address_required', 'unallocated', 'driver_busy', 'bad_state']) {
    assert.ok(body.includes(`'${reason}'`), reason)
  }
  assert.match(body, /set_config\('app\.section', 'delivery', true\)/)
})
