import { describe, expect, it } from 'vitest'
import { toFeatureState } from '../feature-state'

describe('toFeatureState', () => {
  it('maps a finished outcome with its data to done', () => {
    expect(toFeatureState({ outcome: 'captioned', data: { description: 'A cat.' } })).toEqual({
      status: 'done',
      outcome: 'captioned',
      data: { description: 'A cat.' },
    })
  })
  it('keeps the data of a kept run, so a panel can show the description that was already there', () => {
    expect(
      toFeatureState({ outcome: 'kept', data: { description: 'Already here.' } })
    ).toEqual({ status: 'done', outcome: 'kept', data: { description: 'Already here.' } })
  })

  it('keeps skipped and kept as done (nothing to show, not an error)', () => {
    expect(toFeatureState({ outcome: 'skipped' }).status).toBe('done')
    expect(toFeatureState({ outcome: 'kept' }).status).toBe('done')
  })
  it('maps failed to error with its reason, or unknown', () => {
    expect(toFeatureState({ outcome: 'failed', failureReason: 'no WebGPU' })).toEqual({
      status: 'error',
      reason: 'no WebGPU',
    })
    expect(toFeatureState({ outcome: 'failed' })).toEqual({ status: 'error', reason: 'unknown' })
  })
})

import { manualButtonView } from '../feature-state'

describe('manualButtonView', () => {
  const idle = { status: 'idle' } as const
  const base = { label: 'Generate caption', state: idle, pixels: 'readable' } as const

  it('is a plain enabled button when idle and readable', () => {
    expect(manualButtonView(base)).toEqual({
      label: 'Generate caption',
      disabled: false,
      hint: null,
      isError: false,
    })
  })
  it('shows Working… and disables while running, whatever the pixels say', () => {
    const view = manualButtonView({ ...base, state: { status: 'running' }, pixels: 'loading' })
    expect(view).toMatchObject({ label: 'Working…', disabled: true, hint: null })
  })
  it('disables with a reason while the image loads', () => {
    expect(manualButtonView({ ...base, pixels: 'loading' })).toMatchObject({
      disabled: true,
      hint: 'Waiting for the image to load.',
    })
  })
  it('disables with a reason when the pixels are blocked', () => {
    const view = manualButtonView({ ...base, pixels: 'blocked' })
    expect(view.disabled).toBe(true)
    expect(view.hint).toMatch(/can't read the image/)
  })
  it('keeps the button enabled after an error so it can be retried, and flags the hint', () => {
    expect(
      manualButtonView({ ...base, state: { status: 'error', reason: 'device lost' } })
    ).toMatchObject({ disabled: false, hint: 'Failed: device lost', isError: true })
  })
  it('explains skipped and kept, and says nothing after captioned', () => {
    expect(
      manualButtonView({ ...base, state: { status: 'done', outcome: 'skipped', data: undefined } }).hint
    ).toMatch(/Nothing was generated/)
    expect(
      manualButtonView({ ...base, state: { status: 'done', outcome: 'kept', data: undefined } }).hint
    ).toMatch(/already has a description/)
    expect(
      manualButtonView({ ...base, state: { status: 'done', outcome: 'captioned', data: {} } }).hint
    ).toBeNull()
  })
})
