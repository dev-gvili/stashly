/**
 * The shared handoff (`.claude/scripts/handoff.mjs`), run as the real command
 * against a real git remote on disk. Each "session" is its own clone, as in the
 * cloud, and a session that is cut off is simply never used again.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SCRIPTS = path.resolve('.claude/scripts')
const NOTE = `# Captions for new uploads
Status: waiting for CI
Next: read the CI result
Branch: fix/captions
PR: #67

## Done
- The retry works: 4 tests pass.

## Left
- One run on a real graphics chip.
`

let dir = ''
const env = { ...process.env, CLAUDE_CODE_REMOTE_SESSION_ID: '', HANDOFF_PRIVATE_WORDS: 'Zebulon' }

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}
/** A new session: a fresh clone with nothing carried over. */
function session(name: string) {
  const cwd = path.join(dir, name)
  // Shallow and following only `main`, like a cloud session's clone.
  git(dir, 'clone', '--quiet', '--depth=1', `file://${path.join(dir, 'remote.git')}`, name)
  const run = (args: string[], input = '') => {
    const r = spawnSync(process.execPath, ['.claude/scripts/handoff.mjs', ...args], { cwd, env, input, encoding: 'utf8' })
    return { ok: r.status === 0, text: r.stdout + r.stderr }
  }
  const write = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true })
    writeFileSync(path.join(cwd, file), text)
  }
  return { cwd, run, write, read: (file: string) => readFileSync(path.join(cwd, file), 'utf8') }
}
const onBranch = () => git(dir, '--git-dir=remote.git', 'log', '-p', '--all', '--format=%an %ae %B', 'handoff')

