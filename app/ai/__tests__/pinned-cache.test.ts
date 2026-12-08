import { describe, expect, it } from 'vitest'
import { adoptMainRevision } from '../pinned-cache'

const COMMIT = '0123456789abcdef0123456789abcdef01234567'
const url = (repo: string, revision: string, file: string) =>
  `https://huggingface.co/${repo}/resolve/${revision}/${file}`

/** Cache Storage with one bucket, keyed by URL like the real one. */
function fakeCaches(entries: Record<string, string>) {
  const store = new Map(Object.entries(entries))
  const bucket = {
    keys: async () => [...store.keys()].map((key) => ({ url: key })),
    match: async (key: string) => (store.has(key) ? new Response(store.get(key)) : undefined),
    put: async (key: string, response: Response) => void store.set(key, await response.text()),
    delete: async (key: string) => store.delete(key),
  }
  return {
    store,
    caches: { has: async () => true, open: async () => bucket } as unknown as CacheStorage,
  }
}

describe('adoptMainRevision', () => {
  it('moves files cached from main to the pinned commit', async () => {
    const { store, caches } = fakeCaches({
      [url('a/model', 'main', 'onnx/model_q4.onnx')]: 'weights',
      [url('a/model', 'main', 'config.json')]: 'config',
    })
    expect(await adoptMainRevision({ repo: 'a/model', revision: COMMIT }, caches)).toBe(2)
    expect(Object.fromEntries(store)).toEqual({
      [url('a/model', COMMIT, 'onnx/model_q4.onnx')]: 'weights',
      [url('a/model', COMMIT, 'config.json')]: 'config',
    })
  })

  it('leaves other repos alone', async () => {
    const other = url('a/model-2', 'main', 'config.json')
    const { store, caches } = fakeCaches({ [other]: 'x' })
    expect(await adoptMainRevision({ repo: 'a/model', revision: COMMIT }, caches)).toBe(0)
    expect([...store.keys()]).toEqual([other])
  })

  it('keeps a pinned file that is already there', async () => {
    const { store, caches } = fakeCaches({
      [url('a/model', 'main', 'config.json')]: 'old',
      [url('a/model', COMMIT, 'config.json')]: 'pinned',
    })
    await adoptMainRevision({ repo: 'a/model', revision: COMMIT }, caches)
    expect(Object.fromEntries(store)).toEqual({ [url('a/model', COMMIT, 'config.json')]: 'pinned' })
  })

  it('does nothing without Cache Storage', async () => {
    expect(await adoptMainRevision({ repo: 'a/model', revision: COMMIT }, undefined)).toBe(0)
  })

  it('never blocks a model load when storage fails', async () => {
    const broken = { has: async () => Promise.reject(new Error('blocked')) } as unknown as CacheStorage
    expect(await adoptMainRevision({ repo: 'a/model', revision: COMMIT }, broken)).toBe(0)
  })
})
