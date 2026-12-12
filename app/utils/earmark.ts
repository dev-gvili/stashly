/**
 * Shared limits for Earmark's sound index, used by the browser that writes it
 * and the server that stores and searches it (docs/local-ai-features.md).
 */

/** Width of a CLAP embedding, audio and text alike: `AudioMoment.vector`. */
export const EARMARK_VECTOR_DIM = 512

/** Most moments one `save_audio_moments` request may carry. */
export const EARMARK_MAX_MOMENTS_PER_SAVE = 256

/**
 * Nearest moments a sound search reads before grouping them by file. HNSW
 * returns at most `hnsw.ef_search` rows, so the search raises that to this.
 */
export const EARMARK_SEARCH_DEPTH = 400

/** Moments shown under one file in the results. */
export const EARMARK_MOMENTS_PER_FILE = 3

/**
 * Lowest cosine a moment needs to count as sounding like the words. CLAP's
 * text-to-audio cosines run lower than text-to-text ones, and well below zero
 * for unrelated sounds. Measured on the phase 0 clips with CLAP A (runs 4 and
 * 5, fp16 and q8, English and translated Hebrew): every one of the 40 real
 * matches scored 0.296 or more, while 90% of the 422 mismatches scored 0.22 or
 * less. Below this, a file isn't shown at all.
 */
export const EARMARK_MIN_SCORE = 0.28
