import { describe, expect, it } from 'vitest'
import { loadedMetadata } from '../video-player'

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
