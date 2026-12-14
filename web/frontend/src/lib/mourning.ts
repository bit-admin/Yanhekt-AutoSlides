/**
 * Mourning mode, set at build time: when `VITE_MOURNING_LINE` holds a line
 * (in the shell or `frontend/.env.local` when running `npm run build`), Home
 * turns black and white and the header shows that line in place of the
 * greeting. Unset or blank means off. Never in the demo build.
 */

/** The line, trimmed; null when unset or blank. */
export const readMourningLine = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null
  const line = raw.trim()
  return line ? line : null
}

/** The build's mourning line, or null when mourning mode is off. */
export const mourningLine = (): string | null =>
  __DEMO__ ? null : readMourningLine(import.meta.env.VITE_MOURNING_LINE)
