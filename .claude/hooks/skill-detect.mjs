// Reads a change and says which skills it needs, by the clues each SKILL.md names.
// Only the code decides, never the file's name or folder: files here sit in the
// wrong folder or under a misleading name (owner, 27 Dec 2026). Pure functions.

/** Code the guard reads. Prose, JSON and lockfiles have no skill of their own. */
export const CODE = /\.([cm]?[jt]sx?|css|prisma|sql)$/

/**
 * Blanks comments, keeping the line count. A comment can name a function without
 * the change touching it, and prose must not be a way to add or hide a clue.
 */
export function withoutComments(text, ext) {
  if (ext === 'sql') return text.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, blank)
  let out = ''
  let i = 0
  const n = text.length
  while (i < n) {
    const c = text[i]
    const two = c + (text[i + 1] ?? '')
    if (two === '/*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 ? n : end + 2
      out += blank(text.slice(i, stop))
      i = stop
    } else if (two === '//' && ext !== 'css' && !/[:\w]/.test(text[i - 1] ?? '')) {
      while (i < n && text[i] !== '\n') i++
    } else if (c === '"' || c === "'" || c === '`') {
      // A quote ends at its pair; ' and " also at the end of the line, so an
      // apostrophe in JSX text costs one line at most.
      let j = i + 1
      while (j < n && text[j] !== c && (c === '`' || text[j] !== '\n')) j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, Math.min(j + 1, n))
      i = j + 1
    } else {
      out += c
      i++
    }
  }
  return out
}
const blank = (s) => s.replace(/[^\n]/g, '')

