/**
 * Model download progress for the on-demand AI buttons. A feature's `run`
 * publishes what the model client reports while it fetches a model file for the
 * first time; the button reads it for the line under it. Nothing here touches
 * React, the indexing queue or a loader: the numbers go straight from the worker
 * to the button, like `useDepthMap` does for the depth map.
 *
 * Pure apart from the store, so the parsing and the wording are unit-tested.
 */

import { formatSize } from '@/utils/formaters'

export interface DownloadProgress {
  loaded: number
  total: number
}

/**
 * Reads a progress message from a model client. Takes the shape transformers.js
 * and `depth.worker.ts` both send, `{ status: 'progress', loaded, total }`.
 * Anything else (other statuses, missing or impossible numbers) gives null.
 */
export function parseDownloadProgress(raw: unknown): DownloadProgress | null {
  if (!raw || typeof raw !== 'object') return null
  const { status, loaded, total } = raw as Record<string, unknown>
  if (status !== 'progress') return null
  if (typeof loaded !== 'number' || typeof total !== 'number') return null
  if (!Number.isFinite(loaded) || !Number.isFinite(total) || total <= 0 || loaded < 0) return null
  return { loaded: Math.min(loaded, total), total }
}

/**
 * The line under a button while a model downloads. Decimal megabytes, as the
 * Hugging Face file list shows them. Once everything has arrived the model is
 * still being set up on the GPU, which takes a few seconds more.
 */
export function downloadHint({ loaded, total }: DownloadProgress): string {
  if (loaded >= total) return 'Loading model…'
  const percent = Math.floor((loaded / total) * 100)
  return `Downloading · ${percent}% of ${formatSize('byte', 'unit', total)}`
}

/** One progress value per feature id. */
export function createModelProgressStore() {
  const values = new Map<string, DownloadProgress>()
  const listeners = new Set<() => void>()
  const emit = () => listeners.forEach((listener) => listener())

  return {
    publish(featureId: string, progress: DownloadProgress) {
      values.set(featureId, progress)
      emit()
    },
    clear(featureId: string) {
      if (values.delete(featureId)) emit()
    },
    /** The same object until the next `publish`, as `useSyncExternalStore` needs. */
    get(featureId: string): DownloadProgress | null {
      return values.get(featureId) ?? null
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export type ModelProgressStore = ReturnType<typeof createModelProgressStore>

/** The tab's one store, written by features' `run` and read by their buttons. */
export const modelProgress = createModelProgressStore()

/**
 * A short line a running feature publishes for its button ("Reading sentence
 * 3 of 12"), one per feature id. Shown when no download is in progress.
 */
export function createRunHintStore() {
  const values = new Map<string, string>()
  const listeners = new Set<() => void>()
  const emit = () => listeners.forEach((listener) => listener())
  return {
    publish(featureId: string, hint: string) {
      if (values.get(featureId) === hint) return
      values.set(featureId, hint)
      emit()
    },
    clear(featureId: string) {
      if (values.delete(featureId)) emit()
    },
    get(featureId: string): string | null {
      return values.get(featureId) ?? null
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/** The tab's one run-hint store, written by features' `run` and read by their buttons. */
export const runHints = createRunHintStore()
