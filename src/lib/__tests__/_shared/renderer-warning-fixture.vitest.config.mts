import base from '../../../../vitest.config.mts'

// Config of the child runs in renderer-warning-guard.test.ts: the repo's own config (setup file,
// aliases, jsdom, forks) with `include` replaced by the two fixtures, which the main glob skips.
export default {
  ...base,
  test: {
    ...base.test,
    include: [
      'src/lib/__tests__/_shared/renderer-warning-fixture.tsx',
      'src/lib/__tests__/_shared/renderer-warning-afterall-fixture.tsx',
    ],
  },
}
