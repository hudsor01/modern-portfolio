'use client'

import { CONTACT, mailtoHref } from '@/lib/contact-info'
import { Card } from '@/components/ui/card'
import {
  Mail,
  Send,
  CheckCircle,
  AlertCircle,
  ArrowRight,
  User,
  MessageSquare,
  Building2,
  Phone,
  type LucideIcon,
} from 'lucide-react'
import type { ComponentProps } from 'react'
import Link from 'next/link'
import { Input } from '@/components/ui/input'
import { CONTROL_HOVER, controlVariants, FIELD_STATE } from '@/components/ui/control'
import { cn } from '@/lib/utils'
import { Field, FieldError } from '@/components/ui/field'
import { Label } from '@/components/ui/label'
import {
  CONTACT_LIMITS,
  CONTACT_MINIMUMS,
  contactMessageLength,
  SUBMISSION_FAILED,
} from '@/lib/contact-schemas'
import type { TanStackFieldApi, UseContactFormReturn } from '@/types/forms'

interface ContactFormProps {
  form: UseContactFormReturn
}

// Browsers compile `pattern` with the `v` flag, where the schema's phone regex
// verbatim is an invalid pattern and would be silently ignored. This class is
// the v-flag-safe equivalent (digits, whitespace, + ( ) -).
const PHONE_PATTERN = String.raw`[\d\s+\(\)\-]*`

/**
 * Id of a field's FieldError, so the control can point at it with aria-describedby.
 */
function errorId(name: string): string {
  return `${name}-error`
}

/**
 * Text for a field's FieldError, one message only (the first). TanStack errors render as themselves when a
 * string, else their `message`; anything else is dropped. They show only once
 * the field is touched: the form validates the whole schema on every change, so
 * typing a name would otherwise flag the untouched email and message fields
 * (submit marks every field touched, so nothing stays hidden then). Falls back
 * to the server's (no-JS) field error only when TanStack shows none and the user
 * has not changed the field since: the server judged the value it was sent, so
 * once the field is dirty that message no longer describes what the field holds.
 */
function fieldErrorText(
  meta: { errors?: unknown[]; isDirty?: boolean; isTouched?: boolean },
  serverError: string | undefined
): string {
  let first = ''
  for (const err of meta.isTouched ? (meta.errors ?? []) : []) {
    if (first !== '') break
    if (typeof err === 'string') first = err
    else if (
      typeof err === 'object' &&
      err !== null &&
      'message' in err &&
      typeof err.message === 'string'
    )
      first = err.message
  }
  if (first !== '') return first
  return meta.isDirty ? '' : (serverError ?? '')
}

/**
 * Icon-prefixed text input shared by the name, email, company and phone fields:
 * the field binds id, name, value and the change/blur handlers; every other
 * input attribute is passed through in call-site order.
 */
function IconTextInput({
  field,
  icon: Icon,
  ...rest
}: {
  field: TanStackFieldApi<string>
  icon: LucideIcon
} & Omit<
  ComponentProps<typeof Input>,
  'id' | 'name' | 'value' | 'onChange' | 'onBlur' | 'className'
>) {
  return (
    <div className="relative">
      <div className="pointer-events-none absolute left-3 top-0 flex h-control-md items-center text-muted-foreground">
        <Icon className="w-5 h-5" />
      </div>
      <Input
        id={field.name}
        name={field.name}
        value={field.state.value as string}
        onChange={(e) => field.handleChange(e.target.value)}
        onBlur={field.handleBlur}
        {...rest}
        className="pl-12"
      />
    </div>
  )
}

