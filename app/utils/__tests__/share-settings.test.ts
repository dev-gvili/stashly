import { describe, expect, it } from 'vitest'
import { savedLinkSettings, shareSettingsChange } from '@/utils/share-settings'

const link = { expiresAt: null, downloadable: null, hasPassword: false }
const locked = {
  expiresAt: '2030-01-02T03:04:00.000Z',
  downloadable: false,
  hasPassword: true,
}

describe('shareSettingsChange', () => {
  it('has nothing to save when nothing changed', () => {
    for (const saved of [link, locked])
      expect(shareSettingsChange(savedLinkSettings(saved), saved)).toBeNull()
  })

  it('saves an end date and a password together', () => {
    const settings = {
      ...savedLinkSettings(link),
      expiry: true,
      expiresAt: '2030-01-02T03:04',
      password: true,
      passwordValue: 'open',
    }
    expect(shareSettingsChange(settings, link)).toEqual({
      change: {
        expiresAt: new Date('2030-01-02T03:04').toISOString(),
        password: 'open',
      },
    })
  })

  it('removes a password only when its switch was turned off', () => {
    const saved = savedLinkSettings(locked)
    expect(saved.password).toBe(true)
    expect(shareSettingsChange({ ...saved, download: true }, locked)).toEqual({
      change: { downloadable: 'true' },
    })
    expect(shareSettingsChange({ ...saved, password: false }, locked)).toEqual({
      change: { removePassword: 'true' },
    })
  })

  it('removes the end date when its switch was turned off', () => {
    expect(
      shareSettingsChange(
        { ...savedLinkSettings(locked), expiry: false },
        locked
      )
    ).toEqual({ change: { expiresAt: 'null' } })
  })

  it('says what is missing instead of saving half of it', () => {
    const base = savedLinkSettings(link)
    expect(shareSettingsChange({ ...base, password: true }, link)).toEqual({
      missing: 'Type a password first.',
    })
    expect(shareSettingsChange({ ...base, expiry: true }, link)).toEqual({
      missing: 'Choose a date first.',
    })
  })
})
