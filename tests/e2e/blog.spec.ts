import { expect, test } from '@playwright/test'

// The blog runs on the read-only catalog fixture: Playwright Wheelchair ($125
// delivery rental) is the wheelchair topic's item; no Unna boot is stocked.

test('the blog home lists every topic with its guides and is linked from the top bar', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('navigation', { name: 'Shop' }).getByRole('link', { name: 'Blog', exact: true }).click()
  await expect(page).toHaveURL(/\/blog$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Blog' })).toBeVisible()

  for (const label of ['Hospital Beds', 'Lift Chairs', 'Hoyer Lifts', 'Wheelchairs', 'Rollators', 'Wound Care', 'Compression Stockings', 'Bath Benches', 'Unna Boots']) {
    await expect(page.getByRole('heading', { level: 2, name: label })).toBeVisible()
  }
  const wheelchairs = page.locator('section#wheelchairs')
  await expect(wheelchairs.getByRole('link', { name: /min read/ })).toHaveCount(3)
  // a shop link appears only for topics the catalog carries
  await expect(wheelchairs.getByRole('link', { name: 'Shop wheelchairs' })).toHaveAttribute('href', '/?q=wheelchair')
  await expect(page.locator('section#unna-boots').getByRole('link', { name: 'Shop Unna boots' })).toHaveCount(0)
})

test('an article shows its guide, the live product, FAQs and search tags', async ({ page }) => {
  await page.goto('/blog/how-to-use-a-wheelchair')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Wheelchair')
  await expect(page).toHaveTitle(/How to Use a Wheelchair/)

  const aside = page.getByRole('complementary', { name: 'About this guide' })
  await expect(aside.getByRole('navigation', { name: 'On this page' })).toBeVisible()
  await expect(aside.getByRole('link', { name: 'Playwright Wheelchair' })).toHaveAttribute('href', '/product/playwright-wheelchair')
  await expect(aside).toContainText('$125')

  const questions = page.locator('#faq + div button')
  await expect(questions.first()).toHaveAttribute('aria-expanded', 'true')
  await questions.nth(1).click()
  await expect(questions.nth(1)).toHaveAttribute('aria-expanded', 'true')
  await expect(questions.first()).toHaveAttribute('aria-expanded', 'false')

  const tags = JSON.parse(await page.locator('script[type="application/ld+json"]').first().textContent() ?? '{}')
  const types = (tags['@graph'] as { '@type': string }[]).map((n) => n['@type'])
  expect(types).toEqual(expect.arrayContaining(['BlogPosting', 'BreadcrumbList', 'FAQPage']))

  await expect(page.getByRole('heading', { name: 'Related reading' })).toBeVisible()
})

test('a guide whose item is not in the shop offers a call instead of a product', async ({ page }) => {
  await page.goto('/blog/what-is-an-unna-boot')
  const aside = page.getByRole('complementary', { name: 'About this guide' })
  await expect(aside).toContainText('Questions about unna boots?')
  await expect(aside.getByRole('link', { name: 'Call (516) 367-9030' })).toHaveAttribute('href', 'tel:+15163679030')
})
