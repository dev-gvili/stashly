/**
 * A sound track that begins later: how a recording goes on where its saved
 * text ends, without decoding the hours before it. Packets are still read in
 * order, because no format here has an index of them, but reading is cheap.
 */
import type { AudioTrack } from '@/utils/audio-demux'

/** Compressed sound needs a moment before the point it is wanted at to come out right. */
const RUN_UP_SECONDS = 0.5

/**
 * @returns The track, and where its first sound is in the recording, known once
 *   that sound was read. It is `seconds` or a little before.
 */
export function startAt(
  track: AudioTrack,
  seconds: number
): { track: AudioTrack; begins: () => number } {
  if (seconds <= 0) return { track, begins: () => 0 }
  let begins = 0
  if (track.kind === 'pcm')
    return {
      begins: () => begins,
      track: {
        ...track,
        async *blocks(frames) {
          let at = 0
          let started = false
          for await (const planes of track.blocks(frames)) {
            const from = at / track.sampleRate
            at += planes[0]?.length ?? 0
            if (at / track.sampleRate <= seconds) continue
            if (!started) begins = from
            started = true
            yield planes
          }
        },
      },
    }
  return {
    begins: () => begins,
    track: {
      ...track,
      async *packets() {
        let started = false
        for await (const packet of track.packets()) {
          const from = packet.timestamp / 1e6
          if (!started) {
            if (from < seconds - RUN_UP_SECONDS) continue
            started = true
            begins = from
          }
          yield packet
        }
      },
    },
  }
}
