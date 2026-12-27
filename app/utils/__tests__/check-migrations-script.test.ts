/** `.claude/scripts/check-migrations.mjs`, run on real commits as CI runs it. */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'

const SCRIPT = path.resolve('.claude/scripts/check-migrations.mjs')
let repo = ''
const git = (...args: string[]) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=T',
      '-c',
      'user.email=t@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd: repo, encoding: 'utf8' }
  )
const migration = (name: string, sql: string) => {
  mkdirSync(path.join(repo, 'prisma/migrations', name), { recursive: true })
  writeFileSync(
    path.join(repo, 'prisma/migrations', name, 'migration.sql'),
    sql
  )
  git('add', '-A')
}

beforeAll(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'stashly-migrations-'))
  git('init', '--quiet')
  migration('1_old', 'CREATE TABLE a (id int);')
  git('commit', '--quiet', '-m', 'base')
  git('tag', 'base')
})
afterAll(() => rmSync(repo, { recursive: true, force: true }))

function check(name: string, sql: string) {
  git('reset', '--quiet', '--hard', 'base')
  migration(name, sql)
  git('commit', '--quiet', '-m', 'change')
  const r = spawnSync(process.execPath, [SCRIPT, 'base'], {
    cwd: repo,
    encoding: 'utf8',
  })
  return { status: r.status, out: r.stdout + r.stderr }
}

it.each([
  ['DROP TABLE a;', 'whole table'],
  ['ALTER TABLE a\n  DROP COLUMN id;', 'deletes a column'],
  ['truncate a cascade;', 'empties a table'],
  ['DELETE FROM a;', 'deletes rows'],
  ['ALTER TABLE a ALTER COLUMN id SET DATA TYPE text;', "column's type"],
  ["DO $$ BEGIN EXECUTE 'DROP ' || 'TABLE a'; END $$;", 'read by eye'],
])('stops at %s', (sql, says) => {
  const { status, out } = check('2_new', sql)
  expect(out).toContain(says)
  expect(status).toBe(1)
})

it('names the line', () =>
  expect(check('2_new', '-- one\n\nDROP TABLE a;').out).toContain(
    'migration.sql:3:'
  ))

it.each([
  'ALTER TABLE a ADD COLUMN name text;',
  '-- DROP TABLE a;\nCREATE INDEX x ON a (id);',
  'DROP INDEX x;\nDROP TRIGGER t ON a;',
  'CREATE OR REPLACE FUNCTION f() RETURNS trigger AS $$ BEGIN DELETE FROM a; RETURN NEW; END $$ LANGUAGE plpgsql;',
])('passes %s', (sql) => expect(check('2_new', sql).status).toBe(0))

it('stops at an edited old migration', () => {
  const { status, out } = check('1_old', 'CREATE TABLE a (id bigint);')
  expect(out).toContain('an old migration was edited')
  expect(status).toBe(1)
})
