import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { functionBody, latestFunctions, openTo } from './schemaText.ts'

// 159: every rental needs the customer to accept the rental agreement. These read the
// schema (latest definition wins), so a later rebuild that drops the rule fails here.

const MIGRATION = '159_rental_agreement.sql'
const SQL = readFileSync(join(import.meta.dirname, '..', '..', 'supabase', 'migrations', MIGRATION), 'utf8')
const WRAPPERS = ['submit_rental_request_once', 'create_stripe_rental_checkout_once', 'create_stripe_cart_checkout_once']

test('each website checkout refuses a rental without the tick, before it claims its key', () => {
  for (const name of WRAPPERS) {
    const body = functionBody(name)
    const refuse = body.indexOf("'agreement_required'")
    assert.ok(refuse > 0 && refuse < body.indexOf('_claim_save('), name)
    assert.match(body, /\(p_fulfillment->>'agreement_accepted'\) IS DISTINCT FROM 'true'/, name)
    assert.match(body, /set_config\('app\.rental_agreement', 'website', true\)/, name)
    assert.match(body, /SET search_path TO 'public' AS/, name)
    assert.deepEqual(openTo(name, ['anon', 'authenticated']), ['anon', 'authenticated'], name)
  }
})

test('the customer\'s page functions are public; the staff resend is for signed-in staff; the rest is internal', () => {
  for (const name of ['rental_agreement_terms', 'rental_agreement_for_link', 'accept_rental_agreement']) {
    assert.deepEqual(openTo(name, ['PUBLIC', 'anon', 'authenticated']), ['anon', 'authenticated'], name)
  }
  assert.deepEqual(openTo('send_rental_agreement', ['PUBLIC', 'anon', 'authenticated']), ['authenticated'])
  for (const name of ['rental_agreement_body', 'website_base_url', 'create_rental_agreement', '_queue_rental_agreement_email',
    'email_new_rental_agreement', 'guard_unaccepted_agreement_handover']) {
    assert.deepEqual(openTo(name, ['PUBLIC', 'anon', 'authenticated']), [], name)
  }
  for (const [name, d] of latestFunctions()) {
    if (d.file === MIGRATION) assert.match(d.body, /SET search_path TO 'public'/, name)
  }
})

test('staff never get the private link', () => {
  const grant = /GRANT SELECT \(([^)]*)\)\s+ON public\.rental_agreements TO authenticated/.exec(SQL)
  assert.ok(grant, 'staff read named columns only')
  assert.doesNotMatch(grant[1], /\btoken\b/)
  assert.match(SQL, /REVOKE ALL ON public\.rental_agreements FROM PUBLIC, anon, authenticated;/)
  assert.match(SQL, /CREATE POLICY customer_email_outbox_hide_agreement_links ON public\.customer_email_outbox\s+AS RESTRICTIVE FOR SELECT TO authenticated\s+USING \(event_key NOT LIKE 'rental\\_agreement\\_%'\)/)
})

test('the email button still has its place in the branded order email', () => {
  const marker = /c_details CONSTANT text := '([^']+)'/.exec(functionBody('_queue_rental_agreement_email'))![1]
  assert.ok(functionBody('queue_customer_status_email').includes(marker), 'the order details table the button goes above')
  // A fresh event key each time, so "Email again" queues a new email instead of replacing a sent one.
  assert.ok(functionBody('_queue_rental_agreement_email').includes("'rental_agreement_' || (v_count + 1)"))
})

test('nothing is handed over while the agreement waits; return pickups and system work are not held', () => {
  const guard = functionBody('guard_unaccepted_agreement_handover')
  assert.match(guard, /IF auth\.uid\(\) IS NULL THEN RETURN NULL; END IF;/)
  assert.match(guard, /a\.required AND a\.accepted_at IS NULL/)
  assert.match(guard, /v_leg = 'delivery' AND \(v_driver IS NOT NULL OR v_status IN \('scheduled', 'en_route', 'completed'\)\)/)
  assert.match(guard, /v_leg = 'pickup' AND NOT v_driver_needed AND v_status = 'completed'/)
  assert.match(SQL, /CREATE CONSTRAINT TRIGGER zz_agreement_before_handover_new AFTER INSERT ON public\.deliveries\s+DEFERRABLE INITIALLY DEFERRED/)
  assert.match(SQL, /CREATE CONSTRAINT TRIGGER zz_agreement_before_handover_change AFTER UPDATE ON public\.deliveries\s+DEFERRABLE INITIALLY DEFERRED/)
})

test('only a signed-out website checkout counts as the customer\'s tick', () => {
  assert.match(functionBody('create_rental_agreement'), /current_setting\('app\.rental_agreement', true\) = 'website' AND auth\.uid\(\) IS NULL/)
})

test('rentals before 159 are not held, and only rentals get an agreement', () => {
  assert.match(SQL, /INSERT INTO public\.rental_agreements \(order_id, required\)\s+SELECT o\.id, false FROM public\.rental_orders o\s+WHERE o\.order_type = 'rental'/)
  assert.match(SQL, /CREATE TRIGGER zz_rental_agreement_row AFTER INSERT ON public\.rental_orders\s+FOR EACH ROW WHEN \(NEW\.order_type = 'rental'\)/)
})
