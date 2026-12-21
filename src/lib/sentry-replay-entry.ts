// The only two Sentry exports the idle replay loader needs. `loadReplay`
// (sentry-lazy-replay.ts) dynamically imports THIS module instead of
// `@sentry/nextjs`, so the lazy chunk's namespace is two bindings wide. Importing the
// whole package dynamically makes the bundler keep every export of @sentry/nextjs (and
// of the @sentry/core chunks behind it) in the first-load graph: with 11.28 that cost
// /contact +49.6 KB raw / +16.7 KB gzip.
export { addIntegration, replayIntegration } from '@sentry/nextjs'
