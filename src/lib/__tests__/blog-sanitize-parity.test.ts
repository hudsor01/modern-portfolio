// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { renderBlogBody } from '../blog-body'
import { type BlogSanitizeMode, createBlogPurifier, sanitizeBlogHtml } from '../blog-sanitize'
import { sanitizeBlogHtmlServer } from '../blog-sanitize.server'
import {
  activeContent,
  EDGE_INPUTS,
  fuzzInputs,
  HEADING_BODY_INPUTS,
  LEGIT_FULL,
  LEGIT_INLINE,
  MARKDOWN_FIXTURE,
  PAYLOAD_BODIES,
  PAYLOADS,
  SAME_DOM_ONLY,
} from './blog-sanitize-fixtures'

/**
 * Server/client parity: the server sanitizer (parse5 + sanitize-html, what a hard
 * load serves) and the browser one (DOMPurify, what a client render draws; here
 * over this environment's jsdom window, the test-only devDependency) give the
 * same string. blog-sanitize-server.test.ts runs the server sanitizer with no
 * DOM at all; e2e/blog-sanitize-parity.spec.ts repeats this check in Chromium,
 * Firefox and WebKit.
 *
 * Exact equality is required for every fixture except the inputs in
 * SAME_DOM_ONLY. There DOMPurify's output is a tree the HTML parser would not
 * build (an unwrapped <object> leaves nested anchors), so the browser rebuilds
 * it when the string is inserted; the server output is that rebuilt tree, so
 * the page DOM is identical. The seeded fuzz at the end measures the rest and
 * pins every difference to a category that is equal or safer.
 */

const MODES: readonly BlogSanitizeMode[] = ['full', 'inline']
const purifier = createBlogPurifier(window)
const client = (html: string, mode: BlogSanitizeMode) => sanitizeBlogHtml(purifier, html, mode)
const server = sanitizeBlogHtmlServer

/** The DOM a browser builds when the page inserts `html` into the article (a div, no-quirks). */
const page = document.implementation.createHTMLDocument('')
const article = page.body.appendChild(page.createElement('div'))
function asInserted(html: string): string {
  article.innerHTML = html
  return article.innerHTML
}

const parseDocument = (doc: string) => new DOMParser().parseFromString(doc, 'text/html')

const FIXTURES: readonly [string, string][] = [
  ...Object.entries(PAYLOADS),
  ['LEGIT_FULL', LEGIT_FULL],
  ['LEGIT_INLINE', LEGIT_INLINE],
  ...EDGE_INPUTS.map((input, i): [string, string] => [`edge ${i}: ${input}`, input]),
  ['PAYLOAD_BODIES.HTML', PAYLOAD_BODIES.HTML],
  ['empty', ''],
  ['text only', 'a < b & c'],
  ['leading whitespace', ' \n\t<p>x</p>'],
  ['leading frameset (no body)', '<frameset><frame src="/x"></frameset>'],
]

describe('every sanitizer fixture: server output === client output', () => {
  for (const mode of MODES) {
    for (const [name, input] of FIXTURES) {
      it(`${mode}: ${name}`, () => {
        const fromClient = client(input, mode)
        const fromServer = server(input, mode)
        if (SAME_DOM_ONLY.has(input)) {
          expect(fromServer).not.toBe(fromClient)
          expect(fromServer).toBe(asInserted(fromClient))
        } else {
          expect(fromServer).toBe(fromClient)
        }
        expectSoftNavMatchesHardLoad(fromServer, mode)
        expect(activeContent(fromServer, parseDocument), fromServer).toEqual([])
      })
    }
  }
})

describe('renderBlogBody parts: server output === client output', () => {
  const bodies = [
    { content: MARKDOWN_FIXTURE, contentType: 'MARKDOWN' as const, title: 'Title Repeated' },
    { content: MARKDOWN_FIXTURE, contentType: 'MARKDOWN' as const, title: 'Other' },
    { content: PAYLOAD_BODIES.MARKDOWN, contentType: 'MARKDOWN' as const },
    { content: PAYLOAD_BODIES.HTML, contentType: 'HTML' as const },
    { content: LEGIT_FULL, contentType: 'HTML' as const },
    ...HEADING_BODY_INPUTS,
  ]
  for (const [i, body] of bodies.entries()) {
    it(`body ${i} (${body.contentType})`, () => {
      for (const part of renderBlogBody(body)) {
        if (part.kind !== 'html') continue
        const fromServer = server(part.html, part.mode)
        expect(fromServer).toBe(client(part.html, part.mode))
        expect(client(fromServer, part.mode)).toBe(fromServer)
      }
    })
  }
})

