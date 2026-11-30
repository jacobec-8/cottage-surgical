import { expect, test } from '@playwright/test'

// The browser suite runs with no SUPABASE_SERVICE_ROLE_KEY (playwright.config.ts),
// which is how production runs until the key is added: single sign-on is off.
// The signed-in flow needs the real identity pool and a Supabase project, so
// it is proven by hand, not here.

test('without the service-role key the sign-in page offers no single sign-on', async ({ page }) => {
  await page.goto('/admin-login')
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign In', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Single sign-on' })).toHaveCount(0)
})

test('without the key both single sign-on routes answer "not available" and set nothing', async ({ request }) => {
  for (const path of ['/auth/house/start', '/auth/house/callback?code=abc&state=def']) {
    const response = await request.get(path, { maxRedirects: 0, headers: { cookie: 'house_signin_flow=x' } })
    expect(response.status(), path).toBe(404)
    expect(await response.text(), path).toBe('Single sign-on is not available.')
    expect(response.headers()['location'], path).toBeUndefined()
    expect(response.headers()['set-cookie'], path).toBeUndefined()
  }
})

test('a failed single sign-on shows our own wording, never text from the address', async ({ page }) => {
  // The sign-in form's own message line (the framework keeps another alert for route changes).
  const message = page.locator('form [role="alert"]')
  await page.goto('/admin-login?sso=no_staff')
  await expect(message).toHaveText(/No active staff login uses your single sign-on email address/)

  await page.goto('/admin-login?sso=%3Cb%3Ehello%3C%2Fb%3E')
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible()
  await expect(message).toHaveCount(0)
  await expect(page.getByText('hello')).toHaveCount(0)
})
