// @vitest-environment node
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  CONTENT_HEAD_CHARS,
  contentHeadOf,
  fitKeywords,
  fitMetaDescription,
  fitStoredText,
  isBioBoilerplate,
  isLeadParagraph,
  isUsableSeoText,
  LEDE_MAX,
  MIN_SEO_TEXT_LENGTH,
  resolveMetaDescription,
  resolveExcerpt,
  normalizeStoredSeoText,
  proseParagraphs,
  resolvePostLede,
  seoTextNeedsDerivation,
  truncateAtBoundary,
  STORED_TEXT_LIMITS,
  stripMarkdownToPlain,
} from '../blog-excerpt'
import { blogPosts } from '@/db/schema'

const BIO =
  'I spent six years in the Texas Army National Guard before moving into revenue operations and never looked back.'

describe('isBioBoilerplate', () => {
  it('flags the author-bio opener', () => {
    expect(isBioBoilerplate(BIO)).toBe(true)
    expect(isBioBoilerplate('I served in the National Guard for six years')).toBe(true)
  })

  it('flags a mention inside the first 160 chars', () => {
    expect(isBioBoilerplate('Lessons from the Texas Army National Guard apply to pipelines.')).toBe(
      true
    )
  })

  it('does not flag a late mention', () => {
    const text = `Pipeline reviews fail when ${'x'.repeat(200)} Texas Army National Guard`
    expect(isBioBoilerplate(text)).toBe(false)
  })

  it('treats empty input as replaceable', () => {
    expect(isBioBoilerplate('')).toBe(true)
    expect(isBioBoilerplate(null)).toBe(true)
    expect(isBioBoilerplate(undefined)).toBe(true)
    expect(isBioBoilerplate('   ')).toBe(true)
  })

  it('does not flag normal excerpts', () => {
    expect(isBioBoilerplate('Forecasts miss because stages are fiction.')).toBe(false)
  })
})

describe('isLeadParagraph', () => {
  it('applies the 40-character floor', () => {
    expect(isLeadParagraph('a'.repeat(39))).toBe(false)
    expect(isLeadParagraph('a'.repeat(40))).toBe(true)
    expect(isLeadParagraph('a'.repeat(41))).toBe(true)
  })

  it('rejects a bio opener', () => {
    expect(isLeadParagraph(BIO.slice(0, 60))).toBe(false)
    expect(isLeadParagraph(BIO)).toBe(false)
  })

  it('rejects text with no letter or number', () => {
    expect(isLeadParagraph('…'.repeat(50))).toBe(false)
  })

  it('accepts a sentence of words and digits', () => {
    expect(isLeadParagraph('Pipeline coverage fell 12 points in Q3 alone.')).toBe(true)
  })
})

describe('proseParagraphs', () => {
  it('returns trimmed prose blocks in order', () => {
    expect(proseParagraphs('  First paragraph.  \n\nSecond paragraph.\n')).toEqual([
      'First paragraph.',
      'Second paragraph.',
    ])
  })

  it('skips a block that holds a whole fence', () => {
    expect(proseParagraphs('Before.\n\n```\ncode\n```\n\nAfter.')).toEqual(['Before.', 'After.'])
  })

  it('skips every block between a fence opened and closed in different blocks', () => {
    const body = 'Before.\n\n```sql\nselect 1\n\nselect 2\n```\n\nAfter.'
    expect(proseParagraphs(body)).toEqual(['Before.', 'After.'])
  })

  it('toggles the fence state once for a block with three fence lines', () => {
    const body = 'A.\n\n```\none\n```\n```\n\ninside the fence\n\n```\n\nOutside.'
    expect(proseParagraphs(body)).toEqual(['A.', 'Outside.'])
  })

  it('skips headings, quotes, lists, tables, images, HTML and rules', () => {
    const body = [
      '# Heading',
      '> quote',
      '- item',
      '1. item',
      '| a | b |\n| - | - |',
      '![alt](https://x.test/a.png)',
      '<div>html</div>',
      '---',
      '   ',
      'Kept.',
    ].join('\n\n')
    expect(proseParagraphs(body)).toEqual(['Kept.'])
  })
})

describe('stripMarkdownToPlain', () => {
  it('strips inline markdown and collapses whitespace', () => {
    expect(stripMarkdownToPlain('**a** __b__ *c* _d_ `e` [f](g) ![h](i) \\*j')).toBe(
      'a b c d e f *j'
    )
  })

  it('decodes HTML entities', () => {
    expect(stripMarkdownToPlain('Tom &amp; Jerry')).toBe('Tom & Jerry')
  })
})

