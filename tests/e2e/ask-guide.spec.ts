import { expect, test, type Page } from '@playwright/test'

// "Ask about your situation" on a guide. /api/ask-guide is answered by the
// test, so these runs never call the AI or spend its allowance.

const GUIDE = '/blog/how-to-use-a-hoyer-lift'

async function answerWith(page: Page, status: number, body: unknown) {
  const asked: unknown[] = []
  await page.route('**/api/ask-guide', async (route) => {
    asked.push(route.request().postDataJSON())
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  })
  return asked
}

test('a starter question opens the chat on this guide and shows the answer with a real item', async ({ page }) => {
  const asked = await answerWith(page, 200, {
    success: true,
    data: {
      answer: 'Yes, a Hoyer lift is made for this.\n- Check her weight against the lift and sling.\n- Ask her nurse to show you transfers.',
      items: [{ id: 'lift-1', name: 'Playwright Patient Lift', href: '/product/playwright-lift', rentHref: null, buyHref: null, stock: 'out-of-stock', prices: [] }],
    },
  })
  await page.goto(GUIDE)
  const side = page.getByRole('complementary', { name: 'About this guide' })
  const card = side.getByRole('region', { name: 'Ask about your situation' })
  await expect(card).toBeVisible()
  // On this page (one line), the equipment and the ask box are pinned together, in that order
  const pinned = side.getByTestId('guide-pinned')
  const parts = await pinned.locator(':scope > *').evaluateAll((els) => els.map((el) => el.querySelector('summary')?.getAttribute('aria-label') ?? el.querySelector('h2,b')?.textContent ?? ''))
  expect(parts).toEqual(['On this page', 'The equipment in this guide', 'Ask about your situation'])
  await expect(pinned.getByText('The equipment in this guide')).toBeVisible()
  await expect(pinned.getByRole('region', { name: 'Ask about your situation' })).toBeVisible()
  expect(await pinned.evaluate((el) => getComputedStyle(el).position)).toBe('sticky')

  const question = card.getByRole('button').first()
  const questionText = (await question.textContent()) ?? ''
  await question.click()

  const chat = page.getByRole('dialog', { name: 'Ask Cottage' })
  await expect(chat.getByRole('button', { name: 'This guide', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(chat).toContainText('Reading: How to Use a Hoyer Lift')
  await expect(chat).toContainText(questionText)
  await expect(chat).toContainText('Yes, a Hoyer lift is made for this.')
  await expect(chat.getByRole('listitem')).toHaveCount(2)
  await expect(chat.getByRole('link', { name: 'Playwright Patient Lift' })).toHaveAttribute('href', '/product/playwright-lift')
  await expect(chat).toContainText('not medical advice')
  expect(asked).toEqual([{ slug: 'how-to-use-a-hoyer-lift', turns: [{ role: 'user', content: questionText }] }])

  // "All equipment" goes back to the shop assistant as it was
  await chat.getByRole('button', { name: 'All equipment', exact: true }).click()
  await expect(chat.getByRole('textbox', { name: 'Ask about equipment' })).toBeVisible()
})

test('a limit or outage says so and keeps the question to try again', async ({ page }) => {
  await answerWith(page, 429, { success: false, error: 'You’re asking quickly. Give it a minute and try again.' })
  await page.goto(GUIDE)
  await page.getByRole('region', { name: 'Ask about your situation' }).getByRole('button', { name: 'Ask your own question' }).click()
  const chat = page.getByRole('dialog', { name: 'Ask Cottage' })
  const box = chat.getByRole('textbox', { name: 'Describe your situation' })
  await expect(box).toBeFocused()
  await box.fill('Will it fit under our bed?')
  await box.press('Enter')
  await expect(chat.getByRole('alert')).toContainText('Give it a minute')
  await expect(box).toHaveValue('Will it fit under our bed?')
})

test('pages that are not guides keep Ask Cottage exactly as it was', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Ask Cottage' }).click()
  const chat = page.getByRole('dialog', { name: 'Ask Cottage' })
  await expect(chat.getByRole('button', { name: 'This guide', exact: true })).toHaveCount(0)
  await expect(chat.getByRole('textbox', { name: 'Ask about equipment' })).toBeVisible()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the pinned bar opens the guide chat and the floating button stays out of the way', async ({ page }) => {
    await answerWith(page, 200, { success: true, data: { answer: 'Here is what to check.', items: [] } })
    await page.goto(GUIDE)
    await expect(page.getByRole('button', { name: 'Ask Cottage' })).toBeHidden()
    await page.getByRole('button', { name: 'Ask about this' }).click()
    const chat = page.getByRole('dialog', { name: 'Ask Cottage' })
    await expect(chat.getByRole('button', { name: 'This guide', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(chat.getByRole('button', { name: /\?$/ })).toHaveCount(3)
    // closing returns focus to the button that opened it
    await chat.getByRole('button', { name: 'Close equipment assistant' }).click()
    await expect(page.getByRole('button', { name: 'Ask about this' })).toBeFocused()
  })
})

test('in a long guide the equipment and the ask box are in view from the top and deep down', async ({ page }) => {
  await page.goto('/blog/how-to-use-a-hospital-bed')
  const pinned = page.getByTestId('guide-pinned')
  const toc = pinned.locator('summary[aria-label="On this page"]')
  // at the top of the page the equipment is already showing, right under the one-line contents
  await expect(pinned.getByText('The equipment in this guide')).toBeInViewport()
  // deep in the article the column is pinned: the button and the ask box are in view
  await page.evaluate(() => window.scrollTo(0, 3000))
  await expect(pinned.getByRole('link', { name: 'View equipment' })).toBeInViewport()
  await expect(pinned.getByRole('heading', { name: 'Ask about your situation' })).toBeInViewport()
  // the one line names the section being read and opens into the full list
  await expect(toc).not.toContainText('Know your hand control')
  await toc.click()
  await expect(pinned.getByRole('navigation', { name: 'On this page' }).getByRole('link')).toHaveCount(11)
})
