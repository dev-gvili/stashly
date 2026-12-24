/** What a `<video>` knows once its metadata is read. */
export type VideoMetadata = { duration: number; width: number; height: number }

/**
 * The element's metadata if it has already been read, else null.
 *
 * A server-rendered `<video>` starts loading before React hydrates, so its
 * `loadedmetadata` can fire with nobody listening. Read this when attaching the
 * listeners, and again from the event. `width` and `height` are the picture as
 * shown (a phone's rotation applied).
 */
export function loadedMetadata(
  el: Pick<HTMLVideoElement, 'readyState' | 'duration' | 'videoWidth' | 'videoHeight'>
): VideoMetadata | null {
  // 1 is HTMLMediaElement.HAVE_METADATA (no DOM globals on the server).
  if (el.readyState < 1) return null
  return {
    // A live or still-growing file reports Infinity: nothing to seek against.
    duration: Number.isFinite(el.duration) ? el.duration : 0,
    width: el.videoWidth,
    height: el.videoHeight,
  }
}
