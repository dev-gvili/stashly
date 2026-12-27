// Fails when a change brings a migration that deletes data, or edits one that is
// already on main. It reads and never writes, and it runs on GitHub, so it also
// sees the work of a session whose hooks don't run. A red result is not a bug to
// fix or silence: it means the owner has to look before merging.
//   node .claude/scripts/check-migrations.mjs <the commit to compare with>
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const base = process.argv[2]
if (!base) {
  console.error(
    'Say which commit to compare with, for example: node .claude/scripts/check-migrations.mjs origin/main'
  )
  process.exit(2)
}

/** What each statement would lose. Indexes, triggers and functions hold no data. */
const LOSES = [
  [
    /\bDROP\s+(?:TABLE|SCHEMA|DATABASE|OWNED|EXTENSION|MATERIALIZED\s+VIEW)\b/i,
    'deletes a whole table, schema or extension',
  ],
  [/\bDROP\s+COLUMN\b/i, 'deletes a column with its data'],
  [/\bTRUNCATE\b/i, 'empties a table'],
  [/\bDELETE\s+FROM\b/i, 'deletes rows'],
  [
    /\bDROP\s+TYPE\b|\bALTER\s+COLUMN\b[^;]*\bTYPE\b/i,
    "changes a column's type, which can lose values",
  ],
  [
    /\bEXECUTE\b[^;]*\|\||\bEXECUTE\s+format\b/i,
    'builds SQL while it runs, so it has to be read by eye',
  ],
]

const changes = execFileSync(
  'git',
  [
    'diff',
    '--name-status',
    '--no-renames',
    base,
    'HEAD',
    '--',
    'prisma/migrations',
  ],
  { encoding: 'utf8' }
)
  .split('\n')
  .filter((line) => line.endsWith('.sql'))
  .map((line) => line.split('\t'))

const problems = []
for (const [status, file] of changes) {
  if (status !== 'A') {
    problems.push([
      file,
      1,
      `an old migration was ${status === 'D' ? 'deleted' : 'edited'}. Databases that already ran it won't match, and Prisma then asks for a full reset`,
    ])
    continue
  }
  // Only what runs now is judged: a function's body is left out, because a
  // trigger that deletes a row is ordinary work.
  const sql = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/--[^\n]*/g, (c) => ' '.repeat(c.length))
    .replace(/\bFUNCTION\b[\s\S]*?\bAS\s+(\$\w*\$)[\s\S]*?\1/gi, (c) =>
      c.replace(/[^\n]/g, ' ')
    )
  for (const [loses, what] of LOSES) {
    for (const hit of sql.matchAll(new RegExp(loses, 'gi')))
      problems.push([
        file,
        sql.slice(0, hit.index).split('\n').length,
        `it ${what}`,
      ])
  }
}

const added = changes.filter(([status]) => status === 'A').length
if (problems.length === 0) {
  console.log(
    added
      ? `${added} new migration(s), and none deletes data.`
      : 'No new migration.'
  )
  process.exit(0)
}
for (const [file, line, what] of problems) {
  console.log(
    process.env.GITHUB_ACTIONS
      ? `::error file=${file},line=${line},title=Needs the owner::${file}:${line}: ${what}.`
      : `${file}:${line}: ${what}.`
  )
}
console.log(
  "\nThis needs the owner's eyes before it is merged. Don't change the check to get past it."
)
process.exit(1)
