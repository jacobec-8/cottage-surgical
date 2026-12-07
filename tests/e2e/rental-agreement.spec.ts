import { expect, test, type Page } from '@playwright/test'
import { mockCatalogReads, openPublicRoute, savedCartItem } from './publicFixture'

// Every rental needs the customer to accept the rental agreement (159).

const TEXT = 'This is a contract of renting only and not of sale. The rental agent is not responsible for accidents.'
const TOKEN = '0f1e2d3c-4b5a-4968-8776-655443322110'
const LOCATION = '6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'

type Sent = Array<Record<string, unknown>>

async function mockRpc(page: Page, name: string, reply: unknown | (() => unknown)): Promise<Sent> {
  const bodies: Sent = []
  await page.route(`**/rest/v1/rpc/${name}`, async (route) => {
    if (route.request().method() === 'POST') bodies.push(route.request().postDataJSON() ?? {})
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(typeof reply === 'function' ? (reply as () => unknown)() : reply),
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
    })
  })
  return bodies
}

test('a rental can\'t be sent until the agreement is ticked, and the link opens the agreement', async ({ page }) => {
  await mockCatalogReads(page)
  const sent = await mockRpc(page, 'submit_rental_request_once', { ok: true, order_no: 4400 })
  await page.addInitScript((item) => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    localStorage.setItem('cs_cart_v1', JSON.stringify([item]))
  }, savedCartItem('rent'))
  await openPublicRoute(page, '/checkout')
  await page.getByText('Delivered to your address.', { exact: true }).click()
  await page.getByText('Pay by Phone', { exact: true }).click()
  await page.getByPlaceholder('Full name').fill('Pat Renter')
  await page.getByPlaceholder('Phone').fill('5165550100')
  await page.getByPlaceholder('Email').fill('pat@example.com')
  await page.getByPlaceholder('Delivery address').fill('2 Oak St')
  await page.getByPlaceholder('City').fill('Melville')
  await page.getByPlaceholder('ZIP').fill('11747')

  const box = page.getByRole('checkbox', { name: /I have read and agree/ })
  await expect(page.getByRole('link', { name: 'rental agreement', exact: true })).toHaveAttribute('href', '/rental-agreement')
  await expect(page.getByRole('link', { name: 'rental agreement', exact: true })).toHaveAttribute('target', '_blank')
  await page.getByRole('button', { name: 'Submit Request' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Please accept the rental agreement to continue.' })).toBeVisible()
  await expect(box).toHaveAttribute('aria-invalid', 'true')
  expect(sent).toHaveLength(0)

  await box.check()
  await page.getByRole('button', { name: 'Submit Request' }).click()
  await expect(page.getByText('Request received: #4400', { exact: true })).toBeVisible()
  expect(sent).toHaveLength(1)
  expect(sent[0].p_fulfillment).toMatchObject({ agreement_accepted: true })
})

test('a purchase-only cart shows no agreement', async ({ page }) => {
  await mockCatalogReads(page)
  await page.addInitScript((item) => localStorage.setItem('cs_cart_v1', JSON.stringify([item])), savedCartItem('purchase'))
  await openPublicRoute(page, '/checkout')
  await expect(page.getByPlaceholder('Full name')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /I have read and agree/ })).toHaveCount(0)
})

test('the agreement has its own page, naming the pharmacy, and a footer link', async ({ page }) => {
  const asked = await mockRpc(page, 'rental_agreement_terms', { text: TEXT, agent: 'Woodbury Pharmacy' })
  await openPublicRoute(page, `/rental-agreement?location=${LOCATION}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Rental Agreement' })).toBeVisible()
  await expect(page.getByText('This is a contract of renting only and not of sale.', { exact: true })).toBeVisible()
  await expect(page.getByText('The rental agent is not responsible for accidents.', { exact: true })).toBeVisible()
  await expect(page.getByText('Woodbury Pharmacy', { exact: true })).toBeVisible()
  expect(asked[0]).toEqual({ p_location_id: LOCATION })
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Rental Agreement' })).toHaveAttribute('href', '/rental-agreement')
})

test('the emailed link lets the customer accept, once', async ({ page }) => {
  let accepted: string | null = null
  await mockRpc(page, 'rental_agreement_for_link', () => ({
    ok: true, order_no: 57, status: 'open', location_id: LOCATION, agent: 'Hauppauge Pharmacy',
    monthly_rate: 50, accepted_at: accepted, items: ['Companion wheelchair'],
  }))
  const accepts = await mockRpc(page, 'accept_rental_agreement', () => {
    accepted = '2026-12-07T19:14:00Z'
    return { ok: true, accepted_at: accepted }
  })
  await openPublicRoute(page, `/agreement/${TOKEN}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Rental agreement · Order #57' })).toBeVisible()
  await expect(page.getByText('Companion wheelchair, $50/mo · Hauppauge Pharmacy')).toBeVisible()
  await expect(page.getByRole('link', { name: 'rental agreement', exact: true })).toHaveAttribute('href', `/rental-agreement?location=${LOCATION}`)

  await page.getByRole('button', { name: 'Accept agreement' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Please accept the rental agreement to continue.' })).toBeVisible()
  expect(accepts).toHaveLength(0)

  await page.getByRole('checkbox', { name: /I have read and agree/ }).check()
  await page.getByRole('button', { name: 'Accept agreement' }).click()
  await expect(page.getByRole('status')).toContainText('You accepted the rental agreement on December 7, 2026.')
  expect(accepts).toEqual([{ p_token: TOKEN }])
  await expect(page.getByRole('button', { name: 'Accept agreement' })).toHaveCount(0)
})

test('a broken link says so', async ({ page }) => {
  await openPublicRoute(page, '/agreement/not-a-token')
  await expect(page.getByRole('heading', { level: 1, name: 'This link isn’t valid' })).toBeVisible()
})
