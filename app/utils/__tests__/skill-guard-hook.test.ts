/**
 * `.claude/hooks/skill-guard.mjs`, run as Claude Code runs it, in a real git
 * repository holding the real skills. Skills come before code: no edit until they
 * are loaded, and what the code shows decides which, never its file or folder.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const UI = 'stashly-ui-conventions'
const TOKENS = 'stashly-design-tokens'
const DATA = 'stashly-prisma-data'
const AI = 'stashly-ai-inference'

let repo = ''
let count = 0
const at = (file: string) => path.join(repo, file)
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8', stdio: 'pipe' })
function put(file: string, text: string) {
  mkdirSync(path.dirname(at(file)), { recursive: true })
  writeFileSync(at(file), text)
}

/** A session, and what its guard answers. `agent` is a subagent's id. */
function session() {
  const session_id = `test-${++count}`
  const send = (event: object, hook = 'skill-guard.mjs') => {
    const r = spawnSync(process.execPath, [at(`.claude/hooks/${hook}`)], { input: JSON.stringify({ session_id, cwd: repo, ...event }), encoding: 'utf8' })
    return { refused: r.status === 2 ? r.stderr : '', said: r.stdout, status: r.status }
  }
  const before = (tool_name: string, tool_input: object, agent_id?: string) => send({ hook_event_name: 'PreToolUse', tool_name, tool_input, agent_id })
  start('startup')
  function start(source: string) {
    return send({ hook_event_name: 'SessionStart', source })
  }
  return {
    session_id,
    start,
    send,
    prompt: () => send({ hook_event_name: 'UserPromptSubmit', prompt: 'next' }),
    skill: (skill: string, agent_id?: string) => send({ hook_event_name: 'PostToolUse', tool_name: 'Skill', tool_input: { skill }, agent_id }),
    read: (file: string, part = {}) => send({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: at(file), ...part } }),
    write: (file: string, content: string, agent?: string) => before('Write', { file_path: at(file), content }, agent),
    edit: (file: string, old_string: string, new_string: string, agent?: string) => before('Edit', { file_path: at(file), old_string, new_string }, agent),
    bash: (command: string) => before('Bash', { command }),
  }
}
const NONE = 'node .claude/hooks/skill-guard.mjs none "only a number helper"'
/** The skills a refusal names. */
const named = (refusal: string) => [...new Set(refusal.split('For code:')[0].match(/stashly-[\w-]+/g) ?? [])].sort()

