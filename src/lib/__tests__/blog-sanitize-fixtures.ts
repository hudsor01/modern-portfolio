import { BLOG_ID_PREFIX } from '../blog-sanitize-policy'
import { createSeededRandom } from '../seeded-random'

/**
 * Shared fixtures for the blog sanitizer tests: payloads that must never survive
 * the sanitizer, legitimate content that must, and a checker that lists anything
 * active or off-policy left in a body. Not a test file itself (no `.test.` in the
 * name).
 */

const TAB = String.fromCharCode(9)
const LF = String.fromCharCode(10)

/** Markup that must never reach the page, keyed by what it attempts. */
export const PAYLOADS: Record<string, string> = {
  script: '<script>alert(1)</script><p>t</p>',
  'script, upper case with src': '<SCRIPT SRC=//e.example/x.js></SCRIPT><p>t</p>',
  'on* on img': '<img src="/a.png" onerror="alert(1)">',
  'on* mixed case, unquoted': '<p OnClick="alert(1)" onmouseover=alert(1)>p</p>',
  'on* on a link': '<a href="/x" onfocus="alert(1)" autofocus>x</a>',
  'javascript: href': '<a href="javascript:alert(1)">x</a>',
  'javascript: href, unquoted': '<a href=javascript:alert(1)>x</a>',
  'javascript: href, case and leading space': '<a href="  JaVaScRiPt:alert(1)">x</a>',
  'javascript: href, decimal entity': '<a href="&#106;avascript:alert(1)">x</a>',
  'javascript: href, hex entities': '<a href="&#x6A;avascript&#x3A;alert(1)">x</a>',
  'javascript: href, tab entity': '<a href="jav&#x09;ascript:alert(1)">x</a>',
  'javascript: href, newline entity': '<a href="jav&#10;ascript:alert(1)">x</a>',
  'javascript: href, literal tab': `<a href="java${TAB}script:alert(1)">x</a>`,
  'javascript: href, named entities': '<a href="javascript&colon;alert&lpar;1&rpar;">x</a>',
  'javascript: src': '<img src="javascript:alert(1)">',
  'vbscript: href': '<a href="vbscript:msgbox(1)">x</a>',
  'data: href': '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">x</a>',
  'data: src': '<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">',
  'data: src, upper case': '<img src="DATA:image/png;base64,AAAA">',
  'data: src, entity': '<img src="&#100;ata:image/png;base64,AAAA">',
  'data: src, tab and leading space': `<img src=" d${TAB}ata:image/png;base64,AAAA">`,
  'data: src, newline entity': '<img src="d&#x0A;ata:image/png,x">',
  'data: src, literal newline': `<img src="da${LF}ta:image/png,x">`,
  iframe: '<iframe src="https://e.example/"></iframe><p>t</p>',
  'iframe srcdoc': '<iframe srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;"></iframe>',
  'srcdoc on an allowed tag': '<div srcdoc="<script>alert(1)</script>">d</div>',
  style: '<style>body{display:none}</style><p>t</p>',
  'style in a paragraph': '<p><style>*{color:red}</style>t</p>',
  object: '<object data="/x.swf" type="application/x-shockwave-flash"></object>',
  embed: '<embed src="/x.swf">',
  'form, input, button':
    '<form action="/steal" method="post"><input name="a" value="b"><button formaction="javascript:alert(1)">go</button></form>',
  'svg script': '<svg><script>alert(1)</script></svg>',
  'svg onload': '<svg onload="alert(1)"></svg>',
  'svg animate href':
    '<svg><a><animate attributeName="href" values="javascript:alert(1)"/><text>x</text></a></svg>',
  'math link': '<math><mi><a href="javascript:alert(1)">m</a></mi></math>',
  'math mglyph style mXSS': '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
  'svg style img onerror': '<svg><style><img src=x onerror=alert(1)></style></svg>',
  'noscript attribute mXSS':
    '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
  'comment hiding markup': '<!--<img src=x onerror=alert(1)>--><p>t</p>',
  'template content': '<template><script>alert(1)</script><img src=x onerror=alert(1)></template>',
  'base, meta refresh, link':
    '<base href="//e.example/"><meta http-equiv="refresh" content="0;url=javascript:alert(1)"><link rel="stylesheet" href="//e.example/x.css">',
  'id clobbering the RSC bootstrap (self.__next_f)': '<h2 id="__next_f">x</h2>',
  'id clobbering other runtime globals':
    '<p id="__SENTRY__">a</p><p id="$RC">b</p><p id="TURBOPACK">c</p>',
  'id clobbering slug-shaped runtime globals':
    '<p id="va">a</p><p id="vaq">b</p><p id="si">c</p><p id="next">d</p><p id="navigation">e</p><p id="gtag">f</p><p id="define">g</p>',
  'id duplicating page-shell ids':
    '<h2 id="related-posts-heading">Not related</h2><p id="main-content">m</p><p id="mobile-menu">n</p>',
  'ARIA references to elements outside the body':
    '<p aria-owns="mobile-menu" aria-labelledby="related-posts-heading main-content" aria-describedby="nowhere">x</p>',
  'id not slug-shaped': '<p id="Intro">a</p><p id="a_b">b</p><p id="a--b">c</p><p id="-a">d</p>',
  'class overlay with site utilities':
    '<div class="fixed inset-0 z-50 bg-background"><a href="https://e.example/">Sign in</a></div>',
  'class hiding content': '<p class="sr-only">hidden</p><span class="hidden">x</span>',
  'class tokens on the wrong element':
    '<p class="table-scroll">a</p><div class="language-js">b</div>',
  'style overlay with a data: background':
    '<div style="position:fixed;inset:0;z-index:2147483647;background:url(data:image/png;base64,AAAA)">x</div>',
  'style on an image': '<img src="/a.png" alt="a" style="position:fixed;top:0">',
  'target with no rel (named)': '<a target="w" href="https://e.example/">x</a>',
  'target _blank with rel=opener':
    '<a target="_blank" rel="opener" href="https://e.example/">x</a>',
  'target with opener among other rel tokens':
    '<a target="_blank" rel="nofollow OPENER noopener" href="/x">x</a>',
  'mXSS form, math, mglyph, style':
    '<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>',
  'mXSS svg, stray p end tag, style':
    '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">',
  'mXSS math, svg, textarea, path id':
    '<math><mi><mglyph><svg><mtext><textarea><path id="</textarea><img onerror=alert(1) src=1>">',
  'svg title in a table caption': '<table><caption><svg><title><img src=x onerror=alert(1)>',
  'template style in a select': '<select><template><style><img src=x onerror=alert(1)>',
  'textarea solidus close': '<textarea></textarea/><img src=x onerror=alert(1)>',
  'xmp raw text': '<xmp><img src=x onerror=alert(1)></xmp>',
  'iframe fallback markup': '<iframe><img src=x onerror=alert(1)></iframe>',
  'noembed raw text': '<noembed><img src=x onerror=alert(1)></noembed>',
  plaintext: '<plaintext><img src=x onerror=alert(1)>',
  'comment breakout': '<!--><img src=x onerror=alert(1)>-->',
  'svg xlink:href javascript': '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>',
  'srcset javascript': '<img srcset="javascript:alert(1) 1x" src="/a.png">',
  'data-* attribute': '<p data-x="javascript:alert(1)">x</p>',
  'id and name clobbering document properties':
    '<img id="cookie" src="/a.png"><img name="getElementById">',
}

