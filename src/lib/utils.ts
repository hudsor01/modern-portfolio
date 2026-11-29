// Core utility functions
import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// Theme keys minted by @theme in globals.css (--height-control-*, --radius-control, --radius-card).
// Without them tailwind-merge treats h-control-md / rounded-control as unknown and
// never dedupes them against h-12 / rounded-xl. Pinned by scales.test.ts.
export const MERGE_THEME = {
  spacing: ['control-sm', 'control-md', 'control-lg'],
  radius: ['control', 'card'],
}

const twMerge = extendTailwindMerge({ extend: { theme: MERGE_THEME } })

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(...inputs))
}

/**
 * Escape regex metacharacters in a string so it can be embedded literally
 * in a `new RegExp(...)` source. Required whenever the source is built from
 * user input — otherwise an unescaped `(`, `[`, `\`, etc. throws SyntaxError.
 */
export function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
