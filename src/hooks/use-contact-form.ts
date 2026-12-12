/**
 * useContactForm - Simplified contact form hook using TanStack Form
 * Consolidates validation, state management, and submission logic
 */

import type { SubmitEvent } from 'react'
import { useActionState, useCallback, useEffect, useMemo, useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { track } from '@vercel/analytics'
import { z } from 'zod'
import { contactFormSchema, SUBMISSION_FAILED } from '@/lib/contact-schemas'
import { handleHookError } from '@/lib/error-handling'
import { submitContactForm, submitContactFormAction } from '@/app/contact/actions'
import type { ContactFormData } from '@/types/api'
import type {
  ContactActionState,
  ContactFormErrors,
  SubmitStatus,
  UseContactFormReturn,
} from '@/types/forms'

const initialFormData: ContactFormData = {
  name: '',
  email: '',
  company: '',
  phone: '',
  message: '',
  honeypot: '',
}

const INITIAL_ACTION_STATE: ContactActionState = { status: 'idle' }

const FIELD_KEYS = ['name', 'email', 'company', 'phone', 'message'] as const

export function useContactForm(): UseContactFormReturn {
  // The first argument must be the imported server action itself. A client
  // wrapper loses $$FORM_ACTION and SSR falls back to a javascript: URL, which
  // breaks the no-JS path.
  const [actionState, formAction, isActionPending] = useActionState(
    submitContactFormAction,
    INITIAL_ACTION_STATE
  )
  const [localStatus, setLocalStatus] = useState<SubmitStatus>('idle')
  const [localError, setLocalError] = useState<Error | null>(null)
  // False on the server and the first client render, so SSR markup carries no
  // `novalidate` and a no-JS or pre-hydration submit keeps native validation.
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])
  const [actionStateDismissed, setActionStateDismissed] = useState(false)
  // useForm re-applies defaultValues on every render, so values seeded from a
  // progressive result live in state and are cleared together with form.reset.
  const [defaults, setDefaults] = useState<ContactFormData>(() => ({
    ...initialFormData,
    ...actionState.values,
  }))

  const form = useForm({
    defaultValues: defaults,
    validators: {
      onChange: contactFormSchema,
    },
    onSubmitInvalid: ({ value }) => {
      const result = contactFormSchema.safeParse(value)
      if (result.success) return
      const fieldErrors = z.flattenError(result.error).fieldErrors as Record<string, string[]>
      const first = FIELD_KEYS.find((key) => (fieldErrors[key]?.length ?? 0) > 0)
      if (first) document.getElementById(first)?.focus()
    },
    onSubmit: async ({ value }) => {
      setActionStateDismissed(true)
      setLocalStatus('submitting')
      setLocalError(null)

      try {
        const result = await submitContactForm(value)

        if (result.success) {
          setLocalStatus('success')
          // Conversion event for Vercel Web Analytics: fires only after the server
          // action reports success, and carries no form content.
          track('Contact Submitted', { location: 'contact-form' })
          setDefaults(initialFormData)
          form.reset(initialFormData)
        } else {
          setLocalStatus('error')
          setLocalError(new Error(result.error || SUBMISSION_FAILED))
        }
      } catch (err) {
        handleHookError(
          err,
          { operation: 'submitContactForm', component: 'useContactForm' },
          // Log the real error, but keep only the fixed sentinel in state so a
          // thrown message ("Failed to fetch") can never reach the UI.
          (thrown) => setLocalError(thrown ? new Error(SUBMISSION_FAILED) : null)
        )
        setLocalStatus('error')
      }
    },
  })

  const formData = form.state.values as ContactFormData
  const errors = useMemo<ContactFormErrors>(() => {
    const result = contactFormSchema.safeParse(formData)
    if (result.success) {
      return {}
    }

    const fieldErrors = z.flattenError(result.error).fieldErrors
    const mapped: ContactFormErrors = {}

    for (const key in fieldErrors) {
      const messages = fieldErrors[key as keyof typeof fieldErrors]
      if (messages && messages.length > 0) {
        mapped[key as keyof ContactFormErrors] = messages[0]
      }
    }

    return mapped
  }, [formData])

  const showActionState = !actionStateDismissed
  const fromAction = showActionState && localStatus === 'idle' && actionState.status !== 'idle'
  const submitStatus: SubmitStatus = fromAction ? actionState.status : localStatus

  const error = useMemo<Error | null>(() => {
    if (localError) return localError
    if (showActionState && actionState.status === 'error') {
      return new Error(actionState.error ?? SUBMISSION_FAILED)
    }
    return null
  }, [localError, showActionState, actionState.status, actionState.error])

  const serverFieldErrors = useMemo<ContactFormErrors>(() => {
    const mapped: ContactFormErrors = {}
    if (!showActionState || !actionState.validationErrors) return mapped
    for (const key of FIELD_KEYS) {
      const message = actionState.validationErrors[key]?.[0]
      if (message) mapped[key] = message
    }
    return mapped
  }, [showActionState, actionState.validationErrors])

  // Calculate form progress
  const progress = calculateProgress(formData)
  const isSubmitting = localStatus === 'submitting' || isActionPending

  // The one hydrated submit path: bind it to `<form onSubmit>`. Both guards live
  // here so no caller can reach TanStack's handleSubmit without them.
  const handleSubmit = useCallback(
    async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
      // Stops React's native form action too (react-dom checks defaultPrevented),
      // so it must run first, even for a submit the guard below ignores.
      event.preventDefault()
      // Re-entry guard. TanStack's handleSubmit has none, and `isSubmitting` only
      // disables the button after validation and a re-render, so a double click
      // or a programmatic requestSubmit would start a second send.
      // form.state.isSubmitting is set synchronously when handleSubmit starts and
      // stays true until onSubmit settles.
      if (isSubmitting || form.state.isSubmitting) return
      // A bot that sets the trap's `.value` directly never fires onChange, so
      // TanStack would submit an empty honeypot. Read it from the DOM, as the
      // no-JS path does, so both paths judge the same filled form.
      const trap = event.currentTarget.elements.namedItem('honeypot')
      if (trap instanceof HTMLInputElement && trap.value !== '') {
        form.setFieldValue('honeypot', trap.value)
      }
      await form.handleSubmit()
    },
    [form, isSubmitting]
  )

  function resetForm(): void {
    setDefaults(initialFormData)
    form.reset(initialFormData)
    setLocalStatus('idle')
    setLocalError(null)
    setActionStateDismissed(true)
  }

  return {
    form,
    formData,
    errors,
    handleSubmit,
    submitStatus,
    progress,
    isSubmitting,
    resetForm,
    error,
    formAction,
    serverFieldErrors,
    fromAction,
    noValidate: mounted,
  }
}

function calculateProgress(values: ContactFormData): number {
  let filled = 0
  const total = 3

  if (values.name.length >= 2) filled += 1
  if (values.email.includes('@')) filled += 1
  if (values.message.length >= 10) filled += 1

  // Bonus points for optional fields
  if (values.company) filled += 0.2
  if (values.phone) filled += 0.2

  return Math.min(100, Math.round((filled / total) * 100))
}