/** Same rule as the sanitizer's, written separately so the checker does not trust it. */
const SLUG_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const IDREF_ARIA = new Set([
  'aria-activedescendant',
  'aria-controls',
  'aria-describedby',
  'aria-details',
  'aria-errormessage',
  'aria-flowto',
  'aria-labelledby',
  'aria-owns',
])

const FORBIDDEN_ELEMENTS = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'style',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'svg',
  'math',
  'base',
  'meta',
  'link',
  'template',
  'noscript',
])
const URL_ATTRS = new Set(['href', 'src'])
const NOT_WHITESPACE_OR_CONTROL = /[^\s\p{Cc}]/u

/** The scheme a browser would see: controls and whitespace dropped, lower-cased. */
function scheme(value: string): string {
  const compact = [...value].filter((c) => NOT_WHITESPACE_OR_CONTROL.test(c)).join('')
  return compact.toLowerCase().split(':')[0] ?? ''
}

/** Class tokens the site's own markup emits, per element (see blog-sanitize.ts). */
function classAllowed(tag: string, token: string): boolean {
  if (token === 'table-scroll') return tag === 'div'
  return /^language-\S+$/.test(token) && (tag === 'code' || tag === 'pre')
}

/**
 * Everything active or off-policy in `html` (an article body fragment): forbidden
 * or foreign elements; event-handler and srcdoc/formaction attributes; href/src
 * URLs with a javascript:, vbscript: or data: scheme; ids that are not slug-shaped
 * or name a runtime global; any `style`; class tokens the site does not emit; and
 * links with a `target` whose rel lacks noopener/noreferrer or has opener.
 * `parse` turns a full document string into a Document (DOMParser in a browser or
 * DOM environment, jsdom in node). Empty means safe.
 */
