// PreToolUse (shells, edits, connected tools): nothing resets, migrates or empties
// a database until the owner allows it in the session. A plain script, no model.
// A database made to be thrown away (on localhost, name ending in _ci or
// _throwaway) stays free, and so does reading. When it can't tell, it asks.
//
// It reads the command, not the intent, so a command built to hide itself can get
// past it. `prisma/db-guard.mjs` is the second lock, inside Prisma itself.
// What both cover and what neither does: docs/database-safety.md.
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import {
  APPROVAL_VARIABLE,
  PRISMA_WRITES,
  createApproval,
  describeTarget,
  isThrowawayName,
  prismaWrite,
} from '../../prisma/db-guard.mjs'

// No catch: a hook that fails refuses the call (`onFailure` in settings.json).
const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
const root =
  process.env.CLAUDE_PROJECT_DIR || path.resolve(import.meta.dirname, '../..')

function answer(permissionDecision, permissionDecisionReason, updatedInput) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision,
        permissionDecisionReason,
        ...(updatedInput && { updatedInput }),
      },
    })
  )
  process.exit(0)
}

// ---------------------------------------------------------------- SQL

/** SQL without its comments, so a comment can neither hide a word nor trip one. */
const bare = (sql) =>
  sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ')
const DESTRUCTIVE_SQL =
  /\b(?:DROP\s+(?:TABLE|SCHEMA|DATABASE|COLUMN|TYPE|OWNED|EXTENSION|VIEW|MATERIALIZED|SEQUENCE|FUNCTION|TRIGGER|ROLE|USER)|TRUNCATE|DELETE\s+FROM|ALTER\s+(?:TABLE|DATABASE|SCHEMA|ROLE|SYSTEM|TYPE))\b/i
