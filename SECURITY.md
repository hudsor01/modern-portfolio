# Security policy

This repository hosts the personal portfolio at **richardwhudsonjr.com**.
Security issues are taken seriously even though the project is single-author
and small in scope.

---

## Reporting a vulnerability

**Do not file a public GitHub issue for security problems.**

Report privately via one of:

- Email: [hello@richardwhudsonjr.com](mailto:hello@richardwhudsonjr.com) with subject `SECURITY:` and a description
- GitHub private vulnerability advisory:
  <https://github.com/hudsor01/modern-portfolio/security/advisories/new>

Please include:

1. A description of the vulnerability and its impact
2. Reproduction steps (URL, payload, curl command, etc.)
3. Affected commit SHA or deployed URL if known
4. Any suggested remediation

You will get an acknowledgement within **72 hours**. Coordinated-disclosure
timeline is negotiable; please propose one if you have a preference.

---

## Supported versions

Only the latest commit on `main` (and the currently deployed Vercel
production build) is supported. Preview deployments, feature branches, and
historical tags are out of scope.

---

## Scope

In scope:

- `richardwhudsonjr.com` and Vercel preview subdomains for this project
- Source code under this repository
- API routes under `/api/*` (contact, blog, health, metrics, etc.)

Out of scope:

- Third-party services this app depends on (Neon, Resend, Sentry, Vercel,
  Google Fonts) — report those directly to the vendor
- Denial-of-service testing or load testing
- Physical, social-engineering, or phishing attacks
- Automated scanner output without a demonstrated impact
- Best-practice recommendations without a concrete exploit path

---

## Security posture

Defensive controls currently in place:

### Transport & headers

- HTTPS enforced — `NEXT_PUBLIC_SITE_URL` must be HTTPS in production
  (validated at boot in `src/lib/env-validation.ts`)
