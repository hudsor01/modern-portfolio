// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DOMPURIFY_MIRROR } from '../blog-sanitize-policy'

/**
 * The server blog sanitizer (blog-sanitize.server.ts) reproduces DOMPurify's
 * behaviour with copies of DOMPurify's internals (DOMPURIFY_MIRROR, plus the
 * rules pinned below). Dependabot moves dompurify weekly: if an upgrade changes
 * any of them, this fails, instead of the server output silently drifting from
 * what the browser draws. Re-check the server sanitizer against the new
 * DOMPurify source, update the mirror, then this file.
 */

const SOURCE = readFileSync(
  join(process.cwd(), 'node_modules/dompurify/dist/purify.cjs.js'),
  'utf8'
)

/** The string list of a `const NAME = addToSet({}, [ ... ])` (or freeze(addToSet(...))). */
function setLiteral(name: string): string[] {
  const match = SOURCE.match(
    new RegExp(`const ${name} = (?:freeze\\()?addToSet\\(\\{\\}, \\[([^\\]]*)\\]`)
  )
  if (!match) throw new Error(`${name} not found in dompurify`)
  return [...(match[1] as string).matchAll(/"([^"]+)"/g)].map((m) => m[1] as string).sort()
}

/** The source and flags of a `const NAME = seal(/…/flags)`. */
function regexLiteral(name: string): string {
  const line = SOURCE.split('\n').find((l) => l.startsWith(`const ${name} = seal(`))
  if (!line) throw new Error(`${name} not found in dompurify`)
  return line.slice(`const ${name} = seal(`.length, line.lastIndexOf(');'))
}

/** The body of a `const _name = function _name(...) { … };` in DOMPurify. */
function functionBody(name: string): string {
  const start = SOURCE.indexOf(`const ${name} = function ${name}(`)
  if (start === -1) throw new Error(`${name} not found in dompurify`)
  return SOURCE.slice(start, SOURCE.indexOf('\n\t};', start))
}

const literal = (re: RegExp) => `/${re.source}/${re.flags.replace('g', '')}`
const sorted = (set: ReadonlySet<string>) => [...set].sort()

describe('the server sanitizer mirrors the installed DOMPurify', () => {
  it('is DOMPurify 3.5.x', () => {
    const pkg = JSON.parse(
      readFileSync(join(process.cwd(), 'node_modules/dompurify/package.json'), 'utf8')
    ) as { version: string }
    expect(pkg.version).toMatch(/^3\.5\./)
  })

  it('element and attribute sets', () => {
    expect(sorted(DOMPURIFY_MIRROR.FORBID_CONTENTS)).toEqual(setLiteral('DEFAULT_FORBID_CONTENTS'))
    expect(sorted(DOMPURIFY_MIRROR.URI_SAFE_ATTRIBUTES)).toEqual(
      setLiteral('DEFAULT_URI_SAFE_ATTRIBUTES')
    )
    expect(sorted(DOMPURIFY_MIRROR.DATA_URI_TAGS)).toEqual(setLiteral('DEFAULT_DATA_URI_TAGS'))
  })

  it('regular expressions, verbatim', () => {
    expect(literal(DOMPURIFY_MIRROR.IS_ALLOWED_URI)).toBe(regexLiteral('IS_ALLOWED_URI'))
    expect(literal(DOMPURIFY_MIRROR.ARIA_ATTR)).toBe(regexLiteral('ARIA_ATTR'))
    expect(`${literal(DOMPURIFY_MIRROR.ATTR_WHITESPACE)}g`).toBe(regexLiteral('ATTR_WHITESPACE'))
    expect(`${literal(DOMPURIFY_MIRROR.ELEMENT_MARKUP_PROBE)}g`).toBe(
      regexLiteral('ELEMENT_MARKUP_PROBE')
    )
    expect(literal(DOMPURIFY_MIRROR.UNSAFE_ATTR_VALUE)).toBe(regexLiteral('ATTR_VALUE_BREAKOUT'))
  })

  it('an unsafe attribute value: the breakout regex, or attributename containing href', () => {
    const body = functionBody('_isUnsafeAttributeValue')
    expect(body).toContain(
      'if (SAFE_FOR_XML && regExpTest(ATTR_VALUE_BREAKOUT, value)) return true;'
    )
    expect(body).toContain(
      'return stringToLowerCase(name) === "attributename" && stringIndexOf(value, "href") !== -1;'
    )
  })

  it('removing an `is` attribute removes the element (RETURN_DOM)', () => {
    const body = functionBody('_removeAttribute')
    expect(body).toMatch(
      /if \(name === "is"\) \{\s*if \(RETURN_DOM \|\| RETURN_DOM_FRAGMENT\) try \{\s*_forceRemove\(element\);/
    )
  })

  it('every literal-text element is a FORBID_CONTENTS element (removed with its content)', () => {
    for (const tag of setLiteral('LITERAL_TEXT_ELEMENTS')) {
      expect(DOMPURIFY_MIRROR.FORBID_CONTENTS.has(tag), tag).toBe(true)
    }
  })

  it('patch-linkage attributes are `patchsrc` and `for` off label/output (neither is allowed)', () => {
    const body = functionBody('_isPatchLinkageAttribute')
    expect(body).toContain('if (lcName === "patchsrc") return true;')
    expect(body).toContain('return lcName === "for" && lcTag !== "label" && lcTag !== "output";')
  })

  it('a disallowed element keeps its content unless it is in FORBID_CONTENTS', () => {
    const body = functionBody('_sanitizeDisallowedNode')
    expect(body).toContain('if (KEEP_CONTENT && !FORBID_CONTENTS[tagName]')
  })

  it('the attribute walk: last to first, trimmed, named props re-created, unsafe values before force-keep', () => {
    const body = functionBody('_sanitizeAttributes')
    const order = [
      'while (l--)',
      'stringTrim(initValue)',
      '_executeHooks(hooks.uponSanitizeAttribute',
      'value = SANITIZE_NAMED_PROPS_PREFIX + value;',
      'if (_isUnsafeAttributeValue(name, value))',
      'if (hookEvent.forceKeepAttr) continue;',
      'if (!hookEvent.keepAttr)',
      'if (!_isValidAttribute(lcTag, lcName, value))',
      'if (value !== initValue)',
    ]
    let at = 0
    for (const step of order) {
      const next = body.indexOf(step, at)
      expect(next, step).toBeGreaterThan(-1)
      at = next
    }
  })
})
