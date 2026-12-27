import { describe, expect, it } from 'vitest'
import { LOST_REPLY_MESSAGE } from '@/utils/lost-reply'
import { refusalText, wentThrough } from '@/utils/refusal'

describe('refusalText', () => {
  it('reads both shapes our routes refuse with', () => {
    expect(refusalText({ success: false, error: 'No access' })).toBe('No access')
    expect(refusalText({ error: 'No access' })).toBe('No access')
  })

  it('is null for a yes, a redirect and no answer yet', () => {
    for (const reply of [{ success: true }, { pinned: false }, undefined, null, {}, { error: '' }]) {
      expect(refusalText(reply)).toBeNull()
    }
  })

  it('leaves a lost reply to ConnectionNotice, but it did not go through', () => {
    const lost = { success: false, error: LOST_REPLY_MESSAGE }
    expect(refusalText(lost)).toBeNull()
    expect(wentThrough(lost)).toBe(false)
  })
})

describe('wentThrough', () => {
  it('is true for a yes and for a redirect, which leaves no data', () => {
    for (const reply of [{ ok: true }, { success: true }, undefined]) expect(wentThrough(reply)).toBe(true)
  })

  it('is false for a refusal', () => {
    expect(wentThrough({ error: 'No access' })).toBe(false)
  })
})
