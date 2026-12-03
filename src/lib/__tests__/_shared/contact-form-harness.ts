import { vi } from 'vitest'
import type { useActionState as UseActionState } from 'react'

// Mock plumbing for tests that drive the real `useContactForm` hook with its server actions and
// React's `useActionState` replaced. Each test file keeps its own `vi.mock(...)` calls and
// `vi.hoisted` (both are hoisted per file) and delegates the bodies here:
//   const mocks = await vi.hoisted(async () =>
//     (await import('@/lib/__tests__/_shared/contact-form-harness')).createContactFormMocks())
//   vi.mock('@/app/contact/actions', async () =>
//     (await import('@/lib/__tests__/_shared/contact-form-harness')).contactActionsModule(mocks))
// This module imports nothing from src, so a mock factory can load it without a cycle.

export type ContactFormMocks = ReturnType<typeof createContactFormMocks>

export function createContactFormMocks() {
  return {
    submitMock: vi.fn(),
    submitActionMock: vi.fn(),
    useActionStateMock: vi.fn(),
    actual: { useActionState: undefined as unknown as typeof UseActionState },
  }
}

// `@/app/contact/actions`: the hydrated action and the progressive (form-bound) one.
export function contactActionsModule(mocks: ContactFormMocks) {
  return {
    submitContactForm: mocks.submitMock,
    submitContactFormAction: mocks.submitActionMock,
  }
}

// `react`: everything real except `useActionState`, which is the mock; the real one is kept on
// `mocks.actual` so the pass-through below can still call it.
export function reactWithActionStateMock<R extends { useActionState: typeof UseActionState }>(
  original: R,
  mocks: ContactFormMocks
) {
  mocks.actual.useActionState = original.useActionState
  return { ...original, useActionState: mocks.useActionStateMock }
}

// Default for `beforeEach`: the mocked `useActionState` runs the real one.
export function passThroughActionState(mocks: ContactFormMocks) {
  mocks.useActionStateMock.mockImplementation(((...args: Parameters<typeof UseActionState>) =>
    mocks.actual.useActionState(...args)) as never)
}