describe('resolveExcerpt', () => {
  it('returns a real excerpt unchanged', () => {
    expect(
      resolveExcerpt({
        excerpt: `Forecasts miss because across every stage of the pipeline and every weekly review…`,
        content: 'anything',
      })
    ).toBe(`Forecasts miss because across every stage of the pipeline and every weekly review…`)
  })

  it('derives the first real paragraph, skipping non-prose blocks', () => {
    const content =
      '# Heading\n\n> quote\n\n- list item\n\n```ts\nconst a = 1\n\n```\n\n| a | b |\n\n![img](x.png)\n\n---\n\n<div>html</div>\n\nShort.\n\nYour **pipeline** is [lying](https://x.y) to you, and `CRM` hygiene is only half the story here.'
    expect(resolveExcerpt({ excerpt: BIO, content })).toBe(
      'Your pipeline is lying to you, and CRM hygiene is only half the story here.'
    )
  })

  it('truncates long paragraphs at a word boundary with an ellipsis', () => {
    const para = 'word, '.repeat(50).trim()
    const out = resolveExcerpt({ excerpt: null, content: para })
    expect(out.endsWith('…')).toBe(true)
    expect(out.length).toBeLessThanOrEqual(160)
    expect(out).not.toMatch(/[,;:.\-–—]…$/)
  })

  it('returns a 120-char paragraph whole', () => {
    const para = `${'a'.repeat(59)} ${'b'.repeat(60)}`
    expect(para.length).toBe(120)
    expect(resolveExcerpt({ excerpt: null, content: para })).toBe(para)
  })

  it('returns empty when nothing qualifies', () => {
    expect(resolveExcerpt({ excerpt: BIO, content: null })).toBe('')
    expect(resolveExcerpt({ excerpt: BIO, content: '' })).toBe('')
    expect(resolveExcerpt({ excerpt: BIO, content: '# One\n\n## Two' })).toBe('')
  })
  // Real shape from production posts: the body opens with the same bio
  // paragraph as the excerpt, so the replacement must skip it.
  it('skips a body paragraph that is itself the bio boilerplate', () => {
    const content = [
      '# Re-engagement Campaigns: Bringing Dead Opportunities Back to Life',
      'I spent six years in the Texas Army National Guard as an Information Technology Specialist, including a deployment to Iraq. I learned quickly that when equipment fails in the field, you fix it.',
      'Sales pipelines are no different.',
      'I see too many sales organizations treat "closed-lost" deals as final. They archive them in Salesforce and move on.',
    ].join('\n\n')
    const out = resolveExcerpt({ excerpt: BIO, content })
    expect(out).not.toMatch(/National Guard/)
    expect(out.startsWith('I see too many sales organizations')).toBe(true)
  })

  it('skips a career-summary excerpt and body paragraphs (live data-quality post)', () => {
    const content = [
      '# Data Quality at Scale',
      'I spent six years in the Texas Army National Guard as an Information Technology Specialist, including a deployment to Iraq.',
      'I’ve spent eight years at Thryv and currently work as a Franchise Operations Analyst at HomeVestors of America. Along the way, I’ve handled Salesforce integration and automation.',
      'Managing data at scale isn’t about having the biggest database. It’s about having the cleanest one.',
    ].join('\n\n')
    expect(
      resolveExcerpt({
        excerpt:
          'I’ve spent eight years at Thryv and currently work as a Franchise Operations Analyst at HomeVestors of America.',
        content,
      })
    ).toBe(
      'Managing data at scale isn’t about having the biggest database. It’s about having the cleanest one.'
    )
  })

  it('returns empty when the only prose is bio boilerplate', () => {
    const content = `# Title\n\n${BIO} That service included a deployment to Iraq.`
    expect(resolveExcerpt({ excerpt: BIO, content })).toBe('')
  })
})

