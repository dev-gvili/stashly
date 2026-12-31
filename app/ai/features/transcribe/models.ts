/**
 * TinyASR, Telegram's small speech models (owner's pick, 31 Dec 2026;
 * `docs/speech-plan.md`): a file per language group, run on the processor by
 * its own WebAssembly program, which is our fixed copy in
 * `app/workers/tinyasr/`.
 *
 * Pinned to a commit after 29 Dec 2026, when the licence became Apache-2.0
 * (it was GPL-3.0 before). Silero VAD, which finds the speech, is MIT.
 *
 * Whisper large-v3-turbo is the backup. It isn't here, because nothing
 * downloads or runs it until someone switches; its pinned files are in the plan.
 */
import { assertModel, type AiModel, type AiModelSpec } from '../../models'

const TINYASR = {
  repo: 'TelegramMessenger/TinyASR',
  revision: '0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239',
  backend: 'wasm',
} as const

/** Finds the speech in a recording. Every pack needs it. */
export const SPEECH_DETECTOR: AiModelSpec = {
  ...TINYASR,
  file: 'models/silero_vad.onnx.gz',
  bytes: 1_936_861,
  sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13',
  dtype: 'fp32',
}

/** Says which language is spoken, because a pack is told one language and never guesses. */
export const LANGUAGE_DETECTOR: AiModelSpec = {
  ...TINYASR,
  file: 'models/tinylid.bin.gz',
  bytes: 3_877_996,
  sha256: '40237963d6012b31ac8a62a3efe887f0a1a1a07ed6dd99bf0b3e48b739029876',
  dtype: 'q4',
}

export interface SpeechPack {
  id: string
  /** Codes the pack writes, as the language detector names them. */
  languages: readonly string[]
  weights: AiModelSpec
}

/**
 * The language packs, each downloaded the first time its language is heard.
 * Hebrew and English were scored on real recordings. Russian and Ukrainian
 * come in the English pack and weren't. Another language is one more entry.
 */
export const SPEECH_PACKS: readonly SpeechPack[] = [
  {
    id: 'he',
    languages: ['he'],
    weights: {
      ...TINYASR,
      file: 'models/he.tzf.gz',
      bytes: 37_799_563,
      sha256:
        'dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365',
      dtype: 'q4',
    },
  },
  {
    id: 'en-ru-uk',
    languages: ['en', 'ru', 'uk'],
    weights: {
      ...TINYASR,
      file: 'models/en-ru-uk.tzf.gz',
      bytes: 33_400_935,
      sha256:
        '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53',
      dtype: 'q4',
    },
  },
]

/**
 * What a recording too noisy to tell is taken for, whichever is likelier. Only
 * the scored languages: a noisy phone line in Hebrew sounded Russian.
 */
export const UNSURE_LANGUAGES: readonly string[] = ['he', 'en']

/** The pack that writes `language`, or null when none does. */
export function packFor(language: string): SpeechPack | null {
  return (
    SPEECH_PACKS.find(({ languages }) => languages.includes(language)) ?? null
  )
}

/** The files one run in `language` loads. */
export function speechFiles(language: string): readonly AiModelSpec[] {
  const pack = packFor(language)
  return pack
    ? [pack.weights, SPEECH_DETECTOR, LANGUAGE_DETECTOR]
    : [SPEECH_DETECTOR, LANGUAGE_DETECTOR]
}

const model = (
  id: string,
  name: string,
  use: string,
  language: string
): AiModel => ({
  id,
  name,
  use,
  vramMB: null,
  variants: [speechFiles(language)],
})

export const SPEECH_MODELS: readonly AiModel[] = [
  model(
    'tinyasr-he',
    'TinyASR Hebrew',
    'Speech in audio and video, Hebrew',
    'he'
  ),
  model(
    'tinyasr-en-ru-uk',
    'TinyASR English',
    'Speech in audio and video, English, Russian and Ukrainian',
    'en'
  ),
]

SPEECH_MODELS.forEach(assertModel)
