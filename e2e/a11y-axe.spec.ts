import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import { firstPostHref } from './_helpers/blog'
import { databaseAvailable, NEEDS_DATABASE } from './_helpers/database'
import { PROJECT_SLUGS_ON_DISK } from './_helpers/project-slugs'
import { getOnly, settlePage, settleTransitions } from './_helpers/settle'
import { routeGroup, sitemapPaths } from './_helpers/sitemap'

/**
 * Phase 11 axe gate (A11Y-01, A11Y-02, A11Y-06).
 *
 * Runs axe (wcag2a, wcag21a, wcag2aa, wcag21aa, wcag22aa, best-practice) on all 14
 * audited pages at 1440x900 and 390x844 and requires zero violations. No
 * rules are disabled and nothing is left out of any scan. Interactive states
 * (mobile menu, category listbox, contact focus/error) and a hover/focus
 * contrast pass are covered too. Every non-GET request is aborted, so the
 * contact tests can never send email or write to the database.
 *
 * `wcag21a` adds exactly one rule in axe 4.14.1, label-content-name-mismatch
 * (WCAG 2.5.3), guarded by src/lib/__tests__/axe-wcag21a-rule.test.ts. Extra
 * describes scan /resume/view, every case study, and every published post and
 * category page from the sitemap (D-09, D-14).
 */

const TAGS = ['wcag2a', 'wcag21a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']

const BLOG_POST = '__first_blog_post__'
const PAGES = [
  '/',
  '/about',
  '/projects',
  '/projects/revenue-kpi',
  '/projects/deal-funnel',
  '/blog',
  BLOG_POST,
  '/contact',
  '/resume',
  '/tools',
  '/tools/pipeline-coverage-calculator',
  '/tools/revops-maturity-scorecard',
  '/privacy',
  '/contact/sent',
  '/this-page-does-not-exist',
]

const DESKTOP = { width: 1440, height: 900 }
const MOBILE = { width: 390, height: 844 }
const VIEWPORTS = [DESKTOP, MOBILE]

type AxeResults = Awaited<ReturnType<AxeBuilder['analyze']>>

function violations(results: AxeResults) {
  return results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    targets: v.nodes.map((n) => n.target.join(' ')),
  }))
}

type ProbeFailure = { className: string; state: string; violations: unknown }

/**
 * Puts one probe into a state (`enter`), then runs axe's colour-contrast rule on it.
 * Returns false when the state could not be applied (recorded as `<state>-not-applied`).
 */
async function checkContrastInState(
  page: Page,
  sel: string,
  className: string,
  state: 'hover' | 'focus',
  enter: () => Promise<void>,
  failures: ProbeFailure[],
): Promise<boolean> {
  try {
    await enter()
  } catch (error) {
    failures.push({ className, state: `${state}-not-applied`, violations: String(error).split('\n')[0] })
    return false
  }
  await settleTransitions(page)
  const results = await new AxeBuilder({ page }).include(sel).withRules(['color-contrast']).analyze()
  if (results.violations.length > 0) {
    failures.push({ className, state, violations: violations(results) })
  }
  return true
}

async function settle(page: Page, path: string) {
  await settlePage(page)
  if (path === '/projects') {
    await page.locator('button[role="combobox"]').first().waitFor({ state: 'visible' })
  }
}

async function resolve(page: Page, path: string): Promise<string> {
  if (path !== BLOG_POST) return path
  test.skip(!(await databaseAvailable(page.request)), NEEDS_DATABASE)
  return firstPostHref(page)
}

test.describe.configure({ mode: 'parallel' })

test.describe('axe: 14 pages', () => {
  for (const viewport of VIEWPORTS) {
    test.describe(`@${viewport.width}`, () => {
      test.use({ viewport })
      for (const path of PAGES) {
        test(`${path} @${viewport.width}`, async ({ page }, testInfo) => {
          test.skip(testInfo.project.name !== 'chromium', 'axe gate runs once, in Chromium')
          await getOnly(page)
          const target = await resolve(page, path)
          await page.goto(target, { waitUntil: 'load' })
          await settle(page, target)
          const results = await new AxeBuilder({ page }).withTags(TAGS).analyze()
          expect(violations(results), `${target} @${viewport.width}`).toEqual([])
        })
      }
    })
  }
})

