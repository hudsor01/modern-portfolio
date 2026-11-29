/**
 * Resolved sRGB hexes for surfaces that cannot resolve CSS variables or oklch
 * (Satori `next/og`, email clients, `meta theme-color`). Each value must equal
 * the naive-clip sRGB conversion of the matching `globals.css` token within 1
 * per channel; `src/lib/__tests__/palette-parity.test.ts` enforces it. Change
 * `globals.css` first, then this file.
 */
export const palette = {
  background: '#f8fafd',
  card: '#fcfdff',
  muted: '#eff2f5',
  foreground: '#0b121a',
  mutedForeground: '#4d5660',
  border: '#d5d8db',
  primary: '#003b75',
  accentText: '#8f4700',
  accent: '#a65c20',
  success: '#2c6330',
  destructive: '#b32228',
  chart1: '#003b75',
  chart2: '#2c6330',
  chart3: '#a65c20',
  chart4: '#5b646f',
  chart5: '#042f54',
} as const

export const PALETTE_TOKENS = {
  background: '--color-background',
  card: '--color-card',
  muted: '--color-muted',
  foreground: '--color-foreground',
  mutedForeground: '--color-muted-foreground',
  border: '--color-border',
  primary: '--color-primary',
  accentText: '--color-accent-text',
  accent: '--color-accent',
  success: '--color-success',
  destructive: '--color-destructive',
  chart1: '--color-chart-1',
  chart2: '--color-chart-2',
  chart3: '--color-chart-3',
  chart4: '--color-chart-4',
  chart5: '--color-chart-5',
} as const satisfies Record<keyof typeof palette, `--color-${string}`>
