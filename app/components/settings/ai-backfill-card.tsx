import type { AiDevice } from '@/ai/capabilities'
import { libraryModels, modelLibrary, type LibrarySnapshot } from '@/ai/model-library'
import { gpuFiles } from '@/ai/models'
import { aiFeatures } from '@/ai/registry'
import { AI_BACKFILL_LIST_LIMIT } from '@/ai/results'
import { useBackfillProgress, type BackfillProgress } from '@/hooks/useBackfillProgress'
import type { AiGates } from '@/machines/indexing/ai-gates'
import type { AiBackfillFeatureId, AiBackfillWaiting } from '@/types/api.types'
import { Button } from '@/ui/button'
import { formatSize } from '@/utils/formaters'
import { Suspense } from 'react'
import { Await } from 'react-router'
import { SettingsInfoCard, SettingsInfoRow } from './settings-info-card'

const ROWS: { id: AiBackfillFeatureId; label: string; one: string; many: string }[] = [
  { id: 'tripwire', label: 'Scan before sharing', one: 'file', many: 'files' },
  { id: 'caption', label: 'Caption images', one: 'image', many: 'images' },
  { id: 'ocr', label: 'Read PDFs for search', one: 'PDF', many: 'PDFs' },
  { id: 'earmark', label: 'Sound search', one: 'file', many: 'files' },
]

interface CardProps {
  prefs: AiGates
  library: LibrarySnapshot
  device: AiDevice | null
}

/** Files saved earlier: how many each feature still has to do, and what it waits for. */
export function AiBackfillCard({ waiting, ...props }: CardProps & { waiting: Promise<AiBackfillWaiting> }) {
  return (
    <SettingsInfoCard title="Files saved earlier" note="Runs while Stashly is idle">
      <Suspense fallback={<EmptyRows description="Counting files…" />}>
        <Await resolve={waiting} errorElement={<EmptyRows description="Couldn't count the files" />}>
          {(listed) => <BackfillRows listed={listed} {...props} />}
        </Await>
      </Suspense>
    </SettingsInfoCard>
  )
}

function EmptyRows({ description }: { description: string }) {
  return ROWS.map(({ id, label }) => <SettingsInfoRow key={id} label={label} description={description} />)
}

function BackfillRows({ listed, ...props }: CardProps & { listed: AiBackfillWaiting }) {
  const progress = useBackfillProgress(listed)
  if (!progress) return <EmptyRows description="Counting files…" />
  return ROWS.map((row) => (
    <BackfillRow
      key={row.id}
      row={row}
      progress={progress[row.id]}
      capped={listed[row.id].length >= AI_BACKFILL_LIST_LIMIT}
      {...props}
    />
  ))
}

function BackfillRow({
  row,
  progress: { left, skipped, working },
  capped,
  prefs,
  library,
  device,
}: CardProps & {
  row: (typeof ROWS)[number]
  progress: BackfillProgress[AiBackfillFeatureId]
  capped: boolean
}) {
  const { gate, backfill } = aiFeatures.find((feature) => feature.backfill?.id === row.id)!
  const models = backfill!.models
  const canRun = !device || models.every((model) => gpuFiles(model, device))
  const missing = libraryModels.filter(
    ({ id, neededBy }) =>
      (neededBy === row.id || models.some((model) => model.id === id)) && (library.states[id]?.missingBytes ?? 0) > 0
  )
  const isOn = !gate || prefs[gate]
  const needsDownload = isOn && canRun && left > 0 && missing.length > 0
  const bytes = missing.reduce((sum, { id }) => sum + library.states[id]!.missingBytes, 0)

  const count =
    left === 0 ? 'Nothing waiting' : `${left.toLocaleString('en')}${capped ? '+' : ''} ${left === 1 ? row.one : row.many} waiting`
  const description = [
    skipped > 0 ? `${count}, ${skipped.toLocaleString('en')} skipped in this browser` : count,
    needsDownload && `Needs ${missing.map(({ name }) => name).join(' and ')}`,
  ]
    .filter(Boolean)
    .join('. ')

  function status() {
    if (working) return 'Working'
    if (left === 0) return skipped > 0 ? 'Done in this browser' : 'Up to date'
    if (!isOn) return 'Turned off'
    if (!canRun) return "Can't run in this browser"
    if (missing.some(({ id }) => id in library.downloads)) return 'Downloading…'
    if (!needsDownload) return 'Waiting for idle'
    return (
      <Button
        variant="outline"
        size="sm"
        aria-label={`Download what ${row.label} needs, ${formatSize('byte', 'unit', bytes)}`}
        onClick={() => missing.forEach((model) => void modelLibrary.download(model))}
      >
        Download {formatSize('byte', 'unit', bytes)}
      </Button>
    )
  }

  return (
    <SettingsInfoRow label={row.label} description={description}>
      {status()}
    </SettingsInfoRow>
  )
}
