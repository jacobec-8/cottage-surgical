import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TONE_TAB } from '../../src/lib/status.ts'
import { activeGroupOf, chipClass, groupActive, landingTab, listTabs, shownCount, tabOf, visibleTab, WAITING_ELSEWHERE } from '../../src/screens/orders/listTabs.ts'

const both = { canOrders: true, canRequests: true }
const loaded = { filter: null, requestsWaiting: 0, requestsFailed: false }

test('five tabs: Requests first, Active next, history after a divider', () => {
  const tabs = listTabs(both)
  assert.deepEqual(tabs.map((t) => t.label), ['Requests', 'Active', 'Closed', 'Cancelled', 'Unpaid'])
  assert.deepEqual(tabs.filter((t) => t.dividerBefore).map((t) => t.id), ['closed'])
})

test('staff see only the tabs their switches allow', () => {
  assert.deepEqual(listTabs({ canOrders: false, canRequests: true }).map((t) => t.id), ['requests'])
  assert.deepEqual(listTabs({ canOrders: true, canRequests: false }).map((t) => t.id), ['active', 'closed', 'cancelled', 'unpaid'])
  assert.deepEqual(listTabs({ canOrders: false, canRequests: false }), [])
})

test('every order status belongs to exactly one tab', () => {
  assert.equal(tabOf('requested'), 'requests')
  assert.equal(tabOf('pending_payment'), 'unpaid')
  assert.equal(tabOf('closed'), 'closed')
  assert.equal(tabOf('cancelled'), 'cancelled')
  for (const status of ['open', 'pending', 'scheduled', 'delivered', 'active', 'overdue', 'pickup_scheduled']) {
    assert.equal(tabOf(status), 'active', status)
  }
})

test('Active is split into Open, Scheduled and Pickup, and hides no order', () => {
  assert.equal(activeGroupOf('scheduled'), 'scheduled')
  assert.equal(activeGroupOf('pickup_scheduled'), 'pickup')
  for (const status of ['open', 'active', 'overdue', 'pending', 'delivered']) assert.equal(activeGroupOf(status), 'open', status)

  const rows = [{ id: 1, status: 'scheduled' }, { id: 2, status: 'active' }, { id: 3, status: 'open' }, { id: 4, status: 'delivered' }]
  const groups = groupActive(rows)
  assert.deepEqual(groups.map((g) => [g.label, g.rows.map((r) => r.id)]), [['Open', [2, 3, 4]], ['Scheduled', [1]]])
  assert.equal(groups.reduce((n, g) => n + g.rows.length, 0), rows.length)
})

test('a group with nothing in it has no heading', () => {
  assert.deepEqual(groupActive([]), [])
  assert.deepEqual(groupActive([{ status: 'pickup_scheduled' }]).map((g) => g.label), ['Pickup'])
})

test('Orders opens on Requests while any are waiting, otherwise on Active', () => {
  assert.equal(landingTab({ ...both, ...loaded, requestsWaiting: 2 }), 'requests')
  assert.equal(landingTab({ ...both, ...loaded }), 'active')
  assert.equal(landingTab({ ...both, ...loaded, filter: 'requests' }), 'requests', 'the old /requests link still lands on Requests')
})

test('the opening tab respects the staff switches', () => {
  assert.equal(landingTab({ ...loaded, canOrders: false, canRequests: true }), 'requests')
  assert.equal(landingTab({ ...loaded, canOrders: true, canRequests: false, filter: 'requests', requestsWaiting: 5, requestsFailed: true }), 'active')
})

test('only tabs with work to do show a number', () => {
  assert.equal(shownCount('requests', 2), 2)
  assert.equal(shownCount('requests', 0), null)
  assert.equal(shownCount('active', 3), 3)
  assert.equal(shownCount('active', 0), null)
  assert.equal(shownCount('unpaid', 1), 1)
  assert.equal(shownCount('closed', 13), null)
  assert.equal(shownCount('cancelled', 26), null)
})

test('the filled chip is the tab you are on', () => {
  assert.equal(chipClass('active', { selected: true, count: 3 }), TONE_TAB.gray.active)
  assert.equal(chipClass('closed', { selected: true, count: 13 }), TONE_TAB.gray.active)
  assert.equal(chipClass('requests', { selected: true, count: 0 }), TONE_TAB.gray.active)
  assert.equal(chipClass('closed', { selected: false, count: 13 }), TONE_TAB.gray.idle)
  assert.equal(chipClass('cancelled', { selected: false, count: 26 }), TONE_TAB.gray.idle)
})

test('Requests is yellow while any are waiting: solid when chosen, outlined from another tab', () => {
  assert.equal(chipClass('requests', { selected: true, count: 2 }), `${TONE_TAB.yellow.active} font-semibold`)
  assert.equal(chipClass('requests', { selected: false, count: 2 }), WAITING_ELSEWHERE)
  assert.match(WAITING_ELSEWHERE, /ring-amber-400/)
  assert.equal(chipClass('requests', { selected: false, count: 0 }), TONE_TAB.gray.idle)
})

test('Unpaid tints yellow only while it holds a checkout; Active is plain with its count', () => {
  assert.equal(chipClass('unpaid', { selected: false, count: 1 }), `${TONE_TAB.yellow.idle} font-medium`)
  assert.equal(chipClass('unpaid', { selected: false, count: 0 }), TONE_TAB.gray.idle)
  assert.equal(chipClass('unpaid', { selected: true, count: 1 }), `${TONE_TAB.yellow.active} font-semibold`)
  assert.equal(chipClass('active', { selected: false, count: 3 }), `${TONE_TAB.gray.idle} font-medium`)
})

test('requests that failed to load open first, so the failure is seen', () => {
  assert.equal(landingTab({ ...both, ...loaded, requestsFailed: true }), 'requests')
})

test('the list never sits on a tab the staff member cannot see', () => {
  const ordersOnly = listTabs({ canOrders: true, canRequests: false })
  assert.equal(visibleTab('requests', ordersOnly), 'active', 'Requests switched off while it was open')
  assert.equal(visibleTab('closed', ordersOnly), 'closed')
  assert.equal(visibleTab('active', listTabs({ canOrders: false, canRequests: true })), 'requests')
  assert.equal(visibleTab(null, listTabs(both)), null, 'still choosing where to open')
  assert.equal(visibleTab('active', []), null)
})
