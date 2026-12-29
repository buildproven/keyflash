import { expect, test, type Page } from '@playwright/test'

const row = (keyword: string, searchVolume: number) => ({
  keyword,
  searchVolume,
  difficulty: 40,
  cpc: 1.5,
  competition: 'low',
  intent: 'informational',
})
/** Answer as the server does for someone signed in. */
const answer = (page: Page, status: number, body: object) =>
  page.route('**/api/keywords', route => route.fulfill({ status, json: body }))
const submit = (page: Page) =>
  page.locator('form button[type="submit"]').first().click()

test.beforeEach(({ page }) => page.goto('/search'))

test('shows results, says when they are samples, and exports them', async ({
  page,
}) => {
  await answer(page, 200, {
    data: [row('seo tools', 5400), row('keyword research', 900)],
    mockData: true,
    provider: 'Mock',
  })
  await page
    .getByRole('textbox', { name: 'Keywords' })
    .fill('seo tools\nkeyword research')
  await submit(page)
  const results = page.getByRole('region', { name: 'Search results' })
  await expect(results.getByText('seo tools').first()).toBeVisible()
  await expect(results.getByText('5,400').first()).toBeVisible()
  await expect(results.getByText(/mock|sample/i).first()).toBeVisible()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    results
      .getByRole('button', { name: /export/i })
      .first()
      .click(),
  ])
  expect(file.suggestedFilename()).toBe('keyflash-results.csv')
})

test('really refuses someone who is not signed in, and says why', async ({
  page,
}) => {
  await page.getByRole('textbox', { name: 'Keywords' }).fill('seo tools')
  await submit(page)
  await expect(page.getByText(/Please sign in/)).toBeVisible()
})

test('shows the reason when the server refuses', async ({ page }) => {
  await answer(page, 429, {
    error: 'Rate Limit Exceeded',
    message: 'Rate limit exceeded. Try again in 60 seconds.',
  })
  await page.getByRole('textbox', { name: 'Keywords' }).fill('seo tools')
  await submit(page)
  await expect(page.getByText(/Try again in 60 seconds/)).toBeVisible()
})

test('checks the keywords before sending them', async ({ page }) => {
  let sent = 0
  await page.route('**/api/keywords', route => {
    sent++
    return route.abort()
  })
  await submit(page) // empty: the browser itself stops it
  await expect(page.getByRole('textbox', { name: 'Keywords' })).toBeFocused()
  await page
    .getByRole('textbox', { name: 'Keywords' })
    .fill(Array.from({ length: 201 }, (_, i) => `k${i}`).join('\n'))
  await submit(page)
  await expect(page.getByText(/200 keywords/).last()).toBeVisible()
  expect(sent).toBe(0)
})
