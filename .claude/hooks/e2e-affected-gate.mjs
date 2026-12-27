/**
 * Stop: run the E2E specs affected by the files **this session** edited, and
 * refuse to finish when they fail, or when what this session staged does not
 * typecheck on its own (`staged-build-check.mjs`).
 *
 * Limits, on purpose:
 * - Specs run only in the main checkout, against the owner's server on :80. If
 *   it is down this warns and does not start one. Worktree code isn't served.
 * - One run at a time on this machine (a lock): runs reset each other's users.
 * - It blocks once. If Claude stops again with the failure still there, the
 *   owner is told and the session ends (`stop_hook_active`).
 * - Visual snapshots are compared only when this machine has local baselines.
 * - Edits made by subagents or by shell commands aren't seen.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { BUILDS, checkStaged } from './staged-build-check.mjs'

const LOCK = path.join(tmpdir(), 'stashly-e2e.lock')
const LOCK_STALE_MS = 20 * 60_000
const RUN_TIMEOUT_MS = 540_000

/** First match wins nothing: every rule that matches adds its specs. */
const RULES = [
  [/^app\/(styles|components\/ui)\//, ['visual', 'header-responsive']],
  [/^app\/(components|routes)\/(?!api\/)/, ['visual', 'navigation']],
  [/^app\/(components|hooks|machines|routes)\/.*(upload|reviset|multipart|quota)|^app\/\.server\/.*(upload|quota)/i, ['upload', 'visual']],
  [/thumbnail/i, ['thumbnail-machine']],
  [/^app\/.*search/i, ['search', 'search-permalink', 'visual']],
  [/^app\/.*favou?rite/i, ['favorites']],
  [/^app\/.*(pin-|\/pins?\b|pinned|PinItem)/i, ['pinned']],
  [/^app\/.*gallery/i, ['gallery', 'visual']],
  [/^app\/.*(auth|sign-in|remembered)/i, ['auth']],
  [/^app\/.*settings/i, ['settings']],
  [/^app\/.*caption/i, ['image-caption']],
  [/^app\/.*(tripwire|sensitiv|gliner|share-dialog)/i, ['tripwire']],
  [/^app\/.*(\/share\/|share-(visit|password|paths|actions))|^app\/\.server\/permission-actions/i, ['share-link']],
  [/^app\/.*(bucket|\/s3\.)/i, ['bucket-repair']],
  [/^app\/.*(earmark|audio-demux|audio-moment|sound-search|sound-evidence)/i, ['earmark']],
  [/^app\/.*(header|filters)/i, ['header-responsive']],
  [/^app\/(\.server|routes\/api)\//, ['navigation']],
]
/** The harness every spec stands on. */
const HARNESS = /^(playwright\.config\.ts|tests\/e2e\/(global-|fixtures|constants|e2e-bucket))/

/** Spec names (without `.spec.ts`) affected by repo-relative paths. */
export function specsFor(files, allSpecs) {
  const specs = new Set()
  for (const file of files) {
    if (/__tests__\//.test(file)) continue
    const own = file.match(/^tests\/e2e\/([\w-]+)\.spec\.ts$/)
    if (own) specs.add(own[1])
    else if (HARNESS.test(file)) allSpecs.forEach((spec) => specs.add(spec))
    else if (/^tests\/e2e\/(pages|helpers)\//.test(file)) {
      for (const spec of ['upload', 'thumbnail-machine', 'visual']) specs.add(spec)
    } else {
      for (const [pattern, names] of RULES) if (pattern.test(file)) names.forEach((name) => specs.add(name))
    }
  }
  return [...specs].filter((spec) => allSpecs.includes(spec)).sort()
}

/** Repo-relative files this session wrote with Edit or Write. */
function sessionFiles(transcript, root) {
  const files = new Set()
  if (!transcript || !existsSync(transcript)) return []
  for (const line of readFileSync(transcript, 'utf8').split('\n')) {
    if (!line.includes('"tool_use"')) continue
    let content
    try {
      content = JSON.parse(line).message?.content
    } catch {
      continue
    }
    for (const part of Array.isArray(content) ? content : []) {
      if (part.type !== 'tool_use' || !/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(part.name)) continue
      const relative = path.relative(root, String(part.input?.file_path ?? '.')).replace(/\\/g, '/')
      if (relative && !relative.startsWith('..') && !path.isAbsolute(relative) && !relative.startsWith('.worktrees/')) {
        files.add(relative)
      }
    }
  }
  return [...files]
}

function takeLock() {
  try {
    if (Date.now() - statSync(LOCK).mtimeMs > LOCK_STALE_MS) rmSync(LOCK, { force: true })
  } catch {
    // no lock
  }
  try {
    writeFileSync(LOCK, String(process.pid), { flag: 'wx' })
    return true
  } catch {
    return false
  }
}

const serverUp = () =>
  fetch('http://localhost', { redirect: 'manual', signal: AbortSignal.timeout(15_000) }).then(
    () => true,
    () => false
  )

async function main() {
  let input = {}
  try {
    input = JSON.parse(readFileSync(0, 'utf8') || '{}')
  } catch {
    return 0
  }
  const root = path.resolve(process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd())
  const files = sessionFiles(input.transcript_path, root)
  if (files.length === 0) return 0

  const say = (message) => process.stdout.write(JSON.stringify({ systemMessage: message }))
  const refuse = (message) => {
    if (input.stop_hook_active) {
      say(`E2E gate still failing, letting the session end: ${message.slice(0, 600)}`)
      return 0
    }
    console.error(message)
    return 2
  }

  if (files.some((file) => BUILDS.test(file))) {
    const staged = checkStaged(root)
    if (!staged.ok) return refuse(`BLOCK: ${staged.reason}`)
  }

  // A worktree's `.git` is a file, the main checkout's a directory.
  if (!statSync(path.join(root, '.git')).isDirectory()) return 0
  const e2e = path.join(root, 'tests/e2e')
  const allSpecs = readdirSync(e2e).filter((f) => f.endsWith('.spec.ts')).map((f) => f.slice(0, -'.spec.ts'.length))
  let specs = specsFor(files, allSpecs)
  const notes = []

  const snapshots = path.join(e2e, 'visual.spec.ts-snapshots')
  const localImage = new RegExp(`-${process.platform}\\.png$`)
  if (specs.includes('visual') && !(existsSync(snapshots) && readdirSync(snapshots).some((f) => localImage.test(f)))) {
    specs = specs.filter((spec) => spec !== 'visual')
    notes.push('visual snapshots not compared: no local baselines (on unchanged code: pnpm test:e2e visual --update-snapshots)')
  }
  if (specs.length === 0) {
    if (notes.length) say(`E2E gate: ${notes.join('; ')}`)
    return 0
  }

  // Unchanged since the last pass: nothing to prove again.
  const stateFile = path.join(tmpdir(), `stashly-e2e-${String(input.session_id).replace(/\W/g, '')}.txt`)
  const hash = createHash('sha1')
  for (const file of [...files].sort()) {
    hash.update(file)
    if (existsSync(path.join(root, file))) hash.update(readFileSync(path.join(root, file)))
  }
  const digest = hash.digest('hex')
  if (existsSync(stateFile) && readFileSync(stateFile, 'utf8') === digest) return 0

  if (!(await serverUp())) {
    say(`E2E gate did not run (${specs.join(', ')}): no server on :80, and the hook never starts one.`)
    return 0
  }
  if (!takeLock()) {
    say(`E2E gate did not run (${specs.join(', ')}): another E2E run holds ${LOCK}.`)
    return 0
  }
  try {
    const run = spawnSync(
      process.execPath,
      [
        'node_modules/@playwright/test/cli.js',
        'test',
        ...specs.map((spec) => `tests/e2e/${spec}.spec.ts`),
        '--reporter=line',
        // Outside the repo: a write inside it reloads the owner's open page.
        `--output=${path.join(tmpdir(), 'stashly-e2e-results')}`,
      ],
      { cwd: root, encoding: 'utf8', timeout: RUN_TIMEOUT_MS }
    )
    if (run.status !== 0) {
      const why = run.error?.code === 'ETIMEDOUT' ? `timed out after ${RUN_TIMEOUT_MS / 1000}s` : 'failed'
      const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').trim()
      return refuse(
        `BLOCK: affected E2E specs ${why}: ${specs.join(', ')}.\nFix the cause (no skipping). An intended visual change: look at the diff images, then update the local baselines with --update-snapshots.\n${output.split('\n').slice(-60).join('\n')}`
      )
    }
    writeFileSync(stateFile, digest)
    say(`E2E gate passed: ${specs.join(', ')}${notes.length ? `. ${notes.join('; ')}` : ''}`)
    return 0
  } finally {
    rmSync(LOCK, { force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main())
}
