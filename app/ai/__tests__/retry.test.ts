import { describe, expect, it, vi } from 'vitest'
import { retryAsync } from '../retry'

describe('retryAsync', () => {
  it('returns the first success without retrying', async () => {
    const fn = vi.fn().mockResolvedValue('ok')
    expect(await retryAsync(fn, { retries: 2, delayMs: 0 })).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('retries after a throw and returns the later success', async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error('a')).mockResolvedValue('ok')
    expect(await retryAsync(fn, { retries: 2, delayMs: 0 })).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('makes 1 + retries attempts, then rethrows the last error', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('down'))
    await expect(retryAsync(fn, { retries: 2, delayMs: 0 })).rejects.toThrow('down')
    expect(fn).toHaveBeenCalledTimes(3)
  })

  it('rethrows at once when shouldRetry says no', async () => {
    const refused = new Error('403')
    const fn = vi.fn().mockRejectedValue(refused)
    await expect(
      retryAsync(fn, { retries: 2, delayMs: 0, shouldRetry: (e) => e !== refused })
    ).rejects.toBe(refused)
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('waits delayMs between attempts', async () => {
    vi.useFakeTimers()
    try {
      const fn = vi.fn().mockRejectedValueOnce(new Error('a')).mockResolvedValue('ok')
      const result = retryAsync(fn, { retries: 1, delayMs: 800 })
      await vi.advanceTimersByTimeAsync(799)
      expect(fn).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(await result).toBe('ok')
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not retry once aborted', async () => {
    const controller = new AbortController()
    const fn = vi.fn().mockImplementation(async () => {
      controller.abort()
      throw new Error('stopped')
    })
    await expect(
      retryAsync(fn, { retries: 5, delayMs: 0, signal: controller.signal })
    ).rejects.toThrow('stopped')
    expect(fn).toHaveBeenCalledTimes(1)
  })
})