export function activeContent(html: string, parse: (doc: string) => Document): string[] {
  const doc = parse(`<!DOCTYPE html><body>${html}`)
  const found: string[] = []
  for (const el of doc.body.querySelectorAll('*')) {
    const tag = el.localName
    if (FORBIDDEN_ELEMENTS.has(tag) || el.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
      found.push(`<${tag}>`)
    }
    for (const attr of el.attributes) {
      const name = attr.name.toLowerCase()
      if (
        name.startsWith('on') ||
        name === 'srcdoc' ||
        name === 'formaction' ||
        name === 'action' ||
        name === 'style' ||
        name === 'name'
      ) {
        found.push(`${tag}[${name}]`)
      }
      if (URL_ATTRS.has(name) && ['javascript', 'vbscript', 'data'].includes(scheme(attr.value))) {
        found.push(`${tag}[${name}=${attr.value}]`)
      }
      if (name === 'id' && !(attr.value.startsWith(BLOG_ID_PREFIX) && SLUG_ID.test(attr.value))) {
        found.push(`${tag}[id=${attr.value}]`)
      }
      if (IDREF_ARIA.has(name)) {
        for (const token of attr.value.split(/\s+/).filter(Boolean)) {
          const target = doc.getElementById(token)
          if (!token.startsWith(BLOG_ID_PREFIX) || !target || !doc.body.contains(target)) {
            found.push(`${tag}[${name}] -> ${token}`)
          }
        }
      }
      if (name === 'class') {
        for (const token of attr.value.split(/\s+/).filter(Boolean)) {
          if (!classAllowed(tag, token)) found.push(`${tag}.${token}`)
        }
      }
    }
    if (tag === 'a' && el.hasAttribute('target')) {
      const rel = (el.getAttribute('rel') ?? '').toLowerCase().split(/\s+/)
      if (!rel.includes('noopener') || !rel.includes('noreferrer') || rel.includes('opener')) {
        found.push(`a[target] rel="${el.getAttribute('rel') ?? ''}"`)
      }
    }
  }
  // The serialized string itself, in case the parse above hides something.
  if (
    /<(script|iframe|style|object|embed|form|input|button|svg|math|template|noscript)[\s/>]/i.test(
      html
    )
  ) {
    found.push('raw forbidden tag')
  }
  if (/<[^>]*[\s/](on[a-z]+|srcdoc|formaction|style)\s*=/i.test(html)) {
    found.push('raw handler or style attribute')
  }
  // Inside a tag only: prose may say "data:" (a real post does).
  if (/<[^>]*(javascript|vbscript|data)\s*:/i.test(html)) found.push('raw dangerous scheme')
  return found
}

// Canonical serialization (what the parser writes back), so survival is byte-for-byte.
const LEGIT_TABLE =
  '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><table><thead><tr><th>Stage</th><th>Rate</th></tr></thead><tbody><tr><td>SQL</td><td>42%</td></tr></tbody></table></div>'

