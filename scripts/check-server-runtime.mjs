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
 * 2. In a child `node --no-experimental-require-module`, every App Router page
 *    of the standalone server is loaded and its layouts/pages evaluated, which
 *    runs every external require() they make. Any failure fails the check.
 *
 * Usage: node scripts/check-server-runtime.mjs [projectRoot]
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** Server externals Turbopack may create aliases for: name pattern and why it is safe. */
export const KNOWN_ALIASES = [
  { pattern: /^@sentry\/server-runtime-injection-[0-9a-f]+$/, why: '@sentry/nextjs runtime hook' },
  { pattern: /^postcss-[0-9a-f]+$/, why: 'CommonJS; required by sanitize-html' },
  { pattern: /^prettier-[0-9a-f]+$/, why: 'loaded with import() by @react-email/render' },
]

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

function pageFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return pageFiles(path)
    return name === 'page.js' ? [path] : []
  })
}

/** Loads every page and evaluates its loader tree, in this process. Used by the child. */
async function loadPages(files) {
  const { createRequire } = await import('node:module')
  const require = createRequire(import.meta.url)
  globalThis.AsyncLocalStorage = require('node:async_hooks').AsyncLocalStorage
  const failures = []
  for (const file of files) {
    try {
      const mod = require(file)
      const loaders = []
      const walk = (value, depth) => {
        if (value == null || depth > 64) return
        if (typeof value === 'function') loaders.push(value)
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

function main(root) {
  const nextDir = join(root, '.next')
  const standalone = join(nextDir, 'standalone')
  if (!existsSync(join(nextDir, 'server')) || !existsSync(standalone)) {
    console.error('check-server-runtime: no build output; run `bun run build` first.')
    return 1
  }
  const problems = aliasProblems(listAliases(join(nextDir, 'node_modules')))

  const appDir = join(standalone, '.next', 'server', 'app')
  const pages = pageFiles(appDir)
  const blog = pages.find((p) => relative(appDir, p) === join('blog', '[slug]', 'page.js'))
  if (!blog) problems.push('the standalone build has no blog/[slug]/page.js')

  const child = spawnSync(
    process.execPath,
    ['--no-experimental-require-module', fileURLToPath(import.meta.url), '--load-pages', ...pages],
    { cwd: standalone, encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } }
  )
  if (child.status !== 0) {
    problems.push(`loading the pages without require(esm) failed:\n${child.stderr}${child.stdout}`)
  }

  if (problems.length > 0) {
    console.error(`check-server-runtime: ${problems.length} problem(s)\n- ${problems.join('\n- ')}`)
    return 1
  }
  console.log(
    `check-server-runtime: ${pages.length} pages load without require(esm); server externals: ${
      listAliases(join(nextDir, 'node_modules')).join(', ') || 'none'
    }`
  )
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv[2] === '--load-pages') {
    const failures = await loadPages(process.argv.slice(3))
    if (failures.length > 0) {
      console.error(failures.join('\n\n'))
      process.exit(1)
    }
  } else {
    process.exit(main(process.argv[2] ?? process.cwd()))
  }
}
