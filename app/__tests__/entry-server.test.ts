import { afterEach, describe, expect, it, vi } from 'vitest'
import { UNSAFE_ErrorResponseImpl as ErrorResponseImpl } from 'react-router'
import { handleError } from '@/entry.server'
import { log } from '@/services/log'

const request = (signal?: AbortSignal) =>
  new Request('http://localhost/usr_1/stash?q=divorce', { signal })
const handle = (error: unknown, signal?: AbortSignal) =>
  handleError(error, {
    request: request(signal),
    params: {},
    context: {},
  } as never)

afterEach(() => vi.restoreAllMocks())

describe('handleError', () => {
  it('records what a loader or action threw, without the address', () => {
    const error = vi.spyOn(log, 'error').mockImplementation(() => {})
    const thrown = new TypeError('boom')
    handle(thrown)
    expect(error).toHaveBeenCalledExactlyOnceWith('request failed', {
      method: 'GET',
      error: thrown,
    })
  })

  it("records the error inside the router's own 500", () => {
    const error = vi.spyOn(log, 'error').mockImplementation(() => {})
    const thrown = new Error('inside')
    handle(new ErrorResponseImpl(500, 'Internal Server Error', thrown, true))
    expect(error.mock.calls[0][1]?.error).toBe(thrown)
  })

  it('leaves out answers and requests nobody waits for any more', () => {
    const error = vi.spyOn(log, 'error').mockImplementation(() => {})
    handle(
      new ErrorResponseImpl(
        404,
        'Not Found',
        new Error('No route matches'),
        true
      )
    )
    handle(new Error('aborted'), AbortSignal.abort())
    expect(error).not.toHaveBeenCalled()
  })
})