/** Content the inline (MARKDOWN part) allow-list keeps byte-for-byte. */
export const LEGIT_INLINE = [
  '<h2>Heading two</h2><h3>Three</h3><h4>Four</h4><h5>Five</h5><h6>Six</h6>',
  '<p>Text with <strong>bold</strong>, <em>emphasis</em>, <code>inline</code> and a<br>break.</p>',
  '<ul><li>One</li><li>Two<ul><li>Nested</li></ul></li></ul><ol><li>First</li></ol>',
  '<blockquote><p>Quoted.</p></blockquote>',
  '<p><a href="https://example.com/x?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">external</a> ',
  '<a href="https://example.com/y" target="_blank" rel="nofollow noopener noreferrer">kept rel</a> ',
  '<a href="/blog/other-post">relative</a> <a href="#section">anchor</a> <a href="mailto:a@example.com">mail</a></p>',
  '<p><img src="https://images.unsplash.com/photo-1.jpg" alt="A chart" loading="lazy"> <img src="/images/a.png" alt=""></p>',
  LEGIT_TABLE,
  '<pre tabindex="0"><code class="language-ts" data-language="ts">const a = 1 &lt; 2</code></pre>',
  '<pre tabindex="0" class="language-c++">int a;</pre>',
  '<div><span>Note</span></div>',
].join('')

/**
 * What only the full (HTML/RICH_TEXT) allow-list adds: width/height, small (ids
 * are kept by both modes). Stored form; LEGIT_FULL_EXTRA_SANITIZED is what the sanitizer returns for it.
 */
const LEGIT_FULL_EXTRA = [
  '<p><a href="#pricing">Jump to pricing</a> <a href="#missing">no target</a></p>',
  '<h2 id="pricing">Pricing</h2><h3 id="q3-2026-results" aria-describedby="q3-note">Q3</h3>',
  '<p id="q3-note"><small>Fine print</small></p>',
  '<p><img src="/images/b.png" alt="B" width="640" height="360"></p>',
].join('')

/** LEGIT_FULL_EXTRA sanitized: ids prefixed, in-body references following them. */
const LEGIT_FULL_EXTRA_SANITIZED = [
  '<p><a href="#user-content-pricing">Jump to pricing</a> <a href="#missing">no target</a></p>',
  // DOMPurify re-creates a prefixed id, so it moves after the element's other attributes.
  '<h2 id="user-content-pricing">Pricing</h2><h3 aria-describedby="user-content-q3-note" id="user-content-q3-2026-results">Q3</h3>',
  '<p id="user-content-q3-note"><small>Fine print</small></p>',
  '<p><img src="/images/b.png" alt="B" width="640" height="360"></p>',
].join('')

/**
 * LEGIT_FULL_EXTRA as the inline allow-list leaves it: ids kept and prefixed, the
 * fragment link followed, the ARIA reference kept; only width/height and small go.
 */
export const LEGIT_FULL_EXTRA_INLINE = [
  '<p><a href="#user-content-pricing">Jump to pricing</a> <a href="#missing">no target</a></p>',
  '<h2 id="user-content-pricing">Pricing</h2><h3 aria-describedby="user-content-q3-note" id="user-content-q3-2026-results">Q3</h3>',
  '<p id="user-content-q3-note">Fine print</p>',
  '<p><img src="/images/b.png" alt="B"></p>',
].join('')

/** Stored content the full allow-list keeps (as LEGIT_FULL_SANITIZED). */
export const LEGIT_FULL = LEGIT_INLINE + LEGIT_FULL_EXTRA
export const LEGIT_FULL_SANITIZED = LEGIT_INLINE + LEGIT_FULL_EXTRA_SANITIZED

/**
 * Inputs where runtimes or passes could disagree: ids that are properties of some
 * browser's `document` (SANITIZE_DOM used to drop them in Chromium only), trees
 * the parser rebuilds (nested anchors left by an unwrapped forbidden element,
 * foster parenting, misnested formatting), and text that must stay escaped.
 */
