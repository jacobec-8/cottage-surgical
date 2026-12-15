import { test } from 'node:test'
import assert from 'node:assert/strict'
import { functionBody, latestFunctions, openTo } from './schemaText.ts'

// 166: staff set the unit on every order by hand. Read from the schema (latest
// definition wins), so a later rebuild from an older copy that picks "the
// oldest unit" again fails here.

const OLDEST = /status\s*=\s*'available'\s*ORDER BY created_at LIMIT 1/

for (const name of ['create_staff_order', 'confirm_rental_request', 'allocate_line_item']) {
  test(`${name} is rebuilt in 166, keeps search_path public and never picks the oldest unit`, () => {
    assert.equal(latestFunctions().get(name)?.file, '166_unit_set_by_hand.sql')
    const body = functionBody(name)
    assert.match(body, /SET search_path TO 'public'\s/)
    assert.doesNotMatch(body, OLDEST)
  })
}

test('New Order refuses a unit-tracked piece without its unit, before anything is written', () => {
  const body = functionBody('create_staff_order')
  const needed = body.indexOf("'unit_needed'")
  assert.ok(needed > 0)
  assert.ok(needed < body.indexOf('INSERT INTO public.rental_orders'))
  assert.ok(body.indexOf('_chosen_unit_refusal') < body.indexOf('INSERT INTO public.rental_orders'))
})

test('accepting a request takes the units and checks them before it changes anything', () => {
  const body = functionBody('confirm_rental_request')
  assert.match(body, /p_units jsonb DEFAULT NULL/)
  const check = body.indexOf("'unit_needed'")
  assert.ok(check > 0 && check < body.indexOf('DELETE FROM public.rental_line_items'))
  assert.ok(check < body.indexOf('INSERT INTO public.deliveries'))
})

test('who may call the unit functions', () => {
  const roles = ['PUBLIC', 'anon', 'authenticated']
  assert.deepEqual(openTo('confirm_rental_request', roles), ['authenticated'])
  assert.deepEqual(openTo('find_order_unit', roles), ['authenticated'])
  assert.deepEqual(openTo('order_unit_choices', roles), ['authenticated'])
  assert.deepEqual(openTo('_chosen_unit_refusal', roles), [])
  assert.deepEqual(openTo('reserve_equipment_unit', roles), [], 'the oldest-unit picker is closed to logins')
})
