import { type RunnerTestCase, type RunnerTestFile, type RunnerTestSuite, TestRunner } from 'vitest'
import { installRendererWarningRecorder, type RendererWarningGuard } from './renderer-warning'

// Vitest runner of the whole suite (`test.runner` in vitest.config.mts). It installs the console recorder
// before any setup file or test module is loaded and reports what it recorded from the runner's own hooks,
// which sit outside the suite's hook arrays and every test's context, so hooks, it.fails, skipped files and
// process listeners in a test file cannot hide a warning. The guard holds against ordinary test code; its
// limits (mutating Vitest task/result/file objects or runner internals, a second React copy with its own
// console binding, stack exhaustion, another realm, a warning after the file finished) are listed in
// renderer-warning.ts.

function error(message: string) {
  return { name: 'Error', message, stack: `Error: ${message}` }
}

function failure(first: string, count: number) {
  return error(`React multiple-renderers warning: ${first} (${count} recorded)`)
}

function probeFailure(cause: unknown) {
  return error(`renderer-warning guard: ${cause instanceof Error ? cause.message : String(cause)}`)
}

export default class RendererWarningRunner extends TestRunner {
  private guard: RendererWarningGuard | undefined
  // Recorded so far when the file started, and when the last test finished (isolate: false keeps one worker
  // across files, so counts are per file).
  private fileStart = 0
  private reported = 0

  async onBeforeCollect(_paths: string[]) {
    // Once per worker: the accessor on globalThis outlives a file when isolate is false.
    this.guard ??= installRendererWarningRecorder()
    this.fileStart = this.guard.recorded()
    this.reported = this.fileStart
  }

  // A warning raised while the file is collected (module scope, setup files). The file is failed before it
  // runs; this also covers a file whose tests are all skipped, for which Vitest calls no suite hook.
  onCollected(files: RunnerTestFile[]) {
    const guard = this.guard
    if (!guard) return
    const total = guard.recorded()
    if (total <= this.fileStart) return
    const first = guard.firstSince(this.fileStart)
    for (const file of files) {
      file.result = { state: 'fail', errors: [failure(first, total - this.fileStart)] }
    }
  }

  override onAfterRunTask(test: RunnerTestCase) {
    super.onAfterRunTask(test)
    const guard = this.guard
    if (!guard || !test.result) return
    test.result.errors ??= []
    const errors = test.result.errors
    try {
      guard.assertIntact()
    } catch (cause) {
      test.result.state = 'fail'
      errors.push(probeFailure(cause))
    }
    const total = guard.recorded()
    if (total > this.reported) {
      test.result.state = 'fail'
      errors.push(failure(guard.firstSince(this.reported), total - this.reported))
      this.reported = total
    }
    if (errors.length === 0) test.result.errors = undefined
  }

  override async onAfterRunSuite(suite: RunnerTestSuite) {
    await super.onAfterRunSuite(suite)
    const guard = this.guard
    if (!guard || !('filepath' in suite) || !suite.result) return
    suite.result.errors ??= []
    const errors = suite.result.errors
    try {
      guard.assertIntact()
    } catch (cause) {
      suite.result.state = 'fail'
      errors.push(probeFailure(cause))
    }
    const total = guard.recorded()
    if (total > this.fileStart) {
      suite.result.state = 'fail'
      errors.push(failure(guard.firstSince(this.fileStart), total - this.fileStart))
    }
    if (errors.length === 0) suite.result.errors = undefined
  }
}
