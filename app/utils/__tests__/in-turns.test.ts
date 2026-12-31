import { describe, expect, it } from 'vitest'
import { inTurns } from '@/utils/in-turns'

/** Works for real, so the slices are cut by the time that passes. */
function busy(ms: number) {
  const until = performance.now() + ms
  while (performance.now() < until);
}

describe('inTurns', () => {
  it('gives the page a turn between slices, and keeps the order', async () => {
    const seen: (number | string)[] = []
    // Another task, as a click or a frame would be: it has to get in between.
    const other = setInterval(() => seen.push('page'), 0)
    await inTurns(
      Array.from({ length: 60 }, (_, i) => i),
      (i) => {
        busy(1)
        seen.push(i)
      }
    )
    clearInterval(other)
    expect(seen.filter((x) => x !== 'page')).toEqual(Array.from({ length: 60 }, (_, i) => i))
    expect(seen.indexOf('page')).toBeLessThan(seen.indexOf(59))
  })

  it('hands over every item once, a slice at a time', async () => {
    const handed: number[][] = []
    let group: number[] = []
    await inTurns(
      Array.from({ length: 40 }, (_, i) => i),
      async (i) => {
        busy(1)
        group.push(i)
      },
      () => {
        handed.push(group)
        group = []
      }
    )
    expect(handed.flat()).toEqual(Array.from({ length: 40 }, (_, i) => i))
    expect(handed.length).toBeGreaterThan(1)
  })

  it('hands over once for no items at all', async () => {
    let calls = 0
    await inTurns([], () => {}, () => calls++)
    expect(calls).toBe(1)
  })
})
