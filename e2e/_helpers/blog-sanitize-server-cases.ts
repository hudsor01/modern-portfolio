/**
 * Prints, as JSON on stdout, every parity case for e2e/blog-sanitize-parity.spec.ts
 * with the SERVER sanitizer's output (src/lib/blog-sanitize.server.ts, what a hard
 * load of /blog/[slug] serves). Run with Bun and the react-server condition, as
 * Next resolves `server-only` for a Server Component:
 *   bun --conditions=react-server e2e/_helpers/blog-sanitize-server-cases.ts
 * The inputs are the unit fixtures, every HTML part renderBlogBody makes of the
 * fixture bodies, and seeded fuzz markup.
 */
import { renderBlogBody } from '../../src/lib/blog-body'
import type { BlogSanitizeMode } from '../../src/lib/blog-sanitize-policy'
import { sanitizeBlogHtmlServer } from '../../src/lib/blog-sanitize.server'
import {
  EDGE_INPUTS,
  HEADING_BODIES,
  fuzzInputs,
  LEGIT_FULL,
  LEGIT_INLINE,
  MARKDOWN_FIXTURE,
  PAYLOAD_BODIES,
  PAYLOADS,
  SAME_DOM_ONLY,
} from '../../src/lib/__tests__/blog-sanitize-fixtures'

export interface ServerCase {
  name: string
  mode: BlogSanitizeMode
  input: string
  server: string
  /** Exact equality required (else: equal once the browser inserts the client output). */
  exact: boolean
  fuzz: boolean
}

const MODES: readonly BlogSanitizeMode[] = ['full', 'inline']
const named: [string, string][] = [
  ...Object.entries(PAYLOADS),
  ['LEGIT_FULL', LEGIT_FULL],
  ['LEGIT_INLINE', LEGIT_INLINE],
  ...EDGE_INPUTS.map((input, i): [string, string] => [`edge ${i}`, input]),
  ['empty', ''],
  ['leading whitespace', ' \n\t<p>x</p>'],
]

const cases: ServerCase[] = []
for (const mode of MODES) {
  for (const [name, input] of named) {
    const server = sanitizeBlogHtmlServer(input, mode)
    cases.push({ name: `${mode}: ${name}`, mode, input, server, exact: !SAME_DOM_ONLY.has(input), fuzz: false })
  }
}
const bodies = [
  { content: MARKDOWN_FIXTURE, contentType: 'MARKDOWN' as const, title: 'Title Repeated' },
  { content: PAYLOAD_BODIES.MARKDOWN, contentType: 'MARKDOWN' as const },
  { content: PAYLOAD_BODIES.HTML, contentType: 'HTML' as const },
  { content: LEGIT_FULL, contentType: 'HTML' as const },
  { content: HEADING_BODIES.MARKDOWN, contentType: 'MARKDOWN' as const, title: 'Doc title' },
  { content: HEADING_BODIES.HTML, contentType: 'HTML' as const },
]
for (const [b, body] of bodies.entries()) {
  for (const [p, part] of renderBlogBody(body).entries()) {
    if (part.kind !== 'html') continue
    const server = sanitizeBlogHtmlServer(part.html, part.mode)
    cases.push({ name: `body ${b} part ${p}`, mode: part.mode, input: part.html, server, exact: true, fuzz: false })
  }
}
for (const input of fuzzInputs('parity-e2e', 400)) {
  for (const mode of MODES) {
    cases.push({ name: 'fuzz', mode, input, server: sanitizeBlogHtmlServer(input, mode), exact: false, fuzz: true })
  }
}
process.stdout.write(JSON.stringify(cases))
