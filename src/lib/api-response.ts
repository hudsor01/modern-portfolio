import { logger } from '@/lib/logger'

/**
 * Generic error messages for production
 * Maps error types to user-friendly messages
 */
const PRODUCTION_ERROR_MESSAGES: Record<string, string> = {
  VALIDATION_ERROR: 'Invalid request data',
  DATABASE_ERROR: 'Service temporarily unavailable',
  EMAIL_ERROR: 'Failed to send email. Please try again later.',
  NETWORK_ERROR: 'Network error occurred',
  AUTH_ERROR: 'Authentication failed',
  DEFAULT: 'An unexpected error occurred',
}

/**
 * Log and sanitize error - combines logging with sanitization
 * Returns sanitized message for client while logging full error internally
 */
export function logAndSanitizeError(
  context: string,
  error: unknown,
  errorType: keyof typeof PRODUCTION_ERROR_MESSAGES = 'DEFAULT',
  additionalInfo?: Record<string, unknown>
): string {
  const errorMessage = error instanceof Error ? error.message : 'Unknown error'

  // Always log full error internally
  logger.error(context, new Error(errorMessage), additionalInfo)

  // Return sanitized message for client
  const isDev = process.env.NODE_ENV === 'development'
  if (isDev) {
    return errorMessage
  }

  return PRODUCTION_ERROR_MESSAGES[errorType] ?? (PRODUCTION_ERROR_MESSAGES.DEFAULT as string)
}
