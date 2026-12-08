import { useEffect, useState } from 'react'
import { detectAiDevice, type AiDevice } from '@/ai/capabilities'

/**
 * This browser's GPU support, or null until it has answered.
 *
 * @example
 * const device = useAiDevice()
 */
export function useAiDevice(): AiDevice | null {
  const [device, setDevice] = useState<AiDevice | null>(null)
  useEffect(() => void detectAiDevice().then(setDevice), [])
  return device
}