const words = (line) => line.split(/[\s"'`{}();,]+/).filter(Boolean)

/** Each item of `a` that `b` doesn't also have, counting repeats. */
function extra(a, b) {
  const left = new Map()
  for (const x of b) left.set(x, (left.get(x) ?? 0) + 1)
  return a.filter((x) => {
    const k = left.get(x) ?? 0
    if (k) left.set(x, k - 1)
    return !k
  })
}

/**
 * The lines and words that differ. A line that only moved is not a change.
 * `at` is where each added line stands in the new text, 1-based.
 */
export function changed(before, after, ext) {
  const split = (t) => withoutComments(t.replace(/\r\n/g, '\n'), ext).split('\n').map((l) => l.trim())
  const a = split(before)
  const b = split(after)
  const real = (l) => l.length > 1
  const removed = extra(a.filter(real), b.filter(real))
  const left = new Map()
  for (const l of a) left.set(l, (left.get(l) ?? 0) + 1)
  const added = []
  const at = []
  b.forEach((l, i) => {
    const k = left.get(l) ?? 0
    if (k) left.set(l, k - 1)
    else if (real(l)) {
      added.push(l)
      at.push(i + 1)
    }
  })
  return { ...pair(added, removed), at }
}

function pair(added, removed) {
  const out = removed.flatMap(words)
  const into = added.flatMap(words)
  return { lines: [...added, ...removed], words: [...extra(into, out), ...extra(out, into)] }
}

/** The same, from one file's part of a `git diff -U0`. Sees only whole-line comments. */
export function changedInPatch(patch, ext) {
  const comment = ext === 'sql' ? /^--/ : /^(?:\/\/|\/?\*|\{\/\*)/
  const side = (sign) =>
    patch.split('\n').filter((l) => l[0] === sign && !/^(?:\+\+\+|---) /.test(l)).map((l) => l.slice(1).trim()).filter((l) => l.length > 1 && !comment.test(l))
  const [a, b] = [side('-'), side('+')]
  return pair(extra(b, a), extra(a, b))
}

/**
 * The clues of one skill, from `metadata` in its own SKILL.md, so a skill and what
 * calls for it stay in one file. `clues` are tried on the changed lines, `classes`
 * on the words that differ in a .tsx or .css file (so an edit next to a class doesn't
 * count as touching it).
 *
 *   *          any run of letters, digits and _ (in classes, - too)
 *   {a,b}      either one
 *   +          spaces, or none
 *   ' or "     any kind of quote
 *   .sql       the file is of this type
 *   jsx        an element, in a .tsx file
 *   hex        a colour such as #1a2b3c
 *
 * @example
 * readClues('---\nmetadata:\n  clues: >-\n    pinItem .sql\n---').clues // → ['pinItem', '.sql']
 */
export function readClues(markdown) {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)?.[1] ?? ''
  const list = (key) =>
    new RegExp(`^  ${key}:\\s*(?:>-?|\\|-?)?((?:.*)(?:\\r?\\n {4,}.*)*)`, 'm').exec(front)?.[1].split(/\s+/).filter(Boolean) ?? []
  const meta = /^metadata:/m.test(front)
  return { clues: meta ? list('clues') : [], classes: meta ? list('classes') : [] }
}

const JSX = /(?:^|[\s(>{?:&|,;])<(?:[A-Z]\w+(?:\.\w+)*|[a-z][a-z0-9]*)(?=[\s/>]|$)(?!\s*(?:extends|,))/
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

function toRegExp(clue, any) {
  const body = clue.replace(/[*+{},'"]|[^\w*+{},'"]/g, (c) =>
    ({ '*': any, '+': '\\s*', '{': '(?:', '}': ')', ',': '|', "'": '[\'"`]', '"': '[\'"`]' })[c] ?? `\\${c}`,
  )
  return `${/^[\w*{]/.test(clue) ? '(?<!\\w)' : ''}(?:${body})${/[\w*}]$/.test(clue) ? '(?!\\w)' : ''}`
}

/** Turns the clue lists of all skills into something fast to test. */
export function compile(skills) {
  return skills.flatMap(({ name, clues, classes }) => {
    if (!clues.length && !classes.length) return []
    const types = clues.filter((c) => /^\.\w+$/.test(c)).map((c) => c.slice(1))
    const lines = clues.filter((c) => c !== 'jsx' && !/^\.\w+$/.test(c)).map((c) => toRegExp(c, '\\w*'))
    const words = classes.filter((c) => c !== 'hex').map((c) => toRegExp(c, '[\\w-]*'))
    return [{
      name,
      types,
      jsx: clues.includes('jsx'),
      hex: classes.includes('hex'),
      line: lines.length ? new RegExp(lines.join('|')) : null,
      word: words.length ? new RegExp(`^(?:${words.join('|')})$`) : null,
    }]
  })
}

/** `md:hover:!bg-card/50` → `bg-card` */
const bare = (word) => word.replace(/^(?:[\w-]+(?:\[[^\]]*\]+)?(?:\/\w+)?:)+(?=.)/, '').replace(/^!|!$/g, '').replace(/\/[\w.[\]%]+$/, '')

/**
 * The skills a change needs, each with the piece of code that says so.
 *
 * @example
 * skillsFor(changed('', 'await pinItem(id)', 'ts'), 'ts', compiled)
 * // → [{ skill: 'stashly-activity-recording', clue: 'pinItem' }]
 */
export function skillsFor(change, ext, compiled) {
  if (!change.lines.length) return []
  const x = /x$/.test(ext)
  // Class names stand in elements and stylesheets; elsewhere `items-uploaded` is just a string.
  const diff = ext === 'css' ? change.words : x ? change.words.map(bare) : []
  const find = (re) => {
    for (const l of change.lines) {
      const hit = re.exec(l)
      if (hit) return hit[0].trim()
    }
  }
  return compiled.flatMap((s) => {
    const clue =
      (s.types.includes(ext) && `.${ext}`) ||
      (s.word && diff.find((w) => s.word.test(w))) ||
      (s.hex && diff.find((w) => HEX.test(w))) ||
      (s.line && find(s.line)) ||
      (s.jsx && x && find(JSX))
    return clue ? [{ skill: s.name, clue: clue.slice(0, 60) }] : []
  })
}
