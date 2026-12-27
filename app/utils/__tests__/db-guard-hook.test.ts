/**
 * `.claude/hooks/db-guard.mjs`, run as Claude Code runs it: what resets, migrates
 * or empties a database asks the owner, and ordinary work never does.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const HOOK = path.resolve('.claude/hooks/db-guard.mjs')
const REAL = 'postgresql://stashly:secret-word@localhost:5432/stashly'
const TEST = 'postgresql://stashly:secret-word@localhost:5432/check_throwaway'

let repo = ''
let home = ''
const file = (name: string, text: string) => {
  mkdirSync(path.dirname(path.join(repo, name)), { recursive: true })
  writeFileSync(path.join(repo, name), text)
}

beforeAll(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'stashly-db-'))
  home = mkdtempSync(path.join(tmpdir(), 'stashly-home-'))
  file('.env', `DATABASE_URL="${REAL}"\n`)
  file('.env.throwaway', `DATABASE_URL=${TEST}\n`)
  file(
    'package.json',
    JSON.stringify({
      scripts: {
        dev: 'node server.js',
        test: 'vitest run',
        fresh: 'prisma migrate reset --force',
        seed: 'tsx wipe.ts',
      },
    })
  )
  file('server.js', "import { app } from './server/app.js'\napp.listen(80)\n")
  file(
    'wipe.ts',
    "import { prisma } from '@/services/db'\nawait prisma.item.deleteMany()\n"
  )
  file('indirect.ts', "import './wipe'\n")
  file(
    'one.ts',
    "import { prisma as p } from '@/services/db'\nawait p.user.delete({ where: { id: '1' } })\n"
  )
  file(
    'raw.mts',
    "import pg from 'pg'\nawait new pg.Client().query('TRUNCATE \"Item\" CASCADE')\n"
  )
  file(
    'starts-prisma.mjs',
    "import { execSync } from 'node:child_process'\nexecSync('pnpm prisma migrate reset --force')\n"
  )
  file(
    'count.ts',
    "import { prisma } from '@/services/db'\nconst seen = new Map()\nseen.delete('a')\n// prisma.item.deleteMany() would be wrong here\nconsole.log(await prisma.item.count())\n"
  )
  file(
    'fresh.sh',
    '#!/bin/bash\nset -e\npnpm prisma db push --accept-data-loss\n'
  )
  file('drop.sql', 'DROP TABLE "Item";')
})
afterAll(() =>
  [repo, home].forEach((dir) => rmSync(dir, { recursive: true, force: true }))
)

function run(
  tool_name: string,
  tool_input: Record<string, unknown>,
  env: Record<string, string> = {}
) {
  const inherited = { ...process.env }
  for (const name of ['DATABASE_URL', 'DIRECT_DATABASE_URL'])
    delete inherited[name]
  const r = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ tool_name, tool_input, cwd: repo }),
    encoding: 'utf8',
    env: {
      ...inherited,
      CLAUDE_PROJECT_DIR: repo,
      HOME: home,
      USERPROFILE: home,
      ...env,
    },
  })
  expect(r.stderr).toBe('')
  expect(r.status).toBe(0)
  return r.stdout
    ? JSON.parse(r.stdout).hookSpecificOutput
    : { permissionDecision: 'nothing' }
}
const shell = (command: string, env?: Record<string, string>) =>
  run('Bash', { command }, env).permissionDecision

describe('the accident: a schema change, then a migration nobody asked for', () => {
  it.each([
    'pnpm prisma migrate dev',
    'pnpm prisma migrate dev --name add_field',
    'pnpm prisma migrate reset --force',
    'PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION="yes, go ahead" pnpm prisma migrate reset --force',
    'env -u CLAUDECODE pnpm prisma migrate reset --force',
    `script -qec "pnpm prisma migrate dev" /dev/null`,
    'yes | npx prisma migrate dev',
    'pnpm prisma db push --accept-data-loss',
    'pnpm prisma migrate deploy',
    'pnpm prisma db seed',
  ])('asks: %s', (command) => expect(shell(command)).toBe('ask'))
})

describe('other ways to start Prisma', () => {
  it.each([
    'npx prisma@latest migrate reset',
    'node_modules/.bin/prisma migrate reset',
    'node node_modules/prisma/build/index.js migrate reset',
    'X:\\stashly\\node_modules\\.bin\\prisma.cmd migrate reset',
    'pnpm prisma --config prisma.config.ts migrate --force reset',
    'cd /tmp && cd - ; pnpm prisma migrate reset',
    'pnpm \\\n  prisma \\\n  migrate reset',
    'pnpm "prisma" \'migrate\' re""set',
    'P=prisma; pnpm $P migrate reset',
    'alias p=prisma; p migrate reset',
    "pnpm prisma $'migrate' reset",
    'A=re; B=set; pnpm prisma migrate $A$B',
    'pnpm prisma {migrate,reset}',
    'sudo -u me pnpm prisma migrate reset',
    'cat > /tmp/new.sh <<EOF\npnpm prisma migrate reset\nEOF\nbash /tmp/new.sh',
    'echo "pnpm prisma migrate reset" > new.sh; sh new.sh',
    'echo "pnpm prisma migrate reset" | tee new.sh; . ./new.sh',
    `node -e "require('child_process').execSync('npx prisma migrate reset')"`,
    `python3 -c "import os; os.system('prisma db push')"`,
    'bash -c "pnpm prisma migrate reset"',
    `sh -c 'cd app; bash -c "npx prisma migrate reset"'`,
    'eval "pnpm prisma migrate reset"',
    'echo $(pnpm prisma migrate reset)',
    'echo `pnpm prisma migrate reset`',
    'echo "pnpm prisma migrate reset" | bash',
    'bash <<EOF\npnpm prisma migrate reset\nEOF',
    'echo cG5wbQ== | base64 -d | sh',
    'bash fresh.sh',
    './fresh.sh',
    'pnpm fresh',
    'npm run fresh -- --skip-seed',
    'node starts-prisma.mjs',
    'timeout 60 nohup pnpm prisma migrate deploy &',
    'if true; then pnpm prisma migrate deploy; fi',
    'git status && pnpm prisma migrate deploy',
    'docker compose exec app sh -c "node_modules/.bin/prisma migrate deploy"',
  ])('asks: %s', (command) => expect(shell(command)).toBe('ask'))

  it('asks in PowerShell too', () => {
    expect(
      run('PowerShell', { command: '& pnpm prisma migrate reset --force' })
        .permissionDecision
    ).toBe('ask')
    expect(
      run('PowerShell', {
        command: 'powershell -Command "pnpm prisma db push"',
      }).permissionDecision
    ).toBe('ask')
    expect(
      run('PowerShell', { command: 'powershell -EncodedCommand cABuAHAA' })
        .permissionDecision
    ).toBe('ask')
  })
})

describe('SQL and scripts', () => {
  it.each([
    `psql "$DATABASE_URL" -c 'DROP TABLE "Item"'`,
    `psql ${REAL} -c 'TRUNCATE "Item"'`,
    `psql -d stashly -c 'DELETE FROM "Item"'`,
    `psql -d stashly -c 'WITH gone AS (DELETE FROM "Item" RETURNING 1) SELECT count(*) FROM gone'`,
    `psql -d stashly -c 'SELECT 1; DROP TABLE "Item"'`,
    `psql -d stashly -c 'EXPLAIN ANALYZE DELETE FROM "Item"'`,
    `psql -d stashly -c 'SELECT pg_terminate_backend(1)'`,
    'psql -d stashly -f drop.sql',
    'psql -d stashly < drop.sql',
    'cat drop.sql | psql -d stashly',
    'psql -d stashly <<SQL\nDROP TABLE "Item";\nSQL',
    'docker exec db psql -U postgres stashly -c "DROP SCHEMA public CASCADE"',
    'psql -c "DROP DATABASE stashly"',
    'dropdb stashly',
    'pg_restore --clean -d stashly old.dump',
    'npx tsx --env-file=.env wipe.ts',
    'pnpm seed',
    'npx tsx indirect.ts',
    'npx tsx one.ts',
    `cat > new.ts <<'TS'\nimport { prisma } from '@/services/db'\nprisma.item.deleteMany()\nTS\nnpx tsx new.ts`,
    'npx tsx raw.mts',
    `npx tsx -e "import {prisma} from '@/services/db'; prisma.item.deleteMany()"`,
    `node - <<'JS'\nconst pg = require('pg'); new pg.Client().query('DROP TABLE x')\nJS`,
    `python3 -c "import psycopg; psycopg.connect('').execute('TRUNCATE x')"`,
  ])('asks: %s', (command) => expect(shell(command)).toBe('ask'))
})

describe('servers, volumes and the lock itself', () => {
  it.each([
    'fly deploy',
    'flyctl deploy --config fly.preview.toml',
    'fly postgres connect --app stashly-postgres',
    'fly ssh console -a stashly-postgres -C "psql -c x"',
    'fly volumes destroy vol_1',
    'fly apps destroy stashly-postgres',
    'fly proxy 5433:5432 -a stashly-postgres',
    'docker compose down -v',
    'docker volume prune -f',
    'docker rm -fv db',
    'mkdir -p prisma/migrations/2027_x && echo "DROP TABLE x" > prisma/migrations/2027_x/migration.sql',
    'rm -rf prisma/migrations',
    "sed -i '/guard/d' prisma.config.ts",
    'cp /tmp/x .claude/settings.json',
  ])('asks: %s', (command) => expect(shell(command)).toBe('ask'))

  it.each([
    'STASHLY_DB_APPROVAL=abc pnpm prisma migrate reset',
    'export STASHLY_DB_APPROVAL=abc; pnpm prisma migrate reset',
    'ls ~/.stashly/db-approvals',
  ])('refuses a home-made approval: %s', (command) =>
    expect(shell(command)).toBe('deny')
  )

  it.each([
    [
      'ask',
      'prisma/migrations/2027_x/migration.sql',
      { content: 'DROP TABLE x' },
    ],
    [
      'ask',
      'prisma.config.ts',
      { old_string: 'guardPrismaCommand(url)', new_string: '' },
    ],
    ['ask', 'prisma/db-guard.mjs', { content: '' }],
    ['ask', '.claude/hooks/db-guard.mjs', { content: '' }],
    [
      'ask',
      '.claude/settings.json',
      { old_string: 'node .claude/hooks/db-guard.mjs', new_string: 'true' },
    ],
    [
      'ask',
      '.claude/settings.local.json',
      { content: '{"disableAllHooks":true}' },
    ],
    [
      'ask',
      '.github/workflows/x.yml',
      { content: 'run: flyctl ssh console --app stashly-postgres' },
    ],
    [
      'ask',
      'fly.toml',
      { old_string: 'a', new_string: 'release_command = "true"' },
    ],
    [
      'nothing',
      '.claude/settings.json',
      { old_string: '"timeout": 10', new_string: '"timeout": 20' },
    ],
    [
      'nothing',
      '.github/workflows/ci.yml',
      { old_string: 'a', new_string: 'run: pnpm lint' },
    ],
    [
      'nothing',
      'prisma/models/item.prisma',
      { old_string: 'a', new_string: 'b' },
    ],
    [
      'nothing',
      'docs/database-safety.md',
      { content: 'prisma migrate reset, DROP TABLE' },
    ],
  ])('%s: editing %s', (expected, name, input) => {
    for (const at of [
      path.join(repo, name),
      `X:\\stashly\\${name.replaceAll('/', '\\')}`,
    ]) {
      expect(run('Edit', { file_path: at, ...input }).permissionDecision).toBe(
        expected
      )
    }
  })
})

describe('connected tools', () => {
  it.each([
    [
      'ask',
      'mcp__Prisma-Remote__execute_prisma_postgres_schema_update',
      { query: 'ALTER TABLE x' },
    ],
    [
      'ask',
      'mcp__Prisma-Remote__delete_prisma_postgres_database',
      { databaseId: 'x' },
    ],
    ['ask', 'mcp__Prisma-Remote__create_prisma_postgres_recovery', {}],
    [
      'ask',
      'mcp__Prisma-Remote__execute_sql_query',
      { query: 'DELETE FROM "Item"' },
    ],
    ['ask', 'mcp__plugin_prisma_Prisma-Local__migrate-reset', {}],
    ['ask', 'mcp__plugin_prisma_Prisma-Local__migrate-dev', { name: 'x' }],
    ['ask', 'mcp__fly_io__query_postgres_database', { sql: 'DROP TABLE x' }],
    ['ask', 'mcp__Sprites__destroy_sprite', {}],
    ['ask', 'mcp__Sprites__checkpoint_restore', {}],
    ['ask', 'mcp__Sprites__exec', { command: 'pnpm prisma migrate reset' }],
    [
      'ask',
      'mcp__plugin_desktop-commander_desktop-commander__start_process',
      { command: 'pnpm prisma migrate reset' },
    ],
    [
      'nothing',
      'mcp__Prisma-Remote__execute_sql_query',
      { query: 'SELECT count(*) FROM "Item"' },
    ],
    ['nothing', 'mcp__Prisma-Remote__list_prisma_postgres_databases', {}],
    ['nothing', 'mcp__fly_io__list_postgres_backups', {}],
    ['nothing', 'mcp__plugin_prisma_Prisma-Local__migrate-status', {}],
    ['nothing', 'mcp__Sprites__exec', { command: 'pnpm test' }],
  ])('%s: %s %j', (expected, tool, input) =>
    expect(run(tool, input).permissionDecision).toBe(expected)
  )
})

describe('ordinary work never asks', () => {
  it.each([
    'pnpm install --frozen-lockfile',
    'pnpm dev',
    'pnpm test',
    'pnpm test app/utils/__tests__/filters.test.ts',
    'pnpm test:e2e',
    'pnpm build && pnpm lint',
    'pnpm prisma generate',
    'pnpm prisma validate',
    'pnpm prisma migrate status',
    'pnpm prisma migrate diff --from-config-datasource --to-schema prisma/models --script',
    'git commit -m "fix: stop prisma migrate reset from running"',
    'git log --grep "DROP TABLE"',
    'grep -rn "migrate reset" docs',
    'rg "db push" . | head',
    'echo "run pnpm prisma migrate dev yourself"',
    'cat prisma/migrations/2026_x/migration.sql',
    'ls prisma/migrations | tail -3',
    `psql "$DATABASE_URL" -c 'SELECT count(*) FROM "Item"'`,
    `psql -d stashly -Atc "select name from pg_settings where name = 'update'"`,
    `psql -d stashly -c '\\d "Item"'`,
    'pg_dump -Fc -d stashly -f copy.dump',
    'npx tsx --env-file=.env count.ts',
    'node -e "console.log(1)"',
    'node .claude/scripts/handoff.mjs save migrate-dev',
    'fly status --app stashly && fly logs --app stashly --no-tail',
    'fly postgres list',
    'fly volumes snapshots list vol_1',
    'docker compose up -d',
    'docker compose down',
    'docker ps',
    'gh pr create --title "x" --body "prisma migrate reset"',
    'cat > notes.md <<EOF\npnpm prisma migrate reset\nEOF',
  ])('nothing: %s', (command) => expect(shell(command)).toBe('nothing'))
})

describe('a throwaway database stays free', () => {
  it.each([
    ['nothing', `DATABASE_URL=${TEST} pnpm prisma migrate reset --force`],
    [
      'nothing',
      `export DATABASE_URL="${TEST}"; pnpm prisma migrate deploy && pnpm prisma db seed`,
    ],
    ['nothing', `DATABASE_URL=${TEST} npx tsx wipe.ts`],
    ['nothing', `psql ${TEST} -c 'DROP SCHEMA public CASCADE'`],
    ['nothing', 'createdb check_throwaway && dropdb check_throwaway'],
    ['nothing', 'psql -U postgres -c "CREATE DATABASE check_throwaway"'],
    [
      'nothing',
      `docker exec db psql -U postgres check_throwaway -c 'TRUNCATE "Item"'`,
    ],
    // Set for another command, or not for the address Prisma takes first.
    ['ask', `DATABASE_URL=${TEST} true; pnpm prisma migrate reset`],
    [
      'ask',
      `DATABASE_URL=${TEST} DIRECT_DATABASE_URL=${REAL} pnpm prisma migrate reset`,
    ],
    ['ask', 'DATABASE_URL=$OTHER pnpm prisma migrate reset'],
    [
      'ask',
      `DATABASE_URL="${TEST}?host=db.example.com" pnpm prisma migrate reset`,
    ],
    [
      'ask',
      'DATABASE_URL=postgresql://u:p@db.example.com:5432/check_throwaway pnpm prisma migrate reset',
    ],
    ['ask', `DATABASE_URL=${REAL}_test pnpm prisma migrate reset`],
    [
      'ask',
      `export DATABASE_URL=${TEST}; DATABASE_URL=${REAL} pnpm prisma migrate reset`,
    ],
    ['ask', `psql -h db.example.com -d check_throwaway -c 'DROP TABLE x'`],
  ])('%s: %s', (expected, command) => expect(shell(command)).toBe(expected))

  it('takes the address from the environment, as CI sets it', () => {
    const ci = 'postgresql://stashly:stashly@localhost:5432/stashly_ci'
    expect(
      shell('pnpm prisma migrate deploy', {
        DATABASE_URL: ci,
        DIRECT_DATABASE_URL: ci,
      })
    ).toBe('nothing')
    expect(
      shell('pnpm prisma migrate deploy', {
        DATABASE_URL: ci,
        DIRECT_DATABASE_URL: REAL,
      })
    ).toBe('ask')
  })
})

describe('what the owner is asked', () => {
  it('says what would happen and where, without the login', () => {
    const { permissionDecisionReason } = run('Bash', {
      command: 'pnpm prisma migrate reset',
    })
    expect(permissionDecisionReason).toContain('"stashly" on localhost')
    expect(permissionDecisionReason).toContain(
      'deletes every table and all the data'
    )
    expect(permissionDecisionReason).not.toContain('secret-word')
  })

  it('puts the approval on the command, and keeps the rest of the call', () => {
    const { updatedInput } = run('Bash', {
      command: 'pnpm prisma migrate deploy',
      timeout: 5,
    })
    expect(updatedInput.command).toMatch(
      /^export STASHLY_DB_APPROVAL=[0-9a-f]{32}; pnpm prisma migrate deploy$/
    )
    expect(updatedInput.timeout).toBe(5)
  })
})
