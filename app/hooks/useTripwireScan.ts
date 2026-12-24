import { TRIPWIRE_MODELS } from '@/ai/features/tripwire'
import { fetchScanText } from '@/ai/features/tripwire/api'
import { runTripwire } from '@/ai/features/tripwire/run'
import { getAiGates } from '@/machines/indexing/ai-gates'
import {
  backendOfModelFile,
  findingsFromDetectors,
  needsRescan,
  toFindingRows,
  type FindingRow,
  type StoredFinding,
} from '@/utils/tripwire-findings'
import { useEffect, useState } from 'react'

/**
 * What the share dialog's Tripwire panel shows. `rows` are already masked.
 * There is no "clean" without a stored scan: `scanning` lists only what the
 * exact detectors found so far, and the model may still add to it.
 */
export type TripwireScanState =
  | { phase: 'loading' }
  | { phase: 'no-text' }
  | { phase: 'scanning'; done: number; total: number; rows: FindingRow[] }
  | {
      phase: 'ready'
      status: 'complete' | 'partial'
      scannedAt: string
      backend: 'WebGPU' | 'WASM' | null
      rows: FindingRow[]
    }
  /** The scan could not finish; `rows` holds the exact findings, if any. */
  | { phase: 'error'; rows: FindingRow[] }

interface StoredScan {
  status: string
  detectorsVersion: number
  scannedAt: string
  modelFile: string | null
  findings: StoredFinding[]
}

async function fetchStoredScan(
  itemId: string,
  signal: AbortSignal
): Promise<StoredScan | null> {
  const params = new URLSearchParams({ intent: 'sensitive_scan', itemId })
  const res = await fetch(`/api/items?${params}`, { signal })
  if (!res.ok) throw new Error(`read scan failed: ${res.status}`)
  return ((await res.json()) as { scan: StoredScan | null }).scan
}

/** True when the panel has findings to show, which holds sharing back until "Share anyway". */
export function tripwireHasFindings(state: TripwireScanState): boolean {
  return 'rows' in state && state.rows.length > 0
}

/**
 * Tripwire for one file while the share dialog is open: the stored scan when
 * there is one, otherwise a scan now. The exact detectors' findings show at
 * once; the model runs only when "Scan before sharing" is on. Closing the
 * dialog stops the scan, which saves what it has as partial. A stored scan is
 * scanned again when `needsRescan` says it is out of date: older detectors, or,
 * with the switch on, no model or a partial result.
 */
export function useTripwireScan(
  itemId: string,
  enabled: boolean
): TripwireScanState {
  const [state, setState] = useState<TripwireScanState>({ phase: 'loading' })

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const { signal } = controller
    setState({ phase: 'loading' })

    const show = (
      scan: StoredScan,
      chunks: Parameters<typeof toFindingRows>[1],
      lines: Parameters<typeof toFindingRows>[2]
    ) =>
      setState({
        phase: 'ready',
        status: scan.status === 'complete' ? 'complete' : 'partial',
        scannedAt: scan.scannedAt,
        backend: backendOfModelFile(scan.modelFile, TRIPWIRE_MODELS),
        rows: toFindingRows(scan.findings, chunks, lines),
      })

    void (async () => {
      let exactRows: FindingRow[] = []
      try {
        const [stored, text] = await Promise.all([
          fetchStoredScan(itemId, signal),
          fetchScanText(itemId, signal),
        ])
        if (text.chunks.length === 0) return setState({ phase: 'no-text' })
        const withModel = getAiGates().shareScan
        if (stored && !needsRescan(stored, withModel))
          return show(stored, text.chunks, text.lines)

        exactRows = toFindingRows(
          findingsFromDetectors(text.chunks),
          text.chunks,
          text.lines
        )
        setState({
          phase: 'scanning',
          done: 0,
          total: withModel ? text.chunks.length : 0,
          rows: exactRows,
        })

        await runTripwire({
          itemId,
          signal,
          models: withModel ? TRIPWIRE_MODELS : [],
          priority: 'interactive',
          onProgress: (done, total) => {
            if (!signal.aborted)
              setState({ phase: 'scanning', done, total, rows: exactRows })
          },
        })
        if (signal.aborted) return
        const saved = await fetchStoredScan(itemId, signal)
        if (saved) show(saved, text.chunks, text.lines)
        else setState({ phase: 'error', rows: exactRows })
      } catch {
        if (!signal.aborted) setState({ phase: 'error', rows: exactRows })
      }
    })()

    return () => controller.abort()
  }, [itemId, enabled])

  return enabled ? state : { phase: 'loading' }
}
