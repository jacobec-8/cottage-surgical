import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { functionBody } from './schemaText.ts'

// 157: customers pay online or in store, nothing else. Orders once marked
// "paid delivery person" read as paid in store, and no screen says otherwise.

const ROOT = join(import.meta.dirname, '..', '..')
const MIGRATION = readFileSync(join(ROOT, 'supabase/migrations/157_no_delivery_person.sql'), 'utf8')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : []
  })
}

test('157 moves every old delivery-person order to in store', () => {
  assert.match(MIGRATION, /UPDATE public\.rental_orders\s+SET payment_preference = 'in_store'\s+WHERE payment_preference = 'on_delivery'/)
})

test('157 stops orders being saved as delivery person', () => {
  assert.match(MIGRATION, /ADD CONSTRAINT rental_orders_payment_preference_check CHECK \(payment_preference IN \('in_store', 'online'\)\)/)
  const trigger = functionBody('enforce_delivery_online_payment')
  assert.match(trigger, /IF NEW\.payment_preference = 'on_delivery' THEN\s+NEW\.payment_preference := 'in_store';/)
  assert.doesNotMatch(trigger, /payment_status = 'unpaid'/)
  assert.match(trigger, /SET search_path TO 'public'\s/)
})

test('157 leaves money records alone (they are append-only)', () => {
  assert.doesNotMatch(MIGRATION, /money_records/i)
})

test('no screen shows a delivery-person payment', () => {
  for (const file of sourceFiles(join(ROOT, 'src'))) {
    const text = readFileSync(file, 'utf8')
    assert.doesNotMatch(text, /delivery person/i, file)
    assert.doesNotMatch(text, /paid_on_delivery/, file)
  }
})
