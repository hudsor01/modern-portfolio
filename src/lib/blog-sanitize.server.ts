import 'server-only'
import { JSDOM } from 'jsdom'
import { type BlogPurifier, createBlogPurifier } from './blog-sanitize'

/**
 * Server entry of the blog sanitizer: one purifier over one jsdom window for the
 * life of the process, created on first use (never per request).
 *
 * jsdom stays out of every bundle: it is on Next.js's default
 * `serverExternalPackages` list, so the server build `require`s it from
 * node_modules at runtime (bundling it is what broke `isomorphic-dompurify`
 * here: jsdom's `data/patch.json` lookup failed inside the Turbopack bundle),
 * and `server-only` keeps this module out of client code.
 */
let purifier: BlogPurifier | undefined

export function serverBlogPurifier(): BlogPurifier {
  purifier ??= createBlogPurifier(new JSDOM('').window)
  return purifier
}
