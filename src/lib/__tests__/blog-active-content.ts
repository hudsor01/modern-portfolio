/**
 * Shared fixtures for the blog sanitizer tests: payloads that must never reach a
 * post page, and a checker that lists any active content left in a body.
 * Not a test file itself (no `.test.` in the name).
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
}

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

/**
 * Everything active in `html` (an article body fragment): forbidden or foreign
 * elements, event-handler and srcdoc/formaction attributes, and href/src URLs with
 * a javascript:, vbscript: or data: scheme. `parse` turns a full document string
 * into a Document (DOMParser in a DOM environment, jsdom in node). Empty means safe.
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
        name === 'action'
      ) {
        found.push(`${tag}[${name}]`)
      }
      if (URL_ATTRS.has(name) && ['javascript', 'vbscript', 'data'].includes(scheme(attr.value))) {
        found.push(`${tag}[${name}=${attr.value}]`)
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
  if (/<[^>]*[\s/](on[a-z]+|srcdoc|formaction)\s*=/i.test(html)) found.push('raw handler attribute')
  if (/(javascript|vbscript|data)\s*:/i.test(html)) found.push('raw dangerous scheme')
  return found
}
