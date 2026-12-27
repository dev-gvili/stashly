// Skills first, then code (owner, 27 Dec 2026). A plain script, no model call.
//
//   1. No code edit until this session has loaded skills that cover code, or has
//      said that none fits.
//   2. The code about to be written, and everything not committed yet, is read for
//      the clues each skill names in its own SKILL.md. One is missing: refused.
//   3. `git commit` checks the staged change the same way, which also catches what
//      was written through the shell. What it couldn't place is listed.
//
// A subagent has a context of its own, so it loads for itself. After a compaction
// or /clear the text is gone, so skills are loaded again before the next edit.
//
// Fails open, and says so. No flag, comment or variable skips it. Clues and the
// guard's files change only with the owner's yes (protect-paths.mjs).
import { execFile } from 'node:child_process'
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { changed, changedInPatch, CODE, compile, readClues, skillsFor } from './skill-detect.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const NONE = /skill-guard\.mjs["']?\s+none\s+(["'])(.{8,}?)\1/
const NONE_HOW = 'node .claude/hooks/skill-guard.mjs none "<why none fits>"'

if (process.argv[2] === 'none') {
  console.log('Noted until the next message. It is listed when you commit.')
  process.exit(0)
}

let input
try {
  input = JSON.parse(readFileSync(0, 'utf8'))
} catch {
  open('its input was unreadable')
}

/** Lets the call through, visibly: a check that can't run must not look like a pass. */
function open(why) {
  console.log(JSON.stringify({ systemMessage: `Skill guard could not check this: ${why}.` }))
  process.exit(0)
}
function refuse(message) {
  console.error(message)
  process.exit(2)
}

const me = input.agent_id || 'main'
let log
try {
  const git = join(ROOT, '.git')
  const dir = statSync(git).isDirectory() ? git : resolve(ROOT, /gitdir:\s*(.+)/.exec(readFileSync(git, 'utf8'))[1].trim())
  mkdirSync(join(dir, 'skill-guard'), { recursive: true })
  log = join(dir, 'skill-guard', `${String(input.session_id).replace(/[^\w-]/g, '')}.jsonl`)
} catch {
  open('its notes could not be written')
}
const note = (entry) => {
  try {
    appendFileSync(log, `${JSON.stringify({ me, ...entry })}\n`)
  } catch {
    open('its notes could not be written')
  }
}

const skills = readdirSync(join(ROOT, '.claude/skills')).flatMap((name) => {
  try {
    const text = readFileSync(join(ROOT, '.claude/skills', name, 'SKILL.md'), 'utf8')
    return [{ name, alias: /^name:\s*(\S+)/m.exec(text)?.[1], ...readClues(text) }]
  } catch {
    return []
  }
})
const forCode = skills.filter((s) => s.clues.length || s.classes.length)
const compiled = compile(forCode)
/** The code skill a Skill call or a typed /command names, whichever of its names it used. */
const known = (called) => {
  const name = String(called ?? '').split(':').pop().replace(/^\//, '')
  return forCode.find((s) => s.name === name || s.alias === name)?.name
}

/** What this session did so far. `now` is in this context; `ever` in any of the session's. */
function history() {
  const h = { now: new Set(), ever: new Set(), none: '', nones: [], start: null }
  let text = ''
  try {
    text = readFileSync(log, 'utf8')
  } catch {}
  for (const line of text.split('\n').filter(Boolean)) {
    const e = JSON.parse(line)
    if (e.t === 'load') {
      h.ever.add(e.skill)
      if (e.me === me) h.now.add(e.skill)
    } else if (e.t === 'reset' && e.me === me) h.now.clear()
    else if (e.t === 'none') {
      h.nones.push(e.why)
      if (e.me === me) h.none = e.why
    } else if (e.t === 'prompt') h.none = ''
    else if (e.t === 'start') h.start ??= e.files
  }
  return h
}

const git = (cwd, ...args) =>
  new Promise((done) =>
    execFile('git', ['-c', 'core.quotePath=false', ...args], { cwd, encoding: 'utf8', maxBuffer: 1e8 }, (error, out) => done(error ? '' : out)),
  )
const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12)

/** Every code file that differs from the last commit, with the lines that differ. */
async function uncommitted(cwd, { staged = false, paths = [] } = {}) {
  const diff = ['diff', '--no-color', '--no-ext-diff', '-U0', '-M', '--diff-filter=AMR', '--src-prefix=a/', '--dst-prefix=b/']
  const [patch, fresh] = await Promise.all([
    git(cwd, ...diff, ...(staged ? ['--cached'] : ['HEAD']), '--', ...paths),
    staged ? '' : git(cwd, 'ls-files', '-o', '--exclude-standard', '--full-name', '--', ...paths),
  ])
  const files = patch.split(/^diff --git /m).slice(1).flatMap((part) => {
    const file = /^\+\+\+ b\/(.*?)\t?$/m.exec(part)?.[1]
    return file && CODE.test(file) ? [{ file, id: hash(part), change: changedInPatch(part, extname(file).slice(1)) }] : []
  })
  if (fresh) {
    const top = (await git(cwd, 'rev-parse', '--show-toplevel')).trim()
    for (const file of fresh.split('\n').filter((f) => CODE.test(f)).slice(0, 200)) {
      try {
        const text = readFileSync(join(top, file), 'utf8')
        files.push({ file, id: hash(text), change: changed('', text, extname(file).slice(1)) })
      } catch {}
    }
  }
  return files
}
/** A merge or rebase under way brings in changes nobody here wrote. */
const midMerge = async (cwd) => {
  const dir = resolve(cwd, (await git(cwd, 'rev-parse', '--git-dir')).trim() || '.git')
  return ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply'].some((f) => {
    try {
      return Boolean(statSync(join(dir, f)))
    } catch {
      return false
    }
  })
}

