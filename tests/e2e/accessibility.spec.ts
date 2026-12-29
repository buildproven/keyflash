import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

/** Every page, light and dark, phone and desktop: no accessibility faults. */
const axe = readFileSync('node_modules/axe-core/axe.min.js', 'utf8')

for (const path of ['/', '/search'])
  for (const colorScheme of ['light', 'dark'] as const)
    for (const width of [375, 1280])
      test(`${path} ${colorScheme} ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 })
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        const found = await page.evaluate(
          `${axe};axe.run().then(r => r.violations.map(v => v.id + ': ' + v.nodes[0].html.slice(0, 120)))`
        )
        expect(found).toEqual([])
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        )
        expect(overflow).toBeLessThanOrEqual(0)
      })
