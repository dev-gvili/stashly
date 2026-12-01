/**
 * Temporary migration switch: which features run through the registry instead
 * of their legacy machine. Default is none, so nothing changes until a
 * developer opts a feature in:
 *
 * ```js
 * localStorage.setItem('stashly:ai-registry', 'caption')      // one feature
 * localStorage.setItem('stashly:ai-registry', 'caption,ocr')  // several
 * localStorage.setItem('stashly:ai-registry', 'all')          // every one
 * ```
 *
 * Delete this file together with the legacy machines once every feature is
 * ported and verified (owner's approval required first).
 */

export const REGISTRY_FLAG_KEY = 'stashly:ai-registry'

/** Parses the stored value: `'all'`, or a comma-separated list of feature ids. */
export function parseRegistryFlag(raw: string | null): 'all' | ReadonlySet<string> {
  if (!raw) return new Set()
  const parts = raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.includes('all')) return 'all'
  return new Set(parts)
}

function readStored(): string | null {
  try {
    return typeof localStorage === 'undefined'
      ? null
      : localStorage.getItem(REGISTRY_FLAG_KEY)
  } catch {
    // Blocked storage falls back to the legacy path rather than breaking uploads.
    return null
  }
}

/**
 * Whether a feature runs through the registry now.
 *
 * @param read - Where the flag comes from; tests pass their own.
 */
export function isRegistryFeatureEnabled(
  id: string,
  read: () => string | null = readStored
): boolean {
  const flag = parseRegistryFlag(read())
  return flag === 'all' || flag.has(id)
}
