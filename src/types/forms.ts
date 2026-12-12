/**
 * Form Types - Centralized for TanStack Form
 * Consolidated from src/lib/forms/form-types.ts
 */

import type { SubmitEvent } from 'react'
import type { AnyFieldMeta } from '@tanstack/react-form'
import type { ContactFormData } from './api'

// ============================================================================
// TanStack Form Core Types
// ============================================================================

/**
 * The field meta keys components read, picked from TanStack's own type so a key
 * that does not exist at runtime cannot type-check. `isDirty` turns true once the
 * user changes the value and stays true even if it is changed back.
 */
type FieldMeta = Pick<
  AnyFieldMeta,
  'errors' | 'isTouched' | 'isBlurred' | 'isDirty' | 'isPristine' | 'isValidating'
>

/** Field state containing value and metadata */
interface FieldState<TValue = unknown> {
  value: TValue
  meta: FieldMeta
}

/**
 * Simplified FieldApi type for use in components
 * Represents the essential properties accessed from TanStack Form's FieldApi
 */
export interface TanStackFieldApi<TValue = unknown> {
  state: FieldState<TValue>
  name: string
  getValue: () => TValue
  setValue: (value: TValue) => void
  handleChange: (value: TValue) => void
  handleBlur: () => void
}

// ============================================================================
// Contact Form Types
// ============================================================================

export interface ContactFormErrors {
  name?: string
  email?: string
  company?: string
  phone?: string
  message?: string
}

export type SubmitStatus = 'idle' | 'submitting' | 'success' | 'error'

/** Result of the hydrated `submitContactForm` server action. */
export interface SubmitContactFormResult {
  success: boolean
  message?: string
  error?: string
  validationErrors?: Record<string, string[]>
  retryAfter?: number
}

/** A progressive success redirects to /contact/sent, so the state is never 'success'. */
type ContactActionStatus = 'idle' | 'error'

/**
 * `useActionState` state of the progressive contact form. It is serialised into
 * the page, so it must stay plain JSON. `values` is only set on error and never
 * contains the honeypot.
 */
export interface ContactActionState {
  status: ContactActionStatus
  success?: boolean
  message?: string
  error?: string
  validationErrors?: Record<string, string[]>
  retryAfter?: number
  values?: Partial<Record<'name' | 'email' | 'company' | 'phone' | 'message', string>>
}

export interface UseContactFormReturn {
  // biome-ignore lint/suspicious/noExplicitAny: TanStack Form generic field shape requires any for cross-form typing
  form: any
  formData: ContactFormData
  errors: ContactFormErrors
  /**
   * The only hydrated submit path; bind to `<form onSubmit>`. Prevents the native
   * POST, ignores a submit while one is in flight, and copies a DOM-filled
   * honeypot into the form before handing off to TanStack.
   */
  handleSubmit: (event: SubmitEvent<HTMLFormElement>) => Promise<void>
  submitStatus: SubmitStatus
  progress: number
  isSubmitting: boolean
  resetForm: () => void
  error: Error | null
  /**
   * Bind to `<form action>`. React SSR then emits a POST multipart form bound to
   * the server action, so the form submits without JavaScript.
   */
  formAction: (formData: FormData) => void
  /**
   * First server validation message per field from a progressive submit; shown
   * only when TanStack has none.
   */
  serverFieldErrors: ContactFormErrors
  /**
   * True while the shown status came from a progressive (no-JS / pre-hydration)
   * submit, i.e. the page was just loaded with its error. The error banner then
   * takes focus so the outcome is seen and announced. (A progressive success
   * redirects to /contact/sent instead.)
   */
  fromAction: boolean
  /**
   * True only after mount. Bind to `<form noValidate>` so no-JS and pre-hydration
   * submits keep native validation while the hydrated form shows only schema errors.
   */
  noValidate: boolean
}
