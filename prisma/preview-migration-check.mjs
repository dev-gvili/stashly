// Read-only check around the preview's migration step (`fly.preview.toml`):
//
//   node prisma/preview-migration-check.mjs before <migration>
//   node prisma/preview-migration-check.mjs after <migration>
//
// `before` stops the deploy, ahead of `prisma migrate deploy`, when anything
// but <migration> is waiting, when one failed, or when the database is not what
// the applied migrations made it. `after` stops it when <migration> didn't
// arrive whole. Both read every table in one read-only transaction, and `after`
// says for each whether its rows are the same as `before`.
//
// The deploy's log is public: names and "same" or "different" only, never a
// count, a value or the database's address.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'

const TAG = '[migration-check]'
const [step, wanted] = process.argv.slice(2)
const SNAPSHOT = process.env.TMPDIR
  ? path.join(process.env.TMPDIR, 'migration-check.json')
  : '/tmp/migration-check.json'
const say = (line) => console.log(`${TAG} ${line}`)
const stop = (why) => {
  say(`STOPPED: ${why}`)
  process.exit(1)
}
if (!['before', 'after'].includes(step) || !wanted)
  stop('usage: before|after <migration>')

const url = process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL
const client = new pg.Client({
  connectionString: url,
  statement_timeout: 120_000,
})

/** What Prisma would still have to change to make the database match the schema. */
function difference() {
  return execFileSync(
    'node_modules/.bin/prisma',
    // prettier-ignore
    ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/models', '--script'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
  )
}

/** SQL as a sorted list of its column changes, without comments and layout. */
const statements = (sql) =>
  sql
    .replace(/--.*$/gm, '')
    .split(/[;,]/)
    .map((part) =>
      part
        .replace(/ALTER TABLE "\w+"/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean)
    .sort()
    .join('\n')

const quote = (name) => `"${name.replaceAll('"', '""')}"`

/** One fingerprint per table over the columns in `columns`, or all it has now. */
async function fingerprints(columns) {
  const { rows } = await client.query(
    `SELECT c.table_name AS t, array_agg(c.column_name::text ORDER BY c.column_name) AS cols
     FROM information_schema.columns c
     JOIN information_schema.tables b USING (table_schema, table_name)
     WHERE c.table_schema = 'public' AND b.table_type = 'BASE TABLE'
       AND c.table_name <> '_prisma_migrations'
     GROUP BY 1 ORDER BY 1`
  )
  const out = {}
  for (const { t, cols } of rows) {
    const use = columns?.[t]?.cols ?? cols
    if (use.some((col) => !cols.includes(col))) {
      out[t] = { cols: use, sum: 'a column is gone' }
      continue
    }
    const row = `md5(ROW(${use.map(quote).join(',')})::text)`
    const { rows: found } = await client.query(
      `SELECT count(*) || ':' || coalesce(sum(('x' || left(${row}, 15))::bit(60)::bigint), 0) AS sum
       FROM ${quote(t)}`
    )
    out[t] = { cols: use, sum: found[0].sum }
  }
  return out
}

try {
  await client.connect()
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  const { rows: history } = await client.query(
    `SELECT migration_name AS name, finished_at IS NOT NULL AS done, rolled_back_at IS NOT NULL AS undone
     FROM "_prisma_migrations" ORDER BY started_at`
  )
  const applied = new Set(history.filter((m) => m.done).map((m) => m.name))
  const failed = history.filter(
    (m) => !m.done && !m.undone && !applied.has(m.name)
  )
  const ours = readdirSync('prisma/migrations', { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
  const pending = ours.filter((name) => !applied.has(name))
  const drift = statements(difference())

  say(`${step} the migration step`)
  if (failed.length)
    stop(`failed migration: ${failed.map((m) => m.name).join(', ')}`)
  say(
    pending.length ? `pending: ${pending.join(', ')}` : 'pending: none pending'
  )

  if (step === 'before') {
    const others = pending.filter((name) => name !== wanted)
    if (others.length)
      stop(`migrations nobody named here: ${others.join(', ')}`)
    // The only difference allowed is the one the named migration brings.
    const expected = pending.length
      ? statements(
          readFileSync(`prisma/migrations/${wanted}/migration.sql`, 'utf8')
        )
      : ''
    if (drift !== expected)
      stop('drift: the database is not what its migrations made it')
    say(pending.length ? 'no drift beside the pending migration' : 'no drift')
    writeFileSync(SNAPSHOT, JSON.stringify(await fingerprints()))
    say('every table read')
  } else {
    if (pending.length) stop('the migration was not applied')
    if (drift) stop('drift: the database does not match the schema')
    say('no drift')
    say(`applied: ${[...applied].sort().slice(-3).join(', ')} (the last three)`)
    const before = JSON.parse(readFileSync(SNAPSHOT, 'utf8'))
    const now = await fingerprints(before)
    const names = [...new Set([...Object.keys(before), ...Object.keys(now)])]
    const same = names.filter((t) => before[t]?.sum === now[t]?.sum)
    const different = names.filter((t) => !same.includes(t))
    say(`same: ${same.join(', ') || 'none'}`)
    say(`different: ${different.join(', ') || 'none'}`)
  }
  await client.query('ROLLBACK')
  say('ok')
} catch (error) {
  // The error's own text can hold the address or a value, so only its code.
  stop(
    `the check could not finish (${error.code ?? error.name ?? 'unknown error'})`
  )
} finally {
  await client.end().catch(() => {})
}
