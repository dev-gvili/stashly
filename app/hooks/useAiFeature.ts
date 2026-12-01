/**
 * Runs an AI feature on demand from a component (a button in the item panel)
 * and tracks its state locally. Nothing here touches React Router, so a run
 * revalidates no loader: the component shows `data` itself.
 *
 * @example
 * const caption = useAiFeature(captionFeature, item.id)
 * <Button onClick={() => caption.run(file)} disabled={caption.state.status === 'running'} />
 */
import type { AiFeature } from '@/ai/feature'
import { toFeatureState, type AiFeatureState } from '@/ai/feature-state'
import { runFeatureNow } from '@/machines/indexing/client'
import { useCallback, useEffect, useRef, useState } from 'react'

export function useAiFeature(feature: AiFeature, itemId: string) {
  const [state, setState] = useState<AiFeatureState>({ status: 'idle' })
  // A run that ends after the component moved to another item, or unmounted, must not set its state.
  const current = useRef(itemId)
  useEffect(() => {
    current.current = itemId
    setState({ status: 'idle' })
    return () => {
      current.current = ''
    }
  }, [itemId])

  const run = useCallback(
    async (file: File) => {
      const startedFor = itemId
      setState({ status: 'running' })
      const output = await runFeatureNow(feature, { itemId, file })
      if (current.current === startedFor) setState(toFeatureState(output))
    },
    [feature, itemId]
  )

  return { state, run }
}
