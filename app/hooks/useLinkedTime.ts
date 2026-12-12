/**
 * Opens an audio or video stage at the moment a link names (`?t=<seconds>`), as
 * a sound search result links it (`soundLinkSearch`).
 *
 * The seek waits for the element's metadata, because `currentTime` set before
 * the browser knows the duration is dropped. It runs once per item and time,
 * after the stage's own reset to 0 (declare this hook after that effect), and
 * never past the end of the track. It only moves the playhead; playing stays
 * the user's choice.
 */
import { useEffect, type RefObject } from 'react'
import { useSearchParams } from 'react-router'
import {
  linkedSeekTarget,
  parseLinkedTime,
  TIME_PARAM,
} from '@/utils/search-evidence'

export function useLinkedTime(
  ref: RefObject<HTMLMediaElement | null>,
  itemId: string
): void {
  const [searchParams] = useSearchParams()
  const seconds = parseLinkedTime(searchParams.get(TIME_PARAM))

  useEffect(() => {
    const el = ref.current
    if (!el || seconds === null) return
    const seek = () => {
      el.currentTime = linkedSeekTarget(seconds, el.duration)
    }
    if (el.readyState >= HTMLMediaElement.HAVE_METADATA) {
      seek()
      return
    }
    el.addEventListener('loadedmetadata', seek, { once: true })
    return () => el.removeEventListener('loadedmetadata', seek)
  }, [ref, itemId, seconds])
}