/** Skills these files need that no part of the session ever loaded → one place each shows. */
function missing(files, h) {
  const out = new Map()
  for (const { file, change } of files)
    for (const { skill, clue } of skillsFor(change, extname(file).slice(1), compiled))
      if (!h.ever.has(skill) && !out.has(skill)) out.set(skill, `${file} (${clue})`)
  return out
}
const names = (list) => [...list].join(' and ')
const LOAD = 'with the Skill tool, or Read the whole SKILL.md'

switch (input.hook_event_name) {
  case 'SessionStart': {
    if (input.source === 'compact' || input.source === 'clear') note({ t: 'reset' })
    const h = history()
    if (!h.start) note({ t: 'start', files: Object.fromEntries((await uncommitted(ROOT)).map((f) => [f.file, f.id])) })
    // Notes of sessions long gone.
    for (const f of readdirSync(dirname(log))) {
      const old = join(dirname(log), f)
      if (Date.now() - statSync(old).mtimeMs > 14 * 864e5) rmSync(old, { force: true })
    }
    break
  }
  case 'UserPromptSubmit':
    if (history().none) note({ t: 'prompt' })
    break
  case 'UserPromptExpansion': {
    const skill = known(input.command_name)
    if (skill) note({ t: 'load', skill })
    break
  }
  case 'PostToolUse': {
    const { skill: called, file_path = '', offset, limit } = input.tool_input ?? {}
    const read = /[\\/]skills[\\/]([\w-]+)[\\/]SKILL\.md$/.exec(file_path)?.[1]
    const skill = input.tool_name === 'Skill' ? known(called) : !offset && !limit ? known(read) : undefined
    if (skill) note({ t: 'load', skill })
    break
  }
  case 'PreToolUse':
    if (input.tool_input?.command) await beforeCommand(String(input.tool_input.command))
    else await beforeEdit(input.tool_input ?? {})
}

