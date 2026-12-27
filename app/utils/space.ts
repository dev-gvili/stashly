/**
 * Shared limits for One Space's vectors, used by the browser that makes them
 * and the server that stores and searches them (docs/one-space-plan.md).
 */

/** Width of a One Space vector, for text and pictures alike: `SpaceVector.vector`. */
export const SPACE_VECTOR_DIM = 768

/** Most vectors one save may carry. */
export const SPACE_MAX_VECTORS_PER_SAVE = 256

/** Most files one search returns for one kind. */
export const SPACE_MAX_RESULTS = 100
