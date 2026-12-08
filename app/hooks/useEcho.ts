/**
 * Echo's shared state for components: the narration an item page plays and
 * the chosen voice (see `@/ai/features/echo/store`).
 */
import { echoStore, type PlayableNarration } from '@/ai/features/echo/store'
import type { EchoVoice } from '@/ai/features/echo/models'
import type { StoredNarration } from '@/types/stash.types'
import { narrationMetaSchema } from '@/utils/narration'
import { useEffect, useSyncExternalStore } from 'react'

export function useNarration(itemId: string): PlayableNarration | null {
  return useSyncExternalStore(echoStore.subscribe, () => echoStore.get(itemId), () => null)
}

export function useEchoVoice(): [EchoVoice, (voice: EchoVoice) => void] {
  const voice = useSyncExternalStore(echoStore.subscribe, () => echoStore.voice(), () => 'noa' as EchoVoice)
  return [voice, echoStore.setVoice]
}

/** The sentence the player is on for `itemId` (index into its segments), or null. */
export function usePlayingSegment(itemId: string): number | null {
  return useSyncExternalStore(echoStore.subscribe, () => echoStore.playingSegment(itemId), () => null)
}

/**
 * Publishes a narration saved on an earlier visit, once the loader's streamed
 * `getStoredNarration` arrives and its sidecar reads back. A narration made in
 * this tab always wins (the store keeps it).
 */
export function useStoredNarration(itemId: string, stored: Promise<StoredNarration | null> | null) {
  useEffect(() => {
    if (!stored) return
    let cancelled = false
    stored
      .then(async (found) => {
        if (!found || cancelled) return
        const response = await fetch(found.metaUrl)
        if (!response.ok) throw new Error(`narration sidecar answered ${response.status}`)
        const meta = narrationMetaSchema.parse(await response.json())
        if (!cancelled) echoStore.publish({ itemId, source: 'saved', audioUrl: found.audioUrl, downloadUrl: found.downloadUrl, meta })
      })
      .catch((error) => console.warn('[echo] saved narration not loaded', error))
    return () => {
      cancelled = true
    }
  }, [itemId, stored])
}
