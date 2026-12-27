/**
 * The last lock on the database. `prisma.config.ts` calls it for every Prisma
 * command and `seed.ts` before it empties the tables, so it also holds where no
 * Claude Code hook runs (a project thread, another tool, a script that starts
 * Prisma). `.claude/hooks/db-guard.mjs` is the first lock and asks the owner.
 *
 * It lives in `prisma/` because the production image has only that folder and
 * the config. Plain JavaScript, because the hook runs it with bare Node.
 * What it covers and what it doesn't: `docs/database-safety.md`.
 */
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

/** Set by the hook on one approved command. Never belongs in an env file. */
export const APPROVAL_VARIABLE = 'STASHLY_DB_APPROVAL'
const HOUR = 3_600_000
const KEEP_SNAPSHOTS = 20

/** @param {string} kind */
const storeOf = (kind) => path.join(homedir(), '.stashly', kind)

/** A database made to be thrown away says so in its name.
 * @param {string} name */
export const isThrowawayName = (name) =>
  /^[a-z0-9_]+_(?:ci|throwaway)$/i.test(name)

/**
 * Which database a connection string reaches, without its login. Only a database
 * on this machine with a throwaway name counts as one. Whatever can't be read
 * for certain counts as real: `?host=` moves the connection elsewhere, and a
 * list of hosts isn't a URL.
 * @param {string | undefined} url
 * @returns {{ throwaway: boolean, label: string }}
 */
export function describeTarget(url) {
  if (!url)
    return { throwaway: false, label: 'a database that could not be read' }
  try {
    const { protocol, hostname, pathname, searchParams } = new URL(url)
    const name = decodeURIComponent(pathname.slice(1))
    const moved = [...searchParams.keys()].some((key) =>
      /host|port|dbname|service/i.test(key)
    )
    const here = ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
    return {
      throwaway:
        /^postgres(?:ql)?:$/.test(protocol) &&
        here &&
        !moved &&
        isThrowawayName(name),
      label: `"${name}" on ${hostname}`,
    }
  } catch {
    return { throwaway: false, label: 'a database that could not be read' }
  }
}

/** Prisma commands that change a database, and what to tell the owner. */
export const PRISMA_WRITES = /** @type {Record<string, string>} */ ({
  'migrate reset':
    'deletes every table and all the data, then builds empty tables',
  'migrate dev':
    'changes the tables, and asks for a full reset when they differ from the migrations',
  'migrate deploy':
    'runs every migration that is waiting, including one that deletes tables',
  'migrate resolve': 'changes the record of which migrations ran',
  'db push':
    'forces the tables to match the schema, and can delete columns and data',
  'db execute': 'runs SQL straight on the database',
  'db seed': 'deletes all the data in every table, then adds the plans',
})

/**
 * The write in a list of Prisma arguments. Flags and their values may stand
 * anywhere, so it looks for the word and not for a position.
 * @param {string[]} args
 */
export function prismaWrite(args) {
  return Object.keys(PRISMA_WRITES).find((write) => {
    const [group, name] = write.split(' ')
    const at = args.indexOf(group)
    return at >= 0 && args.indexOf(name, at + 1) > 0
  })
}

/** @param {string} nonce */
const approvalFile = (nonce) =>
  path.join(
    storeOf('db-approvals'),
    `${createHash('sha256').update(nonce).digest('hex')}.json`
  )

/**
 * Called by the hook while it asks the owner. The value reaches the command only
 * if they allow it; the disk holds just its hash.
 * @param {string[]} actions
 */
export function createApproval(actions) {
  const dir = storeOf('db-approvals')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  for (const file of readdirSync(dir)) {
    if (Date.now() - statSync(path.join(dir, file)).mtimeMs > 24 * HOUR)
      rmSync(path.join(dir, file), { force: true })
  }
  const nonce = randomBytes(16).toString('hex')
  writeFileSync(approvalFile(nonce), JSON.stringify({ actions }), {
    mode: 0o600,
  })
  return nonce
}

/** Good for the approved actions only, and for ten minutes from its first use.
 * @param {string} action */
function approved(action) {
  const nonce = process.env[APPROVAL_VARIABLE]
  if (!nonce || !existsSync(approvalFile(nonce))) return false
  const approval = JSON.parse(readFileSync(approvalFile(nonce), 'utf8'))
  if (!approval.actions.includes(action)) return false
  if (approval.usedAt) return Date.now() - approval.usedAt < HOUR / 6
  writeFileSync(
    approvalFile(nonce),
    JSON.stringify({ ...approval, usedAt: Date.now() }),
    { mode: 0o600 }
  )
  return true
}

