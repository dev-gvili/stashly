import { describe, expect, it } from 'vitest'
import { loadedMetadata, videoRatio } from '../video-player'

// `useVideoPlayer` learned the duration from the `loadedmetadata` event alone.
// The `<video>` is in the server's HTML, so the browser can fire that event
// before React attaches a listener; the clock then stayed at 0:00 and the seek
// bar had a maximum of 0 for as long as the page was open.
describe('loadedMetadata', () => {
  it('is null while the element has not read its metadata', () => {
    expect(
      loadedMetadata({ readyState: 0, duration: NaN, videoWidth: 0, videoHeight: 0 })
    ).toBeNull()
  })

  it('reads an element that had its metadata before anyone listened', () => {
    expect(
      loadedMetadata({ readyState: 1, duration: 20, videoWidth: 360, videoHeight: 640 })
    ).toEqual({ duration: 20, width: 360, height: 640 })
  })

  it('gives 0 for a duration the slider cannot use', () => {
    const el = { readyState: 4, videoWidth: 640, videoHeight: 360 }
    expect(loadedMetadata({ ...el, duration: Infinity })?.duration).toBe(0)
    expect(loadedMetadata({ ...el, duration: NaN })?.duration).toBe(0)
  })
})

// A phone gives the player a frame of the video's own shape. A fixed 16:9 box
// drew a portrait video 108 px wide on a 390 px screen.
describe('videoRatio', () => {
  it('prefers the size the element decoded over the saved one', () => {
    expect(videoRatio({ width: 360, height: 640 }, { width: 640, height: 360 })).toBe(360 / 640)
  })

  it('uses the saved size until the element knows its own', () => {
    expect(videoRatio({ width: 0, height: 0 }, { width: 720, height: 1280 })).toBe(720 / 1280)
  })

  it('falls back to 16:9 when neither is known', () => {
    expect(videoRatio({ width: 0, height: 0 }, null)).toBe(16 / 9)
    expect(videoRatio({ width: 0, height: 0 }, { width: null, height: null })).toBe(16 / 9)
    expect(videoRatio({ width: 0, height: 0 }, { width: 1280, height: 0 })).toBe(16 / 9)
  })
})