describe('the shared handoff', { timeout: 60_000 }, () => {
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'stashly-handoff-'))
    git(dir, 'init', '--quiet', '--bare', '--initial-branch=main', 'remote.git')
    git(dir, 'init', '--quiet', '--initial-branch=main', 'seed')
    const seed = path.join(dir, 'seed')
    mkdirSync(path.join(seed, 'app'))
    writeFileSync(path.join(seed, 'app/a.ts'), 'export const a = 1\n')
    writeFileSync(path.join(seed, 'app/b.ts'), 'export const b = 1\n')
    writeFileSync(path.join(seed, '.gitignore'), '.env\n')
    for (const f of ['handoff.mjs', 'handoff-check.mjs']) cpSync(path.join(SCRIPTS, f), path.join(seed, '.claude/scripts', f))
    git(seed, 'add', '-A')
    git(seed, 'commit', '--quiet', '-m', 'seed')
    git(seed, 'push', '--quiet', path.join(dir, 'remote.git'), 'main')
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('gives a new session the note of one that was cut off', () => {
    const first = session('cut-off')
    expect(first.run(['start'], '{"source":"startup"}').text).toContain('no shared handoff yet')
    expect(first.run(['save', 'captions'], NOTE).text).toContain('Saved on GitHub: captions')
    rmSync(first.cwd, { recursive: true, force: true })

    const next = session('next')
    const seen = next.run(['start'], '{"source":"startup"}').text
    expect(seen).toContain('**captions**: Captions for new uploads. waiting for CI [#67] Next: read the CI result')
    expect(next.run(['read', 'captions']).text).toContain('One run on a real graphics chip.')
  })

  it('gives a new session the code that was never pushed', () => {
    const first = session('unpushed')
    git(first.cwd, 'switch', '--quiet', '-c', 'feat/half-done')
    first.write('app/a.ts', 'export const a = 2\n')
    git(first.cwd, 'commit', '--quiet', '-am', 'committed, never pushed')
    first.write('app/b.ts', 'export const b = 2\n')
    first.write('app/new.ts', 'export const fresh = true\n')
    first.write('app/staged.ts', 'export const staged = true\n')
    git(first.cwd, 'add', 'app/staged.ts')
    first.write('family-photos.json', '{}\n')
    first.run(['autosave'])
    rmSync(first.cwd, { recursive: true, force: true })

    const next = session('unpushed-next')
    const name = /restore (feat-half-done-\w+)/.exec(next.run(['read']).text)?.[1] ?? ''
    expect(next.run(['restore', name]).text).toContain('Restored 4 file(s) of "feat/half-done"')
    expect(next.read('app/a.ts')).toBe('export const a = 2\n')
    expect(next.read('app/b.ts')).toBe('export const b = 2\n')
    expect(next.read('app/new.ts')).toBe('export const fresh = true\n')
    expect(next.read('app/staged.ts')).toBe('export const staged = true\n')
    expect(existsSync(path.join(next.cwd, 'family-photos.json'))).toBe(false)

    // Once the work itself is on GitHub, the copy goes.
    git(next.cwd, 'switch', '--quiet', '-c', 'feat/finished')
    git(next.cwd, 'add', '-A')
    git(next.cwd, 'commit', '--quiet', '-m', 'finished')
    git(next.cwd, 'push', '--quiet', 'origin', 'feat/finished')
    next.run(['autosave', '--now'])
    expect(next.run(['read']).text).not.toContain('half-done')
  })

  it('backs up only its own work after merging main', () => {
    const first = session('merged')
    git(first.cwd, 'switch', '--quiet', '-c', 'feat/behind')
    first.write('app/mine.ts', 'export const mine = 1\n')
    git(first.cwd, 'add', '-A')
    git(first.cwd, 'commit', '--quiet', '-m', 'mine')
    git(first.cwd, 'push', '--quiet', 'origin', 'feat/behind')

    const other = session('merged-other')
    other.write('app/from-main.ts', 'export const other = 1\n')
    git(other.cwd, 'rm', '--quiet', 'app/b.ts')
    git(other.cwd, 'add', '-A')
    git(other.cwd, 'commit', '--quiet', '-m', 'moves main on')
    git(other.cwd, 'push', '--quiet', 'origin', 'main')

    git(first.cwd, 'fetch', '--quiet', 'origin', 'main')
    git(first.cwd, 'merge', '--quiet', '--no-edit', 'origin/main')
    first.write('app/mine.ts', 'export const mine = 2\n')
    first.run(['autosave', '--now'])
    rmSync(first.cwd, { recursive: true, force: true })

    const next = session('merged-next')
    git(next.cwd, 'fetch', '--quiet', 'origin', 'feat/behind')
    git(next.cwd, 'switch', '--quiet', '-c', 'feat/behind', 'FETCH_HEAD')
    const name = /restore (feat-behind-\w+)/.exec(next.run(['read']).text)?.[1] ?? ''
    expect(next.run(['restore', name]).text).toContain('Restored 1 file(s)')
    expect(next.read('app/mine.ts')).toBe('export const mine = 2\n')
    expect(next.read('app/from-main.ts')).toBe('export const other = 1\n')
    expect(existsSync(path.join(next.cwd, 'app/b.ts'))).toBe(false)
  })

  it('keeps both notes when two sessions save at the same moment', async () => {
    const { spawn } = await import('node:child_process')
    const names = ['one', 'two', 'three', 'four']
    const all = names.map((name) => ({ name, s: session(`at-once-${name}`) }))
    const codes = await Promise.all(all.map(({ name, s }) => new Promise((done) => {
      const p = spawn(process.execPath, ['.claude/scripts/handoff.mjs', 'save', `topic-${name}`], { cwd: s.cwd, env })
      p.on('close', done)
      p.stdin.end(NOTE)
    })))
    expect(codes).toEqual([0, 0, 0, 0])
    const seen = session('at-once-reader').run(['read']).text
    for (const name of names) expect(seen).toContain(`**topic-${name}**`)
    expect(git(dir, '--git-dir=remote.git', 'rev-list', '--count', 'handoff')).toBe('1')
  })

  it('does not write over a note another session changed', () => {
    const one = session('same-one')
    const two = session('same-two')
    expect(one.run(['save', 'shared'], NOTE).ok).toBe(true)
    const refused = two.run(['save', 'shared'], NOTE.replace('waiting for CI', 'mine'))
    expect(refused.ok).toBe(false)
    expect(refused.text).toContain('written by another session')
    expect(refused.text).toContain('waiting for CI')
    expect(two.run(['save', 'shared'], NOTE.replace('waiting for CI', 'merged from both')).ok).toBe(true)
    expect(one.run(['save', 'shared'], NOTE).ok).toBe(false)
    expect(two.run(['done', 'shared']).ok).toBe(true)
    expect(one.run(['read']).text).not.toContain('**shared**')
  })

  // Built from pieces, so this public file holds nothing that looks real.
  const bad: [string, string][] = [
    ['an email address', `write to someone${'@'}mail-host.co.il`],
    ['a phone number', `call ${'05'}2-555${'0199'}`],
    ['a phone number', `call +${'972'} 52 555 0199`],
    ['an access key or token', `gh${'p'}_abcdefghij0123456789`],
    ['a secret being set', `SOME_${'SECRET'}=abcd1234efgh`],
    ['a login inside a web address', `postgres:${'//'}me:hunter22${'@'}db.internal/x`],
    ['a path with a user name in it', `C:${'\\'}Users${'\\'}someone${'\\'}file.txt`],
    ['a path with a user name in it', `/Users${'/'}someone/file.txt`],
    ['a picture', '![shot](shot.png)'],
    ['an embedded picture', `data:image/png;base64,${'A'.repeat(60)}`],
    ['family', "a scan of my grandmother's recipe"],
    ['family', 'pictures from their family album'],
    ['an open security problem', 'the old storage key was leaked in June'],
    ['not in English', '\u05e9\u05dc\u05d5\u05dd'],
    ['a link to another site', 'see https://files.example.com/x'],
    ['private on this machine', 'ask Zebulon first'],
    ['private on this machine', 'the value is rosebud-4471'],
  ]
  it.each(bad)('refuses %s and pushes nothing', (what, line) => {
    const s = session(`bad-${bad.findIndex((b) => b[1] === line)}`)
    s.write('.env', 'ANYTHING="rosebud-4471"\n')
    const r = s.run(['save', 'bad-note'], `${NOTE}- ${line}\n`)
    expect(r.ok).toBe(false)
    expect(r.text).toContain(what)
    expect(r.text).not.toContain(line)
    expect(onBranch()).not.toContain('bad-note')
  })

  it('lets ordinary work notes through', () => {
    const s = session('ordinary')
    const line = '- `moveItems` reads each child\'s own `parentId`; the font family is unchanged; commit 7e742fc7 (2026-12-26 21:41 UTC), 2,564 tests, http://localhost/auth/sign-in, https://github.com/dev-gvili/stashly/pull/67.\n'
    expect(s.run(['check'], NOTE + line).text).toContain('Nothing found')
  })

  it('leaves private files and secrets out of the backup', () => {
    const s = session('private-work')
    s.write('.env', 'ANYTHING=rosebud-4471\n')
    s.write('app/a.ts', 'export const a = 3\n')
    s.write('app/b.ts', `export const b = '${'gh'}p_abcdefghij0123456789'\n`)
    s.write('app/leak.ts', "export const c = 'rosebud-4471'\n")
    s.write('app/photo.png', 'not really a picture')
    s.write('my-letter.md', 'Dear reader\n')
    const r = s.run(['save', 'private-work'], NOTE)
    expect(r.text).toContain('backed up: 1 file(s)')
    expect(r.text).toMatch(/NOT backed up.*app\/b\.ts, app\/leak\.ts/)
    const pushed = onBranch()
    expect(pushed).toContain('export const a = 3')
    for (const gone of ['rosebud', `gh${'p'}_abc`, 'photo.png', 'Dear reader']) expect(pushed).not.toContain(gone)
  })

  it('never stops a session when GitHub is out of reach', () => {
    const s = session('offline')
    git(s.cwd, 'remote', 'set-url', 'origin', path.join(dir, 'nowhere.git'))
    git(s.cwd, 'update-ref', '-d', 'refs/remotes/origin/handoff')
    const start = s.run(['start'], '{"source":"startup"}')
    expect(start.ok).toBe(true)
    expect(start.text).toContain('could not be reached')
    s.write('app/a.ts', 'export const a = 4\n')
    expect(s.run(['autosave', '--now']).ok).toBe(true)
    expect(s.run(['save', 'offline'], NOTE).ok).toBe(false)
  })
})
