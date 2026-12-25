/**
 * A database that can't be reached answers 503, never a bare 500, so the page
 * waits and tries again (`app/utils/lost-reply.ts`). Every database failure
 * here is a real one: a closed port, a full pool, a connection the server cut.
 */
import pg from 'pg'
import { PrismaPg } from '@prisma/adapter-pg'
import { createRequestHandler, type ServerBuild } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrismaClient } from '@/prisma/client'
import { withDatabase503 } from '@/services/database-unavailable'
import { prisma } from '@/services/db'
import { toErrorInfo } from '@/utils/api.errors'

const pools: pg.Pool[] = []
function clientFor(config: pg.PoolConfig) {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ...config })
  pool.on('error', () => {})
  pools.push(pool)
  return new PrismaClient({ adapter: new PrismaPg(pool) })
}
const nobody = { connectionString: 'postgres://nobody:none@127.0.0.1:1/none' }
const failure = (work: PromiseLike<unknown>) =>
  Promise.resolve(work).then(
    () => expect.fail('it answered'),
    (error: unknown) => error
  )

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end().catch(() => {})))
})

describe('toErrorInfo, for a database that is not there', () => {
  it.each([
    ['a query', (db: PrismaClient) => db.item.count()],
    ['raw SQL', (db: PrismaClient) => db.$queryRaw`SELECT 1`],
    ['a batch', (db: PrismaClient) => db.$transaction([db.item.count()])],
    ['a transaction', (db: PrismaClient) => db.$transaction(async (tx) => tx.item.count())],
  ])('answers 503 to %s, without naming the host', async (_, ask) => {
    const info = toErrorInfo(await failure(ask(clientFor(nobody))))
    expect(info.status).toBe(503)
    expect(info.message).not.toContain('127.0.0.1')
  })
})

describe('toErrorInfo, for a database that stops answering', () => {
  it('answers 503 when no connection comes free', async () => {
    const db = clientFor({ max: 1, connectionTimeoutMillis: 200 })
    // Prisma sends a query only once it is awaited.
    const busy = db.$queryRaw`SELECT pg_sleep(0.6)::text`.then(() => 'done')
    expect(toErrorInfo(await failure(db.item.count())).status).toBe(503)
    await busy
  })

  it('answers 503 when the connection is cut during a query', async () => {
    const db = clientFor({ max: 1, application_name: 'cut-me' })
    const cut = failure(db.$queryRaw`SELECT pg_sleep(5)::text`)
    await vi.waitFor(async () => {
      const rows = await prisma.$queryRaw<unknown[]>`
        SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE application_name = 'cut-me' AND query LIKE '%pg_sleep%'`
      expect(rows).toHaveLength(1)
    })
    expect(toErrorInfo(await cut).status).toBe(503)
  })

  it('finds the reason inside an error that hides it, as better-auth does', async () => {
    const reason = await failure(clientFor(nobody).session.findFirst())
    const hidden = Object.assign(new Error('Failed to get session', { cause: reason }), { status: 'INTERNAL_SERVER_ERROR' })
    expect(toErrorInfo(hidden).status).toBe(503)
  })
})

describe('toErrorInfo, for a database that answers', () => {
  it('leaves the errors it answers with alone', async () => {
    expect(toErrorInfo(await failure(prisma.user.findUniqueOrThrow({ where: { id: 'usr_nobody' } }))).status).toBeUndefined()
    expect(toErrorInfo(await failure(prisma.$queryRaw`SELECT nothing_here`)).status).toBeUndefined()
  })
})

describe('withDatabase503', () => {
  // Routes that ask a database on a closed port, served by the real request handler.
  const db = () => clientFor(nobody).item.count()
  const route = (id: string, path: string, module: object) => ({ id, path, module: { default: () => null, ...module } })
  const build = withDatabase503({
    ssr: true,
    future: {},
    entry: { module: { default: async () => new Response('page') } },
    assets: { routes: {}, entry: { imports: [], module: '' }, url: '', version: '1' },
    routeDiscovery: { mode: 'initial' },
    routes: {
      loads: route('loads', 'loads', { default: undefined, loader: db }),
      acts: route('acts', 'acts', { default: undefined, action: db }),
      behind: route('behind', 'behind', { default: undefined, middleware: [db], loader: () => 'never' }),
      refuses: route('refuses', 'refuses', { default: undefined, loader: () => { throw new Response('no', { status: 403 }) } }),
      answers: route('answers', 'answers', { default: undefined, loader: () => new Response('fine') }),
    },
  } as unknown as ServerBuild)
  const ask = createRequestHandler(build, 'production')
  const status = async (path: string, init?: RequestInit) => (await ask(new Request(`http://localhost/${path}`, init))).status

  it('answers 503 from a loader, an action and a middleware', async () => {
    expect(await status('loads')).toBe(503)
    expect(await status('acts', { method: 'POST' })).toBe(503)
    expect(await status('behind')).toBe(503)
  })

  it('changes nothing for a route that answers or refuses', async () => {
    expect(await status('answers')).toBe(200)
    expect(await status('refuses')).toBe(403)
  })

  it('wraps one build once', () => {
    const real = { routes: {} } as ServerBuild
    expect(withDatabase503(real)).toBe(withDatabase503(real))
  })
})