- **HSTS**: `max-age=31536000; includeSubDomains; preload`
- **CSP** set per-request in `src/proxy.ts` (built by `src/lib/csp-edge.ts`):
  `default-src 'self'`, `object-src 'self' blob:`, `base-uri 'self'`,
  `form-action 'self'`, `frame-ancestors 'none'`, `upgrade-insecure-requests`.
  `script-src`/`style-src` use `'unsafe-inline'` (not a nonce) — see the note
  under [Known gaps](#known-gaps--follow-ups) for why.
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()` (exact value, pinned in e2e/security-headers.spec.ts and src/lib/__tests__/permissions-policy.test.ts)

### Application

- **CSRF** token validation on mutating routes — `src/lib/csrf-protection.ts`,
  `src/lib/api-csrf.ts`. Exception: `POST /api/blog/[slug]/view` (anonymous
  view counter; `sendBeacon` cannot send the header; rate-limited)
- **Redirects** resolve in `src/proxy.ts` to a static-table or same-origin
  `Location` only (`//` and `\` paths refused)
- **Rate limiting** on contact submissions — `src/lib/rate-limiter/`
- **Input validation** — all external input parsed through Zod schemas
- **URL protocol allowlist** — URL fields constrained to `http` / `https`
  via Zod 4's `protocol` option (`src/lib/schemas.ts`) and a matching
  DOMPurify-pattern runtime helper (`isSafeUrl` in
  `src/lib/sanitization.ts`). Defends against `javascript:` / `data:` /
  `vbscript:` injection, including the WHATWG-parser-divergence bypass
  class (CVE-2026-31809 — embedded ASCII tab/CR/LF in the scheme) and
  protocol-relative URLs (`//evil.com`, open-redirect class)
- **Output sanitization** — blog post bodies are sanitized on the server and
  again on client renders, with one policy (`src/lib/blog-sanitize-policy.ts`).
  The server render (a hard load) uses parse5 + sanitize-html
  (`src/lib/blog-sanitize.server.ts`), with no DOM; client renders (soft
  navigations) use DOMPurify over the browser's window
  (`src/lib/blog-sanitize.ts`). For the same input both give the same page DOM:
  the same string for every fixture and ~99% of fuzz inputs, and otherwise the
  server keeps the same or less (misnested `<p>` split differently, an unknown
  URL scheme dropped); checked by a unit parity test and a
  Chromium/Firefox/WebKit spec (`e2e/blog-sanitize-parity.spec.ts`). A body nested
  deeper than 1,000 elements is cut at that depth on the server and the rest
  discarded (sanitize-html 2.19), and one too deep to parse at all (about 4,562
  levels on Node) is served empty and reported, never raw. Beyond the tag/attribute allow-lists:
  `data:` URLs in `href`/`src` are dropped; `style` is not allowed; class
  tokens are limited to the site's own `table-scroll` (div) and `language-*`
  (code/pre); ids must be slug-shaped and are kept prefixed as
  `user-content-<id>`, a namespace the page shell never uses; in-body
  `#fragment` links and ARIA id references follow the prefix, and ARIA
  references to anything outside the article are dropped; every link with a
  `target` gets `rel="noopener noreferrer"`. Server code must not import
  `jsdom` (`src/lib/__tests__/no-server-jsdom.test.ts`): bundling it via
  `isomorphic-dompurify` broke `/blog/[slug]` under Turbopack before commit
  `bdf52f4`, and requiring it at runtime failed on Vercel with
  `ERR_REQUIRE_ESM` (#272, reverted in #273). Vercel cannot `require()` an ES
  module, so CI loads every page and route handler of the built server under
  `node --no-experimental-require-module` on Node 24 and fails on any unknown
  server external (`scripts/check-server-runtime.mjs`), and e2e serves under
  the same flag. The server sanitizer's copies of DOMPurify internals are
  compared with the installed DOMPurify on every test run
- **Structured logging** — `console.*` banned in application code; all error
  paths route through `src/lib/logger.ts` → Sentry in production

### Secrets & environment

- All secrets injected via Vercel environment variables — never committed
- `.env`, `.env.*` are git-ignored. The Zod schema in
  `src/lib/env-validation.ts` is the authoritative list of expected
  variables — there is no committed `.env.example` to leak from
- Zod schema at boot enforces format, length, and HTTPS requirements
  (`src/lib/env-validation.ts`); production warns on short admin/metrics
  tokens and fails closed if `NEXT_PUBLIC_SITE_URL` isn't HTTPS

### Supply chain

- `bun audit --audit-level=high` fails CI on any unresolved high/critical
  finding, on every pull request and daily against `main`
  (`.github/workflows/audit.yml`). `main` has no branch protection, so the
  failing check flags a merge rather than blocking it.
- Transitive vulnerabilities are pinned through npm-compatible `overrides`
  in `package.json`
- Dependabot version updates open a weekly dependency PR and a monthly GitHub
  Actions PR, skipping releases under 3 days old (`.github/dependabot.yml`)

### Data

- Single Postgres database on Neon, accessed only via Drizzle ORM with
  parameterized queries (`drizzle-orm/neon-http`); no string interpolation
  into SQL
- `/api/seed` is a **POST** guarded by (1) `Authorization: Bearer
  $ADMIN_API_TOKEN` compared with `crypto.timingSafeEqual`, and (2) an
  idempotency check that refuses to run when the blog-posts table is
  non-empty. Fails closed when `ADMIN_API_TOKEN` is unset.

---

## Known gaps / follow-ups

These are publicly documented so reporters don't waste cycles on them:

- Token auth is the only auth. `ADMIN_API_TOKEN` (Bearer) gates `/api/seed`,
  the blog mutation endpoints (POST/PUT/DELETE) and admin reads of unpublished
  posts and counts; `CRON_SECRET` (Bearer) gates `/api/cron/publish-scheduled`;
  `METRICS_API_TOKEN` (`X-Metrics-Token` header) gates `/api/security/metrics`.
  There is no user-facing auth (no login, no sessions, no JWT).
- **CSP `script-src` uses `'unsafe-inline'`** (accepted, bounded residual
  risk). A per-request nonce is incompatible with this site's static
  prerendering: Next.js 16 only injects a nonce when a route renders
  dynamically, so adding one would force `/`, `/about`, `/projects`, `/resume`
  off CDN static caching — and a nonce source in `script-src` makes browsers
  ignore `'unsafe-inline'`, which would block Next's framework-generated inline
  hydration scripts (`self.__next_f.push`) and break hydration on the
  prerendered pages. `experimental.sri` (hash-based) does not cover those
  dynamically-generated inline scripts either. Measured on the Next.js 16.5.3
  production build (2026-12-21; `next build`, served locally): a prerendered
  page carries four kinds of inline `<script>` — one Turbopack chunk bootstrap,
  one `__next_f` init, a run of `self.__next_f.push` RSC flight chunks, and the
  page's JSON-LD blocks — and a page with a streamed Suspense boundary
  (`/projects/revenue-kpi`) adds React's two reveal scripts. Inline `<script>`
  elements per page: `/` 19, `/about` 28, `/resume` 20, `/projects` 23,
  `/tools` 25, of which 3, 5, 4, 5 and 4 are JSON-LD and 14, 21, 14, 16 and 19
  are flight chunks. JSON-LD is `application/ld+json` data, which browsers
  never execute and `script-src` does not govern. The init is one constant
  string and the bootstrap is identical on every prerendered page of a build
  (it lists the shared chunk files, so it changes when they do): two hashes
  would cover both. The flight chunks are what a hash allow-list cannot cover:
  they are each page's own content, they change with any content edit and
  whenever a build renames a chunk file, their number is not fixed (the same
  `/projects` content was split into 17 chunks by the Next.js 16.4.6 build and
  16 by a 16.5.3 build), and ISR and dynamic routes (`/projects/revenue-kpi`,
  `/blog`) produce them when a request renders the page, which no build-time
  list can know. Covering them would take a per-route hash manifest rebuilt
  after every deploy and regeneration and served by the proxy, which sets the
  header before the page body exists. Revisit if Next.js emits CSP hashes for
  its inline scripts or the site moves to dynamic rendering. The residual XSS
  surface is low: no user-generated HTML is rendered, and inline JSON-LD is
  escaped via `safeJsonLdStringify`. The rest of the policy (`object-src`,
  `base-uri`, `form-action`, `frame-ancestors 'none'`,
  `upgrade-insecure-requests`) covers clickjacking and injection-redirect
  vectors. CSP violation **reporting is intentionally not configured** — a
  report sink with no triage workflow adds an unauthenticated POST surface for
  no operational benefit on a static site. Scanners that flag `'unsafe-inline'`
  as an ineffective CSP are reporting this documented tradeoff, not a missing
  header (the header is present and enforced).

---

## Acknowledgements

Thanks in advance for responsible disclosure. If you'd like credit, include
the name/handle you'd like referenced.
