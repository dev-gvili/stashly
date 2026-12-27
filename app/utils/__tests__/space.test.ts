import { describe, expect, it } from 'vitest'
import { aiBudgetMB } from '@/ai/capabilities'
import { spaceBatchFor, spaceMinScore } from '@/utils/space'

describe('spaceBatchFor', () => {
  it('follows the memory each kind of device may use', () => {
    const phone = aiBudgetMB({ mobile: true, integrated: false, deviceMemoryGB: 8 }, null)
    const intel = aiBudgetMB({ integrated: true, deviceMemoryGB: 8 }, null)
    const card = (memoryGB: number) =>
      aiBudgetMB({ integrated: false, deviceMemoryGB: 8, memoryGB }, null)
    expect(spaceBatchFor(phone).size).toBe(1)
    expect(spaceBatchFor(intel).size).toBe(4)
    expect(spaceBatchFor(card(4)).size).toBe(8)
    expect(spaceBatchFor(card(12)).size).toBe(16)
  })

  it('still reads one at a time when nothing fits', () => {
    expect(spaceBatchFor(250).size).toBe(1)
  })
})

describe('spaceMinScore', () => {
  it('asks a file to stand out from the others, whatever their usual score', () => {
    expect(spaceMinScore({ files: 200, mean: 0.6, deviation: 0.04 })).toBeCloseTo(0.66)
    expect(spaceMinScore({ files: 200, mean: 0.54, deviation: 0.04 })).toBeCloseTo(0.6)
  })

  it('uses a fixed score when there are too few files to compare', () => {
    expect(spaceMinScore({ files: 3, mean: 0.75, deviation: 0.02 })).toBe(0.58)
  })
})
