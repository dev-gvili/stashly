import net from 'node:net'
import pg from 'pg'
import { PrismaPg } from '@prisma/adapter-pg'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PrismaClient } from '@/prisma/client'
import { nextSizeRollupDelay, SIZE_ROLLUP_BATCH, SIZE_ROLLUP_INTERVAL_MS, type SizeRollupOutcome } from '@/services/size-rollup'

const applied = (deltas: number): SizeRollupOutcome => ({ kind: 'applied', deltas, ancestors: 3, oldestMs: 120, ms: 8 })

describe('nextSizeRollupDelay', () => {
  it('waits one interval when nothing is pending, after a run, a skip or a lock timeout', () => {
    for (const outcome of [{ kind: 'idle' }, applied(25), { kind: 'skipped' }, { kind: 'timeout' }] as SizeRollupOutcome[])
      expect(nextSizeRollupDelay(outcome)).toBe(SIZE_ROLLUP_INTERVAL_MS)
  })

  it('runs again at once while a full batch suggests a backlog', () => {
    expect(nextSizeRollupDelay(applied(SIZE_ROLLUP_BATCH))).toBe(0)
  })

  it('backs off after an unexpected error', () => {
    expect(nextSizeRollupDelay({ kind: 'error' })).toBeGreaterThan(SIZE_ROLLUP_INTERVAL_MS)
  })
})

// A process that stops with deltas pending leaves folders reading short until
// some loop applies them. Until 1 Nov only an upload started one, so they
// waited for the next upload; the server module now starts it as it loads.
//
// The test imports the whole server module (Express, React Router, Vinktar),
// so its time follows the machine's load. Measured 12 Nov on this 16-core
// machine: 363-593 ms alone, 724 ms in a full parallel run, 1,735-2,490 ms
// with 16 CPU-bound processes beside it, and 5,047 ms once in a full run on
// 9 Nov (tech-debt item 81). The default 5 s left no headroom over that, so
// it gets 20 s: four times the worst seen.
const SERVER_IMPORT_TIMEOUT_MS = 20_000

describe('server start', () => {
  it('loading the server module starts the rollup loop', { timeout: SERVER_IMPORT_TIMEOUT_MS }, async () => {
    vi.resetModules()
    const ensureSizeRollup = vi.fn()
    vi.doMock('@/services/size-rollup', () => ({ ensureSizeRollup }))
    await import('../../../server/app')
    expect(ensureSizeRollup).toHaveBeenCalledOnce()
    vi.doUnmock('@/services/size-rollup')
  })
})

// A server that has just started can lose its very first connection: on the
// preview 36 of the 40 database errors of 25-27 Dec were this one query, within
// seconds of a start, while the database was up and the next run went through.
//
// The errors are real ones, from a server that cuts the connection both ways
// the preview saw. Only the loop's database is a stand-in: a running loop would
// apply the size deltas that other test files leave pending on purpose.
describe('a lost database connection', () => {
  const RETRY_MS = nextSizeRollupDelay({ kind: 'error' })
  const idle = [{ pending: false }]

  async function lostConnection(cut: (socket: net.Socket) => void) {
    const server = net.createServer((socket) => {
      socket.on('error', () => {})
      socket.once('data', () => cut(socket))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as net.AddressInfo
    const pool = new pg.Pool({ connectionString: `postgres://nobody:none@127.0.0.1:${port}/none` })
    try {
      await new PrismaClient({ adapter: new PrismaPg(pool) }).$queryRaw`SELECT 1`
      return expect.fail('it answered')
    } catch (error) {
      return error
    } finally {
      await pool.end()
      server.close()
    }
  }

  /** Runs the loop against `answers`, one per run, and returns what it logged. */
  async function startLoop(...answers: unknown[]) {
    const log = { info: vi.fn(), error: vi.fn() }
    const $queryRaw = vi.fn(async () => {
      const answer = answers.length ? answers.shift() : idle
      if (answer instanceof Error) throw answer
      return answer
    })
    vi.doMock('@/services/db', () => ({ prisma: { $queryRaw } }))
    vi.doMock('@/services/log', () => ({ log }))
    const { ensureSizeRollup } = await import('@/services/size-rollup')
    vi.useFakeTimers()
    ensureSizeRollup()
    await vi.advanceTimersByTimeAsync(0)
    return { log, $queryRaw }
  }

  beforeEach(() => {
    vi.resetModules()
    vi.stubEnv('VITEST', '')
    vi.stubGlobal('__sizeRollupStarted', undefined)
  })
  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.doUnmock('@/services/db')
    vi.doUnmock('@/services/log')
  })

  it.each([
    ['reset', (socket: net.Socket) => void socket.resetAndDestroy()],
    ['closed', (socket: net.Socket) => void socket.end()],
  ])('is retried, not reported, when it was %s once', async (_, cut) => {
    const { log, $queryRaw } = await startLoop(await lostConnection(cut))
    expect($queryRaw).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect($queryRaw).toHaveBeenCalledTimes(2)
    expect(log.error).not.toHaveBeenCalled()
    expect(log.info).toHaveBeenCalledOnce()
  })

  it('is reported when the retry loses it too', async () => {
    const lost = await lostConnection((socket) => socket.resetAndDestroy())
    const { log } = await startLoop(lost, lost)
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(log.error).toHaveBeenCalledOnce()
  })

  it('counts only losses in a row', async () => {
    const lost = await lostConnection((socket) => socket.resetAndDestroy())
    const { log } = await startLoop(lost, idle, lost)
    await vi.advanceTimersByTimeAsync(RETRY_MS + SIZE_ROLLUP_INTERVAL_MS)
    expect(log.info).toHaveBeenCalledTimes(2)
    expect(log.error).not.toHaveBeenCalled()
  })

  it('leaves any other failure reported the first time', async () => {
    const { log } = await startLoop(new Error('relation "ItemSizeDelta" does not exist'))
    expect(log.error).toHaveBeenCalledOnce()
  })
})