test.describe('axe: résumé view and case studies', () => {
  const routes = ['/resume/view', ...PROJECT_SLUGS_ON_DISK.map((slug) => `/projects/${slug}`)]
  for (const viewport of VIEWPORTS) {
    test.describe(`@${viewport.width}`, () => {
      test.use({ viewport })
      for (const path of routes) {
        test(`${path} @${viewport.width}`, async ({ page }, testInfo) => {
          test.skip(testInfo.project.name !== 'chromium', 'axe gate runs once, in Chromium')
          await getOnly(page)
          await page.goto(path, { waitUntil: 'load' })
          await settle(page, path)
          const results = await new AxeBuilder({ page }).withTags(TAGS).analyze()
          expect(violations(results), `${path} @${viewport.width}`).toEqual([])
        })
      }
    })
  }

  // Routes come from disk like every other e2e spec; the catalog (showcaseProjects) equals
  // these directories by src/data/__tests__/project-client-labels.test.ts.
  test('the case-study scan covers every project route on disk', () => {
    expect(PROJECT_SLUGS_ON_DISK.length).toBeGreaterThan(0)
    expect(routes).toHaveLength(PROJECT_SLUGS_ON_DISK.length + 1)
  })
})

const POST_GROUPS = 8
const POST_MAX_PER_GROUP = 12
// Per page per viewport: goto + settle + full-tag axe, with headroom for a slow CI runner.
const POST_PAGE_BUDGET_MS = 30_000

async function postAndCategoryPaths(request: Parameters<typeof sitemapPaths>[0]): Promise<string[]> {
  const all = await sitemapPaths(request)
  return [...new Set(all.filter((p) => /^\/blog\/[^/]+$/.test(p) || /^\/blog\/category\/[^/]+$/.test(p)))].sort()
}

test.describe('axe: every published post and category page', () => {
  test('the post scan covers every sitemap post and category', async ({ request }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'axe gate runs once, in Chromium')
    test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
    const paths = await postAndCategoryPaths(request)
    expect(paths.length).toBeGreaterThan(0)
    expect(paths.length).toBeLessThanOrEqual(POST_GROUPS * POST_MAX_PER_GROUP)
    const seen = Array.from({ length: POST_GROUPS }, (_, i) => routeGroup(paths, i, POST_GROUPS)).flat()
    expect([...seen].sort()).toEqual(paths)
  })

  for (let i = 0; i < POST_GROUPS; i += 1) {
    test(`posts and categories group ${i + 1}/${POST_GROUPS}`, async ({ page, request }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'axe gate runs once, in Chromium')
      test.skip(!(await databaseAvailable(request)), NEEDS_DATABASE)
      const paths = await postAndCategoryPaths(request)
      const group = routeGroup(paths, i, POST_GROUPS)
      // Every page is loaded, settled and scanned at each viewport: the budget scales with the group.
      test.setTimeout(POST_PAGE_BUDGET_MS * group.length * VIEWPORTS.length + POST_PAGE_BUDGET_MS)
      if (group.length === 0) {
        expect(paths.length).toBeLessThanOrEqual(i)
        return
      }
      console.log(`axe posts group ${i + 1}: ${group.length} pages`)
      await getOnly(page)
      const failures: { path: string; width: number; violations: ReturnType<typeof violations> }[] = []
      for (const path of group) {
        for (const viewport of VIEWPORTS) {
          await page.setViewportSize(viewport)
          await page.goto(path, { waitUntil: 'load' })
          await settlePage(page)
          const found = violations(await new AxeBuilder({ page }).withTags(TAGS).analyze())
          if (found.length > 0) failures.push({ path, width: viewport.width, violations: found })
        }
      }
      expect(failures).toEqual([])
    })
  }
})

