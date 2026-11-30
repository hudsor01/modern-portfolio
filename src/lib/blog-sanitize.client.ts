import { type BlogPurifier, createBlogPurifier } from './blog-sanitize'

/**
 * Browser entry of the blog sanitizer: one purifier over the page's `window`,
 * created on first use. Call only where `window` exists (client renders).
 */
let purifier: BlogPurifier | undefined

export function clientBlogPurifier(): BlogPurifier {
  purifier ??= createBlogPurifier(window)
  return purifier
}
