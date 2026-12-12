/**
 * Turns a sound search's words into English before CLAP reads them. Runs in
 * `earmark-query.worker.ts` only (it loads transformers.js).
 *
 * Today it is OPUS-MT tc-big Hebrew→English (CC BY 4.0, Helsinki-NLP), q8 on
 * WASM, greedy, as the model test ran it
 * (`docs/measurements/earmark-model-test-2026-12-11.md`). It is expected to be
 * replaced by one many-to-many translator (`docs/local-ai-features.md`), which
 * is why the rest of Earmark sees only `translateQuery`: swapping the model
 * touches this file and `models.ts`, and no stored data, because only the
 * query is ever translated.
 */
import { env, pipeline } from '@huggingface/transformers'
import { withVerifiedFiles, type ModelDownload } from '@/ai/model-cache'
import { createModelCache } from '@/workers/ai-queue'
import { TRANSLATOR_HE_EN_MODEL } from './models'

/** A short search needs few tokens; this stops a runaway decode, not a real query. */
const MAX_NEW_TOKENS = 64

type Translate = (
  text: string,
  options: { max_new_tokens: number }
) => Promise<unknown>

const translator = createModelCache(
  async (report?: (progress: ModelDownload) => void) => {
    const files = TRANSLATOR_HE_EN_MODEL.variants[0]!
    const { repo, revision } = files[0]!
    return withVerifiedFiles(env, files, report, () =>
      pipeline('translation', repo, { revision, device: 'wasm', dtype: 'q8' })
    )
  },
  (loaded) => loaded.dispose()
)

/**
 * The query in English. Loads the translator on first use (367 MB the first
 * time anyone searches in Hebrew, from the browser's model cache after that).
 *
 * @throws When the model can't be loaded or gives no text back.
 */
export async function translateQuery(
  text: string,
  report?: (progress: ModelDownload) => void
): Promise<string> {
  const translate = (await translator.get(report)) as unknown as Translate
  const output = (await translate(text, {
    max_new_tokens: MAX_NEW_TOKENS,
  })) as {
    translation_text?: string
  }[]
  const english = output[0]?.translation_text?.trim()
  if (!english) throw new Error('The translator gave no text back')
  return english
}

/** Frees the translator's memory; the next Hebrew query loads it again. */
export function releaseTranslator(): void {
  translator.drop()
}
