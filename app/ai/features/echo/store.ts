/**
 * What the Echo UI shares across components, outside React Router (like
 * `depthMaps`): the narration the item page plays, the sentence a run has
 * reached, and the chosen voice. A narration made in this tab is published by
 * the feature's `run`; one saved earlier is published from the page's loader.
 */
import type { NarrationMeta } from '@/utils/narration'
import { ECHO_DEFAULT_VOICE, ECHO_VOICES, type EchoVoice } from './models'

export interface PlayableNarration {
  itemId: string
  /** `made`: in this tab, just now. `saved`: read back from the item's bucket. */
  source: 'made' | 'saved'
  /** An object URL (made) or a signed GET (saved) of the Ogg Opus audio. */
  audioUrl: string
  /** A signed GET that downloads (saved); one made here downloads from `audioUrl`. */
  downloadUrl?: string
  meta: NarrationMeta
  /** Whether a narration made here was kept for later; absent for a saved one. */
  saved?: 'saved' | 'view-only' | 'failed'
}

const VOICE_KEY = 'stashly:echo-voice'

function readVoice(): EchoVoice {
  try {
    const stored = localStorage.getItem(VOICE_KEY)
    return (ECHO_VOICES as readonly string[]).includes(stored ?? '') ? (stored as EchoVoice) : ECHO_DEFAULT_VOICE
  } catch {
    return ECHO_DEFAULT_VOICE
  }
}

export function createEchoStore() {
  const narrations = new Map<string, PlayableNarration>()
  /** The sentence the player is on, per item, for the document's highlight. */
  const playing = new Map<string, number>()
  let voice: EchoVoice | null = null
  const listeners = new Set<() => void>()
  const emit = () => listeners.forEach((listener) => listener())

  return {
    /** A made narration replaces whatever was showing; a saved one never replaces one made here. */
    publish(narration: PlayableNarration) {
      const current = narrations.get(narration.itemId)
      if (narration.source === 'saved' && current?.source === 'made') return
      // The same saved narration, signed again by a revalidation: keep the URL that is playing, or the audio restarts.
      if (
        narration.source === 'saved' &&
        current?.source === 'saved' &&
        current.meta.createdAt === narration.meta.createdAt &&
        current.meta.voice === narration.meta.voice
      )
        return
      if (current?.source === 'made' && current.audioUrl !== narration.audioUrl) URL.revokeObjectURL(current.audioUrl)
      narrations.set(narration.itemId, narration)
      emit()
    },
    /** Fresh signed links for a saved narration whose links expired. */
    refreshSaved(itemId: string, urls: { audioUrl: string; downloadUrl?: string }) {
      const current = narrations.get(itemId)
      if (current?.source !== 'saved') return
      narrations.set(itemId, { ...current, ...urls })
      emit()
    },
    get(itemId: string): PlayableNarration | null {
      return narrations.get(itemId) ?? null
    },
    /** Which sentence (index into `meta.segments`) is playing; null when stopped. */
    setPlaying(itemId: string, segment: number | null) {
      if ((playing.get(itemId) ?? null) === segment) return
      if (segment === null) playing.delete(itemId)
      else playing.set(itemId, segment)
      emit()
    },
    playingSegment(itemId: string): number | null {
      return playing.get(itemId) ?? null
    },
    voice(): EchoVoice {
      voice ??= readVoice()
      return voice
    },
    setVoice(next: EchoVoice) {
      voice = next
      try {
        localStorage.setItem(VOICE_KEY, next)
      } catch {
        // Blocked storage: the choice lasts for this tab.
      }
      emit()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/** The tab's one store. */
export const echoStore = createEchoStore()
