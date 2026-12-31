/**
 * The models this browser keeps, for Settings → AI & privacy: what is stored,
 * downloading one before it's needed, and deleting one.
 *
 * A store outside React, so a download goes on (and its progress is still
 * there) after the page is left.
 */
import { wakeBackfill } from './backfill'
import { detectAiDevice } from './capabilities'
import { EMBEDDING_MODEL } from './embedding-model'
import { downloadFiles, evictModel, keepModelsStored, missingBytes, storedBytes, type ModelDownload } from './model-cache'
import { modelUnavailableReason, runnableFiles, type AiModel, type AiUnavailableReason } from './models'
import { aiFeatures } from './registry'

export interface ModelState {
  /** Takes this much of the browser's storage now. */
  storedBytes: number
  /** Still to download before it can run here. 0 when it's ready. */
  missingBytes: number
  /** Why it can't run in this browser, or null when it can. */
  unavailable: AiUnavailableReason | null
}

export interface LibraryModel {
  id: string
  name: string
  use: string
  /** Attribution the model's licence requires. */
  credit?: string
  /** The feature that needs it without declaring it as an `AiModel`. */
  neededBy?: string
  read: () => Promise<ModelState>
  download: (report: (progress: ModelDownload) => void) => Promise<void>
  remove: () => Promise<void>
}

function libraryModel(model: AiModel): LibraryModel {
  const files = async () => runnableFiles(model, await detectAiDevice())
  return {
    id: model.id,
    name: model.name,
    use: model.use,
    credit: model.credit,
    read: async () => ({
      storedBytes: await storedBytes(model),
      missingBytes: await missingBytes((await files()) ?? []),
      unavailable: modelUnavailableReason(model, await detectAiDevice()),
    }),
    download: async (report) => downloadFiles((await files()) ?? [], report),
    remove: () => evictModel(model),
  }
}

/** Kept by tesseract.js itself, outside the shared model cache. */
const tesseract: LibraryModel = {
  id: 'tesseract',
  name: 'Tesseract, Hebrew and English',
  use: "Pages PaddleOCR can't read",
  neededBy: 'ocr',
  read: async () => {
    const { isTesseractDataStored, tesseractStoredBytes, TESSERACT_DOWNLOAD_BYTES } = await import('@/workers/tesseract-ocr.ai')
    return {
      storedBytes: await tesseractStoredBytes(),
      missingBytes: (await isTesseractDataStored()) ? 0 : TESSERACT_DOWNLOAD_BYTES,
      unavailable: null,
    }
  },
  download: async () => (await import('@/workers/tesseract-ocr.ai')).downloadTesseractData(),
  remove: async () => (await import('@/workers/tesseract-ocr.ai')).deleteTesseractData(),
}

/** Every model the app may download, each once. A preview feature's aren't listed. */
export const libraryModels: readonly LibraryModel[] = [
  ...new Map([...aiFeatures.flatMap(({ models, preview }) => (preview ? [] : (models ?? []))), EMBEDDING_MODEL].map((model) => [model.id, model])).values(),
]
  .map(libraryModel)
  .concat(tesseract)

export interface LibrarySnapshot {
  /** By model id. A model is missing until it was read. */
  states: Readonly<Record<string, ModelState>>
  /** Downloads in progress, by model id. Null until the first bytes arrive. */
  downloads: Readonly<Record<string, ModelDownload | null>>
  /** Ids of the models whose last download or delete failed. */
  failed: readonly string[]
}

/** @param onStored - Called after each finished download. */
export function createModelLibrary(models: readonly LibraryModel[], onStored?: () => void) {
  let snapshot: LibrarySnapshot = { states: {}, downloads: {}, failed: [] }
  const listeners = new Set<() => void>()
  const update = (next: Partial<LibrarySnapshot>) => {
    snapshot = { ...snapshot, ...next }
    listeners.forEach((listener) => listener())
  }

  /** Does `work`, then publishes its result and the model's new state together. */
  async function change(model: LibraryModel, work: () => Promise<void>): Promise<boolean> {
    const others = snapshot.failed.filter((id) => id !== model.id)
    update({ failed: others })
    const ok = await work().then(
      () => true,
      (error: unknown) => {
        console.warn(`[ai] ${model.id}`, error)
        return false
      }
    )
    const state = await model.read().catch(() => snapshot.states[model.id])
    const { [model.id]: _, ...downloads } = snapshot.downloads
    update({
      downloads,
      states: state ? { ...snapshot.states, [model.id]: state } : snapshot.states,
      failed: ok ? snapshot.failed : [...snapshot.failed, model.id],
    })
    return ok
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    /** The same object until something changes, as `useSyncExternalStore` needs. */
    get: () => snapshot,
    /** Reads what is stored again: another tab or a feature may have changed it. */
    async refresh(): Promise<void> {
      const read = await Promise.all(
        models.map(async (model) => [model.id, await model.read().catch(() => null)] as const)
      )
      const states = Object.fromEntries(read.filter((entry): entry is [string, ModelState] => entry[1] !== null))
      update({ states: { ...snapshot.states, ...states } })
    },
    /** Resolves with whether it's stored. A second call while it downloads does nothing and gives false. */
    async download(model: LibraryModel): Promise<boolean> {
      if (model.id in snapshot.downloads) return false
      update({ downloads: { ...snapshot.downloads, [model.id]: null } })
      // Someone just asked for a model: the moment to ask the browser to keep it.
      void keepModelsStored()
      const stored = await change(model, () =>
        model.download((progress) => update({ downloads: { ...snapshot.downloads, [model.id]: progress } }))
      )
      if (stored) onStored?.()
      return stored
    },
    remove: (model: LibraryModel): Promise<boolean> => change(model, model.remove),
  }
}

/** The tab's one library. Files may have been waiting for a model, so a download wakes the backfill. */
export const modelLibrary = createModelLibrary(libraryModels, () => wakeBackfill())