test.describe('axe: interactive states', () => {
  test('mobile menu open @390', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'axe gate runs once, in Chromium')
    await page.setViewportSize(MOBILE)
    await getOnly(page)
    await page.goto('/', { waitUntil: 'load' })
    await settle(page, '/')
    await page.getByRole('button', { name: 'Open menu' }).click()
    await expect(page.locator('#mobile-menu')).toBeVisible()
    const results = await new AxeBuilder({ page }).withTags(TAGS).analyze()
    expect(violations(results)).toEqual([])
  })

  test('projects category listbox open @1440', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'axe gate runs once, in Chromium')
    await page.setViewportSize(DESKTOP)
    await getOnly(page)
    await page.goto('/projects', { waitUntil: 'load' })
    await settle(page, '/projects')
    const combobox = page.getByRole('combobox', { name: 'Filter by category' })
    await expect(combobox).toHaveCount(1)
    await combobox.click()
    await page.keyboard.press('ArrowDown')
    await page.locator('[role="listbox"]').waitFor({ state: 'visible' })
    // Full-page scans while a Radix popover is open report aria-hidden-focus and
    // landmark artifacts of the modal state (everything outside is aria-hidden by
    // design), so the open-state scan is scoped to the listbox itself. The closed
    // state is covered by the full-page /projects scan above.
    const results = await new AxeBuilder({ page }).include('[role="listbox"]').withTags(TAGS).analyze()
    expect(violations(results)).toEqual([])
  })

  for (const viewport of VIEWPORTS) {
    test(`contact focus and error states @${viewport.width}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'axe gate runs once, in Chromium')
      await page.setViewportSize(viewport)
      const hits = await getOnly(page)
      await page.goto('/contact', { waitUntil: 'load' })
      await settle(page, '/contact')

      await page.getByLabel(/^name/i).focus()
      let results = await new AxeBuilder({ page }).withTags(TAGS).analyze()
      expect(violations(results), 'focused field').toEqual([])

      await page.getByRole('button', { name: /send message/i }).click()
      await expect(
        page.locator('[role="alert"], [aria-invalid="true"], :invalid').first()
      ).toBeVisible()
      results = await new AxeBuilder({ page }).withTags(TAGS).analyze()
      expect(violations(results), 'empty-submit error state').toEqual([])

      expect(hits.serverActions, 'no server action may reach the network').toBe(0)
    })
  }
})

// The PAGES loop scans /resume with the preview closed only; this block covers the PDF
// fallback panel in both locations (A11Y-09, D-09). At 1440 the panel only appears on the
// object's native error, which Playwright's headless engines never fire on their own.
test.describe('axe: résumé panel heading-order', () => {
  const CASES = [
    { width: 390, height: 844, path: '/resume/view', preview: false, name: 'View the résumé PDF' },
    { width: 390, height: 844, path: '/resume', preview: true, name: 'View the résumé PDF' },
    { width: 1440, height: 900, path: '/resume/view', preview: false, name: 'PDF preview unavailable' },
    { width: 1440, height: 900, path: '/resume', preview: true, name: 'PDF preview unavailable' },
  ]
  for (const c of CASES) {
    test(`${c.path}${c.preview ? ' (preview open)' : ''} @${c.width}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'axe gate runs once, in Chromium')
      await getOnly(page)
      await page.setViewportSize({ width: c.width, height: c.height })
      await page.goto(c.path)
      if (c.preview) {
        // A click before hydration does nothing: retry until the disclosure reports open.
        const toggle = page.getByRole('button', { name: /preview/i })
        await expect(async () => {
          if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
          await expect(toggle).toHaveAttribute('aria-expanded', 'true', { timeout: 500 })
        }).toPass({ timeout: 15_000 })
      }
      const heading = page.getByRole('heading', { name: c.name })
      if (c.width === 1440) {
        // PdfViewer attaches its native `error` listener in an effect, after hydration; the
        // server-rendered <object> is attached long before. Re-dispatch until the panel
        // appears (the listener is live then), bounded by toPass.
        const object = page.locator('object[type="application/pdf"]')
        await expect(async () => {
          await object.evaluate((el) => el.dispatchEvent(new Event('error')))
          await expect(heading).toBeVisible({ timeout: 500 })
        }).toPass({ timeout: 15_000 })
      }
      await expect(heading).toBeVisible()
      const results = await new AxeBuilder({ page }).withRules(['heading-order']).analyze()
      expect(violations(results)).toEqual([])
      // The panel's h2 carries `look-h3`: its typography must equal a real h3 beside it (margins are the component's own spacing).
      // Inject a reference h3 as the heading's sibling so both sit under the same cascade.
      const { heading: actual, h3: reference } = await heading.evaluate((el) => {
        const read = (node: Element) => {
          const s = getComputedStyle(node)
          return {
            fontSize: s.fontSize,
            fontWeight: s.fontWeight,
            lineHeight: s.lineHeight,
            fontFamily: s.fontFamily,
            letterSpacing: s.letterSpacing,
            color: s.color,
          }
        }
        const h3 = document.createElement('h3')
        h3.textContent = 'reference'
        el.parentElement?.appendChild(h3)
        const out = { heading: read(el), h3: read(h3) }
        h3.remove()
        return out
      })
      expect(actual).toEqual(reference)
      expect(actual.fontFamily).toContain('Playfair')
    })
  }
})

