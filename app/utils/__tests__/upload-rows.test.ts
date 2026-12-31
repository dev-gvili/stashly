import { describe, expect, it } from 'vitest'
import { FAILED_ROW_PITCH, ROW_PITCH, uploadRowWindow } from '@/utils/upload-rows'

const ids = Array.from({ length: 100 }, (_, i) => `f${i}`)
const none = new Set<string>()

describe('uploadRowWindow', () => {
  it('mounts the rows in view and a few beyond', () => {
    expect(uploadRowWindow(ids, none, 0, 160)).toEqual({ first: 0, last: 7, above: 0, below: 93 * ROW_PITCH })
    const middle = uploadRowWindow(ids, none, 50 * ROW_PITCH, 160)
    expect(middle).toMatchObject({ first: 46, last: 57, above: 46 * ROW_PITCH })
  })

  it('keeps the list as tall as its rows wherever it is scrolled', () => {
    const failed = new Set(['f3', 'f40', 'f41', 'f99'])
    const total = 96 * ROW_PITCH + 4 * FAILED_ROW_PITCH
    for (const top of [0, 500, 2400, total - 160, total + 999]) {
      const { first, last, above, below } = uploadRowWindow(ids, failed, top, 160)
      const mounted = ids
        .slice(first, last)
        .reduce((sum, id) => sum + (failed.has(id) ? FAILED_ROW_PITCH : ROW_PITCH), 0)
      expect(above + mounted + below, `at ${top}`).toBe(total)
      expect(above).toBeLessThanOrEqual(top)
    }
  })

  it('answers the same with no failed row as when it adds the rows up', () => {
    const elsewhere = new Set(['a failed file in no row'])
    for (const list of [ids, ids.slice(0, 2)])
      for (const top of [0, 1, ROW_PITCH - 1, ROW_PITCH, 500, 2400, 99 * ROW_PITCH, 9999])
        expect(uploadRowWindow(list, none, top, 160), `at ${top}`).toEqual(uploadRowWindow(list, elsewhere, top, 160))
  })

  it('is empty for an empty list', () => {
    expect(uploadRowWindow([], none, 0, 160)).toEqual({ first: 0, last: 0, above: 0, below: 0 })
  })
})
