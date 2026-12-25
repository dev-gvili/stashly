import { describe, expect, it } from 'vitest'
import { isUnreportedError } from '@/utils/router-errors'

describe('isUnreportedError', () => {
  it('is a bug in our own page code', () => {
    expect(isUnreportedError(new TypeError('x is not a function'))).toBe(true)
    expect(isUnreportedError('thrown text')).toBe(true)
  })

  it('leaves out answers, lost replies and what the server recorded itself', () => {
    expect(
      isUnreportedError({
        status: 404,
        statusText: '',
        internal: false,
        data: '',
      })
    ).toBe(false)
    expect(
      isUnreportedError({
        status: 500,
        statusText: '',
        internal: false,
        data: '',
      })
    ).toBe(false)
    expect(isUnreportedError(new TypeError('Failed to fetch'))).toBe(false)
    expect(isUnreportedError(new Error('Unexpected Server Error'))).toBe(false)
  })
})
