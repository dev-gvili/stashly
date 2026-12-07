/**
 * On-demand AI buttons for the item panel: one per feature that has a `manual`
 * button and applies to the file (today: "Generate caption" for an image).
 *
 * The button never downloads the image again. It draws the image the stage is
 * already showing (see `useDisplayedImage`), runs the feature through the
 * indexing queue, and hands the generated text up to the panel, which shows it
 * from its own state. No loader re-runs.
 *
 * @see app/ai/README.md
 */
import { aiFeatures, manualFeatures } from '@/ai/registry'
import { PARALLAX_FEATURE_ID } from '@/ai/features/parallax/run'
import { ECHO_FEATURE_ID } from '@/ai/features/echo/run'
import { ECHO_VOICES, type EchoVoice } from '@/ai/features/echo/models'
import type { AiFeature } from '@/ai/feature'
import { manualButtonView } from '@/ai/feature-state'
import { downloadHint } from '@/ai/model-progress'
import { AIFillIcon, LoaderIcon } from '@/components/icons'
import { useAiFeature } from '@/hooks/useAiFeature'
import { depthMapFromFeatureData, depthMaps, useDepthMap } from '@/hooks/useDepthMap'
import { useDisplayedImage } from '@/hooks/useDisplayedImage'
import { useModelProgress, useRunHint } from '@/hooks/useModelProgress'
import { useEchoVoice } from '@/hooks/useEcho'
import { SegmentedControl, SegmentedControlItem } from '@/ui/segmented-control'
import type { StashItemPanel } from '@/types/stash.types'
import { Button } from '@/ui/button'
import { cn } from '@/utils/styles'
import { useEffect, useMemo, useState, type JSX } from 'react'

function ManualFeatureButton({
  feature,
  item,
  onGenerated,
}: {
  feature: AiFeature
  item: StashItemPanel
  onGenerated: (text: string) => void
}): JSX.Element {
  const { state, run } = useAiFeature(feature, item.id)
  const { status: pixels, capture } = useDisplayedImage(item.id)
  const progress = useModelProgress(feature.id)
  const [captureError, setCaptureError] = useState<string | null>(null)

  // A caption the feature produced goes up to the panel once.
  useEffect(() => {
    if (state.status !== 'done') return
    const description = (state.data as { description?: unknown } | undefined)?.description
    if (typeof description === 'string' && description) onGenerated(description)
  }, [state])

  // A depth map the feature produced goes to the stage, which draws the parallax effect from it.
  useEffect(() => {
    if (state.status !== 'done') return
    const map = depthMapFromFeatureData(item.id, state.data)
    if (map) depthMaps.publish(map)
  }, [state])

  // A feature that reads what the server stored needs no pixels from the stage.
  const needsImage = (feature.manual?.input ?? 'displayed-image') === 'displayed-image'
  const view = manualButtonView({ label: feature.manual?.label ?? feature.id, state, pixels: needsImage ? pixels : 'readable' })
  const doneHint =
    state.status === 'done' ? (feature.manual?.doneHint?.(state.data) ?? null) : null
  // While the model downloads for the first time, say how far it is.
  const runHint = useRunHint(feature.id)
  const runningHint = state.status === 'running' ? (progress ? downloadHint(progress) : runHint) : null
  // Before any run here, a map saved on an earlier visit is already showing on the stage.
  const depth = useDepthMap(item.id)
  const savedHint =
    feature.id === PARALLAX_FEATURE_ID && depth?.source === 'saved' ? 'Depth map saved' : null
  const hint = captureError ?? view.hint ?? runningHint ?? doneHint ?? savedHint

  const onClick = async () => {
    setCaptureError(null)
    if (!needsImage) {
      await run(new File([], item.name, { type: item.file?.mimeType ?? '' }))
      return
    }
    const file = await capture(item.name)
    if (!file) {
      setCaptureError('Could not read the image. Try again once it has finished loading.')
      return
    }
    await run(file)
  }

  return (
    <div className="flex flex-1 min-w-0 flex-wrap bg-sidebar items-center justify-between gap-2 rounded-md  p-2">
      {/* basis-32: in a narrow panel the controls wrap under the hint instead of squeezing it. */}
      <div className="flex min-w-0 flex-1 basis-32 items-center gap-3">
        <AIFillIcon className="size-5 shrink-0" />
        <p
          className={cn(
            'font-stashly text-xs text-muted-foreground',
            (view.isError || captureError) && 'text-destructive'
          )}
        >
          {hint ?? feature.manual?.idleHint ?? 'No caption yet'}
        </p>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {feature.id === ECHO_FEATURE_ID && <EchoVoiceToggle disabled={state.status === 'running'} />}
        <Button
          className="shrink-0 rounded-sm "
          variant="default"
          size="sm"
          disabled={view.disabled}
          onClick={onClick}
        >
          {state.status === 'running' && (
            <LoaderIcon className="size-5 animate-spin" />
          )}
          {view.label}
        </Button>
      </div>
    </div>
  )
}

const VOICE_LABELS: Record<EchoVoice, string> = { noa: 'Noa', adam: 'Adam' }

/** Echo's voice, remembered for the next narration. */
function EchoVoiceToggle({ disabled }: { disabled: boolean }): JSX.Element {
  const [voice, setVoice] = useEchoVoice()
  return (
    <SegmentedControl size="sm" value={voice} onValueChange={(v) => setVoice(v as EchoVoice)} disabled={disabled} aria-label="Voice">
      {ECHO_VOICES.map((v) => (
        <SegmentedControlItem key={v} value={v}>
          {VOICE_LABELS[v]}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}

/**
 * Renders the manual feature buttons that apply to this item, or nothing.
 *
 * @param onGenerated - Called with text a feature produced (a caption), which the panel then shows.
 */
export function AiActions({
  item,
  hasDescription,
  onGenerated,
}: {
  item: StashItemPanel
  /** The item already has a description: buttons that would write one are hidden. */
  hasDescription: boolean
  onGenerated: (text: string) => void
}): JSX.Element | null {
  // `appliesTo` only reads the file's type here; the real pixels come from the stage's image.
  const mimeType = item.file?.mimeType ?? ''
  const features = useMemo(
    () =>
      manualFeatures(aiFeatures, {
        itemId: item.id,
        file: new File([], item.name, { type: mimeType }),
        needsOcr: false,
      }).filter((feature) => !(hasDescription && feature.manual?.onlyWithoutDescription)),
    [item.id, item.name, mimeType, hasDescription]
  )
  if (features.length === 0) return null

  return (
    <div className="flex flex-col gap-3">
      {features.map((feature) => (
        <ManualFeatureButton
          key={feature.id}
          feature={feature}
          item={item}
          onGenerated={onGenerated}
        />
      ))}
    </div>
  )
}
