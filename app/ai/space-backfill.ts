/**
 * Reads the drive's text with One Space's model while nobody is using the app
 * (docs/one-space-plan.md, phase 2). `useAiBackfill` runs it after every AI
 * feature is done, so a scanned page's text exists before it is read, and only
 * in a browser where the switch is on (`isOneSpaceOn`).
 */
import type { PendingSpaceText } from '@/services/space-actions'
import { SPACE_TEXT_MODEL_ID } from '@/utils/space'

export interface SpaceTextDeps {
  /** Resolves once nobody is using the app; rejects when `signal` aborts. */
  waitUntilIdle: (signal: AbortSignal) => Promise<void>
  next: (signal: AbortSignal) => Promise<PendingSpaceText | null>
  embed: (passages: string[]) => Promise<number[][]>
  save: (itemId: string, vectors: { chunkId: string; vector: number[] }[], signal: AbortSignal) => Promise<void>
}

/** The next passages to read, or null when the drive is done. */
export async function fetchPendingSpaceText(signal: AbortSignal): Promise<PendingSpaceText | null> {
  const res = await fetch('/api/items?intent=pending_space_text', { signal })
  if (!res.ok) throw new Error(`pending_space_text failed: ${res.status}`)
  return ((await res.json()) as { next: PendingSpaceText | null }).next
}

/** Saves one file's vectors. */
export async function saveSpaceText(
  itemId: string,
  vectors: { chunkId: string; vector: number[] }[],
  signal: AbortSignal
): Promise<void> {
  const body = new FormData()
  body.append('intent', 'save_space_text')
  body.append('itemId', itemId)
  body.append('model', SPACE_TEXT_MODEL_ID)
  body.append('vectors', JSON.stringify(vectors))
  const res = await fetch('/api/items', { method: 'POST', body, signal })
  if (!res.ok) throw new Error(`save_space_text failed: ${res.status}`)
}

/**
 * Reads passages until none are left. Each round saves before it asks for the
 * next, so a closed tab loses one round at most.
 *
 * @returns How many passages were read.
 * @throws When a request or the model fails, when `signal` aborts, or when the
 *   server hands out a passage that was just saved. The caller tries later.
 */
export async function drainSpaceText(deps: SpaceTextDeps, signal: AbortSignal): Promise<number> {
  let read = 0
  let previous: string | undefined
  for (;;) {
    await deps.waitUntilIdle(signal)
    const next = await deps.next(signal)
    if (!next) return read
    const { itemId, chunks } = next
    if (chunks[0]!.id === previous) throw new Error('A saved passage came back as unread')
    previous = chunks[0]!.id
    const vectors = await deps.embed(chunks.map(({ content }) => content))
    signal.throwIfAborted()
    await deps.save(itemId, chunks.map(({ id }, i) => ({ chunkId: id, vector: vectors[i]! })), signal)
    read += chunks.length
  }
}
