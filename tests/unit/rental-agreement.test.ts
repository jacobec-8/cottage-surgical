import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  acceptedViaLabel, agreementErrorMessage, agreementOf, agreementPageHref, agreementPending,
  driverLockMessage, handoverLockMessage, uuidOrNull, AGREEMENT_DRIVER_MSG, AGREEMENT_HANDOVER_MSG,
  type RentalAgreementState,
} from '../../src/lib/rentalAgreement.ts'
import { checkoutProblems } from '../../src/lib/formChecks/peopleChecks.ts'
import { dispatchErrorMessage } from '../../src/lib/dispatchErrors.ts'

const waiting: RentalAgreementState = { required: true, accepted_at: null, accepted_name: null, accepted_via: null, emailed_at: null, email_count: 0 }

test('a required, unaccepted agreement holds the hand-over; accepted or old orders do not', () => {
  assert.equal(agreementPending(waiting), true)
  assert.equal(agreementPending({ ...waiting, accepted_at: '2026-12-07T19:14:00Z', accepted_via: 'website' }), false)
  assert.equal(agreementPending({ ...waiting, required: false }), false)
  assert.equal(agreementPending(null), false)
})

test('the agreement reads the same as an object or a one-row list', () => {
  assert.equal(agreementOf([waiting]), waiting)
  assert.equal(agreementOf(waiting), waiting)
  assert.equal(agreementOf([]), null)
  assert.equal(agreementOf(undefined), null)
})

test('staff messages name the customer when known', () => {
  assert.equal(driverLockMessage('Maria Lopez'), 'Maria Lopez hasn’t accepted the rental agreement yet. You can assign a driver once it’s accepted.')
  assert.equal(driverLockMessage('  '), AGREEMENT_DRIVER_MSG)
  assert.equal(handoverLockMessage(null), AGREEMENT_HANDOVER_MSG)
  assert.equal(acceptedViaLabel('email_link'), 'from the emailed link')
  assert.equal(acceptedViaLabel('website'), 'on the website')
})

test('the database refusal becomes staff words, for drivers and the counter', () => {
  const raised = 'agreement_required: The customer hasn\'t accepted the rental agreement yet.'
  assert.equal(agreementErrorMessage(raised), AGREEMENT_DRIVER_MSG)
  assert.equal(agreementErrorMessage(raised, true), AGREEMENT_HANDOVER_MSG)
  assert.equal(agreementErrorMessage('payment_required: x'), null)
  assert.equal(dispatchErrorMessage({ message: raised }), AGREEMENT_DRIVER_MSG)
})

test('the agreement page link carries the pharmacy, and only UUIDs are read back', () => {
  assert.equal(agreementPageHref(null), '/rental-agreement')
  assert.equal(agreementPageHref('e1000000-0000-0000-0000-000000000001'), '/rental-agreement?location=e1000000-0000-0000-0000-000000000001')
  assert.equal(uuidOrNull('E1000000-0000-0000-0000-000000000001'), 'e1000000-0000-0000-0000-000000000001')
  assert.equal(uuidOrNull('nope'), null)
  assert.equal(uuidOrNull(null), null)
})

test('checkout needs the box ticked only when the cart has a rental', () => {
  const form = { full_name: 'Pat', phone: '', email: 'pat@example.com', line1: '', city: '', state: 'NY', zip: '', notes: '' }
  const unticked = checkoutProblems(form, 'pickup', true, { needed: true, accepted: false })
  assert.deepEqual(unticked, [{ field: 'agreement', message: 'Please accept the rental agreement to continue.' }])
  assert.deepEqual(checkoutProblems(form, 'pickup', true, { needed: true, accepted: true }), [])
  assert.deepEqual(checkoutProblems(form, 'pickup', true, { needed: false, accepted: false }), [])
  assert.deepEqual(checkoutProblems(form, 'pickup', true), [])
})
