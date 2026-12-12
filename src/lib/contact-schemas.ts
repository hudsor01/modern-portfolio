/**
 * Contact form schema and its limits: the module the browser loads for /contact. Kept apart
 * from schemas.ts so the contact form's first load does not carry the blog/taxonomy/API schemas.
 * schemas.ts re-exports these names, so server importers are unchanged.
 */

import { z } from 'zod'

// Zod 4 probes `new Function('')` at schema construction to decide whether to
// JIT-compile validators. In the browser the CSP forbids 'unsafe-eval' (and must
// stay that way), so the probe is a reported script-src violation on every page
// that loads these schemas (/contact). Turn the JIT off client-side so the probe
// never runs; the server keeps the JIT.
if (typeof window !== 'undefined') {
  z.config({ jitless: true })
}

/**
 * The message used when a send failed without a visitor-safe reason (a thrown network error, an
 * aborted action, an empty server error). The form shows its own friendly copy for it and never
 * prints this text.
 */
export const SUBMISSION_FAILED = 'Submission failed'

/** The one source for contactFormSchema, every contact field's maxLength and the message counter. */
export const CONTACT_LIMITS = {
  name: 50,
  email: 254,
  company: 100,
  phone: 20,
  subject: 100,
  message: 1000,
} as const

/**
 * Contact form minima. The schema checks them in code points on the trimmed value; the native
 * minLength mirrors them in UTF-16 units on the raw value, so it is never stricter than the
 * server (it never blocks a valid submission) but can be looser: one emoji is 2 units and
 * padding counts, so '😀' or '  a  ' pass minLength={2} and the schema rejects them. The
 * hydrated path's TanStack validator (this same schema) catches that before any request; the
 * no-JS path gets a server round trip with the field error. Parity is claimed for maxima only.
 */
export const CONTACT_MINIMUMS = {
  name: 2,
  subject: 1,
  message: 10,
} as const

/**
 * multipart/form-data encoding sends textarea newlines as CRLF while the textarea value and
 * maxlength count LF; normalising before the length check makes server acceptance equal the
 * client count.
 */
export function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/g, '\n')
}

/**
 * Message length in UTF-16 units, the same measure maxlength enforces. Never count code points
 * here: for the maximum, Zod's code-point count is equal or looser, so anything the UI allows
 * is accepted. That holds for maxima only; see CONTACT_MINIMUMS for the minimum.
 */
export function contactMessageLength(value: string): number {
  return normalizeNewlines(value).length
}

export const contactFormSchema = z
  .object({
    // Zod 4 runs checks and overwrites in chain order: max on the raw value (what maxLength
    // counts), then trim, then min on the trimmed value so whitespace alone never passes.
    name: z
      .string()
      .max(CONTACT_LIMITS.name, `Name cannot exceed ${CONTACT_LIMITS.name} characters`)
      .trim()
      .min(CONTACT_MINIMUMS.name, `Name must be at least ${CONTACT_MINIMUMS.name} characters long`),
    email: z
      .email('Please enter a valid email address')
      .max(CONTACT_LIMITS.email, 'Email address is too long'),
    company: z
      .string()
      .max(
        CONTACT_LIMITS.company,
        `Company name cannot exceed ${CONTACT_LIMITS.company} characters`
      )
      .trim()
      .optional()
      .or(z.literal('')),
    phone: z
      .string()
      .max(CONTACT_LIMITS.phone, `Phone number cannot exceed ${CONTACT_LIMITS.phone} characters`)
      .regex(/^[\d\s+()-]*$/, 'Please enter a valid phone number')
      .optional()
      .or(z.literal('')),
    subject: z
      .string()
      .max(CONTACT_LIMITS.subject, `Subject must not exceed ${CONTACT_LIMITS.subject} characters`)
      .trim()
      .min(
        CONTACT_MINIMUMS.subject,
        `Subject must be at least ${CONTACT_MINIMUMS.subject} character`
      )
      .optional(),
    message: z
      .string()
      .overwrite(normalizeNewlines)
      .max(CONTACT_LIMITS.message, `Message cannot exceed ${CONTACT_LIMITS.message} characters`)
      .trim()
      .min(
        CONTACT_MINIMUMS.message,
        `Message must be at least ${CONTACT_MINIMUMS.message} characters long`
      ),
    honeypot: z.string().optional(),
  })
  .strict()
