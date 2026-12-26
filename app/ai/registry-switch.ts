/**
 * Temporary migration switch: which features run through the registry instead
 * of their legacy machine. Every feature that has a legacy machine is on by
 * default: OCR since it read a real scanned PDF (1 Dec 2026), and caption after
 * the idle backfill captioned 40 real images through the registry (8 Dec 2026).
 * The legacy machines run only when this switch says so.
 *
 * A developer can change the default per browser:
 *
 * ```js
 * localStorage.setItem('stashly:ai-registry', '-caption')     // caption back on its legacy machine
 * localStorage.setItem('stashly:ai-registry', '-ocr')         // OCR back on its legacy machine
 * localStorage.setItem('stashly:ai-registry', 'all')          // every feature through the registry
 * localStorage.setItem('stashly:ai-registry', 'none')         // every feature on its legacy machine
 * localStorage.removeItem('stashly:ai-registry')              // the defaults
 * ```
 *
 * Several tokens go in one comma-separated string (`'-caption,-ocr'`).
 *
 * Delete this file together with the legacy machines once every feature is
 * ported and verified (owner's approval required first).
 */

export const REGISTRY_FLAG_KEY = 'stashly:ai-registry'

/**
 * Features that run through the registry unless the flag says otherwise.
 *
 * TEMPORARY (13 Dec 2026, owner's go-ahead pending a decision on this
 * switch): `earmark` is here so an upload is indexed for sound when
 * "Sound search" is on. It has no legacy machine, so without it Earmark never
 * ran after an upload. Tripwire stays out: it scans only at share time.
 * See docs/ai-features-legacy-vs-registry.md, finding 1.
 */
export const DEFAULT_REGISTRY_FEATURES: ReadonlySet<string> = new Set(['ocr', 'caption', 'earmark'])

/** Splits the stored value into its tokens. Nothing stored means no tokens. */
export function parseRegistryFlag(raw: string | null): readonly string[] {
  if (!raw) return []
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
}

function readStored(): string | null {
  try {
    return typeof localStorage === 'undefined'
      ? null
      : localStorage.getItem(REGISTRY_FLAG_KEY)
  } catch {
    // Blocked storage falls back to the defaults rather than breaking uploads.
    return null
  }
}

/**
 * Whether a feature runs through the registry now. Order of precedence:
 * `none` and `-<id>` turn it off, then `all` and `<id>` turn it on, and
 * otherwise `DEFAULT_REGISTRY_FEATURES` decides.
 *
 * @param read - Where the flag comes from; tests pass their own.
 */
export function isRegistryFeatureEnabled(
  id: string,
  read: () => string | null = readStored
): boolean {
  const tokens = parseRegistryFlag(read())
  if (tokens.includes('none') || tokens.includes(`-${id}`)) return false
  if (tokens.includes('all') || tokens.includes(id)) return true
  return DEFAULT_REGISTRY_FEATURES.has(id)
}
