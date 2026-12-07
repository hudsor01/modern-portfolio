import { expect, test, type Locator, type Page } from '@playwright/test'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { getOnly, settleTransitions } from './_helpers/settle'
import { foregroundContrasts } from './_helpers/contrast'
import { resolveColor } from './_helpers/style-probes'

/**
 * STATE-01 hover: one hover per role (CONTROL_HOVER, FIELD_STATE in
 * src/components/ui/control.ts) and none on static elements. Each case records
 * { backgroundColor, color, borderTopColor, boxShadow, transform } at rest, hovers, lets
 * transitions settle, and asserts exactly the role's contract: a property the contract does
 * not name must equal its resting value. Colours are compared with probe elements resolving
 * the same expression Tailwind emits (`color-mix(in oklab, var(--color-primary) 40%, transparent)`
 * for `/40`), never rgb literals. Hover skips mobile-chrome: (hover: hover) is false there, so
 * hover utilities never apply. Nothing is clicked or submitted; every page goes through getOnly.
 */

const DESKTOP = { width: 1440, height: 900 }
const CALCULATOR = '/tools/pipeline-coverage-calculator'

const PROPS = ['backgroundColor', 'color', 'borderTopColor', 'boxShadow', 'transform'] as const
type Prop = (typeof PROPS)[number]
type Snapshot = Record<Prop, string>

const mix = (token: string, percent: number) =>
  `color-mix(in oklab, var(${token}) ${percent}%, transparent)`

function skipMobile(projectName: string): void {
  test.skip(projectName === 'mobile-chrome', '(hover: hover) is false on the touch device')
}

async function snapshot(target: Locator): Promise<Snapshot> {
  return target.evaluate((el) => {
    const s = getComputedStyle(el)
    return {
      backgroundColor: s.backgroundColor,
      color: s.color,
      borderTopColor: s.borderTopColor,
      boxShadow: s.boxShadow,
      transform: s.transform,
    }
  })
}

async function open(page: Page, route: string): Promise<void> {
  await getOnly(page)
  await page.setViewportSize(DESKTOP)
  await page.goto(route)
  await page.waitForLoadState('networkidle')
  await settleTransitions(page)
}

/** Record rest, hover, settle, return both snapshots. */
async function hoverOver(page: Page, target: Locator): Promise<{ rest: Snapshot; hovered: Snapshot }> {
  await target.scrollIntoViewIfNeeded()
  await expect(target).toBeVisible()
  await page.mouse.move(0, 0)
  await settleTransitions(page)
  const rest = await snapshot(target)
  await target.hover()
  await settleTransitions(page)
  return { rest, hovered: await snapshot(target) }
}

/** Every property equals rest except those the role's contract names. */
function expectContract(rest: Snapshot, hovered: Snapshot, contract: Partial<Snapshot>): void {
  for (const prop of PROPS) {
    expect(hovered[prop], prop).toBe(contract[prop] ?? rest[prop])
  }
}

