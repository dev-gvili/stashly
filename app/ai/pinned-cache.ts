/**
 * Keeps model files that transformers.js cached before their model was pinned.
 *
 * transformers.js caches by URL and the URL holds the revision, so pinning a
 * model would download it again (359 MB for Florence-2, 149 MB for the
 * embedding model). Only call this for a repo whose `main` has been at the
 * pinned commit since before we first loaded it, so the files are the same.
 */
import type { AiModelSpec } from './models'

/** transformers.js's own Cache Storage bucket (`env.cacheKey`). */
const TRANSFORMERS_CACHE = 'transformers-cache'

/**
 * Moves a repo's files cached from `main` to the pinned commit's URLs.
 *
 * @returns How many files moved. 0 when there is nothing to move or storage
 *   fails: the model then downloads as on a first run.
 */
export async function adoptMainRevision(
  { repo, revision }: Pick<AiModelSpec, 'repo' | 'revision'>,
  storage: CacheStorage | undefined = globalThis.caches
): Promise<number> {
  let moved = 0
  try {
    if (!storage || !(await storage.has(TRANSFORMERS_CACHE))) return 0
    const cache = await storage.open(TRANSFORMERS_CACHE)
    const from = `https://huggingface.co/${repo}/resolve/main/`
    for (const { url } of await cache.keys()) {
      if (!url.startsWith(from)) continue
      const pinned = `https://huggingface.co/${repo}/resolve/${revision}/${url.slice(from.length)}`
      if (!(await cache.match(pinned))) {
        const response = await cache.match(url)
        if (!response) continue
        await cache.put(pinned, response)
        moved++
      }
      await cache.delete(url)
    }
  } catch (error) {
    console.warn(`[ai] could not keep cached files of ${repo}`, error)
  }
  return moved
}
