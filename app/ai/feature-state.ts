/** What a button for an AI feature shows. Pure, so it is tested without React. */
export type AiFeatureState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; outcome: string; data: unknown }
  | { status: 'error'; reason: string }

/**
 * Turns a finished run's output into the state a button shows. `skipped` and
 * `kept` are `done`: nothing to show, but not an error.
 */
export function toFeatureState(output: {
  outcome: string
  data?: unknown
  failureReason?: string
}): AiFeatureState {
  return output.outcome === 'failed'
    ? { status: 'error', reason: output.failureReason ?? 'unknown' }
    : { status: 'done', outcome: output.outcome, data: output.data }
}

/** Whether the displayed image's pixels can be read (see `useDisplayedImage`). */
export type PixelStatus = 'loading' | 'readable' | 'blocked'

export interface ManualButtonView {
  label: string
  disabled: boolean
  /** Small text under the button; null when there is nothing to say. */
  hint: string | null
  /** Show the error colour for the hint. */
  isError: boolean
}

/**
 * What a feature's button looks like for its run state and the image's pixel
 * status. Pure, so each case is tested without rendering.
 */
export function manualButtonView(opts: {
  label: string
  state: AiFeatureState
  pixels: PixelStatus
}): ManualButtonView {
  const { label, state, pixels } = opts
  if (state.status === 'running') {
    return { label: 'Working…', disabled: true, hint: null, isError: false }
  }
  if (pixels === 'loading') {
    return { label, disabled: true, hint: 'Waiting for the image to load.', isError: false }
  }
  if (pixels === 'blocked') {
    return {
      label,
      disabled: true,
      hint: "This browser can't read the image (the storage host doesn't allow it).",
      isError: false,
    }
  }
  if (state.status === 'error') {
    return { label, disabled: false, hint: `Failed: ${state.reason}`, isError: true }
  }
  if (state.status === 'done' && state.outcome === 'skipped') {
    return {
      label,
      disabled: false,
      hint: 'Nothing was generated. This browser may not support it, or there was too little to say.',
      isError: false,
    }
  }
  if (state.status === 'done' && state.outcome === 'kept') {
    return { label, disabled: false, hint: 'This item already has a description.', isError: false }
  }
  return { label, disabled: false, hint: null, isError: false }
}