test.describe('hover states: one contract per role', () => {
  test.beforeEach(({}, testInfo) => skipMobile(testInfo.project.name))

  const PRIMARY_SITES: Array<{ name: string; route: string; locate: (page: Page) => Locator }> = [
    {
      name: 'header Let\'s Talk',
      route: '/',
      locate: (page) => page.locator('header').getByRole('link', { name: "Let's Talk" }),
    },
    {
      name: 'tool-card CTA',
      route: '/tools',
      locate: (page) => page.getByRole('link', { name: /^Open / }).first(),
    },
    {
      name: 'contact Send',
      route: '/contact',
      locate: (page) => page.locator('form button[type="submit"]'),
    },
  ]
  for (const site of PRIMARY_SITES) {
    test(`primary (${site.name}): fill to primary-hover, shadow unchanged`, async ({ page }) => {
      await open(page, site.route)
      const { rest, hovered } = await hoverOver(page, site.locate(page))
      expectContract(rest, hovered, {
        backgroundColor: await resolveColor(page, 'var(--color-primary-hover)'),
      })
    })
  }

  test('expanded (résumé Preview PDF): open is primary fill, open+hover primary-hover, primary-foreground text (HDR-02)', async ({
    page,
  }) => {
    await open(page, '/resume')
    const closed = page.locator('main').getByRole('button', { name: 'Preview PDF' })
    const closedHover = await hoverOver(page, closed)
    expectContract(closedHover.rest, closedHover.hovered, {
      backgroundColor: await resolveColor(page, 'var(--color-accent)'),
      color: await resolveColor(page, 'white'),
    })

    await closed.click()
    await page.mouse.move(0, 0)
    await settleTransitions(page)
    const opened = page.locator('main').getByRole('button', { name: 'Hide preview' })
    await expect(opened).toHaveAttribute('aria-expanded', 'true')
    const primary = await resolveColor(page, 'var(--color-primary)')
    const primaryHover = await resolveColor(page, 'var(--color-primary-hover)')
    const foreground = await resolveColor(page, 'var(--color-primary-foreground)')

    const rest = await snapshot(opened)
    expect(rest.backgroundColor).toBe(primary)
    expect(rest.color).toBe(foreground)
    expect(rest.borderTopColor).toBe(primary)
    for (const entry of await foregroundContrasts(opened, { ownTextOnly: true })) {
      expect(entry.ratio, `open: ${entry.text}`).toBeGreaterThanOrEqual(4.5)
    }

    const hovered = await hoverOver(page, opened)
    expectContract(hovered.rest, hovered.hovered, {
      backgroundColor: primaryHover,
      borderTopColor: primaryHover,
    })
    expect(hovered.hovered.color).toBe(foreground)
    for (const entry of await foregroundContrasts(opened, { ownTextOnly: true })) {
      expect(entry.ratio, `open+hover: ${entry.text}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('outline (hero Resume CTA): accent fill, white text', async ({ page }) => {
    await open(page, '/')
    const cta = page.locator('main a[data-slot="button"]', { hasText: 'Resume' }).first()
    const { rest, hovered } = await hoverOver(page, cta)
    expectContract(rest, hovered, {
      backgroundColor: await resolveColor(page, 'var(--color-accent)'),
      color: await resolveColor(page, 'white'),
    })
  })

  test('muted (inactive header nav link): muted fill, foreground text', async ({ page }) => {
    await open(page, '/')
    const link = page.getByTestId('main-nav-list').locator('a:not([aria-current])').first()
    const { rest, hovered } = await hoverOver(page, link)
    expectContract(rest, hovered, {
      backgroundColor: await resolveColor(page, 'var(--color-muted)'),
      color: await resolveColor(page, 'var(--color-foreground)'),
    })
  })

  test('pill (calculator preset chip): primary/40 border, primary text', async ({ page }) => {
    await open(page, CALCULATOR)
    const chip = page.getByRole('button', { name: /^SMB \/ transactional/ })
    const { rest, hovered } = await hoverOver(page, chip)
    expectContract(rest, hovered, {
      borderTopColor: await resolveColor(page, mix('--color-primary', 40)),
      color: await resolveColor(page, 'var(--color-primary)'),
    })
  })

  test('pill (blog tag pill): primary/40 border, primary text', async ({ page, request }) => {
    test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
    await open(page, '/blog')
    const pill = page.locator('main button[aria-pressed="false"]').first()
    const { rest, hovered } = await hoverOver(page, pill)
    expectContract(rest, hovered, {
      borderTopColor: await resolveColor(page, mix('--color-primary', 40)),
      color: await resolveColor(page, 'var(--color-primary)'),
    })
  })

  for (const [name, href] of [
    ['LinkedIn', 'linkedin.com'],
    ['GitHub', 'github.com/hudsor01'],
  ] as const) {
    test(`tile (contact ${name}): primary/10 fill, primary/40 border`, async ({ page }) => {
      await open(page, '/contact')
      const tile = page.locator(`a[href*="${href}"]`).first()
      const { rest, hovered } = await hoverOver(page, tile)
      expectContract(rest, hovered, {
        backgroundColor: await resolveColor(page, mix('--color-primary', 10)),
        borderTopColor: await resolveColor(page, mix('--color-primary', 40)),
      })
    })
  }

  test('field (projects search Input): border to primary', async ({ page }) => {
    await open(page, '/projects')
    const input = page.locator('[data-slot="input"]').first()
    const { rest, hovered } = await hoverOver(page, input)
    expectContract(rest, hovered, {
      borderTopColor: await resolveColor(page, 'var(--color-primary)'),
    })
  })

  test('card (first project card): lifts, primary/40 border, deeper shadow', async ({ page }) => {
    await open(page, '/projects')
    const card = page.locator('article').first()
    const { rest, hovered } = await hoverOver(page, card)
    expect(rest.transform).toBe('none')
    expect(hovered.transform).not.toBe('none')
    expect(hovered.boxShadow).not.toBe(rest.boxShadow)
    expect(hovered.borderTopColor).toBe(await resolveColor(page, mix('--color-primary', 40)))
    expect(hovered.backgroundColor).toBe(rest.backgroundColor)
    expect(hovered.color).toBe(rest.color)
  })
})

test.describe('hover states: static elements stay inert', () => {
  test.beforeEach(({}, testInfo) => skipMobile(testInfo.project.name))

  test('project-stats tiles do not react', async ({ page }) => {
    await open(page, '/projects')
    // All four tiles, "Case Studies" included (it carries no data-stat).
    const tiles = page.getByTestId('project-stat-tile')
    await expect(tiles).toHaveCount(4)
    for (let i = 0; i < 4; i += 1) {
      const { rest, hovered } = await hoverOver(page, tiles.nth(i))
      expectContract(rest, hovered, {})
    }
  })

  test('churn-retention tech chips do not react', async ({ page }) => {
    await open(page, '/projects/churn-retention')
    const chips = page.locator('span.bg-muted\\/50')
    await expect(chips).toHaveCount(12)
    for (const index of [0, 5, 11]) {
      const { rest, hovered } = await hoverOver(page, chips.nth(index))
      expectContract(rest, hovered, {})
    }
  })

  test('certification badges do not react', async ({ page }) => {
    await open(page, '/about')
    // The heading's nearest section is CertificationsSection; the outer about band also
    // contains the heading, and its other flex-wrap rows held 15 more spans.
    const section = page
      .getByRole('heading', { name: 'Certifications & Recognition' })
      .locator('xpath=ancestor::section[1]')
    // Three certifications x four skill badges each (CERTIFICATIONS in src/app/about/page.tsx).
    const badges = section.locator('[data-slot="card"] .flex-wrap > span')
    await expect(badges).toHaveCount(12)
    for (const index of [0, 4, 8, 11]) {
      const { rest, hovered } = await hoverOver(page, badges.nth(index))
      expectContract(rest, hovered, {})
    }
  })
})
