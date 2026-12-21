// Browser stand-in for `@sentry/core/server`, wired by `turbopack.resolveAlias` in next.config.js
// (browser condition only; Node and edge builds resolve the real module).
//
// The browser entry of @sentry/nextjs keeps its server wrappers in the client graph, and they
// import `vercelWaitUntil` from `@sentry/core/server`. Since @sentry/core 11.28.0 that entry is one
// 134 KB module, so Turbopack ships Next's Buffer polyfill and the tunnel-forwarding code with it
// on every route although nothing in the browser can call them.
//
// The real function returns at once unless the `EdgeRuntime` global is a string, which it never is
// in a browser, so this is the same behaviour. A new name imported from `@sentry/core/server` in
// browser-reachable SDK code fails the build ("Export … doesn't exist in target module").
export function vercelWaitUntil(_task: Promise<unknown>): void {}