describe('resolveExcerpt keeps real excerpts as plain text', () => {
  it('strips markdown and decodes entities in a kept excerpt', () => {
    const out = resolveExcerpt({
      excerpt:
        'Why **pipeline** reviews fail &amp; what to do about [forecasts](https://x.test) in a quarter, across every team.',
      content: '',
    })
    expect(out).toBe(
      'Why pipeline reviews fail & what to do about forecasts in a quarter, across every team.'
    )
  })

  it('truncates a kept excerpt longer than 160 characters', () => {
    const out = resolveExcerpt({
      excerpt: `${'Forecast accuracy matters. '.repeat(20)}`,
      content: '',
    })
    expect(out.length).toBeLessThanOrEqual(160)
    expect(out.endsWith('matters.')).toBe(true)
  })

  it('replaces a clean short stored excerpt with the body paragraph (D-08)', () => {
    const content = 'A real opening paragraph that is long enough to qualify as an excerpt.'
    expect(resolveExcerpt({ excerpt: 'A clean short excerpt.', content })).toBe(content)
    expect(resolveExcerpt({ excerpt: 'A clean short excerpt.', content: '' })).toBe('')
  })

  it('keeps a usable long stored excerpt, floor measured before truncation', () => {
    const long = 'Forecast accuracy depends on stage hygiene. '.repeat(12)
    const out = resolveExcerpt({ excerpt: long, content: 'x' })
    expect(out.length).toBeLessThanOrEqual(160)
    expect(out.startsWith('Forecast accuracy depends')).toBe(true)
  })

  it('falls back to the body when a stored excerpt strips to nothing', () => {
    const content = 'A real opening paragraph that is long enough to qualify as an excerpt.'
    expect(resolveExcerpt({ excerpt: '![cover](https://x.test/a.png)', content })).toBe(content)
  })
})

describe('contentHeadOf', () => {
  it('returns short content unchanged and empty for null/undefined', () => {
    expect(contentHeadOf('short')).toBe('short')
    expect(contentHeadOf(null)).toBe('')
    expect(contentHeadOf(undefined)).toBe('')
  })

  it('cuts at CONTENT_HEAD_CHARS code points without splitting a surrogate pair', () => {
    expect(CONTENT_HEAD_CHARS).toBe(4000)
    const emoji = '😀'.repeat(4010)
    const head = contentHeadOf(emoji)
    expect(Array.from(head)).toHaveLength(4000)
    expect(head).toBe('😀'.repeat(4000))
    expect(contentHeadOf('a'.repeat(4000))).toBe('a'.repeat(4000))
    expect(contentHeadOf('a'.repeat(4001))).toBe('a'.repeat(4000))
  })
})

describe('resolvePostLede', () => {
  const PARA =
    'Forecast accuracy depends on clean pipeline stages and honest close dates across every region.'

  it('uses the excerpt, else the body prefix, else the meta description, at LEDE_MAX', () => {
    expect(
      resolvePostLede({
        excerpt:
          'A perfectly good summary of the post, long enough to be a real excerpt and not a fragment.',
        content: '',
        metaDescription: null,
      })
    ).toBe(
      'A perfectly good summary of the post, long enough to be a real excerpt and not a fragment.'
    )
    expect(
      resolvePostLede({ excerpt: null, content: `# H\n\n${PARA}`, metaDescription: null })
    ).toBe(PARA)
    expect(
      resolvePostLede({
        excerpt: null,
        content: '',
        metaDescription: `${'x'.repeat(10)} meta description text here, long enough to be a real stored meta description.`,
      })
    ).toBe(
      'xxxxxxxxxx meta description text here, long enough to be a real stored meta description.'
    )
    const long = `${'word '.repeat(100)}end.`
    expect(
      resolvePostLede({ excerpt: long, content: null, metaDescription: null }).length
    ).toBeLessThanOrEqual(LEDE_MAX)
  })

  it('matches resolveExcerpt over the prefix at LEDE_MAX', () => {
    const content = `# H\n\n${PARA}`
    expect(resolvePostLede({ excerpt: null, content, metaDescription: null })).toBe(
      resolveExcerpt({ excerpt: null, content: contentHeadOf(content) }, { maxLength: LEDE_MAX })
    )
  })

  it('is identical for a full body and its 4000-code-point prefix (page vs feed)', () => {
    const late = `${'filler words\n\n'.repeat(400)}${PARA}\n\nMore.`
    const emoji = `${'😀 '.repeat(50)}\n\n${'x'.repeat(3850)}\n\n${PARA}`
    for (const body of [late, emoji]) {
      const prefix = Array.from(body).slice(0, 4000).join('')
      const page = resolvePostLede({
        excerpt: null,
        content: body,
        metaDescription: 'Meta description fallback text here.',
      })
      const feed = resolvePostLede({
        excerpt: null,
        content: prefix,
        metaDescription: 'Meta description fallback text here.',
      })
      expect(page).toBe(feed)
    }
  })
})

