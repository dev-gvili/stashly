import { describe, expect, it } from 'vitest'
import { createEchoStore, type PlayableNarration } from '../features/echo/store'

const saved = (audioUrl: string, createdAt = '2026-12-07T10:00:00Z'): PlayableNarration => ({
  itemId: 'item_a',
  source: 'saved',
  audioUrl,
  downloadUrl: `${audioUrl}&dl=1`,
  meta: { lang: 'en', voice: 'noa', model: 'x@y', duration: 10, createdAt, segments: [{ text: 'Hi.', start: 0, end: 1 }] } as PlayableNarration['meta'],
})

describe('echoStore saved narrations', () => {
  it('keeps the playing URL when the same saved narration is published again with a new signature', () => {
    const store = createEchoStore()
    store.publish(saved('https://s3/a.ogg?sig=1'))
    store.publish(saved('https://s3/a.ogg?sig=2'))
    expect(store.get('item_a')?.audioUrl).toBe('https://s3/a.ogg?sig=1')
  })
  it('takes a different saved narration (made again elsewhere)', () => {
    const store = createEchoStore()
    store.publish(saved('https://s3/a.ogg?sig=1'))
    store.publish(saved('https://s3/b.ogg?sig=9', '2026-12-08T10:00:00Z'))
    expect(store.get('item_a')?.audioUrl).toBe('https://s3/b.ogg?sig=9')
  })
  it('swaps in fresh URLs on request, for a link that expired', () => {
    const store = createEchoStore()
    store.publish(saved('https://s3/a.ogg?sig=1'))
    store.refreshSaved('item_a', { audioUrl: 'https://s3/a.ogg?sig=3', downloadUrl: 'https://s3/a.ogg?sig=3&dl=1' })
    expect(store.get('item_a')?.audioUrl).toBe('https://s3/a.ogg?sig=3')
  })
})
