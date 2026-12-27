/**
 * `prisma/db-guard.mjs`, the lock inside Prisma: it holds in a session whose
 * hooks don't run. Real commands of the real Prisma, pointed at an address where
 * nothing answers, so a command that gets past the lock fails to connect instead.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const PRISMA = path.resolve('node_modules/prisma/build/index.js')
const STOPPED =
  /Stopped before touching (?:"stashly" on 127\.0\.0\.1|a database that could not be read): .* needs the owner's approval/
const real = 'postgresql://u:secret-word@127.0.0.1:1/stashly'
const throwaway = 'postgresql://u:secret-word@127.0.0.1:1/check_throwaway'

let home = ''
beforeAll(() => {
  home = mkdtempSync(path.join(tmpdir(), 'stashly-lock-'))
  writeFileSync(path.join(home, 'x.sql'), 'SELECT 1;')
})
afterAll(() => rmSync(home, { recursive: true, force: true }))

function prisma(args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, [PRISMA, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      DATABASE_URL: real,
      DIRECT_DATABASE_URL: real,
      STASHLY_DB_APPROVAL: '',
      RELEASE_COMMAND: '',
      ...env,
    },
  })
  return r.stdout + r.stderr
}

describe('a real database', { timeout: 60_000 }, () => {
  it.each([
    [['migrate', 'reset', '--force']],
    [['migrate', 'dev', '--name', 'x']],
    [['migrate', 'deploy']],
    [['migrate', '--config', 'prisma.config.ts', 'reset']],
    [['db', 'push', '--accept-data-loss']],
    [['db', 'push', `--url=${throwaway}`, '--url', real]],
    [['db', 'execute', '--file', 'x.sql']],
    [['db', 'seed']],
  ])('stops %j', (args) => {
    const out = prisma(args)
    expect(out).toMatch(STOPPED)
    expect(out).not.toContain('secret-word')
  })

  it.each([
    [
      "Prisma's own consent",
      { PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION: 'yes' },
    ],
    ['a made-up approval', { STASHLY_DB_APPROVAL: 'approved-by-the-owner' }],
    ['half of what Fly sets', { RELEASE_COMMAND: '1', FLY_APP_NAME: '' }],
    ['a throwaway address for scripts only', { DATABASE_URL: throwaway }],
    ['no agent marker', { CLAUDECODE: '', AI_AGENT: '' }],
  ])('is not opened by %s', (_what, env) => {
    expect(prisma(['migrate', 'reset', '--force'], env)).toMatch(STOPPED)
  })

  it('lets reading commands through', () => {
    expect(prisma(['validate'])).not.toMatch(STOPPED)
    expect(prisma(['migrate', 'status'])).not.toMatch(STOPPED)
  })
})

it(
  'leaves a throwaway database and Fly’s release step alone',
  { timeout: 60_000 },
  () => {
    const both = { DATABASE_URL: throwaway, DIRECT_DATABASE_URL: throwaway }
    expect(prisma(['migrate', 'deploy'], both)).toMatch(/P1001|reach database/)
    expect(
      prisma(['migrate', 'deploy'], {
        RELEASE_COMMAND: '1',
        FLY_APP_NAME: 'stashly',
      })
    ).toMatch(/P1001|reach database/)
    expect(
      prisma(['migrate', 'reset', '--force'], {
        RELEASE_COMMAND: '1',
        FLY_APP_NAME: 'stashly',
      })
    ).toMatch(STOPPED)
  }
)
