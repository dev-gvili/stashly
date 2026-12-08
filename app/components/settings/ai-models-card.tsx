import { libraryModels, modelLibrary, type LibraryModel, type LibrarySnapshot } from '@/ai/model-library'
import type { ModelDownload } from '@/ai/model-cache'
import useConfirm from '@/hooks/useConfirm'
import { Button } from '@/ui/button'
import { Progress } from '@/ui/progress'
import { formatSize } from '@/utils/formaters'
import { SettingsInfoCard, SettingsInfoRow } from './settings-info-card'

const size = (bytes: number) => formatSize('byte', 'unit', bytes)

const UNAVAILABLE = {
  'no-webgpu': 'Needs WebGPU',
  'no-shader-f16': "Your graphics card can't run it",
} as const

/** Models in this browser: what each takes, with a button to download or delete it. */
export function AiModelsCard({ library }: { library: LibrarySnapshot }) {
  const states = Object.values(library.states)
  const stored = states.reduce((sum, { storedBytes }) => sum + storedBytes, 0)
  return (
    <SettingsInfoCard title="Models in this browser" note={states.length > 0 && `${size(stored)} stored`}>
      {libraryModels.map((model) => (
        <ModelRow key={model.id} model={model} library={library} />
      ))}
    </SettingsInfoCard>
  )
}

function ModelRow({ model, library }: { model: LibraryModel; library: LibrarySnapshot }) {
  const { open } = useConfirm()
  const state = library.states[model.id]
  const downloading = model.id in library.downloads

  const remove = () =>
    open({
      title: `Delete ${model.name}?`,
      description: 'It downloads again the next time it is needed.',
      confirmText: 'Delete',
      variant: 'destructive',
      onConfirm: () => void modelLibrary.remove(model),
    })

  return (
    <SettingsInfoRow
      label={model.name}
      description={library.failed.includes(model.id) ? "That didn't work. Try again" : model.credit ? `${model.use} · ${model.credit}` : model.use}
    >
      {downloading ? (
        <DownloadStatus name={model.name} progress={library.downloads[model.id] ?? null} />
      ) : (
        state && (
          <>
            <span className="tabular-nums">
              {state.storedBytes > 0 ? size(state.storedBytes) : state.unavailable ? UNAVAILABLE[state.unavailable] : 'Not stored'}
            </span>
            {!state.unavailable && state.missingBytes > 0 && (
              <Button
                variant="outline"
                size="sm"
                aria-label={`Download ${model.name}, ${size(state.missingBytes)}`}
                onClick={() => void modelLibrary.download(model)}
              >
                Download {size(state.missingBytes)}
              </Button>
            )}
            {state.storedBytes > 0 && (
              <Button variant="outline" size="sm" aria-label={`Delete ${model.name}`} onClick={remove}>
                Delete
              </Button>
            )}
          </>
        )
      )}
    </SettingsInfoRow>
  )
}

/** A download's bar and percentage. Without numbers (not started, or Tesseract) only the word. */
export function DownloadStatus({ name, progress }: { name: string; progress: ModelDownload | null }) {
  if (!progress || progress.total === 0) return <span>Downloading…</span>
  const percent = Math.floor((progress.loaded / progress.total) * 100)
  return (
    <>
      <Progress value={percent} aria-label={`Downloading ${name}`} className="h-1 w-24 rounded-[2px]" />
      <span className="tabular-nums">
        {percent}% of {size(progress.total)}
      </span>
    </>
  )
}
