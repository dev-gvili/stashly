/**
 * `.claude/hooks/protect-paths.mjs`, run as Claude Code runs it. The env is the
 * owner's: a change there must ask them, and nothing else may start asking.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const HOOK = path.resolve('.claude/hooks/protect-paths.mjs')

function answer(tool_input: { file_path?: string; command?: string }, cwd?: string) {
  const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ tool_input, cwd }), encoding: 'utf8' })
  if (r.status === 2) return 'blocked'
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : 'nothing'
}

describe('the env needs the owner', () => {
  it.each([
    ['blocked', '/repo/.env'],
    ['blocked', 'X:\\stashly\\.env.local'],
    ['ask', '/repo/.env.example'],
    ['nothing', '/repo/app/.server/env.ts'],
    ['nothing', '/repo/docs/env.md'],
  ])('%s: editing %s', (expected, file_path) => {
    expect(answer({ file_path })).toBe(expected)
  })

  it.each([
    ['ask', 'echo "NEW=1" >> .env'],
    ['ask', 'printf x > /repo/.env.example'],
    ['ask', "sed -i 's/A/B/' .env.example"],
    ['ask', 'echo A | tee -a .env'],
    ['ask', 'rm -f .env && ls'],
    ['ask', 'Add-Content -Path .env -Value "A=1"'],
    ['nothing', 'cat .env.example'],
    ['nothing', "sed -n '1,5p' .env.example"],
    ['nothing', 'npx tsx --env-file=.env probe.ts > out.txt'],
    ['nothing', 'grep -c = .env | tee count.txt'],
    ['nothing', 'cp .env.example .env'],
    ['nothing', 'rm app/old.ts'],
  ])('%s: %s', (expected, command) => {
    expect(answer({ command })).toBe(expected)
  })

  describe('a commit', () => {
    let repo = ''
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo })
    beforeAll(() => {
      repo = mkdtempSync(path.join(tmpdir(), 'stashly-env-'))
      git('init', '--quiet')
      writeFileSync(path.join(repo, '.env.example'), 'A=\n')
      writeFileSync(path.join(repo, 'a.ts'), '1\n')
      git('add', '-A')
      git('commit', '--quiet', '-m', 'seed')
    })
    afterAll(() => rmSync(repo, { recursive: true, force: true }))

    it('asks only when it takes .env.example along', () => {
      writeFileSync(path.join(repo, '.env.example'), 'A=\nB=\n')
      writeFileSync(path.join(repo, 'a.ts'), '2\n')
      git('add', 'a.ts')
      expect(answer({ command: 'git commit -m "x"' }, repo)).toBe('nothing')
      expect(answer({ command: 'git commit -am "x"' }, repo)).toBe('ask')
      git('add', '.env.example')
      expect(answer({ command: 'git commit -m "x"' }, repo)).toBe('ask')
    })
  })
})