const WRITING_SQL =
  /\b(?:INSERT|UPDATE|DELETE|MERGE|TRUNCATE|DROP|CREATE|ALTER|GRANT|REVOKE|COPY|DO|CALL|EXECUTE|PREPARE|REINDEX|REFRESH|CLUSTER|VACUUM|LOCK|IMPORT|SECURITY|REASSIGN|INTO)\b|\b(?:set_config|setval|nextval|dblink\w*|lo_\w+|pg_(?:terminate|cancel|reload|write|switch|promote|restore)\w*|query_to_xml\w*|recount_\w+|apply_\w+|stashly_\w+)\s*\(|\\(?:i|ir|include|include_relative|copy|gexec|!|o|w|g)\b/i
const HARMLESS_STATEMENT =
  /^(?:SELECT|EXPLAIN|SHOW|TABLE|VALUES|WITH|SET|BEGIN|ROLLBACK|START|\\[a-z?]+)\b/i

/** Reads only, or only makes and drops throwaway databases. */
function isHarmlessSql(sql) {
  return bare(sql)
    .split(/;|\n(?=\s*\\)/)
    .map((s) => s.trim())
    .filter(Boolean)
    .every((s) => {
      const database = s.match(
        /^(?:CREATE|DROP)\s+DATABASE\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?"?(\w+)"?(?:\s+(?:WITH\s*\(\s*FORCE\s*\)|TEMPLATE\s+"?\w+"?))?$/i
      )
      if (database) return isThrowawayName(database[1])
      // Words in quotes are values or names, not commands.
      return (
        HARMLESS_STATEMENT.test(s) &&
        !WRITING_SQL.test(s.replace(/'(?:[^']|'')*'|"[^"]*"/g, "''"))
      )
    })
}

// ---------------------------------------------------------------- the shell

/**
 * Splits a command line into its simple commands. Each has its words with the
 * quotes taken off, the files it writes to, what it reads, and the command that
 * is piped into it. Text inside `$(…)` and backticks is returned as well.
 */
function parse(command) {
  const nested = []
  const heredocs = []
  const text = command
    .replace(/\\\r?\n|`\r?\n/g, ' ')
    .replace(
      /<<-?\s*(["']?)(\w+)\1([^\n]*)\n([\s\S]*?)\n\s*\2(?=\s|$)/g,
      (_all, _quote, _tag, rest, body) =>
        ` <<${heredocs.push(body) - 1}HEREDOC ${rest}\n`
    )
  const commands = []
  let current = { words: [], writes: [], stdin: null, pipedFrom: null }
  let word = null
  let redirect = null
  const endWord = () => {
    if (word === null) return
    const body = word.match(/^<<(\d+)HEREDOC$/)
    if (body) current.stdin = heredocs[Number(body[1])]
    else if (redirect === '>') current.writes.push(word)
    else if (redirect === '<') current.stdinFile = word
    else if (redirect === '<<<') current.stdin = word
    else current.words.push(word)
    if (!body) redirect = null
    word = null
  }
  const endCommand = (piped) => {
    endWord()
    const done = current
    if (done.words.length || done.writes.length || done.stdin !== null)
      commands.push(done)
    current = {
      words: [],
      writes: [],
      stdin: null,
      pipedFrom: piped ? done : null,
    }
  }
  const substitution = (from) => {
    // `$(`: up to its closing bracket.
    let depth = 1
    let i = from
    for (; i < text.length && depth; i++)
      depth += text[i] === '(' ? 1 : text[i] === ')' ? -1 : 0
    nested.push(text.slice(from, i - 1))
    return i
  }
  for (let i = 0; i < text.length;) {
    const c = text[i]
    if (c === "'") {
      const end = text.indexOf("'", i + 1)
      word = (word ?? '') + text.slice(i + 1, end < 0 ? undefined : end)
      i = end < 0 ? text.length : end + 1
    } else if (c === '"') {
      word ??= ''
      for (i++; i < text.length && text[i] !== '"';) {
        if (text[i] === '\\' && /["\\$`]/.test(text[i + 1] ?? ''))
          ((word += text[i + 1]), (i += 2))
        else if (text.startsWith('$(', i))
          ((i = substitution(i + 2)), (word += '$()'))
        else if (text[i] === '`') {
          const end = text.indexOf('`', i + 1)
          nested.push(text.slice(i + 1, end < 0 ? undefined : end))
          i = end < 0 ? text.length : end + 1
        } else word += text[i++]
      }
      i++
    } else if (text.startsWith('$(', i) || text.startsWith('<(', i)) {
      i = substitution(i + 2)
      word = (word ?? '') + '$()'
    } else if (c === '$' && /['"]/.test(text[i + 1] ?? '')) {
      i++ // `$'…'` and `$"…"` are quotes too.
    } else if (c === '`') {
      const end = text.indexOf('`', i + 1)
      nested.push(text.slice(i + 1, end < 0 ? undefined : end))
      word = (word ?? '') + '$()'
      i = end < 0 ? text.length : end + 1
    } else if (c === '\\' && i + 1 < text.length) {
      // Windows paths keep their backslashes; an escaped character loses it.
      word =
        (word ?? '') +
        (/[\w.@-]/.test(text[i + 1]) &&
        /[\w:.]$/.test(word ?? '') &&
        /[A-Za-z]:|\.$|\\/.test(word ?? '')
          ? '\\'
          : '') +
        text[i + 1]
      i += 2
    } else if (c === '#' && word === null) {
      while (i < text.length && text[i] !== '\n') i++
    } else if (text.startsWith('<<<', i)) {
      endWord()
      redirect = '<<<'
      i += 3
    } else if (/^<<\d+HEREDOC/.test(text.slice(i, i + 24))) {
      endWord()
      word = text.slice(i).match(/^<<\d+HEREDOC/)[0]
      i += word.length
      endWord()
    } else if (c === '>' || c === '<') {
      if (word !== null && /^\d$/.test(word)) word = null
      endWord()
      redirect = c
      i++
      while (text[i] === '>' || text[i] === '|' || text[i] === '&') i++
    } else if (c === '&' && text[i + 1] === '>') {
      endWord()
      redirect = '>'
      i += 2
    } else if (
      c === '\n' ||
      c === ';' ||
      c === '|' ||
      c === '&' ||
      c === '(' ||
      c === ')'
    ) {
      const piped = c === '|' && text[i + 1] !== '|'
      endCommand(piped)
      i++
      while (/[|&;]/.test(text[i] ?? '')) i++
    } else if (/\s/.test(c)) {
      endWord()
      i++
    } else {
      word = (word ?? '') + c
      i++
    }
  }
  endCommand(false)
  return { commands, nested }
}