export const EDGE_INPUTS: readonly string[] = [
  '<h2 id="timeline">Timeline</h2><h2 id="domain">Domain</h2><h2 id="all">All</h2><h2 id="fonts">Fonts</h2>',
  '<h2 id="body">B</h2><h2 id="cookie">C</h2><h2 id="images">I</h2><h2 id="location">L</h2><h2 id="designmode">D</h2>',
  '<a href="/x">1<object><a href="/y">2</a></object></a>',
  '<table><tr><td><a>q<table><a>r</a></table></a></td></tr></table>',
  '<table><div>foster</div><tr><td>x</td></tr></table><p>after</p>',
  '<p>unclosed <strong>bold <em>both</p><p>next',
  '<p>a &lt; b &amp;&amp; c &gt; d "quoted" \'single\' &nbsp; &copy; \u00e9 \u{1F600}</p>',
  '<ul><li>one<li>two</ul><p>para<p>para2',
  // `is` on a kept element: DOMPurify removes the element with its content.
  '<p is="x-y">kept text</p><p>after</p>',
  '<div><span is="">s</span>t</div>',
  // A stored wrapper whose table sits in a <p>: no direct TABLE child, no tab stop.
  '<div class="table-scroll" tabindex="0" role="region"><p>x<table><tr><td>1</td></tr></table></p></div>',
  '<svg></svg><div class="table-scroll" tabindex="0" role="region"><p>x<table><tr><td>1</td></tr></table></p></div>',
  // DOMPurify's markup probe: no element child, markup-like text next to a comment.
  '<p>Use &lt;div&gt; tags<!-- note --></p><p>kept</p>',
  // Corner-less tables as markdownToHtml renders them (BLOG-08 renderer): a td in the header row.
  '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><table>\n<thead>\n<tr>\n<td></td>\n<th align="right">Rate</th>\n</tr>\n</thead>\n<tbody><tr>\n<td>Row</td>\n<td align="right">1</td>\n</tr>\n</tbody></table></div>\n',
  '<div class="table-scroll" tabindex="0" role="region" aria-label="Table 1"><table>\n<thead>\n<tr>\n<td align="left"></td>\n<th>Q1</th>\n<th>Q2</th>\n</tr>\n</thead>\n<tbody><tr>\n<td align="left">Leads</td>\n<td>4</td>\n<td>5</td>\n</tr>\n</tbody></table></div>\n',
  '<table><thead><tr><td></td><th>Rate</th></tr></thead><tbody><tr><th>Row</th><td>1</td></tr></tbody></table>',
  '<table><thead><tr><td align="right"></td><th>Rate</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>',
]

/** A MARKDOWN body exercising every post-pass (tables, raw pre, fences, links, title). */
export const MARKDOWN_FIXTURE = [
  '# Title Repeated',
  '',
  'Intro with **bold**, _em_, `code` and a [link](https://example.com/a) plus [local](/blog/x).',
  '',
  '![Alt text](/images/chart.png)',
  '',
  '- one',
  '- two',
  '',
  '1. first',
  '',
  '> quote',
  '',
  '| Stage | Rate |',
  '|---|---|',
  '| SQL | 42% |',
  '',
  '<pre class="raw">raw block</pre>',
  '',
  '```ts',
  'if (a < b && c > d) {}',
  '```',
  '',
  'After the fence.',
].join('\n')

/** Stored bodies full of payloads, with a fence and a table, for renderBlogBody. */
export const PAYLOAD_BODIES = {
  MARKDOWN: [
    '## Kept heading',
    'Intro with a [kept link](https://example.com/kept).',
    '| a | b |\n|---|---|\n| 1 | 2 |',
    ...Object.values(PAYLOADS),
    '```js\nalert(1)\n```',
    ...Object.values(PAYLOADS),
  ].join('\n\n'),
  HTML: [
    '<h2>Kept heading</h2>',
    '<p>Intro with a <a href="https://example.com/kept" target="_blank" rel="noopener noreferrer">kept link</a>.</p>',
    '<table><tr><td>1</td></tr></table>',
    ...Object.values(PAYLOADS),
  ].join(''),
} as const

/**
 * Inputs whose DOMPurify output is a tree the HTML parser would not build (an
 * unwrapped <object> leaves nested anchors). The browser rebuilds it when the
 * string is inserted, and the server sanitizer serves that rebuilt tree, so for
 * these the server output equals the client output as the page inserts it.
 */
export const SAME_DOM_ONLY: ReadonlySet<string> = new Set([
  '<a href="/x">1<object><a href="/y">2</a></object></a>',
  '<table><tr><td><a>q<table><a>r</a></table></a></td></tr></table>',
  // DOMPurify parses in quirks mode, where <table> does not close an open <p>;
  // the page (standards mode) and sanitize-html's parser do close it.
  '<div class="table-scroll" tabindex="0" role="region"><p>x<table><tr><td>1</td></tr></table></p></div>',
  '<svg></svg><div class="table-scroll" tabindex="0" role="region"><p>x<table><tr><td>1</td></tr></table></p></div>',
])

