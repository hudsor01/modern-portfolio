import { vi } from 'vitest'

/** A helper module that mutes console.error, the way a shared test util would. */
export function muteConsoleError() {
  return vi.spyOn(console, 'error').mockImplementation(() => {})
}