const basename = (word) =>
  word
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    .replace(/\.(?:cmd|exe|ps1|bat)$/i, '')
    .toLowerCase()
/** They print, search or save text; a command's name in it runs nothing. */
const TEXT_PROGRAMS = new Set(
  'echo printf cat bat less more head tail grep egrep fgrep rg ag find fd ls tree wc sort uniq diff cmp jq yq awk git gh test [ true false export set unset cd pwd mkdir touch chmod stat file which type man read write-output write-host get-content select-string get-childitem code nano vim open sleep'.split(
    ' '
  )
)
const FILE_CHANGERS = new Set(
  'tee cp mv rm ln install rsync dd truncate patch perl sed set-content add-content clear-content out-file remove-item move-item copy-item rename-item new-item'.split(
    ' '
  )
)
const INTERPRETERS = new Set(
  'node tsx ts-node bun deno vite-node python python3 py ruby php'.split(' ')
)
const SHELLS = new Set(
  'bash sh zsh dash pwsh powershell cmd source . eval'.split(' ')
)
const PACKAGE_MANAGERS = new Set('pnpm npm yarn bun'.split(' '))
const WRAPPERS = new Set(
  'env sudo doas command builtin exec time timeout nohup nice stdbuf xargs cross-env dotenvx dotenv npx pnpx bunx corepack winpty run dlx x -- if then else elif do while until ! {'.split(
    ' '
  )
)

/** A migration, or a part of this lock. */
const PROTECTED =
  /(?:^|\/)(?:prisma\/migrations(?:\/|$)|prisma\.config\.ts$|prisma\/db-guard\.mjs$|\.claude\/hooks\/db-guard\.mjs$|\.claude\/settings(?:\.local)?\.json$)/
const forward = (file) => file.replace(/\\/g, '/')

/** The findings: what the owner is asked about. */
const asks = []
const prismaActions = new Set()
const ask = (what) => asks.includes(what) || asks.push(what)

const seen = new Set()
/** Files the same command writes before it runs them. */
const written = new Map()
/** A file the command runs, read once. */
function open(file, cwd) {
  const full = path.resolve(cwd, file)
  if (written.has(full)) {
    const text = written.get(full)
    written.delete(full)
    return { full, text }
  }
  try {
    if (
      seen.has(full) ||
      !statSync(full).isFile() ||
      statSync(full).size > 1_000_000
    )
      return null
  } catch {
    return null
  }
  seen.add(full)
  return { full, text: readFileSync(full, 'utf8') }
}

const ADDRESSES = ['DIRECT_DATABASE_URL', 'DATABASE_URL']