// ----- seeded fuzz -----

type Category = 'identical' | 'sameDom' | 'schemeOnly' | 'paragraphs'

const P_TAG = /<\/?p(?:\s[^>]*)?>/g

/**
 * How a server output relates to the client output for the same input:
 * - identical: the same string;
 * - sameDom: the same DOM once the page inserts it (DOMPurify left a tree the
 *   parser would not build, or one only quirks mode builds);
 * - schemeOnly: the server dropped an href/src whose value has an unknown scheme
 *   with a digit (`a1:b`), which DOMPurify's looser URL test reads as relative;
 * - paragraphs: as inserted, the two DOMs differ only in where <p> elements
 *   open and close (misnested input; sanitize-html's parser closes a <p> where
 *   DOMPurify's quirks-mode parse does not). Every other element, attribute and
 *   character is the same, in the same order.
 * Anything else is a failure.
 */
function categorize(fromClient: string, fromServer: string): Category | null {
  if (fromClient === fromServer) return 'identical'
  const c = asInserted(fromClient)
  const s = asInserted(fromServer)
  if (c === s) return 'sameDom'
  if (fromClient.replace(/ (?:href|src)="a1:b"/g, '') === fromServer) return 'schemeOnly'
  if (c.replace(P_TAG, '') === s.replace(P_TAG, '')) return 'paragraphs'
  return null
}

/**
 * What a soft navigation draws: BlogPostArticle runs DOMPurify over the parts
 * the server already sanitized. It must be the DOM the hard load serves.
 */
function expectSoftNavMatchesHardLoad(fromServer: string, mode: BlogSanitizeMode): void {
  expect(asInserted(client(fromServer, mode)), fromServer).toBe(asInserted(fromServer))
}

describe('seeded fuzz: every difference is equal or safer', () => {
  for (const seed of ['parity-1', 'parity-2']) {
    it(`seed ${seed}: 1500 inputs x 2 modes`, () => {
      const counts: Record<Category, number> = {
        identical: 0,
        sameDom: 0,
        schemeOnly: 0,
        paragraphs: 0,
      }
      for (const input of fuzzInputs(seed, 1500)) {
        for (const mode of MODES) {
          const fromClient = client(input, mode)
          const fromServer = server(input, mode)
          const category = categorize(fromClient, fromServer)
          expect(
            category,
            `${mode}\n${input}\nclient ${fromClient}\nserver ${fromServer}`
          ).not.toBe(null)
          counts[category as Category] += 1
          expectSoftNavMatchesHardLoad(fromServer, mode)
          if (category !== 'identical') {
            expect(activeContent(fromServer, parseDocument), fromServer).toEqual([])
          }
        }
      }
      // Byte-identical for the overwhelming majority (99.2% to 99.3% measured).
      expect(counts.identical / 3000, JSON.stringify(counts)).toBeGreaterThan(0.98)
    }, 60_000)
  }
})

describe('nesting deeper than sanitize-html 2.19 parses (MAX_PARSER_DEPTH 1000)', () => {
  const DEPTH = 1500
  const deep = `${'<div>'.repeat(DEPTH)}<img src=x onerror=alert(1)>${'</div>'.repeat(DEPTH)}`
  const divCount = (html: string) => html.split('<div').length - 1
  it('the server keeps less than the client and never more', () => {
    const fromClient = client(deep, 'full')
    const fromServer = server(deep, 'full')
    expect(divCount(fromClient)).toBe(DEPTH)
    expect(fromClient).toContain('<img src="x">')
    expect(fromClient).not.toContain('onerror')
    expect(divCount(fromServer)).toBeLessThan(divCount(fromClient))
    expect(fromServer).not.toContain('onerror')
    expect(fromServer).not.toContain('<img')
    const tags = (html: string) => new Set(asInserted(html).match(/<[a-z][a-z0-9]*/g) ?? [])
    const clientTags = tags(fromClient)
    for (const tag of tags(fromServer)) expect(clientTags.has(tag), tag).toBe(true)
  })
})
