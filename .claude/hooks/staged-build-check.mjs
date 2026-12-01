/**
 * Does the **index** build? `check-staged-types.mjs` typechecks the working
 * tree, so a commit staging only some of the hunks passes it while the commit
 * itself is broken. This exports the index to a directory outside the repo and
 * runs the typecheck gate there (about 40 s), which catches a staged import,
 * export or name whose other half was left behind.
 *
 * The production build is **not** run by default: from such a copy it took
 * 590 s on the owner's machine (1 Dec 2026), longer than a hook may. What only
 * it catches (the `.server` split, asset imports) is left to CI.
 *
 * PreToolUse (git commit) and, through `e2e-affected-gate.mjs`, Stop.
 * Exit 2 = refuse. A tree already checked is not checked again.
 *
 *   node .claude/hooks/staged-build-check.mjs --now            # run by hand
 *   node .claude/hooks/staged-build-check.mjs --now --build    # and build
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const PASSED = path.join(tmpdir(), 'stashly-staged-ok.json')
/** Staged paths that can change what compiles. */
export const BUILDS = /^(app|server|tests|public|prisma)\/|^[^/]+\.(ts|tsx|js|mjs|json|yaml)$|^\.claude\/tsc-baseline\.json$/

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

function passedTrees() {
  try {
    return JSON.parse(readFileSync(PASSED, 'utf8'))
  } catch {
    return []
  }
}

/** `{ ok, reason }` for what `git commit` would record in `cwd` right now. */
export function checkStaged(cwd, { build = false } = {}) {
  const root = git(cwd, 'rev-parse', '--show-toplevel')
  const staged = git(root, 'diff', '--cached', '--name-only').split('\n').filter(Boolean)
  if (!staged.some((file) => BUILDS.test(file))) return { ok: true, reason: 'nothing staged that builds' }
  const tree = git(root, 'write-tree')
  if (!build && passedTrees().includes(tree)) return { ok: true, reason: 'this tree already passed' }

  // Worktrees have no node_modules of their own: use the main checkout's.
  const main = path.dirname(path.resolve(root, git(root, 'rev-parse', '--git-common-dir')))
  const modules = path.join(main, 'node_modules')
  // Beside the main checkout: same drive, and outside what its Vite watches.
  const copy = mkdtempSync(path.join(path.dirname(main), '.stashly-staged-'))
  const link = path.join(copy, 'node_modules')
  try {
    git(root, 'checkout-index', '-a', '-f', `--prefix=${copy.replace(/\\/g, '/')}/`)
    symlinkSync(modules, link, 'junction')
    // Never pnpm in here: it may decide to install into the shared node_modules.
    const steps = [
      ['prisma generate', ['node_modules/prisma/build/index.js', 'generate']],
      ['typecheck', ['.claude/hooks/check-staged-types.mjs', '--all']],
    ]
    if (build) steps.push(['production build', ['node_modules/@react-router/dev/bin.cjs', 'build']])
    for (const [label, args] of steps) {
      const env = label === 'production build' ? { ...process.env, NODE_ENV: 'production' } : process.env
      const run = spawnSync(process.execPath, args, { cwd: copy, encoding: 'utf8', timeout: build ? 1_200_000 : 240_000, env })
      if (run.status !== 0) {
        const output = `${run.stdout}\n${run.stderr}`.trim().split('\n').slice(-30).join('\n')
        return { ok: false, reason: `the staged tree fails ${label} (a partly staged change?):\n${output}` }
      }
    }
    writeFileSync(PASSED, JSON.stringify([...passedTrees(), tree].slice(-20)))
    return { ok: true, reason: `the staged tree typechecks${build ? ' and builds' : ''}` }
  } finally {
    // The link goes first and by itself, so removing the copy can never reach
    // into the real node_modules.
    if (existsSync(link) || lstatSync(link, { throwIfNoEntry: false })) unlinkSync(link)
    if (!lstatSync(link, { throwIfNoEntry: false })) rmSync(copy, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let input = {}
  if (!process.argv.includes('--now')) {
    try {
      input = JSON.parse(readFileSync(0, 'utf8') || '{}')
    } catch {
      process.exit(0)
    }
    const command = String(input.tool_input?.command ?? '')
    // Where a command starts, so a script that only mentions it isn't caught.
    const commit = command.match(/(?:^|[;&|(]\s*|\n\s*)git(?:\s+-C\s+\S+)?\s+commit\b[^;&|\n]*/)
    if (!commit) process.exit(0)
    // The index is read before the command runs, so staging and committing in
    // one command would be checked against the wrong tree.
    if (/(?:^|[;&|(]\s*|\n\s*)git(?:\s+-C\s+\S+)?\s+add\b/.test(command) || /\s(-a\b|--all\b|-am\b)/.test(commit[0])) {
      console.error('BLOCK: stage first, then run `git commit` as its own command, so the staged tree can be checked before it is committed.')
      process.exit(2)
    }
  }
  const result = checkStaged(input.cwd ?? process.cwd(), { build: process.argv.includes('--build') })
  if (!result.ok) {
    console.error(`BLOCK: ${result.reason}`)
    process.exit(2)
  }
  if (process.argv.includes('--now')) console.log(result.reason)
}