export function ContactForm({ form: formHook }: ContactFormProps) {
  const {
    form,
    handleSubmit,
    submitStatus,
    isSubmitting,
    error,
    formAction,
    serverFieldErrors,
    fromAction,
    noValidate,
  } = formHook
  // A progressive (no-JS / pre-hydration) error arrives on a freshly loaded page
  // scrolled to the top, where a live region present at load is not reliably
  // announced. Native autofocus works without JS: it scrolls the banner into view
  // and moves focus there, so screen readers read it. React never calls focus()
  // on a div, so hydration cannot pull focus back after the user moves on.
  // A progressive success never renders here: it redirects to /contact/sent.
  const message = error?.message ?? ''
  const reason =
    message === '' || message === SUBMISSION_FAILED
      ? ''
      : /[.!?]$/.test(message)
        ? message
        : `${message}.`
  const emailLink = (
    <a href={mailtoHref} className="text-link">
      {CONTACT.email}
    </a>
  )
  const resultFocus = fromAction
    ? ({ tabIndex: -1, autoFocus: true, 'data-focus-target': '' } as const)
    : {}

  return (
    <Card padding="lg" className="relative flex h-full flex-col">
      <h2 className="look-h3 mb-6">Send a Message</h2>

      <form
        // First interaction sends one 'Contact Started' event via the layout
        // listener (no field values); success sends 'Contact Submitted'.
        data-track-input="Contact Started"
        data-track-location="contact-form"
        // SSR renders a multipart POST bound to submitContactFormAction, so a
        // submit before hydration or without JS posts to the server action and
        // never puts fields in a URL. Once hydrated, the hook's handleSubmit
        // prevents React's action (react-dom checks defaultPrevented), applies the
        // re-entry and honeypot guards, and TanStack submits via
        // submitContactForm. Never set method/encType: React supplies them.
        // Native validation (required/minLength/maxLength/pattern) runs only
        // before hydration and without JS: noValidate is true only after mount,
        // so the hydrated form shows the schema's messages alone.
        noValidate={noValidate}
        action={formAction}
        onSubmit={handleSubmit}
        className="flex flex-1 flex-col gap-6"
      >
        <noscript>
          <div className="flex items-center gap-2 text-foreground bg-muted p-4 rounded-xl mb-2 border border-border">
            <Mail className="w-5 h-5 shrink-0 text-primary" />
            <span>
              Prefer email? Write to{' '}
              <a href={mailtoHref} className="text-link">
                {CONTACT.email}
              </a>
              .
            </span>
          </div>
        </noscript>

        {/* Name & Email Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <form.Field
            name="name"
            children={(field: TanStackFieldApi<string>) => {
              const errorText = fieldErrorText(field.state.meta, serverFieldErrors.name)
              const hasError = errorText !== ''
              return (
                <Field data-invalid={hasError}>
                  <Label htmlFor={field.name}>Name *</Label>
                  <IconTextInput
                    field={field}
                    icon={User}
                    type="text"
                    placeholder="Jane Smith"
                    autoComplete="name"
                    // Native lengths count UTF-16 units of the raw value; the
                    // schema counts code points, max before trim and min after.
                    // So maxLength is never looser than the server (see
                    // CONTACT_LIMITS), and minLength never blocks a valid value
                    // but can pass one the schema rejects (see CONTACT_MINIMUMS).
                    minLength={CONTACT_MINIMUMS.name}
                    maxLength={CONTACT_LIMITS.name}
                    required
                    aria-invalid={hasError}
                    aria-describedby={hasError ? errorId(field.name) : undefined}
                  />
                  <FieldError id={errorId(field.name)}>{errorText}</FieldError>
                </Field>
              )
            }}
          />

          <form.Field
            name="email"
            children={(field: TanStackFieldApi<string>) => {
              const errorText = fieldErrorText(field.state.meta, serverFieldErrors.email)
              const hasError = errorText !== ''
              return (
                <Field data-invalid={hasError}>
                  <Label htmlFor={field.name}>Email *</Label>
                  <IconTextInput
                    field={field}
                    icon={Mail}
                    type="email"
                    placeholder="jane@company.com"
                    autoComplete="email"
                    maxLength={CONTACT_LIMITS.email}
                    required
                    aria-invalid={hasError}
                    aria-describedby={hasError ? errorId(field.name) : undefined}
                  />
                  <FieldError id={errorId(field.name)}>{errorText}</FieldError>
                </Field>
              )
            }}
          />
        </div>

        {/* Company & Phone Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <form.Field
            name="company"
            children={(field: TanStackFieldApi<string>) => {
              const errorText = fieldErrorText(field.state.meta, serverFieldErrors.company)
              const hasError = errorText !== ''
              return (
                <Field data-invalid={hasError}>
                  <Label htmlFor={field.name}>Company / Organization</Label>
                  <IconTextInput
                    field={field}
                    icon={Building2}
                    type="text"
                    placeholder="Acme Inc."
                    autoComplete="organization"
                    maxLength={CONTACT_LIMITS.company}
                    aria-invalid={hasError}
                    aria-describedby={hasError ? errorId(field.name) : undefined}
                  />
                  <FieldError id={errorId(field.name)}>{errorText}</FieldError>
                </Field>
              )
            }}
          />

          <form.Field
            name="phone"
            children={(field: TanStackFieldApi<string>) => {
              const errorText = fieldErrorText(field.state.meta, serverFieldErrors.phone)
              const hasError = errorText !== ''
              return (
                <Field data-invalid={hasError}>
                  <Label htmlFor={field.name}>Phone number</Label>
                  <IconTextInput
                    field={field}
                    icon={Phone}
                    type="tel"
                    placeholder="(555) 123-4567"
                    autoComplete="tel"
                    maxLength={CONTACT_LIMITS.phone}
                    pattern={PHONE_PATTERN}
                    aria-invalid={hasError}
                    aria-describedby={hasError ? errorId(field.name) : undefined}
                  />
                  <FieldError id={errorId(field.name)}>{errorText}</FieldError>
                </Field>
              )
            }}
          />
        </div>

        {/* Message */}
        <form.Field
          name="message"
          children={(field: TanStackFieldApi<string>) => {
            const errorText = fieldErrorText(field.state.meta, serverFieldErrors.message)
            const hasError = errorText !== ''
            return (
              <Field className="flex-1" data-invalid={hasError}>
                <Label htmlFor={field.name}>Message *</Label>
                <div className="relative flex flex-1 flex-col">
                  <MessageSquare className="pointer-events-none absolute left-3 top-3 w-5 h-5 text-muted-foreground" />
                  <textarea
                    id={field.name}
                    name={field.name}
                    value={field.state.value as string}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    required
                    minLength={CONTACT_MINIMUMS.message}
                    maxLength={CONTACT_LIMITS.message}
                    rows={6}
                    className={cn(
                      'min-h-40 w-full flex-1 pl-12 pr-4 py-3 bg-background border rounded-control text-foreground placeholder-muted-foreground resize-none transition duration-300 ease-out',
                      FIELD_STATE
                    )}
                    aria-invalid={hasError}
                    aria-describedby={hasError ? errorId(field.name) : undefined}
                    placeholder="What would you like to discuss?"
                  />
                  <div className="absolute bottom-3 right-3 typography-small text-muted-foreground">
                    {contactMessageLength(field.state.value as string)}/{CONTACT_LIMITS.message}
                  </div>
                </div>
                <FieldError id={errorId(field.name)}>{errorText}</FieldError>
              </Field>
            )
          }}
        />

        {/* Honeypot: a trap for bots. Hidden from assistive tech and the Tab order
            and never autofilled (the name matches no autofill heuristic). Never
            `hidden`/`display:none`, because bots skip those. Enforced in
            emailService.sendContactEmail. */}
        <form.Field
          name="honeypot"
          children={(field: TanStackFieldApi<string>) => (
            <div
              aria-hidden="true"
              className="absolute h-px w-px overflow-hidden whitespace-nowrap [clip-path:inset(50%)]"
            >
              <input
                type="text"
                name="honeypot"
                tabIndex={-1}
                autoComplete="off"
                value={field.state.value as string}
                onChange={(e) => field.handleChange(e.target.value)}
              />
            </div>
          )}
        />

        {/* Submit Button + privacy notice */}
        <div className="space-y-2">
          <button
            type="submit"
            disabled={isSubmitting}
            className={cn(
              controlVariants({ size: 'lg' }),
              'w-full bg-primary text-primary-foreground px-6 transition duration-300 ease-out flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed group shadow-sm',
              CONTROL_HOVER.primary
            )}
          >
            {isSubmitting ? (
              <>
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white" />
                Sending Message...
              </>
            ) : (
              <>
                <Send className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
                Send Message
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </>
            )}
          </button>

          {/* One error surface. Thrown or empty-reason failures show the friendly copy;
              raw exception text never renders. */}
          {(submitStatus === 'error' || error) && (
            <div
              role="alert"
              {...resultFocus}
              className="flex items-start gap-2 text-destructive bg-destructive/10 p-4 rounded-xl"
            >
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {reason === '' ? (
                  <>
                    Your message didn't send. Check your connection and try again, or email me
                    directly at {emailLink}.
                  </>
                ) : (
                  <>
                    {reason} You can also email me directly at {emailLink}.
                  </>
                )}
              </span>
            </div>
          )}

          <p className="text-xs font-normal leading-relaxed text-muted-foreground text-center">
            By sending, your name, email and message are used only to reply to you. See the{' '}
            {/* New tab so reading the policy doesn't discard what's been typed. */}
            <Link
              href="/privacy"
              target="_blank"
              rel="noopener"
              aria-label="Privacy Policy (opens in a new tab)"
              className="text-link whitespace-nowrap"
            >
              Privacy Policy
            </Link>
            .
          </p>
        </div>

        {/* Status Messages */}
        {submitStatus === 'success' && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 text-success bg-success/10 p-4 rounded-xl"
          >
            <CheckCircle className="w-5 h-5" aria-hidden="true" />
            Message sent successfully! I'll get back to you soon.
          </div>
        )}
      </form>
    </Card>
  )
}
