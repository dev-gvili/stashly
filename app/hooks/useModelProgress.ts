/**
 * The model download progress a feature has published (see `@/ai/model-progress`),
 * or null when it is not downloading.
 *
 * @example
 * const progress = useModelProgress(feature.id)
 * const hint = progress ? downloadHint(progress) : null
 */
import { modelProgress, type DownloadProgress } from '@/ai/model-progress'
import { useSyncExternalStore } from 'react'

export function useModelProgress(featureId: string): DownloadProgress | null {
  return useSyncExternalStore(
    modelProgress.subscribe,
    () => modelProgress.get(featureId),
    () => null
  )
}
