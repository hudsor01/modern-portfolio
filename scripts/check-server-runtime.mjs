#!/usr/bin/env node
/**
 * check-server-runtime.mjs — prove the built server loads without require(esm).
 *
 * WHY THIS EXISTS
 * Vercel's function runtime cannot require() an ES module. PR #272 imported jsdom
 * on the server; Turbopack kept jsdom external (it is on Next's default
 * server-external list), so the /blog/[slug] chunk required it at runtime, and
 * jsdom requires the ESM-only @exodus/bytes: every post failed with
 * `Failed to load external module jsdom-<hash>: Error [ERR_REQUIRE_ESM]`.
 * Locally `next build` + `node server.js` worked, because Node 22.12+ allows
 * require(esm) by default. `--no-experimental-require-module` turns that off,
 * which reproduces the Vercel failure exactly.
 *
 * WHAT IT CHECKS (after `bun run build`)
 * 1. Every package Turbopack left external for the server (an alias under
 *    .next/node_modules) is a known one: @sentry's runtime injection, postcss
 *    and prettier (CommonJS, or loaded with import()). A new alias means a new
 *    runtime dependency loaded outside the bundle; review it, then add it here.
 *    sanitize-html, htmlparser2 and parse5 (the blog sanitizer) must never be
 *    one: they are partly ESM-only and work only bundled.
 * 2. In a child `node --no-experimental-require-module` (which must report
 *    require(esm) off, or the check fails), every App Router page of the
 *    standalone server is loaded and its layouts/pages evaluated, and every
 *    route handler (api/**, sitemap, robots, …) is loaded, which runs every
 *    external require() they make. Any failure fails the check.
 * 3. The standalone server carries the instrumentation hook
 *    (.next/server/instrumentation.js), and calling its register() under
 *    NEXT_RUNTIME=nodejs creates a Sentry client. Next only finds the hook next to
 *    the app directory (src/instrumentation.ts here); a root instrumentation.ts
 *    builds but is never registered, so server and edge Sentry stay silent. That
 *    was the case until Phase 38: no Node event ever reached Sentry in production.
 * 4. No server file trace (a .nft.json under .next/server) carries project files from
 *    public/ or src/, except the og fonts folder and the one headshot file a route
 *    reads at runtime (TRACED_PROJECT_DIRS: folder prefixes or exact files). A filesystem read whose path Turbopack cannot scope
 *    (join(process.cwd(), file)) traces the whole project into the function: #294's
 *    og-fonts.ts put 892 files, the whole of src/ and public/, into /api/og, and the
 *    build only printed a warning.
 *
 * Usage: node scripts/check-server-runtime.mjs [projectRoot]
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** Server externals Turbopack may create aliases for: name pattern and why it is safe. */
export const KNOWN_ALIASES = [
  { pattern: /^@sentry\/server-runtime-injection-[0-9a-f]+$/, why: '@sentry/nextjs runtime hook' },
  { pattern: /^postcss-[0-9a-f]+$/, why: 'CommonJS; required by sanitize-html' },
  { pattern: /^prettier-[0-9a-f]+$/, why: 'loaded with import() by @react-email/render' },
]

/** The compiled instrumentation hook, relative to the standalone `.next/server`. */
const INSTRUMENTATION_HOOK = join('.next', 'server', 'instrumentation.js')

/** Packages that must stay bundled (ESM-only in part, or depend on ESM-only packages). */
export const MUST_BE_BUNDLED = [
  'sanitize-html',
  'htmlparser2',
  'domhandler',
  'domutils',
  'dom-serializer',
  'domelementtype',
  'entities',
  'parse5',
]

/** The alias names under a .next/node_modules directory (scoped ones as `@scope/name`). */
export function listAliases(nodeModulesDir) {
  if (!existsSync(nodeModulesDir)) return []
  return readdirSync(nodeModulesDir).flatMap((name) =>
    name.startsWith('@') && statSync(join(nodeModulesDir, name)).isDirectory()
      ? readdirSync(join(nodeModulesDir, name)).map((sub) => `${name}/${sub}`)
      : [name]
  )
}

/** Problems with a list of aliases: unknown ones, and any for a must-be-bundled package. */
export function aliasProblems(aliases) {
  const problems = []
  for (const alias of aliases) {
    const pkg = alias.replace(/-[0-9a-f]{8,}$/, '')
    if (MUST_BE_BUNDLED.includes(pkg)) {
      problems.push(`${alias}: ${pkg} must be bundled into the server chunks, never external`)
    } else if (!KNOWN_ALIASES.some((known) => known.pattern.test(alias))) {
      problems.push(`${alias}: unknown server external (review, then add it to KNOWN_ALIASES)`)
    }
  }
  return problems
}

/** Every `page.js` and `route.js` under the built app directory. */
function entryFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return entryFiles(path)
    return name === 'page.js' || name === 'route.js' ? [path] : []
  })
}

/** The client on the SDK's global carrier (`__SENTRY__[<version>].defaultCurrentScope`), if any. */
function sentryClient() {
  const carrier = globalThis.__SENTRY__
  const version = carrier && Object.keys(carrier).find((key) => /^\d/.test(key))
  return carrier?.[version]?.defaultCurrentScope?.getClient?.()
}

/**
 * Loads every entry, and evaluates each page's loader tree, in this process.
 * Used by the child, which must run with require(esm) off.
 */