test.describe('axe: hover and focus contrast', () => {
  test.use({ viewport: DESKTOP })
  for (const path of PAGES) {
    test(`${path}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'axe gate runs once, in Chromium')
      test.setTimeout(300_000)
      await getOnly(page)
      const target = await resolve(page, path)
      await page.goto(target, { waitUntil: 'load' })
      await settle(page, target)

      const probes = await page.evaluate(() => {
        const re = /(^|\s)(hover|focus|focus-visible|group-hover):(bg|text)-/
        const seen = new Set<string>()
        const found: {
          n: number
          className: string
          group: boolean
          focusable: boolean
          hoverable: boolean
          inCard: boolean
        }[] = []
        for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
          const cls = typeof el.className === 'string' ? el.className : ''
          if (
            !cls ||
            !(
              re.test(cls) ||
              cls.includes('bg-accent') ||
              /(^|\s)bg-(primary\/8|secondary\/10)(\s|$)/.test(cls)
            )
          )
            continue
          if (!el.checkVisibility()) continue
          if (seen.has(cls)) continue
          seen.add(cls)
          const n = found.length
          el.setAttribute('data-axe-probe', String(n))
          const tag = el.tagName.toLowerCase()
          const focusable =
            ['a', 'button', 'input', 'select', 'textarea'].includes(tag) || el.tabIndex >= 0
          // Screen-reader-only elements (the skip link) have no hit area until focused,
          // so they are measured in the focus state only.
          const hoverable = !el.classList.contains('sr-only')
          found.push({
            n,
            className: cls,
            group: cls.includes('group-hover:'),
            focusable,
            hoverable,
            inCard: Boolean(el.closest('[data-slot="card"]:has(a[data-card-link])')),
          })
        }
        return found
      })

      expect(probes.length, `${target} has hover/focus probes`).toBeGreaterThan(0)
      if (path === '/projects' || path === '/') {
        expect(
          probes.some((p) => p.inCard),
          'a ProjectCard preview is in the hover sweep',
        ).toBe(true)
      }

      const failures: ProbeFailure[] = []
      for (const probe of probes) {
        const sel = `[data-axe-probe="${probe.n}"]`
        const el = page.locator(sel)
        // Inside a stretched card (project, blog index/category, related: a Card holding an
        // a[data-card-link]) the link's overlay covers the probe, so the pointer reaches the card
        // (the hover the visitor gets); hover that, not the covered element.
        const hoverTarget = probe.inCard
          ? el.locator('xpath=ancestor::*[@data-slot="card"][.//a[@data-card-link]][1]')
          : probe.group
            ? el.locator('xpath=ancestor-or-self::*[contains(@class,"group")][1]')
            : el
        if (probe.hoverable) {
          const applied = await checkContrastInState(
            page, sel, probe.className, 'hover', () => hoverTarget.first().hover({ timeout: 5000 }), failures,
          )
          if (!applied) continue
        }
        if (probe.focusable) {
          const applied = await checkContrastInState(
            page, sel, probe.className, 'focus', () => el.focus({ timeout: 5000 }), failures,
          )
          if (!applied) continue
        }
        await page.mouse.move(0, 0)
      }
      expect(failures).toEqual([])
    })
  }
})
