import { describe, expect, it, vi } from 'vitest'
import { createModelLibrary, libraryModels, type LibraryModel, type ModelState } from '../model-library'

/** A model of 100 bytes whose storage is a variable. */
function fakeModel(overrides: Partial<LibraryModel> = {}) {
  let stored = 0
  const model: LibraryModel = {
    id: 'm',
    name: 'M',
    use: 'Tests',
    read: async (): Promise<ModelState> => ({ storedBytes: stored, missingBytes: 100 - stored, unavailable: null }),
    download: async () => void (stored = 100),
    remove: async () => void (stored = 0),
    ...overrides,
  }
  return model
}

describe('createModelLibrary', () => {
  it('downloads and deletes, and never shows a finished download as not stored', async () => {
    const model = fakeModel()
    const onStored = vi.fn()
    const library = createModelLibrary([model], onStored)
    await library.refresh()
    const seen: string[] = []
    library.subscribe(() => {
      const { states, downloads } = library.get()
      seen.push(`${'m' in downloads ? 'downloading' : 'idle'} ${states.m!.storedBytes}`)
    })
    expect(await library.download(model)).toBe(true)
    expect(seen.at(-1)).toBe('idle 100')
    expect(seen).not.toContain('idle 0')
    expect(onStored).toHaveBeenCalledTimes(1)
    expect(await library.remove(model)).toBe(true)
    expect(library.get().states.m).toMatchObject({ storedBytes: 0, missingBytes: 100 })
  })

  it('downloads a model once, however often it is asked', async () => {
    const download = vi.fn(async () => {})
    const model = fakeModel({ download })
    const library = createModelLibrary([model])
    await Promise.all([library.download(model), library.download(model)])
    expect(download).toHaveBeenCalledTimes(1)
  })

  it('says a download failed until the next try', async () => {
    const download = vi.fn(async () => {}).mockRejectedValueOnce(new Error('offline'))
    const model = fakeModel({ download })
    const onStored = vi.fn()
    const library = createModelLibrary([model], onStored)
    expect(await library.download(model)).toBe(false)
    expect(library.get()).toMatchObject({ failed: ['m'], downloads: {} })
    expect(onStored).not.toHaveBeenCalled()
    await library.download(model)
    expect(library.get().failed).toEqual([])
  })
})

describe('libraryModels', () => {
  it('lists every model once', () => {
    const ids = libraryModels.map(({ id }) => id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(expect.arrayContaining(['florence-2-base-ft', 'all-mpnet-base-v2', 'bluev3', 'tesseract']))
  })
})

describe('libraryModels credits', () => {
  it("credits BlueV3's voices, as their CC BY 4.0 licence requires", () => {
    expect(libraryModels.find((m) => m.id === 'bluev3')?.credit).toMatch(/LibriTTS-R.*CC BY 4\.0/)
  })
})