async function loadEntries(files) {
  if (process.features.require_module !== false) {
    return ['require(esm) is still enabled in the child: the check would prove nothing']
  }
  const { createRequire } = await import('node:module')
  const require = createRequire(import.meta.url)
  globalThis.AsyncLocalStorage = require('node:async_hooks').AsyncLocalStorage
  const failures = []
  for (const file of files) {
    try {
      const mod = require(file)
      if (file.endsWith(INSTRUMENTATION_HOOK)) {
        // Loaded first, so a client present afterwards can only come from register().
        if (sentryClient()) throw new Error('a Sentry client existed before register() ran')
        process.env.NEXT_RUNTIME = 'nodejs'
        await mod.register()
        if (!sentryClient()) throw new Error('register() ran but created no Sentry client')
        continue
      }
      if (file.endsWith('route.js')) continue
      const loaders = []
      const walk = (value, depth) => {
        if (value == null || depth > 64) return
        // Segment loaders are `() => require(...)`; skip anything that takes arguments.
        if (typeof value === 'function') {
          if (value.length === 0) loaders.push(value)
        }
        else if (Array.isArray(value)) for (const v of value) walk(v, depth + 1)
        else if (typeof value === 'object') for (const v of Object.values(value)) walk(v, depth + 1)
      }
      walk(mod.routeModule?.userland?.loaderTree, 0)
      if (loaders.length === 0) throw new Error('no loader tree found')
      for (const load of loaders) await load()
    } catch (error) {
      failures.push(`${file}: ${error?.stack ?? error}`)
    }
  }
  return failures
}

/** Project folders and exact files a server route reads at runtime, so its trace may carry them. */
const TRACED_PROJECT_DIRS = ['src/lib/og-fonts/', 'public/images/richard.jpg']

function traceFiles(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return traceFiles(path)
    return name.endsWith('.nft.json') ? [path] : []
  })
}

/** Traced project files outside TRACED_PROJECT_DIRS, as `<trace>: <file>` lines. */
function traceProblems(root) {
  const serverDir = join(root, '.next', 'server')
  const traces = traceFiles(serverDir)
  const problems = traces.length === 0 ? ['no .nft.json traces under .next/server'] : []
  for (const trace of traces) {
    const { files } = JSON.parse(readFileSync(trace, 'utf8'))
    const stray = files
      .map((f) => relative(root, resolve(dirname(trace), f)).split(sep).join('/'))
      .filter((f) => /^(src|public)\//.test(f))
      .filter((f) => !TRACED_PROJECT_DIRS.some((d) => f.startsWith(d)))
    if (stray.length > 0) {
      problems.push(
        `${relative(root, trace)} traces ${stray.length} project file(s) outside ${TRACED_PROJECT_DIRS.join(', ')} (a filesystem read Turbopack cannot scope?), e.g. ${stray.slice(0, 3).join(', ')}`
      )
    }
  }
  return problems
}

function main(root) {
  const nextDir = join(root, '.next')
  const standalone = join(nextDir, 'standalone')
  if (!existsSync(join(nextDir, 'server')) || !existsSync(standalone)) {
    console.error('check-server-runtime: no build output; run `bun run build` first.')
    return 1
  }
  const problems = aliasProblems(listAliases(join(nextDir, 'node_modules')))
  problems.push(...traceProblems(root))

  const appDir = join(standalone, '.next', 'server', 'app')
  const entries = entryFiles(appDir)
  const pages = entries.filter((p) => p.endsWith('page.js'))
  const routes = entries.length - pages.length
  const blog = pages.find((p) => relative(appDir, p) === join('blog', '[slug]', 'page.js'))
  if (!blog) problems.push('the standalone build has no blog/[slug]/page.js')
  if (routes === 0) problems.push('the standalone build has no route handlers')
  const hook = join(standalone, INSTRUMENTATION_HOOK)
  if (!existsSync(hook)) {
    problems.push(
      'the standalone build has no .next/server/instrumentation.js: Next registers the hook only from next to the app directory (src/instrumentation.ts), so server Sentry would never initialise'
    )
  }

  const child = spawnSync(
    process.execPath,
    [
      '--no-experimental-require-module',
      fileURLToPath(import.meta.url),
      '--load-entries',
      ...(existsSync(hook) ? [hook] : []),
      ...entries,
    ],
    {
      cwd: standalone,
      encoding: 'utf8',
      env: { ...process.env, NODE_OPTIONS: '' },
      timeout: 120_000,
    }
  )
  if (child.error) problems.push(`the loader child did not finish: ${child.error.message}`)
  else if (child.status !== 0) {
    problems.push(`loading without require(esm) failed:\n${child.stderr}${child.stdout}`)
  }

  if (problems.length > 0) {
    console.error(`check-server-runtime: ${problems.length} problem(s)\n- ${problems.join('\n- ')}`)
    return 1
  }
  console.log(
    `check-server-runtime: ${pages.length} pages and ${routes} route handlers load without require(esm); instrumentation hook registers a Sentry client; no server trace carries project files outside ${TRACED_PROJECT_DIRS.join(', ')}; server externals: ${
      listAliases(join(nextDir, 'node_modules')).join(', ') || 'none'
    }`
  )
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv[2] === '--load-entries') {
    const failures = await loadEntries(process.argv.slice(3))
    if (failures.length > 0) {
      console.error(failures.join('\n\n'))
      process.exit(1)
    }
  } else {
    process.exit(main(process.argv[2] ?? process.cwd()))
  }
}
