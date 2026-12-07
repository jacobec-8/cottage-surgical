import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  acceptedViaLabel, agreementErrorMessage, agreementOf, agreementPageHref, agreementPending,
  agreementBlocks, driverLockMessage, handoverLockMessage, uuidOrNull, AGREEMENT_DRIVER_MSG, AGREEMENT_HANDOVER_MSG,
  type AgreementBlock, type RentalAgreementState,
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

const AGREEMENT = "This is a contract of renting only and not of sale. The undersigned renter agrees that he has rented the item(s) herein described upon the express condition that it will at all times remain the property of the rental agent named above; that he has examined said item, found it to be in good condition and will return it in as good condition as when he received it, ordinary wear and tear excepted; that he will return at once to the rental agent any item not functioning normally; that he will pay promptly when due all charges which accrue because of this rental, including damages to said item. In the event the renter fails to return said item at the agreed time, or fails to abide by any of the other terms of this contract, the rental agent may repossess it without notice to the renter, and the rental agent is hereby released from all claims arising therefrom. All charges are based on the time item is in renter's possession whether in use or not. The rental agent is not responsible for accidents or injuries caused directly or indirectly in the use of the rented item."

const rejoin = (blocks: AgreementBlock[]) =>
  blocks.map((b) => (b.kind === 'list' ? [b.intro, ...b.items].join(' ') : b.text)).join(' ')

test('the agreement page lays the text out as an opening line, the renter\'s promises and one paragraph per sentence', () => {
  const blocks = agreementBlocks(AGREEMENT)
  assert.deepEqual(blocks.map((b) => b.kind), ['paragraph', 'list', 'paragraph', 'paragraph', 'paragraph'])
  assert.equal(blocks[0].kind === 'paragraph' && blocks[0].text, 'This is a contract of renting only and not of sale.')
  const list = blocks[1]
  assert.ok(list.kind === 'list')
  assert.equal(list.intro, 'The undersigned renter agrees')
  assert.equal(list.items.length, 4)
  assert.ok(list.items[0].startsWith('that he has rented the item(s)') && list.items[0].endsWith('named above;'))
  assert.equal(list.items[2], 'that he will return at once to the rental agent any item not functioning normally;')
  assert.ok(list.items[3].endsWith('including damages to said item.'))
  assert.equal(blocks[4].kind === 'paragraph' && blocks[4].text, 'The rental agent is not responsible for accidents or injuries caused directly or indirectly in the use of the rented item.')
})

test('the agreement layout keeps every word and mark exactly as stored', () => {
  assert.equal(rejoin(agreementBlocks(AGREEMENT)), AGREEMENT)
  const other = 'Rent is due monthly. Late items are charged; damage is charged; loss is charged.'
  assert.equal(rejoin(agreementBlocks(other)), other)
})

test('text without a list shape stays as plain paragraphs, and empty text shows nothing', () => {
  assert.deepEqual(agreementBlocks('One term only. Another term.'), [
    { kind: 'paragraph', text: 'One term only.' },
    { kind: 'paragraph', text: 'Another term.' },
  ])
  assert.deepEqual(agreementBlocks('   '), [])
  assert.deepEqual(agreementBlocks(null), [])
})