describe('STORED_TEXT_LIMITS', () => {
  it('never exceeds the varchar column bounds', () => {
    expect(STORED_TEXT_LIMITS.ogDescription).toBeLessThanOrEqual(
      (blogPosts.ogDescription as unknown as { length: number }).length
    )
    expect(STORED_TEXT_LIMITS.twitterDescription).toBeLessThanOrEqual(
      (blogPosts.twitterDescription as unknown as { length: number }).length
    )
  })
})

describe('fitStoredText', () => {
  const long = 'Revenue operations keeps the pipeline honest. '.repeat(40)

  it('returns undefined and null as sent', () => {
    expect(fitStoredText(undefined, 100)).toBeUndefined()
    expect(fitStoredText(null, 100)).toBeNull()
  })

  it('returns a value within the limit exactly as sent', () => {
    expect(fitStoredText('**Keep** me', 100)).toBe('**Keep** me')
  })

  it('cuts a longer value within the limit on a sentence or one ellipsis', () => {
    for (const max of [100, 200, 300]) {
      const out = fitStoredText(long, max) as string
      expect(out.length).toBeLessThanOrEqual(max)
      expect(out.endsWith('.') || out.endsWith('…')).toBe(true)
    }
    const words = fitStoredText('word '.repeat(100), 100) as string
    expect(words.endsWith('…')).toBe(true)
    expect(words.match(/…/g)).toHaveLength(1)
  })

  it('returns null for a longer value with no text', () => {
    expect(fitStoredText('-'.repeat(600), 100)).toBeNull()
  })
})

describe('fitKeywords', () => {
  it('trims, drops empties, cuts long items on a word and caps at 10', () => {
    const phrase = 'revenue operations strategy '.repeat(5)
    const out = fitKeywords([
      ' a ',
      '',
      '   ',
      'x'.repeat(60),
      phrase,
      ...Array.from({ length: 15 }, (_, i) => `kw${i}`),
    ])
    expect(out).toHaveLength(10)
    expect(out[0]).toBe('a')
    expect(out[1]).toBe('x'.repeat(50))
    expect(out[2]).toBe('revenue operations strategy revenue operations')
    expect(out.every((k) => k.length >= 1 && k.length <= 50)).toBe(true)
  })

  it('stops reading items once 10 are kept', () => {
    const items = [
      '',
      ...Array.from({ length: 12 }, (_, i) => `kw${i}`),
      ...Array(10_000).fill('x'),
    ]
    const read = new Set<number>()
    const counted = new Proxy(items, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) read.add(Number(key))
        return Reflect.get(target, key, receiver)
      },
    })
    expect(fitKeywords(counted)).toEqual(Array.from({ length: 10 }, (_, i) => `kw${i}`))
    expect(Math.max(...read)).toBe(10)
  })
})

describe('normalizeStoredSeoText excerpt fit', () => {
  it('fits a non-bio excerpt over 500 and derives meta from it', () => {
    const excerpt = 'Pipeline hygiene matters for forecast accuracy. '.repeat(40)
    const out = normalizeStoredSeoText({
      excerpt,
      metaDescription: undefined,
      content: 'body',
    })
    expect((out.excerpt as string).length).toBeLessThanOrEqual(STORED_TEXT_LIMITS.excerpt)
    expect(out.excerpt).toBe(fitStoredText(excerpt, STORED_TEXT_LIMITS.excerpt))
  })

  it('keeps a topical first-person excerpt that mentions years (not a career summary)', () => {
    const excerpt =
      'For ten years I believed forecast accuracy was a data problem. It is a behavior problem.'
    const out = normalizeStoredSeoText({
      excerpt,
      metaDescription: undefined,
      content: `# T\n\n${excerpt}\n\nShort.`,
    })
    expect(out.excerpt).toBe(excerpt)
  })
})

