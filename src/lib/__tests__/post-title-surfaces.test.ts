import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * A stored post title is markdown. Every surface reads it one of three ways
 * (v1.8 integration check, phase 48):
 * - rendered: `displayPostTitle` (brand suffix dropped, markers kept) into InlineMarkdown;
 * - as text: `plainPostTitle` (markers removed by the InlineMarkdown parser);
 * - as a search title: `resolveSeoTitle`.
 * A new surface that shows `displayPostTitle(...)` or a raw `x.title` as text
 * would show literal `**`/`__`, so every read is pinned here with its reason.
 */

const ROOT = join(__dirname, '..', '..', '..')
const SRC = join(ROOT, 'src')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sourceFiles(path)
    return /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

const FILES = sourceFiles(SRC).map((path) => ({
  file: relative(ROOT, path),
  text: readFileSync(path, 'utf8'),
}))

const count = (text: string, needle: string) => text.split(needle).length - 1

// Blog code: a path or text that names the blog. Other `p.title` reads (project
// pillars, tools) are not post titles.
const BLOG_FILES = FILES.filter(({ file, text }) => /blog/i.test(file) || /blog/i.test(text))

/** `displayPostTitle(` call sites: each value reaches InlineMarkdown, never text. */
const DISPLAY_TITLE_CALLS: Record<string, { calls: number; reason: string }> = {
  'src/lib/post-title.ts': { calls: 1, reason: 'plainPostTitle strips it' },
  'src/app/blog/page.tsx': {
    calls: 1,
    reason: 'toListPost -> BlogList card title (InlineMarkdown in blog-list.tsx)',
  },
  'src/app/blog/category/[slug]/page.tsx': {
    calls: 1,
    reason: 'card title, rendered by InlineMarkdown in the same file',
  },
  'src/components/blog/related-posts.tsx': {
    calls: 1,
    reason: 'card title, rendered by InlineMarkdown in the same file',
  },
  'src/app/blog/_components/blog-post-layout.tsx': {
    calls: 1,
    reason: 'h1 InlineMarkdown, body-heading and caption comparisons (normalizePostTitle)',
  },
}

/** `<InlineMarkdown value={…}>` sites: the only place a title is rendered with emphasis. */
const INLINE_MARKDOWN_SITES: Record<string, string[]> = {
  'src/app/blog/_components/blog-list.tsx': ['<InlineMarkdown value={post.title} />'],
  'src/app/blog/category/[slug]/page.tsx': ['<InlineMarkdown value={post.title} />'],
  'src/components/blog/related-posts.tsx': ['<InlineMarkdown value={post.title} />'],
  'src/app/blog/_components/blog-post-layout.tsx': ['<InlineMarkdown value={title} />'],
}

/** Every `post.title` / `row.title` / `p.title` read, verbatim with its count and reason. */
const TITLE_READS: Record<string, Array<{ snippet: string; count: number; reason: string }>> = {
  'src/app/blog/page.tsx': [
    { snippet: 'displayPostTitle(row.title)', count: 1, reason: 'card, InlineMarkdown' },
    { snippet: 'plainPostTitle(post.title)', count: 1, reason: 'ItemList JSON-LD name' },
  ],
  'src/app/blog/category/[slug]/page.tsx': [
    { snippet: 'displayPostTitle(p.title)', count: 1, reason: 'card, InlineMarkdown' },
    {
      snippet: '<InlineMarkdown value={post.title} />',
      count: 1,
      reason: 'post is the displayPostTitle card row',
    },
  ],
  'src/app/blog/_components/blog-list.tsx': [
    {
      snippet: '<InlineMarkdown value={post.title} />',
      count: 1,
      reason: 'post is a toListPost row',
    },
  ],
  'src/components/blog/related-posts.tsx': [
    { snippet: 'displayPostTitle(p.title)', count: 1, reason: 'card, InlineMarkdown' },
    {
      snippet: '<InlineMarkdown value={post.title} />',
      count: 1,
      reason: 'post is the displayPostTitle row',
    },
  ],
  'src/app/blog/_components/blog-post-layout.tsx': [
    { snippet: 'displayPostTitle(post.title)', count: 1, reason: 'h1, InlineMarkdown' },
    { snippet: 'plainPostTitle(post.title)', count: 1, reason: 'featured image alt fallback' },
  ],
  'src/app/blog/[slug]/page.tsx': [
    { snippet: 'plainPostTitle(post.title)', count: 2, reason: 'og alt card title, breadcrumb' },
    {
      snippet: 'resolveSeoTitle(post.metaTitle, post.title)',
      count: 1,
      reason: '<title>, og:title, twitter:title',
    },
  ],
  'src/components/seo/blog-json-ld.tsx': [
    { snippet: 'plainPostTitle(post.title)', count: 2, reason: 'headline, ItemList name' },
  ],
  'src/app/api/blog/rss/route.ts': [
    { snippet: 'plainPostTitle(post.title)', count: 1, reason: 'RSS item title' },
    {
      snippet: 'escapeXml(post.title)',
      count: 1,
      reason: 'post is an RSSFeedData item, already plainPostTitle',
    },
  ],
  'src/app/api/og/route.tsx': [
    { snippet: 'plainPostTitle(row.title)', count: 1, reason: 'og post card' },
    { snippet: 'heading = post.title', count: 1, reason: 'post is lookupPost(), already plain' },
  ],
  'src/lib/api-blog.ts': [
    { snippet: 'title: post.title', count: 1, reason: 'JSON API returns the stored title as data' },
  ],
}

const TITLE_READ = /\b(?:post|row|p)\.title\b/g

describe('post title surfaces', () => {
  it('calls displayPostTitle only where the value is rendered by InlineMarkdown', () => {
    const found: Record<string, number> = {}
    for (const { file, text } of FILES) {
      const n = count(text, 'displayPostTitle(')
      if (n > 0 && file !== 'src/lib/brand.ts') found[file] = n
    }
    expect(found).toEqual(
      Object.fromEntries(Object.entries(DISPLAY_TITLE_CALLS).map(([f, v]) => [f, v.calls]))
    )
  })

  it('renders title emphasis only at the pinned InlineMarkdown sites', () => {
    const found: Record<string, string[]> = {}
    for (const { file, text } of FILES) {
      const sites = text.match(/<InlineMarkdown\b[^>]*\/>/g)
      if (sites) found[file] = sites
    }
    expect(found).toEqual(INLINE_MARKDOWN_SITES)
  })

  it('reads post.title, row.title and p.title only at the pinned call sites', () => {
    const found: Record<string, number> = {}
    for (const { file, text } of BLOG_FILES) {
      const n = text.match(TITLE_READ)?.length ?? 0
      if (n > 0) found[file] = n
    }
    const expected = Object.fromEntries(
      Object.entries(TITLE_READS).map(([file, reads]) => [
        file,
        reads.reduce(
          (sum, read) => sum + (read.snippet.match(TITLE_READ)?.length ?? 0) * read.count,
          0
        ),
      ])
    )
    expect(found).toEqual(expected)
    for (const [file, reads] of Object.entries(TITLE_READS)) {
      const text = FILES.find((f) => f.file === file)?.text ?? ''
      for (const read of reads)
        expect([file, read.snippet, count(text, read.snippet)]).toEqual([
          file,
          read.snippet,
          read.count,
        ])
    }
  })
})
