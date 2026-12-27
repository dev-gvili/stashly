// Fails when TASKS.md and the debt registers don't list the same open items, or
// when a line's link leads nowhere. It reads and never writes: the
// `task-management` skill says how to fix what it reports. CI runs it.
//   node .claude/scripts/check-tasks.mjs      (from the repo root)
import { readFileSync } from 'node:fs'

const problems = []

/** The rows of the table under `header`, as arrays of cells. */
function table(file, text, header) {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((line) => line.startsWith(header))
  const rows = []
  for (let i = start + 2; start >= 0 && lines[i]?.startsWith('|'); i++) {
    rows.push(lines[i].split('|').slice(1, -1).map((cell) => cell.trim()))
  }
  if (rows.length === 0) problems.push(`${file}: no table that starts "${header}"`)
  return rows
}
/** The anchor GitHub gives a heading. */
const anchor = (heading) => heading.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\s-]/gu, '').replace(/\s/g, '-')

/** Each register: its text, and the numbers of the items still open in it. */
const registers = {
  'docs/tech-debt.md': (file, text) => {
    const open = (header) => table(file, text, header).filter(([, title]) => !title.includes('~~')).map(([n]) => n)
    const [left, scored] = [open('| # | Item | Score |'), open('| # | Item | Type |')]
    for (const n of left) if (!scored.includes(n)) problems.push(`${file}: item ${n} is open in "What's left" and not in "Prioritized register"`)
    for (const n of scored) if (!left.includes(n)) problems.push(`${file}: item ${n} is open in "Prioritized register" and not in "What's left"`)
    return left
  },
  'docs/ui-debt.md': (file, text) =>
    table(file, text, '| # | Item | Type |').filter((row) => !/^(?:Fixed|Closed|Declined)\b/.test(row.at(-1))).map(([n]) => n),
  'docs/roadmap.md': (_file, text) => [...text.matchAll(/^### (F\d+)\. /gm)].map((m) => m[1]),
}

const tasks = readFileSync('TASKS.md', 'utf8').split(/\r?\n/).map((text, i) => ({ text, at: `TASKS.md:${i + 1}` })).filter(({ text }) => /^\s*- \[/.test(text))
const linked = new Map(Object.keys(registers).map((file) => [file, []]))
for (const { text, at } of tasks) {
  if (!text.startsWith('- [ ] ')) {
    problems.push(`${at}: a finished item is closed in its register and its line deleted here`)
    continue
  }
  const [, number, file, hash] = text.match(/\[[\w ]*?(F?\d+)\]\((docs\/[\w-]+\.md)#([^)]+)\)\s*$/) ?? []
  if (!linked.has(file)) problems.push(`${at}: the line must end with a link to its register, like [Tech Debt 19](docs/tech-debt.md#19-…)`)
  else linked.get(file).push({ number, hash, at })
}

let count = 0
for (const [file, readOpen] of Object.entries(registers)) {
  const text = readFileSync(file, 'utf8')
  const open = readOpen(file, text)
  const headings = new Map([...text.matchAll(/^### (F?\d+)\. .+$/gm)].map((m) => [m[1], anchor(m[0].slice(4))]))
  count += open.length
  for (const n of open) {
    const lines = linked.get(file).filter(({ number }) => number === n)
    if (!headings.has(n)) problems.push(`${file}: item ${n} has no "### ${n}. …" entry`)
    if (lines.length === 0) problems.push(`TASKS.md: no line for open item ${n} of ${file}`)
    if (lines.length > 1) problems.push(`${lines[1].at}: item ${n} of ${file} already has a line`)
  }
  for (const { number, hash, at } of linked.get(file)) {
    if (!headings.has(number)) problems.push(`${at}: ${file} has no item ${number}`)
    else if (!open.includes(number)) problems.push(`${at}: item ${number} is closed in ${file}`)
    else if (hash !== headings.get(number)) problems.push(`${at}: the link to item ${number} should be ${file}#${headings.get(number)}`)
  }
}

if (problems.length > 0) {
  console.error(`TASKS.md and the registers don't match (${problems.length}):\n${problems.map((p) => `- ${p}`).join('\n')}`)
  console.error('The register decides. See .claude/skills/task-management/SKILL.md.')
  process.exit(1)
}
console.log(`TASKS.md matches the registers: ${count} open items.`)
