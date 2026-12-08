import { useEffect, useSyncExternalStore } from 'react'
import { modelLibrary, type LibrarySnapshot } from '@/ai/model-library'

/**
 * What is stored, downloading and failed in this browser's model library. Reads
 * the storage on mount, and again whenever the window gets focus.
 *
 * @example
 * const { states, downloads } = useModelLibrary()
 */
export function useModelLibrary(): LibrarySnapshot {
  useEffect(() => {
    const refresh = () => void modelLibrary.refresh()
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  return useSyncExternalStore(modelLibrary.subscribe, modelLibrary.get, modelLibrary.get)
}
