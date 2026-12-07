import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { latestFunctions, schemaFiles } from './schemaText.ts'

// 158: the http extension lives in the extensions schema, out of the API's reach.
// Every function that calls it must look there.

const ROOT = join(import.meta.dirname, '..', '..')
const MIGRATION = readFileSync(join(ROOT, 'supabase/migrations/158_http_out_of_public.sql'), 'utf8')
const CALLS_HTTP = /(?<![\w.])http\s*\(\(|\bhttp_(get|post|put|patch|delete|head)\s*\(/i

test('158 reinstalls http in the extensions schema when it sits in public', () => {
  assert.match(MIGRATION, /WHERE e\.extname = 'http' AND n\.nspname = 'public'/)
  assert.match(MIGRATION, /DROP EXTENSION http;\s+CREATE EXTENSION http WITH SCHEMA extensions;/)
  assert.doesNotMatch(MIGRATION, /CASCADE/i)
})

test('no schema file installs http in public any more', () => {
  for (const { file, sql } of schemaFiles()) {
    assert.doesNotMatch(sql, /CREATE EXTENSION[^;]*\bhttp\b[^;]*SCHEMA public/i, file)
  }
})

test('every function that calls http looks in the extensions schema and runs as owner', () => {
  const callers = [...latestFunctions()].filter(([name, d]) => !name.startsWith('http') && CALLS_HTTP.test(d.body))
  assert.ok(callers.length >= 10, `expected the payment and email functions, found ${callers.length}`)
  for (const [name, d] of callers) {
    assert.match(d.body, /SET search_path TO 'public', 'extensions'/, name)
    assert.match(d.body, /SECURITY DEFINER/, name)
    assert.doesNotMatch(d.body, /public\.http\s*\(/, name)
  }
})
