import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatPhone, phoneHref } from '../../src/lib/phoneDisplay.ts'

test('ten US digits read as 704-555-0142, whatever way they were typed', () => {
  assert.equal(formatPhone('7045550142'), '704-555-0142')
  assert.equal(formatPhone('(704) 555-0142'), '704-555-0142')
  assert.equal(formatPhone('704.555.0142'), '704-555-0142')
  assert.equal(formatPhone(' 704 555 0142 '), '704-555-0142')
})

test('a leading US country code is dropped from the display', () => {
  assert.equal(formatPhone('+1 704 555 0142'), '704-555-0142')
  assert.equal(formatPhone('17045550142'), '704-555-0142')
})

test('anything else is shown as typed, trimmed', () => {
  assert.equal(formatPhone('555-0142'), '555-0142')
  assert.equal(formatPhone('+44 20 7946 0958'), '+44 20 7946 0958')
  assert.equal(formatPhone('  ext 12 '), 'ext 12')
})

test('blank in, blank out', () => {
  assert.equal(formatPhone(null), '')
  assert.equal(formatPhone(undefined), '')
  assert.equal(formatPhone('   '), '')
})

test('tel links dial the digits, with +1 for US numbers', () => {
  assert.equal(phoneHref('(704) 555-0142'), 'tel:+17045550142')
  assert.equal(phoneHref('+1 704 555 0142'), 'tel:+17045550142')
  assert.equal(phoneHref('+44 20 7946 0958'), 'tel:+442079460958')
  assert.equal(phoneHref(''), null)
  assert.equal(phoneHref(null), null)
})