/** An env file, for the two addresses only. */
function envFile(file) {
  const found = {}
  try {
    for (const [, name, value] of readFileSync(file, 'utf8').matchAll(
      /^\s*(?:export\s+)?((?:DIRECT_)?DATABASE_URL)\s*=\s*["']?([^"'\r\n#]*)/gm
    ))
      found[name] ??= value.trim()
  } catch {
    // No such file: the variables decide.
  }
  return found
}

/** What the words set: `NAME=value`, or PowerShell's `$env:NAME = 'value'`. */
function assigned(words) {
  const set = {}
  words.forEach((w, i) => {
    const m = w.match(/^(?:\$env:)?((?:DIRECT_)?DATABASE_URL)(?:=(.*))?$/s)
    if (m && m[2] !== undefined) set[m[1]] = m[2]
    else if (m && words[i + 1]?.startsWith('='))
      set[m[1]] = words[i + 1].slice(1) || words[i + 2] || ''
  })
  return set
}

/**
 * The database a command could reach. Every address that is set for it has to be
 * a throwaway one: Prisma takes the direct address first and a script the other,
 * so one real address among them is enough to ask.
 */
function targetOf(env, words, cwd) {
  const files = [
    path.join(cwd, '.env'),
    path.join(root, '.env'),
    ...words
      .map((w) => w.replace(/^--?[\w-]+=/, ''))
      .filter((w) => /(?:^|[\\/])\.env[\w.]*$/.test(w))
      .map((w) => path.resolve(cwd, w)),
  ]
  const found = files.map(envFile)
  const urls = ADDRESSES.flatMap((name) =>
    env[name] !== undefined
      ? [env[name]]
      : process.env[name]
        ? [process.env[name]]
        : found.map((f) => f[name])
  ).filter((url) => url !== undefined)
  const targets = urls.map(describeTarget)
  return (
    targets.find((t) => !t.throwaway) ?? targets[0] ?? describeTarget(undefined)
  )
}

/** A script that opens the database and deletes, empties or drops. */
function inspectScript(text, file, context, depth) {
  const code = text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|\s)\/\/[^\n]*/g, '$1')
  const opens =
    /prisma|@\/services\/|\.server\/|['"]pg['"]|postgres|psycopg|asyncpg|sqlalchemy|DATABASE_URL/i.test(
      code
    )
  const raw = [
    ...code.matchAll(
      /\$(?:execute|query)Raw(?:Unsafe)?\b(?:<[^>]*>)?\s*\(?\s*(?:Prisma\.sql\s*)?(["'`]?)([^"'`]{0,40})/g
    ),
  ]
  const deletes =
    /\.(?:deleteMany|updateMany(?:AndReturn)?)\s*\(|\.\w+\.delete\s*\(\s*\{/.test(
      code
    ) ||
    raw.some(
      ([all, quote, sql]) =>
        /execute/i.test(all) &&
        !(quote && /^\s*(?:SET|SELECT|EXPLAIN|ANALYZE)\b/i.test(sql))
    ) ||
    DESTRUCTIVE_SQL.test(code)
  if (opens && deletes && !context.target.throwaway) {
    ask(
      `It runs ${file}, a script that can delete or change many rows at once, on ${context.target.label}.`
    )
  }
  // A script that starts Prisma, or another program that reaches the database.
  const words = code.split(/[^\w.@/:-]+/)
  if (
    /\b(?:exec|spawn|execSync|spawnSync|execFile|execFileSync|execa|subprocess|system)\b|\$`/.test(
      code
    )
  ) {
    const write =
      words.some((w) => basename(w).startsWith('prisma')) && prismaWrite(words)
    if (write) foundPrisma(write, context)
    if (
      words.some((w) => /^(?:dropdb|pg_restore)$/.test(w)) &&
      !context.target.throwaway
    )
      ask(
        `It runs ${file}, a script that starts a database tool, on ${context.target.label}.`
      )
  }
  if (depth > 3) return
  // The app's own code is left out: it is full of ordinary deletes.
  for (const [, from] of code.matchAll(
    /(?:from|import|require)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g
  )) {
    const base = path.resolve(
      path.dirname(path.resolve(context.cwd, file)),
      from
    )
    if (forward(path.relative(root, base)).startsWith('app/')) continue
    const hit = [
      base,
      ...['.ts', '.mts', '.js', '.mjs'].map((ext) => base + ext),
      base.replace(/\.js$/, '.ts'),
    ].find((f) => existsSync(f) && statSync(f).isFile())
    const imported = hit && open(hit, context.cwd)
    if (imported)
      inspectScript(
        imported.text,
        forward(path.relative(root, hit)),
        context,
        depth + 1
      )
  }
}

function foundPrisma(write, context) {
  if (context.target.throwaway) return
  prismaActions.add(write)
  ask(
    `\`prisma ${write}\` on ${context.target.label}. It ${PRISMA_WRITES[write]}.`
  )
}

function inspectPsql(name, words, command, context) {
  if (name === 'dropdb' || name === 'dropuser') {
    if (!words.some((w) => !w.startsWith('-') && isThrowawayName(w)))
      ask(`\`${name}\`, which deletes a whole database or login.`)
    return
  }
  const url = words.find((w) => /^postgres(?:ql)?:\/\//.test(w))
  const value = (short, long) => {
    const i = words.findIndex((w) => w === short || w === long)
    return i >= 0
      ? words[i + 1]
      : words.find((w) => w.startsWith(`${long}=`))?.slice(long.length + 1)
  }
  const host = value('-h', '--host')
  const database =
    value('-d', '--dbname') ??
    words.find(
      (w, i) =>
        !w.startsWith('-') &&
        isThrowawayName(w) &&
        !/^-(?:U|h|p|v|f|c)$/.test(words[i - 1] ?? '')
    )
  const target = url
    ? describeTarget(url)
    : database && !/[$:]/.test(database)
      ? {
          throwaway:
            isThrowawayName(database) &&
            (!host || /^(?:localhost|127\.0\.0\.1|::1)$/.test(host)),
          label: `"${database}"${host ? ` on ${host}` : ''}`,
        }
      : context.target
  if (target.throwaway) return
  if (words.some((w) => /^(?:-l|--list|--version|-V|--help|-\?)$/.test(w)))
    return
  const sql = words.flatMap((w, i) =>
    w === '-c' || w === '--command'
      ? [words[i + 1] ?? '']
      : w.startsWith('--command=')
        ? [w.slice(10)]
        : /^-[A-Za-z]*c$/.test(w)
          ? [words[i + 1] ?? '']
          : []
  )
  if (command.stdin !== null) sql.push(command.stdin)
  const piped = command.pipedFrom && !(sql.length && command.stdin === null)
  const file =
    words.some((w) => /^(?:-[A-Za-z]*f|--file(?:=.*)?)$/.test(w)) ||
    command.stdinFile
  if (
    name === 'psql' &&
    sql.length &&
    !file &&
    !piped &&
    sql.every(isHarmlessSql)
  )
    return
  ask(
    name === 'psql'
      ? `SQL straight on ${target.label}, and it isn't only reading.`
      : `\`${name}\` on ${target.label}, which can overwrite or delete what is there.`
  )
}

/** Fly: the live server. Listing and logs stay free. */
function inspectFly(words) {
  const args = words.filter((w) => !w.startsWith('-'))
  const [group, verb, third] = args
  const free =
    /^(?:version|status|logs?|auth|apps|app|image|images|config|secrets|checks?|releases?|regions|orgs?|doctor|dashboard|docs|scale|ips|certs|tokens?|platform|help)$/
  const reading = /^(?:list|ls|show|status|get|view|help)$/
  if (
    !group ||
    (free.test(group) && !/^(?:destroy|delete|rm|restart)$/.test(verb ?? ''))
  )
    return
  if (
    /^(?:volumes?|vol|postgres|pg|mpg|machines?|m)$/.test(group) &&
    (!verb ||
      reading.test(verb) ||
      (verb === 'snapshots' && /^(?:list|ls|create)$/.test(third ?? '')))
  )
    return
  ask(
    group === 'deploy'
      ? "`fly deploy`. It runs the waiting migrations on the live app's database."
      : `\`fly ${[group, verb].filter(Boolean).join(' ')}\`, which can reach or change the live server and its database.`
  )
}

function inspectDocker(words) {
  const line = words.filter(
    (w) => !/^--?(?:f|force|file|p|project-name)$/.test(w)
  )
  const has = (...all) => all.every((w) => line.includes(w))
  if (has('volume') && (has('rm') || has('prune') || has('remove')))
    ask('It deletes Docker volumes, where a database in Docker keeps its data.')
  else if (
    (has('down') || has('rm')) &&
    words.some((w) => /^(?:-v|--volumes|-[a-z]*v[a-z]*)$/.test(w))
  )
    ask(
      'It deletes containers together with their volumes, where a database keeps its data.'
    )
  else if (has('system', 'prune') && has('--volumes'))
    ask(
      'It deletes every unused Docker volume, where a database keeps its data.'
    )
}

function inspectCommand(command, cwd, depth = 0, outerEnv = {}) {
  // What this command exports holds for the ones after it.
  let env = outerEnv
  if (depth > 6) return ask('A command wrapped too many times to read.')
  if (
    new RegExp(
      `${APPROVAL_VARIABLE}\\s*=|\\benv:${APPROVAL_VARIABLE}|db-approvals`,
      'i'
    ).test(command)
  ) {
    answer(
      'deny',
      "The approval for a database command comes only from the owner's own answer. Don't write it, read it or look for its file."
    )
  }
  const { commands, nested } = parse(command)
  for (const inner of nested) inspectCommand(inner, cwd, depth + 1, env)
  for (const one of commands) {
    const { words } = one
    if (words[0] === 'export' || /^\$env:/.test(words[0] ?? ''))
      env = { ...env, ...assigned(words) }
    // `cd` moves the commands after it.
    if (
      words[0] === 'cd' &&
      words[1] &&
      existsSync(path.resolve(cwd, words[1]))
    )
      cwd = path.resolve(cwd, words[1])

    let start = 0
    while (
      start < words.length &&
      (/^\$?(?:env:)?\w+=/.test(words[start]) ||
        words[start].startsWith('-') ||
        /^\d+[smh]?$/.test(words[start]) ||
        WRAPPERS.has(basename(words[start])))
    )
      start++
    const program = basename(words[start] ?? '')
    const mine = {
      ...env,
      ...assigned(start < words.length ? words.slice(0, start) : []),
    }
    const context = { cwd, target: targetOf(mine, words, cwd) }

    // Writing to a migration or to the lock itself.
    const changes =
      FILE_CHANGERS.has(program) &&
      (program !== 'sed' || words.some((w) => /^-\w*i|^--in-place/.test(w)))
        ? words.slice(start + 1)
        : []
    const touched = [...one.writes, ...changes]
      .map(forward)
      .find((w) => PROTECTED.test(w))
    if (touched) ask(protectedReason(touched))

    const text =
      one.stdin ??
      (/^(?:echo|printf)$/.test(program)
        ? words.slice(start + 1).join(' ')
        : (one.pipedFrom?.stdin ?? one.pipedFrom?.words.slice(1).join(' ')))
    if (text)
      for (const target of program === 'tee'
        ? words.slice(start + 1)
        : one.writes)
        written.set(path.resolve(cwd, target), text)

    if (
      TEXT_PROGRAMS.has(program) &&
      !(program === 'find' && words.some((w) => w.startsWith('-exec')))
    )
      continue

    // A shell that is fed its commands.
    if (SHELLS.has(program)) {
      if (one.stdin !== null) inspectCommand(one.stdin, cwd, depth + 1, mine)
      const from = one.pipedFrom
      if (
        from &&
        /^(?:echo|printf|write-output)$/.test(basename(from.words[0] ?? ''))
      )
        inspectCommand(from.words.slice(1).join(' '), cwd, depth + 1, mine)
      else if (from && basename(from.words[0] ?? '') === 'cat')
        from.words
          .slice(1)
          .forEach((f) => inspectShellFile(f, cwd, depth, mine))
      else if (
        from &&
        from.words.some((w) =>
          /^(?:base64|openssl|xxd|gunzip|zcat)$/.test(basename(w))
        )
      )
        ask(
          'A command that is hidden: it is decoded and run without being shown.'
        )
      if (one.stdinFile) inspectShellFile(one.stdinFile, cwd, depth, mine)
      if (
        words.some((w) => /^-e(?:nc|ncodedcommand)?$/i.test(w)) &&
        /^(?:pwsh|powershell)$/.test(program)
      )
        ask(
          'A command that is hidden: it is decoded and run without being shown.'
        )
      if (program === 'eval')
        inspectCommand(words.slice(start + 1).join(' '), cwd, depth + 1, mine)
    }

    // A word with spaces is a command for something else to run (`bash -c "…"`,
    // `docker exec x sh -c "…"`), unless it is code or SQL, read below.
    const code = new Set()
    words.forEach((w, i) => {
      if (
        /^(?:-e|-p|-pe|--eval|--print|-c|--command)$/.test(
          words[i - 1] ?? ''
        ) &&
        (INTERPRETERS.has(program) ||
          words.some((x) => /^psql$/.test(basename(x))) ||
          words.some((x) => INTERPRETERS.has(basename(x))))
      )
        code.add(w)
    })
    for (const w of words.slice(start))
      if (/\s/.test(w) && !code.has(w)) inspectCommand(w, cwd, depth + 1, mine)

    words.forEach((w, i) => {
      if (i < start || code.has(w)) return
      const name = basename(w)
      const after = words.slice(i + 1)
      if (
        /^prisma(?:@.+)?$/.test(name) ||
        /prisma\/build\/index\.js$/.test(forward(w)) ||
        (i === start && /[$]/.test(w))
      ) {
        const write = prismaWrite(after)
        const at = after.findIndex(
          (a) => /^(?:migrate|db)$/.test(a) || /[${]/.test(a)
        )
        if (write) foundPrisma(write, context)
        else if (
          /^prisma/.test(name) &&
          at >= 0 &&
          after.slice(at).some((a) => /[$`{]/.test(a)) &&
          !context.target.throwaway
        )
          ask(
            `\`prisma\` with a part that can't be read, on ${context.target.label}.`
          )
      } else if (/^schema-engine/.test(name))
        ask(
          `Prisma's own engine, started directly, on ${context.target.label}.`
        )
      else if (
        /^(?:psql|dropdb|dropuser|pg_restore|pgcli|pg_resetwal|initdb)$/.test(
          name
        )
      )
        inspectPsql(name, after, one, context)
      else if (/^(?:fly|flyctl)$/.test(name)) inspectFly(after)
      else if (/^(?:docker|podman|docker-compose)$/.test(name))
        inspectDocker(after)
      else if (INTERPRETERS.has(name)) {
        for (const text of code)
          inspectScript(text, 'code typed into the command', context, 9)
        if (one.stdin !== null)
          inspectScript(one.stdin, 'code typed into the command', context, 9)
        for (const file of [...after, one.stdinFile].filter(
          (a) => a && !a.startsWith('-') && !/\s/.test(a)
        )) {
          const script = !/node_modules/.test(file) && open(file, cwd)
          if (script) inspectScript(script.text, forward(file), context, 0)
        }
      } else if (
        SHELLS.has(name) ||
        (i === start && /\.(?:sh|bash|ps1)$|^\.{1,2}\//.test(forward(w)))
      ) {
        for (const file of SHELLS.has(name)
          ? after.filter((a) => !a.startsWith('-') && !/\s/.test(a)).slice(0, 1)
          : [w])
          inspectShellFile(file, cwd, depth, mine)
      } else if (PACKAGE_MANAGERS.has(name)) {
        const at = after.findIndex(
          (a) => !a.startsWith('-') && a !== 'run' && a !== 'run-script'
        )
        const script = at >= 0 && packageScript(after[at], cwd)
        if (script)
          inspectCommand(
            `${script} ${after
              .slice(at + 1)
              .map((a) => (/\s/.test(a) ? '' : a))
              .join(' ')}`,
            cwd,
            depth + 1,
            mine
          )
      }
    })
    // `$TOOL migrate reset`, or an alias: the program is hidden, its words aren't.
    const write = prismaWrite(words.slice(start).filter((w) => !code.has(w)))
    if (write) foundPrisma(write, context)
  }
}

function inspectShellFile(file, cwd, depth, env) {
  const script = open(file, cwd)
  if (script)
    inspectCommand(script.text.replace(/^#!.*/, ''), cwd, depth + 1, env)
}

function packageScript(name, cwd) {
  for (const dir of [cwd, root]) {
    try {
      const script = JSON.parse(
        readFileSync(path.join(dir, 'package.json'), 'utf8')
      ).scripts?.[name]
      if (script) return script
    } catch {
      // Not a package folder.
    }
  }
  return null
}

const protectedReason = (file) =>
  /prisma\/migrations/.test(file)
    ? 'It writes or removes a migration. A migration that reaches GitHub runs on the preview database by itself, and on the live one with the next deploy.'
    : `It changes ${file}, a part of the lock that protects the database.`

// ---------------------------------------------------------------- the tools

const tool = String(input.tool_name ?? '')
const given = input.tool_input ?? {}
const cwd = input.cwd || process.cwd()

if (tool.startsWith('mcp__')) {
  const name = tool.split('__').pop().toLowerCase().replace(/-/g, '_')
  const sql = [given.sql, given.query, given.statement].find(
    (v) => typeof v === 'string'
  )
  if (/(?:sql_query|query_\w*database|run_query|execute_sql)$/.test(name)) {
    if (!isHarmlessSql(sql ?? ''))
      ask(
        "SQL on a database online, through a connected tool, and it isn't only reading."
      )
  } else if (
    /(?:schema_update|migrate_(?:dev|reset|deploy)|(?:delete|destroy|drop|rollback|promote|restore|fork|recovery)\w*)/.test(
      name
    ) &&
    /(?:prisma|postgres|database|sprite|checkpoint|fly)/i.test(tool)
  ) {
    ask(
      `\`${name}\`, a connected tool that can change or delete a database or the server it is on.`
    )
  }
  for (const key of ['command', 'cmd', 'input', 'script']) {
    const value = Array.isArray(given[key]) ? given[key].join(' ') : given[key]
    if (typeof value === 'string') inspectCommand(value, cwd)
  }
} else if (typeof given.command === 'string') {
  inspectCommand(given.command, cwd)
} else if (typeof given.file_path === 'string') {
  const file = forward(given.file_path)
  const text = [
    given.content,
    given.new_string,
    ...(given.edits ?? []).map((e) => e.new_string),
  ]
    .filter((t) => typeof t === 'string')
    .join('\n')
  if (/\.claude\/settings(?:\.local)?\.json$/.test(file)) {
    const old = [
      given.old_string,
      ...(given.edits ?? []).map((e) => e.old_string),
    ].join('\n')
    if (
      /db-guard/.test(old + text) ||
      (given.content !== undefined && !/db-guard/.test(given.content)) ||
      /disableAllHooks/.test(text)
    )
      ask(protectedReason('.claude/settings.json'))
  } else if (PROTECTED.test(file))
    ask(protectedReason(file.replace(/^.*?(?=prisma[./]|\.claude\/)/, '')))
  else if (
    /(?:^|\/)(?:\.github\/workflows\/[^/]+\.ya?ml|fly[\w.]*\.toml)$/.test(
      file
    ) &&
    /FLY_API_TOKEN|\bfly(?:ctl)?\s+(?:ssh|deploy|postgres|pg|mpg|proxy|machine|volumes?)|\bpsql\b|release_command|prisma\s+(?:migrate|db)\b/.test(
      text
    )
  ) {
    ask(
      'It changes what GitHub or Fly runs by itself, in a step that reaches a database or the live server.'
    )
  }
}

if (asks.length === 0) process.exit(0)

const reason = `${asks.length === 1 ? 'This needs your approval' : `${asks.length} things here need your approval`}: ${asks.join(' ')} Allow it only if you asked for it.`
if (
  typeof given.command === 'string' &&
  prismaActions.size &&
  !tool.startsWith('mcp__')
) {
  // The second lock lets through only a command that carries this, and the
  // command carries it only once the owner has allowed it.
  const nonce = createApproval([...prismaActions])
  const prefix =
    tool === 'PowerShell'
      ? `$env:${APPROVAL_VARIABLE}='${nonce}'; `
      : `export ${APPROVAL_VARIABLE}=${nonce}; `
  answer('ask', `${reason} A copy of the database is saved first.`, {
    ...given,
    command: prefix + given.command,
  })
}
answer('ask', reason)
