/**
 * Echo's shared state for components: the narration an item page plays and
 * the chosen voice (see `@/ai/features/echo/store`).
 */
import { echoStore, type PlayableNarration } from '@/ai/features/echo/store'
import type { EchoVoice } from '@/ai/features/echo/models'
import { useSyncExternalStore } from 'react'

export function useNarration(itemId: string): PlayableNarration | null {
  return useSyncExternalStore(echoStore.subscribe, () => echoStore.get(itemId), () => null)
}

export function useEchoVoice(): [EchoVoice, (voice: EchoVoice) => void] {
  const voice = useSyncExternalStore(echoStore.subscribe, () => echoStore.voice(), () => 'noa' as EchoVoice)
  return [voice, echoStore.setVoice]
}
