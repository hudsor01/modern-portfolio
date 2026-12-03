// Helpers for tests that render a page to static markup and read the HTML back. Nothing here
// asserts; the expected text, names and URLs stay in each test file.

// Visible text of an HTML fragment: the escapes React emits are undone and tags are dropped.
export function decodeEntities(s: string): string {
  return s
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, '')
}

// The page's BreadcrumbList JSON-LD (undefined when the markup carries none).
export function breadcrumbListJsonLd(html: string) {
  const scripts = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/g)]
  return scripts.map((m) => JSON.parse(m[1] ?? '{}')).find((j) => j['@type'] === 'BreadcrumbList')
}
