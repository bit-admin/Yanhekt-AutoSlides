/**
 * A participant count safe to pluralize, or null when the API or a cached pin
 * has no usable number. 0 is unknown too: Yanhekt's list rows report it for an
 * earlier term's course, and no recorded course has no one in it.
 */
export function participantCount(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null
  const count = Number(value)
  return Number.isInteger(count) && count > 0 ? count : null
}