async function beforeEdit({ file_path, content, old_string, new_string, replace_all, edits }) {
  const file = String(file_path ?? '')
  const inside = relative(ROOT, file)
  if (!CODE.test(file) || inside.startsWith('..') || isAbsolute(inside)) return
  let before = ''
  try {
    before = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  } catch {}
  let after = content ?? before
  for (const e of edits ?? (content === undefined ? [{ old_string, new_string, replace_all }] : [])) {
    const [from, to] = [String(e.old_string ?? ''), String(e.new_string ?? '')].map((s) => s.replace(/\r\n/g, '\n'))
    // An edit whose text isn't there fails by itself; judge what it wanted to write.
    after = !from || !after.includes(from) ? `${after}\n${to}` : e.replace_all ? after.split(from).join(to) : after.replace(from, () => to)
  }
  const ext = extname(file).slice(1)
  const change = changed(before, String(after), ext)
  if (!change.lines.length) return

  const h = history()
  const needs = skillsFor(change, ext, compiled).filter((n) => !h.now.has(n.skill))
  if (needs.length) {
    const rest = h.now.size ? '' : ', and any other that fits the whole task'
    const database = /^(?:prisma|sql)$/.test(ext) ? " A schema change or migration also needs the owner's yes first." : ''
    refuse(`Skills before code: load ${names(needs.map((n) => n.skill))}${rest} (${LOAD}), then write this edit by them. Seen: ${needs.map((n) => n.clue).join(', ')}.${database}`)
  }
  if (!h.now.size && !h.none) {
    const which = h.ever.size && me === 'main'
      ? `This context was cleared, so load again what still fits: ${names(h.ever)}.`
      : `For code: ${forCode.map((s) => s.name).join(', ')}.`
    refuse(`Skills before code: load every skill that fits this task (${LOAD}), then edit. ${which} None fits? ${NONE_HOW}`)
  }

  const cwd = existing(dirname(file))
  const [files, merging] = await Promise.all([uncommitted(cwd), midMerge(cwd)])
  if (merging) return
  const mine = files.filter((f) => h.start?.[f.file] !== f.id)
  const late = missing(mine, h)
  if (late.size) refuse(`Skills before code: load ${names(late.keys())} (${LOAD}), then rewrite by them what was written without: ${[...late.values()].slice(0, 5).join(', ')}.`)
}

async function beforeCommand(command) {
  const why = NONE.exec(command)?.[2]
  if (why) return note({ t: 'none', why })
  if (!/\bgit\b(?:\s+-\S+(?:\s+[^\s-]\S*)?)*\s+commit\b/.test(command)) return
  const dashC = /\bgit\s+-C\s+("[^"]+"|'[^']+'|\S+)/.exec(command)?.[1].replace(/^["']|["']$/g, '')
  const cwd = resolve(input.cwd || ROOT, dashC ?? '.')
  const top = (await git(cwd, 'rev-parse', '--show-toplevel')).trim()
  if (!top || (relative(ROOT, top).startsWith('..') && !(await sameRepo(top)))) return

  // The hook runs before the command, so what it adds isn't staged yet.
  const adds = [...command.matchAll(/\bgit\s+(?:-C\s+\S+\s+)?add\s+([^|;&\n]*)/g)].flatMap((m) => m[1].trim().split(/\s+/).map((a) => a.replace(/^["']|["']$/g, '')))
  const all = adds.some((a) => /^(?:-A|--all|-u|\.|\*)$/.test(a)) || /\bcommit\b[^|;&\n]*\s(?:-[a-z]*a[a-z]*|--all)\b/.test(command)
  const paths = adds.filter((a) => a && !a.startsWith('-'))
  const [staged, added, merging] = await Promise.all([
    uncommitted(cwd, { staged: true }),
    all ? uncommitted(top) : paths.length ? uncommitted(cwd, { paths }) : [],
    midMerge(cwd),
  ])
  if (merging) return say('This commit finishes a merge, so the skill guard did not check it.')
  const h = history()
  const files = [...new Map([...staged, ...added].map((f) => [f.file, f])).values()]
  const others = files.filter((f) => h.start?.[f.file] === f.id)
  const mine = files.filter((f) => !others.includes(f))
  const late = missing(mine, h)
  if (late.size) refuse(`Commit refused: load ${names(late.keys())} (${LOAD}), rewrite by them what was written without, then commit: ${[...late.values()].slice(0, 5).join(', ')}.`)

  const blank = mine.filter((f) => f.change.lines.length && !skillsFor(f.change, extname(f.file).slice(1), compiled).length)
  const list = (fs) => `${fs.slice(0, 5).map((f) => basename(f.file)).join(', ')}${fs.length > 5 ? ` and ${fs.length - 5} more` : ''}`
  const lines = [
    blank.length && `no skill recognised in ${list(blank)}`,
    h.nones.length && `the session said none fits: ${[...new Set(h.nones)].join('; ')}`,
    others.length && `changed before this session: ${list(others)}`,
  ].filter(Boolean)
  if (lines.length) say(`Put this line in the pull request text: "Skill guard: ${lines.join('. ')}."`)
}

function say(additionalContext) {
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext } }))
}
async function sameRepo(top) {
  const at = async (dir) => resolve(dir, (await git(dir, 'rev-parse', '--git-common-dir')).trim())
  return (await at(top)) === (await at(ROOT))
}
function existing(dir) {
  try {
    statSync(dir)
    return dir
  } catch {
    return existing(dirname(dir))
  }
}