describe('skills before code', { timeout: 60_000 }, () => {
  beforeAll(() => {
    repo = mkdtempSync(path.join(tmpdir(), 'stashly-guard-'))
    git('init', '--quiet', '--initial-branch=main')
    cpSync(path.resolve('.claude/hooks'), at('.claude/hooks'), { recursive: true })
    cpSync(path.resolve('.claude/skills'), at('.claude/skills'), { recursive: true })
    put('app/plain.ts', 'export const half = (n: number) => n / 2\n')
    put(
      'app/photo.tsx',
      `import { useDepthMap } from '@/hooks/useDepthMap'\nexport function Photo() {\n  const depth = useDepthMap()\n  return <img className="rounded-md bg-card" src={depth} />\n}\n`,
    )
    git('add', '-A')
    git('commit', '--quiet', '-m', 'seed')
  })
  afterAll(() => rmSync(repo, { recursive: true, force: true }))

  describe('the main gate', () => {
    it('refuses the first code edit, and lets it through once a skill is loaded', () => {
      const s = session()
      expect(s.edit('app/plain.ts', 'n / 2', 'n / 3').refused).toContain('load every skill that fits this task')
      s.skill('stashly-search')
      expect(s.edit('app/plain.ts', 'n / 2', 'n / 3').refused).toBe('')
    })
    it('does not count a skill that covers no code', () => {
      const s = session()
      s.skill('handoff')
      expect(s.edit('app/plain.ts', 'n / 2', 'n / 3').refused).not.toBe('')
    })
    it('counts a skill the owner typed, and one read whole, but not a part of one', () => {
      const typed = session()
      typed.send({ hook_event_name: 'UserPromptExpansion', command_name: UI })
      expect(typed.edit('app/plain.ts', 'n / 2', 'n / 3').refused).toBe('')
      const s = session()
      s.read(`.claude/skills/${UI}/SKILL.md`, { limit: 5 })
      expect(s.edit('app/plain.ts', 'n / 2', 'n / 3').refused).not.toBe('')
      s.read(`.claude/skills/${UI}/SKILL.md`)
      expect(s.edit('app/plain.ts', 'n / 2', 'n / 3').refused).toBe('')
    })
    it('takes "none fits" until the next message, and lists it at the commit', () => {
      const s = session()
      s.bash(NONE)
      expect(s.edit('app/plain.ts', 'n / 2', 'n / 3').refused).toBe('')
      put('app/plain.ts', 'export const half = (n: number) => n / 3\n')
      expect(s.bash('git commit -am "x"').said).toMatch(/pull request text.*no skill recognised in plain\.ts.*only a number helper/)
      s.prompt()
      expect(s.edit('app/plain.ts', 'n / 3', 'n / 4').refused).not.toBe('')
      git('checkout', '--quiet', '--', '.')
    })
    it('asks for a reason with "none"', () => {
      const s = session()
      s.bash('node .claude/hooks/skill-guard.mjs none ""')
      expect(s.edit('app/plain.ts', 'n / 2', 'n / 3').refused).not.toBe('')
    })
    it('leaves prose and files outside the repository alone', () => {
      const s = session()
      expect(s.write('docs/notes.md', 'className="bg-card"').refused).toBe('')
      expect(s.send({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: path.join(tmpdir(), 'x.tsx'), content: '<b />' } }).refused).toBe('')
    })
  })

  describe('a context of its own', () => {
    it('makes a subagent load for itself', () => {
      const s = session()
      s.skill(DATA)
      const query = ['app/plain.ts', 'n / 2', 'n / 2 // \nconst a = tx.item.findMany()'] as const
      expect(s.edit(...query).refused).toBe('')
      expect(named(s.edit(...query, 'agent-1').refused)).toEqual([DATA])
      s.skill(DATA, 'agent-1')
      expect(s.edit(...query, 'agent-1').refused).toBe('')
    })
    it.each(['compact', 'clear'])('asks again after %s, naming what was loaded', (source) => {
      const s = session()
      s.skill(UI)
      s.start(source)
      const { refused } = s.edit('app/plain.ts', 'n / 2', 'n / 3')
      expect(refused).toContain(`load again what still fits: ${UI}`)
      s.skill(UI)
      expect(s.edit('app/plain.ts', 'n / 2', 'n / 3').refused).toBe('')
    })
    it('keeps what is loaded when a session is resumed', () => {
      const s = session()
      s.skill(UI)
      s.start('resume')
      expect(s.edit('app/plain.ts', 'n / 2', 'n / 3').refused).toBe('')
    })
  })

  describe('the code decides', () => {
    it.each<[string, string, string, string[]]>([
      ['a colour in a file that also runs a model', 'bg-card', 'bg-muted', [TOKENS, UI]],
      ['the model call in the same file', 'useDepthMap()', 'useDepthMap({ still: true })', [AI]],
      ['an import', "import { useDepthMap } from '@/hooks/useDepthMap'", "import { useDepthMap } from '@/hooks/useDepthMap'\nimport { pinItem } from '@/services/pin-actions'", ['stashly-activity-recording']],
    ])('%s', (_name, from, to, skills) => {
      expect(named(session().edit('app/photo.tsx', from, to).refused)).toEqual(skills)
    })
    it.each<[string, string, string, string[]]>([
      ['a query in a file named after a button', 'app/components/ui/button-colors.ts', 'export const all = () => prisma.item.findMany({ where: {} })', [DATA]],
      ['a component in a server folder', 'app/.server/search-actions.tsx', 'export const A = () => <p className="p-2">hi</p>', [UI]],
      ['a renamed import', 'app/a.ts', "import { prisma as db } from '@/services/db'\nexport const a = () => db.item.findMany()", [DATA]],
      ['a schema, by its type', 'app/x.prisma', 'model X {\n  id String @id\n}', [DATA]],
      ['a raw query', 'app/b.ts', 'export const b = (t: Tx) => t.$queryRaw`SELECT 1`', [DATA]],
    ])('%s', (_name, file, content, skills) => {
      const { refused } = session().write(file, content)
      expect(named(refused)).toEqual(skills)
      if (skills[0] === DATA && file.endsWith('.prisma')) expect(refused).toContain("the owner's yes")
    })
    it.each([
      ['a name in a comment', 'n / 2', 'n / 2 // like prisma.item.findMany()'],
      ['a generic type', 'n / 2', 'n / 2\nconst seen = new Map<Item, Set<string>>()'],
      ['a string that looks like a class', 'n / 2', "n / 2\nconst event = 'items-uploaded'"],
    ])('is quiet about %s', (_name, from, to) => {
      const s = session()
      s.skill('stashly-search')
      expect(s.edit('app/plain.ts', from, to).refused).toBe('')
    })
    it('reads a file with Windows line endings the same', () => {
      put('app/crlf.tsx', 'const a = 1\r\nexport const A = () => <p className="bg-card" />\r\n')
      expect(named(session().edit('app/crlf.tsx', 'const a = 1\n', 'const a = usePin(pinItem)\n').refused)).toEqual(['stashly-activity-recording'])
      rmSync(at('app/crlf.tsx'))
    })
  })

  describe('ways around it', () => {
    it('finds what the shell wrote at the next edit, and at the commit', () => {
      const s = session()
      s.skill('stashly-search')
      put('app/shell.ts', 'export const a = (tx: Tx) => tx.item.findMany()\n')
      const { refused } = s.edit('app/plain.ts', 'n / 2', 'n / 3')
      expect(named(refused)).toEqual([DATA])
      expect(refused).toContain('app/shell.ts')
      expect(s.bash('git add app/shell.ts && git commit -m "x"').refused).toMatch(/^Commit refused: load stashly-prisma-data/)
      git('add', 'app/shell.ts')
      expect(s.bash('git commit -m "x"').refused).toMatch(/^Commit refused/)
      s.skill(DATA)
      expect(s.bash('git commit -m "x"').refused).toBe('')
      git('rm', '--quiet', '-f', '--cached', 'app/shell.ts')
      rmSync(at('app/shell.ts'))
    })
    it('stops plain code first and the real code in a later edit', () => {
      const s = session()
      s.bash(NONE)
      expect(s.write('app/later.ts', 'export const later = () => null\n').refused).toBe('')
      put('app/later.ts', 'export const later = () => null\n')
      expect(named(s.edit('app/later.ts', 'null', 'prisma.item.deleteMany()').refused)).toEqual([DATA])
      rmSync(at('app/later.ts'))
    })
    it('finds a query split over two lines', () => {
      const s = session()
      s.bash(NONE)
      put('app/split.ts', 'export const rows = tx.item\n  .findMany(all)\n')
      expect(named(s.edit('app/plain.ts', 'n / 2', 'n / 3').refused)).toEqual([DATA])
      rmSync(at('app/split.ts'))
    })
    it("asks the owner before the guard, its notes or a skill's clues change", () => {
      const s = session()
      const asks = (tool_input: object) => s.send({ hook_event_name: 'PreToolUse', tool_input }, 'protect-paths.mjs').said.includes('"ask"')
      const skill = at(`.claude/skills/${UI}/SKILL.md`)
      expect(asks({ file_path: at('.claude/hooks/skill-guard.mjs'), old_string: 'a', new_string: 'b' })).toBe(true)
      expect(asks({ file_path: at('.claude/settings.json'), content: '{}' })).toBe(true)
      expect(asks({ command: `echo '{"t":"load"}' >> .git/skill-guard/${s.session_id}.jsonl` })).toBe(true)
      expect(asks({ command: "sed -i 's/refuse/open/' .claude/hooks/skill-guard.mjs" })).toBe(true)
      expect(asks({ file_path: skill, old_string: 'jsx ', new_string: '' })).toBe(true)
      expect(asks({ file_path: skill, old_string: '# Stashly UI Conventions', new_string: '# Stashly UI' })).toBe(false)
      expect(asks({ command: NONE })).toBe(false)
      expect(asks({ command: 'node .claude/hooks/skill-guard.mjs < event.json' })).toBe(false)
    })
  })

  describe('it never locks a session out', () => {
    it('lets an edit through, and says so, when it cannot keep notes', () => {
      const s = session()
      rmSync(at('.git/skill-guard'), { recursive: true, force: true })
      put('.git/skill-guard', 'in the way')
      const r = s.edit('app/plain.ts', 'n / 2', 'n / 3')
      expect(r.refused).toBe('')
      expect(r.said).toContain('could not check')
      rmSync(at('.git/skill-guard'))
    })
    it('starts from nothing loaded when the notes are gone', () => {
      const s = session()
      s.skill(DATA)
      rmSync(at(`.git/skill-guard/${s.session_id}.jsonl`))
      expect(s.edit('app/plain.ts', 'n / 2', 'n / 3').refused).not.toBe('')
    })
    it('never asks for a skill that is not there', () => {
      const s = session()
      const kept = at('kept')
      cpSync(at(`.claude/skills/${DATA}`), kept, { recursive: true })
      rmSync(at(`.claude/skills/${DATA}`), { recursive: true })
      s.skill('stashly-search')
      expect(s.edit('app/plain.ts', 'n / 2', 'tx.item.findMany()').refused).toBe('')
      cpSync(kept, at(`.claude/skills/${DATA}`), { recursive: true })
      rmSync(kept, { recursive: true })
    })
    it('only names skills a session can load', () => {
      for (const name of readdirSync('.claude/skills')) {
        const file = `.claude/skills/${name}/SKILL.md`
        const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
        if (/^ {2}clues:/m.test(text)) expect(text, name).not.toContain('disable-model-invocation: true')
      }
    })
    it("does not blame a session for changes that were there before it, and lists them at the commit", () => {
      put('app/old.ts', 'export const old = (tx: Tx) => tx.item.findMany()\n')
      const s = session()
      s.skill('stashly-search')
      expect(s.edit('app/plain.ts', 'n / 2', 'n / 3').refused).toBe('')
      const commit = s.bash('git add -A && git commit -m "x"')
      expect(commit.refused).toBe('')
      expect(commit.said).toContain('changed before this session: old.ts')
      put('app/old.ts', 'export const old = (tx: Tx) => tx.item.findMany({ take: 1 })\n')
      expect(named(s.edit('app/plain.ts', 'n / 2', 'n / 3').refused)).toEqual([DATA])
      rmSync(at('app/old.ts'))
    })
    it('leaves a merge to finish, and says it was not checked', () => {
      git('switch', '--quiet', '-c', 'other')
      put('app/plain.ts', 'export const half = (tx: Tx) => tx.item.findMany()\n')
      git('commit', '--quiet', '-am', 'theirs')
      git('switch', '--quiet', 'main')
      put('app/plain.ts', 'export const half = (n: number) => n / 5\n')
      git('commit', '--quiet', '-am', 'ours')
      const s = session()
      expect(() => git('merge', 'other')).toThrow()
      expect(s.bash('git commit -am "merge"').said).toContain('did not check')
      git('merge', '--abort')
    })
  })
})
