/** What the share window's settings panel shows for a link. */
export interface LinkSettings {
  download: boolean
  expiry: boolean
  /** A `datetime-local` input's value, in the reader's own time zone. */
  expiresAt: string
  password: boolean
  /** A new password being typed. The saved one is never sent to the browser. */
  passwordValue: string
}

interface SavedLink {
  expiresAt: Date | string | null
  downloadable: boolean | null
  hasPassword: boolean
}

function toLocalInput(date: Date | string): string {
  const d = new Date(date)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
}

/** The settings as they are saved on the link. */
export const savedLinkSettings = (link: SavedLink): LinkSettings => ({
  download: link.downloadable ?? true,
  expiry: link.expiresAt !== null,
  expiresAt: link.expiresAt ? toLocalInput(link.expiresAt) : '',
  password: link.hasPassword,
  passwordValue: '',
})

/**
 * What to send to `update_link_settings`: only the settings that differ from
 * the saved link, so one is never undone by changing another. Null when
 * nothing changed; `missing` when a switch is on with nothing filled in.
 *
 * @example
 * shareSettingsChange({ ...savedLinkSettings(link), password: false }, link)
 * // → { change: { removePassword: 'true' } }
 */
export function shareSettingsChange(
  settings: LinkSettings,
  link: SavedLink
): { change: Record<string, string> } | { missing: string } | null {
  const saved = savedLinkSettings(link)
  const change: Record<string, string> = {}

  if (settings.expiry && !settings.expiresAt)
    return { missing: 'Choose a date first.' }
  if (settings.expiry && settings.expiresAt !== saved.expiresAt)
    change.expiresAt = new Date(settings.expiresAt).toISOString()
  if (!settings.expiry && saved.expiry) change.expiresAt = 'null'

  if (settings.password && !settings.passwordValue && !saved.password)
    return { missing: 'Type a password first.' }
  if (settings.password && settings.passwordValue)
    change.password = settings.passwordValue
  if (!settings.password && saved.password) change.removePassword = 'true'

  if (settings.download !== saved.download)
    change.downloadable = String(settings.download)
  return Object.keys(change).length ? { change } : null
}
