import { wakeBackfill } from '@/ai/backfill'
import { LockFillIcon } from '@/components/icons'
import {
  AiAudioTranscriptionVector,
  AiImageCaptionVector,
  AiOcrVector,
  AiShareScanVector,
  AiSoundSearchVector,
  AiVideoTranscriptionVector,
} from '@/components/states/vectors/ai-vectors'
import { setAiGates, type AiGates } from '@/machines/indexing/ai-gates'
import { useAiDevice } from '@/hooks/useAiDevice'
import { useModelLibrary } from '@/hooks/useModelLibrary'
import type { AiBackfillWaiting } from '@/types/api.types'
import { cn } from '@/utils/styles'
import { useEffect } from 'react'
import { Card } from '@/ui/card'
import { AiBackfillCard } from './ai-backfill-card'
import { AiDeviceCard } from './ai-device-card'
import { AiModelsCard } from './ai-models-card'
import { SaveError, useSaveError } from './notifications-settings'
import { SETTINGS_CARD } from './settings-layout'
import { SettingsSwitchRow } from './settings-switch-row'

// Each row's pipeline, drawn at two thirds of the vectors' 144×96 canvas.
const VECTOR = 'h-16 w-24'

const ROWS = [
  {
    key: 'transcribe',
    visual: <AiAudioTranscriptionVector className={VECTOR} />,
    label: 'Transcribe audio',
    description: 'Whisper, 120+ languages, detected automatically',
    // No upload runs Whisper yet: nothing reads this switch (`ai-gates.ts`).
    unavailable: 'Not built yet',
  },
  {
    key: 'transcribeVideo',
    visual: <AiVideoTranscriptionVector className={VECTOR} />,
    label: 'Transcribe video',
    description: 'Subtitles from the soundtrack, searchable by what is said',
    // No upload runs Whisper yet: nothing reads this switch (`ai-gates.ts`).
    unavailable: 'Not built yet',
  },
  {
    key: 'caption',
    visual: <AiImageCaptionVector className={VECTOR} />,
    label: 'Caption images',
    description: 'Alt text you can search',
  },
  {
    key: 'index',
    visual: <AiOcrVector className={VECTOR} />,
    label: 'Read PDFs for search',
    description: 'Page-by-page OCR into your search index',
  },
  {
    key: 'shareScan',
    visual: <AiShareScanVector className={VECTOR} />,
    label: 'Scan before sharing',
    description: 'Flags names, ID numbers and keys in new uploads. Downloads a 181 MB model',
  },
  {
    key: 'soundSearch',
    visual: <AiSoundSearchVector className={VECTOR} />,
    label: 'Sound search',
    description: 'Find audio and video by how they sound, like rain or a dog barking, right from search. Downloads 160–190 MB, and 365 MB more to search in Hebrew',
  },
] as const

/**
 * AI & privacy: which in-browser pipelines run on new uploads. The gates are
 * checked where each pipeline starts, not only here. Below them: the files still
 * to do, the models this browser keeps, and its graphics card.
 */
export function AiSettings({
  prefs,
  waiting,
}: {
  prefs: AiGates
  waiting: Promise<AiBackfillWaiting>
}) {
  const [failed, onError] = useSaveError()
  const library = useModelLibrary()
  const device = useAiDevice()
  // The saved values (the loader revalidates after each save) drive this
  // tab's indexing gates at once, without waiting for a reload, and reach the
  // tab that works through saved files.
  useEffect(() => {
    setAiGates(prefs)
    wakeBackfill({ gates: prefs })
  }, [prefs])
  return (
    <div className="flex flex-col gap-3">
      <Card className={cn(SETTINGS_CARD, 'gap-0 overflow-hidden p-0')}>
        {ROWS.map((row) => (
          <SettingsSwitchRow
            key={row.key}
            intent="set_ai_pref"
            prefKey={row.key}
            label={row.label}
            description={row.description}
            visual={row.visual}
            unavailable={'unavailable' in row ? row.unavailable : undefined}
            checked={prefs[row.key]}
            onError={onError}
          />
        ))}
        <div className="flex items-center gap-2.5 bg-muted px-5 py-3.5 text-xs text-muted-foreground">
          <LockFillIcon aria-hidden className="size-4" />
          Processing runs in your browser.
        </div>
      </Card>
      <SaveError failed={failed} />
      <AiBackfillCard prefs={prefs} waiting={waiting} library={library} device={device} />
      <AiModelsCard library={library} />
      <AiDeviceCard device={device} />
    </div>
  )
}