describe('fitMetaDescription keeps a topical first-person meta', () => {
  it('trims an over-long meta that mentions years instead of dropping it', () => {
    const meta = `Most teams I work with have run the same pipeline review for five years. ${'Here is what changes outcomes. '.repeat(8)}`
    const out = fitMetaDescription(meta)
    expect(typeof out).toBe('string')
    expect((out as string).length).toBeLessThanOrEqual(160)
    expect(out).toMatch(/^Most teams I work with/)
  })

  // PR #309 WR-08: a tag or category description is the admin's own text, not
  // the post-body bio paragraph, and taxonomy has no body to derive from, so
  // the bio test would only turn a false positive into a stored NULL. The meta
  // is trimmed whatever the bio rule says about it.
  it('trims an over-long taxonomy meta without the bio test', () => {
    for (const meta of [
      `Today as a rule, I start every Thryv and HomeVestors migration review here: ${'owner fields, stage history, then routing. '.repeat(4)}`,
      `I served in the Army for six years, and this tag collects the posts on runbooks. ${'Checklists, change logs and audits. '.repeat(4)}`,
    ]) {
      expect(meta.length).toBeGreaterThan(160)
      const out = fitMetaDescription(meta)
      expect(typeof out).toBe('string')
      expect((out as string).length).toBeLessThanOrEqual(160)
      expect(out).toBe(truncateAtBoundary(meta, 160))
    }
  })
})

describe('isUsableSeoText (D-07)', () => {
  const plain = (n: number) => 'a'.repeat(n)
  it.each([
    [null],
    [undefined],
    [''],
    ['   '],
    ['&nbsp;'],
    [BIO],
    ['A clean short excerpt.'],
    [plain(MIN_SEO_TEXT_LENGTH - 1)],
    [`**${plain(70)}** [x](https://example.com/${'b'.repeat(40)})`],
    [`&nbsp;&nbsp;${plain(MIN_SEO_TEXT_LENGTH - 1)}&nbsp;&nbsp;`],
    ['😀'.repeat(40)],
    // No letter or number: the resolvers render nothing, whatever the length.
    ['😀'.repeat(80)],
    ['🚀'.repeat(90)],
    ['—'.repeat(200)],
    ['-'.repeat(90)],
    ['.'.repeat(170)],
    ['… '.repeat(90)],
    [`${'— '.repeat(50)}${'😀 '.repeat(50)}`],
    // A trailing ellipsis run is dropped before the floor is measured.
    [`Short fragment${' …'.repeat(40)}`],
    [`Short fragment${'...'.repeat(30)}`],
    [`Short fragment${' ... …'.repeat(20)}`],
    [`${plain(MIN_SEO_TEXT_LENGTH - 1)}…`],
    [`${plain(MIN_SEO_TEXT_LENGTH - 1)} ...`],
  ])('is false for %j', (raw) => {
    expect(isUsableSeoText(raw)).toBe(false)
  })

  it.each([
    [plain(MIN_SEO_TEXT_LENGTH)],
    [`${plain(MIN_SEO_TEXT_LENGTH)}…`],
    [`${plain(MIN_SEO_TEXT_LENGTH)} ...`],
    [`${'😀'.repeat(MIN_SEO_TEXT_LENGTH - 1)}a`],
    [
      'Pipeline data drifts from reality in seven predictable ways, and each one has a report that catches it.',
    ],
  ])('is true for %j', (raw) => {
    expect(isUsableSeoText(raw)).toBe(true)
  })

  it('floors the stored meta and the lede', () => {
    const content = 'A real opening paragraph that is long enough to qualify as an excerpt.'
    expect(resolveMetaDescription({ metaDescription: 'Short meta', excerpt: null, content })).toBe(
      content
    )
    expect(
      resolvePostLede({ excerpt: 'A clean short excerpt.', content, metaDescription: 'Short meta' })
    ).toBe(content)
    expect(
      resolvePostLede({
        excerpt: 'A clean short excerpt.',
        content: '',
        metaDescription: 'Short meta',
      })
    ).toBe('')
  })
})

describe('seoTextNeedsDerivation is a plain boolean, not a type guard (WR-03)', () => {
  // Compile-time: `bun run typecheck` fails if the false branch is narrowed
  // (a `raw is string` guard types usable text there as `null | undefined`).
  it('leaves both branches typed as the input', () => {
    for (const raw of [
      'A clean short excerpt.',
      'Pipeline data drifts from reality in seven predictable ways, and each one has a report that catches it.',
      null,
      undefined,
    ] as (string | null | undefined)[]) {
      if (seoTextNeedsDerivation(raw)) {
        expectTypeOf(raw).toEqualTypeOf<string | null | undefined>()
        expect(typeof raw).toBe('string')
      } else {
        expectTypeOf(raw).toEqualTypeOf<string | null | undefined>()
      }
    }
    expect(seoTextNeedsDerivation('A clean short excerpt.')).toBe(true)
  })
})
