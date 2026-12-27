/**
 * The check that `TASKS.md` and the debt registers list the same open items
 * (`.claude/scripts/check-tasks.mjs`), run as the real command on a copy of the
 * repository's own files, each case with one thing changed.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import GithubSlugger from 'github-slugger'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = path.resolve('.claude/scripts/check-tasks.mjs')
const FILES = ['TASKS.md', 'docs/tech-debt.md', 'docs/ui-debt.md', 'docs/roadmap.md']
const TASK = /^- \[ \] .*\[Tech Debt (\d+)\]\(docs\/tech-debt\.md#[^)]+\)\n/m

let dir = ''
const read = (file: string) => readFileSync(path.join(dir, file), 'utf8')
function change(file: string, from: string | RegExp, to: string) {
  const before = read(file)
  const after = before.replace(from, () => to)
  if (after === before) throw new Error(`nothing to change in ${file}`)
  writeFileSync(path.join(dir, file), after)
}
function check() {
  const r = spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: 'utf8' })
  return { status: r.status, text: r.stdout + r.stderr }
}
/** A line of TASKS.md that points to Tech Debt, and its item's number. */
function task() {
  const [line, number] = read('TASKS.md').match(TASK)!
  return { line, number }
}

describe('the check that TASKS.md follows the registers', () => {
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'stashly-tasks-'))
    mkdirSync(path.join(dir, 'docs'))
    for (const file of FILES) cpSync(file, path.join(dir, file))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('passes on the files as they are, and changes none of them', () => {
    const before = FILES.map(read)
    expect(check()).toMatchObject({ status: 0 })
    expect(FILES.map(read)).toEqual(before)
  })

  it('fails when an open item has no line', () => {
    const { line, number } = task()
    change('TASKS.md', line, '')
    expect(check()).toMatchObject({ status: 1, text: expect.stringContaining(`no line for open item ${number} of docs/tech-debt.md`) })
  })

  it('fails when an item has two lines', () => {
    const { line, number } = task()
    change('TASKS.md', line, line + line)
    expect(check()).toMatchObject({ status: 1, text: expect.stringContaining(`item ${number} of docs/tech-debt.md already has a line`) })
  })

  it('fails when the item was closed in its register only', () => {
    const { number } = task()
    const row = new RegExp(`^\\| ${number} \\| (?:\\*\\*new\\*\\* )?([^|]+) \\|`, 'm')
    for (let table = 0; table < 2; table++) {
      const text = read('docs/tech-debt.md')
      const [match, title] = text.match(row)!
      change('docs/tech-debt.md', match, `| ${number} | ~~${title}~~ |`)
    }
    expect(check()).toMatchObject({ status: 1, text: expect.stringContaining(`item ${number} is closed in docs/tech-debt.md`) })
  })

  it('fails when only one of the two Tech Debt tables was changed', () => {
    const { number } = task()
    const [match, title] = read('docs/tech-debt.md').match(new RegExp(`^\\| ${number} \\| ([^|]+) \\|`, 'm'))!
    change('docs/tech-debt.md', match, `| ${number} | ~~${title}~~ |`)
    expect(check()).toMatchObject({ status: 1, text: expect.stringContaining(`item ${number} is open in "Prioritized register" and not in "What's left"`) })
  })

  it('fails when a UI item was fixed and its line stayed', () => {
    const [, number] = read('TASKS.md').match(/\[UI Debt (\d+)\]/)!
    const [row] = read('docs/ui-debt.md').match(new RegExp(`^\\| ${number} \\|.*$`, 'm'))!
    change('docs/ui-debt.md', row, row.replace(/\| [^|]+ \|$/, '| Fixed (27 Dec) |'))
    expect(check()).toMatchObject({ status: 1, text: expect.stringContaining(`item ${number} is closed in docs/ui-debt.md`) })
  })

  it('fails when a feature leaves the roadmap and its line stays', () => {
    const [heading, number] = read('docs/roadmap.md').match(/^### (F\d+)\. .*$/m)!
    change('docs/roadmap.md', heading, '')
    expect(check()).toMatchObject({ status: 1, text: expect.stringContaining(`docs/roadmap.md has no item ${number}`) })
  })

  it('fails when a heading was reworded and the link leads nowhere', () => {
    const { number } = task()
    change('docs/tech-debt.md', new RegExp(`^### ${number}\\. .*$`, 'm'), `### ${number}. Another title`)
    expect(check()).toMatchObject({ status: 1, text: expect.stringContaining(`should be docs/tech-debt.md#${number}-another-title`) })
  })

  it('fails on a ticked line and on a line with no link', () => {
    change('TASKS.md', '- [ ] ', '- [x] ')
    change('TASKS.md', '## Someday\n', '## Someday\n\n- [ ] Something new\n')
    const { status, text } = check()
    expect(status).toBe(1)
    expect(text).toContain('a finished item is closed in its register')
    expect(text).toContain('the line must end with a link to its register')
  })

  it('makes the same anchors as GitHub', () => {
    const links = [...read('TASKS.md').matchAll(/\((docs\/[\w-]+\.md)#([^)]+)\)$/gm)]
    expect(links.length).toBeGreaterThan(0)
    for (const [, file, hash] of links) {
      const slugger = new GithubSlugger()
      const anchors = [...read(file).matchAll(/^#{1,6} (.+)$/gm)].map((m) => slugger.slug(m[1]))
      expect(anchors).toContain(hash)
    }
  })
})