const AGENT_MARKERS = [
  'CLAUDECODE',
  'AI_AGENT',
  'CURSOR_AGENT',
  'CODEX_SANDBOX',
  'GEMINI_CLI',
]
const isPerson = () =>
  Boolean(process.stdin.isTTY && process.stdout.isTTY) &&
  !AGENT_MARKERS.some((name) => process.env[name])

/** Fly's own release machine: the only place that migrates the live database.
 * @param {string} action */
const isFlyRelease = (action) =>
  process.env.RELEASE_COMMAND === '1' &&
  Boolean(process.env.FLY_APP_NAME) &&
  ['migrate deploy', 'db execute'].includes(action)

/**
 * Copies the database to a file outside the repository, which is public.
 * @param {string} url
 * @param {string} action
 * @returns {string} The file.
 */
export function snapshot(url, action) {
  const { hostname, port, username, password, pathname, searchParams } =
    new URL(url)
  const name = decodeURIComponent(pathname.slice(1))
  const dir = storeOf('db-snapshots')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(
    dir,
    `${name.replace(/\W/g, '_')}-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${action.replace(' ', '-')}.dump`
  )
  const sslmode = searchParams.get('sslmode')
  try {
    // Through the environment, so the password isn't in the process list.
    execFileSync(
      'pg_dump',
      ['--format=custom', '--no-password', '--file', file],
      {
        stdio: ['ignore', 'ignore', 'pipe'],
        env: {
          ...process.env,
          PGHOST: hostname.replace(/^\[|\]$/g, ''),
          PGPORT: port || '5432',
          PGUSER: decodeURIComponent(username),
          PGPASSWORD: decodeURIComponent(password),
          PGDATABASE: name,
          ...(sslmode && { PGSSLMODE: sslmode }),
        },
      }
    )
    chmodSync(file, 0o600)
  } catch (error) {
    rmSync(file, { force: true })
    throw error
  }
  const mine = readdirSync(dir)
    .filter((f) => f.endsWith('.dump'))
    .sort(
      (a, b) =>
        statSync(path.join(dir, b)).mtimeMs -
        statSync(path.join(dir, a)).mtimeMs
    )
  for (const old of mine.slice(KEEP_SNAPSHOTS))
    rmSync(path.join(dir, old), { force: true })
  return file
}

/**
 * Throws unless this write may run: on a throwaway database, by the owner's
 * approval, by a person at a terminal, or in Fly's release step. A real database
 * is copied first, and an approved command without a copy doesn't run.
 * @param {string} action - A key of `PRISMA_WRITES`.
 * @param {string | undefined} url - The database the command will really use.
 * @param {{ copy?: boolean }} [options] - `copy: false` when the next step copies.
 */
export function guardDatabase(action, url, { copy = true } = {}) {
  const target = describeTarget(url)
  if (target.throwaway || isFlyRelease(action)) return
  const person = isPerson()
  if (!person && !approved(action)) {
    throw new Error(
      `Stopped before touching ${target.label}: \`${action}\` ${PRISMA_WRITES[action]}. ` +
        "It needs the owner's approval, and nothing in this command shows one. Stop and tell the owner what you wanted to run and why; don't look for another way. " +
        'To test, create a database on localhost whose name ends in `_throwaway`. See docs/database-safety.md.'
    )
  }
  if (!copy || !url) return
  try {
    console.error(
      `A copy of ${target.label} was saved first: ${snapshot(url, action)}`
    )
  } catch (error) {
    const stderr =
      error instanceof Error && 'stderr' in error ? String(error.stderr) : ''
    const why = (stderr || String(error)).trim().split('\n')[0]
    if (!person)
      throw new Error(
        `Stopped before touching ${target.label}: no copy could be saved first (${why}).`
      )
    console.error(`No copy of ${target.label} could be saved first (${why}).`)
  }
}

/**
 * For `prisma.config.ts`, which Prisma loads before it does anything.
 * @param {string | undefined} url - The configured database; `--url` replaces it.
 */
export function guardPrismaCommand(url, args = process.argv.slice(2)) {
  const action = prismaWrite(args)
  if (!action) return
  // Two `--url`s leave it open which one Prisma takes, so neither is trusted.
  const urls = args.flatMap((arg, i) =>
    arg === '--url'
      ? [args[i + 1]]
      : arg.startsWith('--url=')
        ? [arg.slice(6)]
        : []
  )
  const target =
    urls.length === 0 ? url : urls.length === 1 ? urls[0] : undefined
  // `seed.ts` calls the guard again and makes the copy.
  guardDatabase(action, target, { copy: action !== 'db seed' })
}
