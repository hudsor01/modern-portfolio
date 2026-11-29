/**
 * Scroll containment for wide blog content.
 *
 * Wide tables render inside a keyboard-focusable horizontal scroll region and
 * every raw `<pre>` is a tab stop (WCAG 2.1.1; axe scrollable-region-focusable),
 * so wide content scrolls inside its own box and never widens the page.
 *
 * Dependency-free on purpose: e2e specs import this module without loading
 * `marked`. BlogPostArticle's sanitizer keeps only the attributes emitted here
 * (tabindex="0" on PRE and div.table-scroll, role="region" on div.table-scroll).
 */

export const TABLE_SCROLL_CLASS = 'table-scroll'

export function tableScrollLabel(n: number): string {
  return `Table ${n}`
}

export function tableScrollOpen(n: number): string {
  return `<div class="${TABLE_SCROLL_CLASS}" tabindex="0" role="region" aria-label="${tableScrollLabel(n)}">`
}

export const TABLE_SCROLL_CLOSE = '</div>'

const PRE_OPEN = /<pre(?=[\s>])([^>]*)>/gi

/** Add tabindex="0" to every `<pre>` opening tag that has none. Idempotent. */
export function focusablePre(html: string): string {
  return html.replace(PRE_OPEN, (tag: string, attrs: string) =>
    /\stabindex\s*=/i.test(attrs) ? tag : `<pre tabindex="0"${attrs}>`
  )
}

const TABLE_BLOCK = /<table(?=[\s>])[^>]*>[\s\S]*?<\/table>/gi
const WRAPPER_TAIL = new RegExp(`<div class="${TABLE_SCROLL_CLASS}"[^>]*>\\s*$`, 'i')

/**
 * Wrap each `<table>` in a labelled scroll region, numbered in document order.
 * A table already directly inside a table-scroll wrapper is kept and counted.
 */
export function wrapTables(html: string): string {
  let n = 0
  return html.replace(TABLE_BLOCK, (table: string, offset: number) => {
    n += 1
    if (WRAPPER_TAIL.test(html.slice(0, offset))) return table
    return `${tableScrollOpen(n)}${table}${TABLE_SCROLL_CLOSE}`
  })
}