// ----- seeded fuzz inputs (blog-sanitize-parity.test.ts, e2e/blog-sanitize-parity.spec.ts) -----

const FUZZ_TAGS =
  'p a div span table tr td th thead tbody pre code ul li ol h1 h2 img br em strong small blockquote object embed form input button select option textarea svg math mi style script iframe noscript template title xmp font b section label video colgroup col caption dl dd x-y noembed image body head meta base link'.split(
    ' '
  )
const FUZZ_ATTRS =
  'href src id class style onclick onerror target rel tabindex role aria-label aria-describedby aria-owns data-language data-x alt width height loading srcdoc name title for value formaction xlink:href is'.split(
    ' '
  )
const FUZZ_VALUES = [
  '',
  '0',
  ' 0 ',
  'region',
  'pricing',
  'user-content-x',
  'table-scroll',
  'language-js x',
  'javascript:alert(1)',
  ' JaVaScRiPt:x',
  'java\tscript:x',
  'data:image/png,x',
  'vbscript:x',
  'https://e.example/a?b=1&c=2',
  '/rel',
  '#pricing',
  '//cdn.example/x',
  'mailto:a@b.c',
  'a1:b',
  'x:y',
  'noopener',
  'opener',
  '_blank',
  '"quoted"',
  "it's",
  'a<b>c',
  '--> x',
  '</style>',
  'a/>b',
  ' nb',
  '&amp;',
  'Note: x',
  'fixed inset-0',
  'note main-content',
]
const FUZZ_TEXTS = [
  'text',
  'a < b',
  '&lt;b&gt;',
  '&amp;',
  '&nbsp;',
  ' ',
  ' ',
  '\n',
  '<!--c-->',
  '<!--<img src=x onerror=1>-->',
  '&lt;img src=x onerror=alert(1)&gt;',
  '"q"',
  "'s'",
  '<![CDATA[x]]>',
  '</p>',
  '</a>',
  '</table>',
  '<',
  '>',
  '&',
  '\u{1F600}',
]

/**
 * Seeded random markup (tags, attributes and text from the lists above, nested
 * up to three deep, some end tags missing) for the server/client parity checks.
 */
export function fuzzInputs(seed: string, count: number): string[] {
  const rng = createSeededRandom(seed)
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)] as T
  const gen = (depth: number): string => {
    let out = ''
    const n = 1 + Math.floor(rng() * 3)
    for (let k = 0; k < n; k += 1) {
      if (rng() < 0.35 || depth > 2) {
        out += pick(FUZZ_TEXTS)
        continue
      }
      const tag = pick(FUZZ_TAGS)
      let attrs = ''
      for (let j = Math.floor(rng() * 3); j > 0; j -= 1) {
        attrs += ` ${pick(FUZZ_ATTRS)}="${pick(FUZZ_VALUES).replace(/"/g, '&quot;')}"`
      }
      out += `<${tag}${attrs}>${gen(depth + 1)}${rng() < 0.8 ? `</${tag}>` : ''}`
    }
    return out
  }
  return Array.from({ length: count }, () => gen(0))
}

/**
 * Bodies whose H2s (a markdown `#` is demoted to h2) get generated ids in renderBlogBody (duplicates, entities,
 * nested markup, no usable text, a stored unsafe id, a fence and an h1 title).
 */
export const HEADING_BODIES = {
  MARKDOWN: [
    '# Doc title',
    '# FAQ',
    'First.',
    '# FAQ',
    'Second.',
    '# Pricing & Plans',
    '[Jump](#pricing-plans)',
    '# **Why** it matters',
    '# ???',
    '```',
    '## not a heading',
    '```',
  ].join('\n\n'),
  HTML: [
    '<h1>Doc title</h1>',
    '<h2 id="kept">Kept</h2>',
    '<h2 id="__next_f">Bad id</h2>',
    '<h2>Kept</h2>',
    '<table><tr><td>1</td></tr></table>',
  ].join(''),
} as const

/** The heading bodies as renderBlogBody inputs, shared by the parity unit test and the e2e cases. */
export const HEADING_BODY_INPUTS = [
  { content: HEADING_BODIES.MARKDOWN, contentType: 'MARKDOWN' as const, title: 'Doc title' },
  { content: HEADING_BODIES.HTML, contentType: 'HTML' as const },
]
