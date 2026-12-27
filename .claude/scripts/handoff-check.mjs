/**
 * What may never reach the public `handoff` branch. `handoff.mjs` runs this on
 * every note and every backed-up file **before** it pushes; there is no flag to
 * skip it, because a pushed secret or personal detail can't be called back.
 *
 * This file is public too: add patterns here, never a real name or value. Words
 * only the owner knows go in the HANDOFF_PRIVATE_WORDS environment variable
 * (comma-separated), which is read here and never printed.
 *
 * It can't recognise a name, a place or a story written in ordinary words.
 * Leaving those out is still up to whoever writes the note.
 */
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const SECRETS = [
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY/],
  ['an access key or token', /\b(?:AKIA|ASIA|tid_|tsec_|gh[pousr]_|github_pat_|sk_live_|sk_test_|rk_live_|whsec_|sk-ant-|sk-proj-|hf_|xox[abpr]-|glpat-|npm_|AIza)[A-Za-z0-9_-]{8,}/],
  ['a signed token', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['a login inside a web address', /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i, /:\/\/(?:stashly:stashly|user:pass(?:word)?|postgres:postgres)@/i],
  ['a secret being set', /\b[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|ACCESS_KEY|PRIVATE_KEY)[A-Z0-9_]*\s*[=:]\s*['"]?(?!process\.|import\.|env\.|\$|<|\.\.\.|test|dummy|fake|example|placeholder)[^\s'"`,;)]{8,}/],
]

const PERSONAL = [
  ['an email address', /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/i, /@(?:[a-z0-9-]+\.)*(?:example\.(?:com|org|net)|test|invalid|localhost)$|^noreply@anthropic\.com$|^git@github\.com$/i],
  ['a phone number', /(?<![\w.])(?:\+\d{1,3}[ -]?\(?\d{1,4}\)?(?:[ -]?\d{2,4}){2,4}|0\d{1,2}-\d{3}-?\d{4}|05\d{8}|\(\d{3}\) ?\d{3}-\d{4})(?![\w.])/],
  ['a path with a user name in it', /(?:[A-Z]:[\\/]+Users[\\/]+|\/Users\/|\/home\/)(?!(?:user|claude|runner|node|root|<|\.\.\.|\$|%)(?:[\\/\s`'")]|$))[^\s\\/]+/i],
  ['an embedded picture or file', /data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/]{40,}/i],
]

/** Notes only: these words are normal in code, never needed in a work note. */
const NOTE_ONLY = [
  ['a picture', /!\[|https?:\/\/\S+\.(?:png|jpe?g|gif|webp|heic|svg|mp4|mov)\b/i],
  ['HTML', /<\/?(?:a|img|picture|video|audio|iframe|script|style|svg|object|embed|table|div|details)(?:\s|>)/i],
  ['text that is not in English (write notes in English)', /[\u0370-\u1FFF\u2C00-\uD7FF\uF900-\uFFFD]/],
  ['family', /\b(?:sons?|daughters?|kids?|wife|husband|spouse|mother|father|mom|mum|dad|brothers?|sisters?|grand(?:mother|father|ma|pa|son|daughter|child|children)|nephews?|nieces?|toddlers?|teenagers?)\b/i],
  ['family', /\b(?:my|his|her|their|owner'?s|user'?s)\s+(?:\w+\s+)?(?:child|children|family|parents?)\b|(?<!\b(?:font|model|type|chip|gpu)[ -])\bfamily\b/i],
  ['private life', /\b(?:years? old|birthday|date of birth|home address|school|passport|identity card|id number|diagnos\w+|doctor|hospital|salary|bank account)\b/i],
  ['an open security problem (tell the owner in the session instead)', /\b(?:leaked|exposed|public)\b.{0,40}\b(?:keys?|secrets?|tokens?|passwords?|credentials?)\b|\b(?:keys?|secrets?|tokens?|passwords?|credentials?)\b.{0,40}\b(?:leaked|exposed|still works?)\b|\bvulnerab|\bexploit/i],
  ['a user id', /\busr_[A-Za-z0-9]{8,}/],
  ['an IP address', /(?<![\d.v])(?!127\.0\.0\.1|0\.0\.0\.0)(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/],
  ['a long random string', /(?<![\w/-])(?=[A-Za-z0-9_-]*[a-z])(?=[A-Za-z0-9_-]*[A-Z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{32,}(?![\w/-])/],
]

/** The only sites a note may link to. Everything else is named in words. */
const LINKS = /^https:\/\/(?:github\.com\/dev-gvili\/stashly(?:[/#?]|$)|claude\.ai\/(?:code|artifact)\/|code\.claude\.com\/docs\/|developer\.mozilla\.org\/|huggingface\.co\/|www\.npmjs\.com\/package\/)|^http:\/\/localhost/

/** Values this machine knows are private: its .env, its user, its host name. */
function privateValues(root) {
  const words = (process.env.HANDOFF_PRIVATE_WORDS ?? '').split(',')
  const id = os.userInfo().username
  if (!/^(?:root|user|claude|runner|node|admin|administrator)$/i.test(id)) words.push(id)
  const file = (name) => (existsSync(path.join(root, name)) ? readFileSync(path.join(root, name), 'utf8') : '')
  const example = file('.env.example')
  for (const line of file('.env').split(/\r?\n/)) {
    const value = /^\s*(?:export\s+)?[A-Z0-9_]+\s*=\s*(.*)$/.exec(line)?.[1].trim().replace(/^(['"])(.*)\1$/, '$2')
    if (value && value.length >= 8 && !example.includes(value)) words.push(value)
  }
  return words.map((w) => w.trim().toLowerCase()).filter((w) => w.length >= 3)
}

/**
 * Every problem in `text`, as `{ line, what }`. The text found is never part of
 * the answer, so a refusal can be shown or logged without repeating it.
 */
export function findPrivate(text, { root = process.cwd(), kind = 'note' } = {}) {
  const rules = kind === 'note' ? [...SECRETS, ...PERSONAL, ...NOTE_ONLY] : [...SECRETS, ...PERSONAL]
  const known = privateValues(root)
  const problems = []
  text.split(/\r?\n/).forEach((line, i) => {
    const add = (what) => problems.push({ line: i + 1, what })
    for (const [what, pattern, allowed] of rules) {
      const hits = line.match(new RegExp(pattern.source, pattern.flags.replace('g', '') + 'g')) ?? []
      if (hits.some((hit) => !allowed?.test(hit))) add(what)
    }
    const lower = line.toLowerCase()
    if (known.some((word) => new RegExp(`(?<![a-z0-9])${word.replace(/[^a-z0-9]/g, '\\$&')}(?![a-z0-9])`).test(lower))) add('a value that is private on this machine')
    if (kind === 'note') for (const url of line.match(/https?:\/\/[^\s)>\]]+/g) ?? []) if (!LINKS.test(url)) add('a link to another site')
  })
  return problems
}

/** Files that are never backed up, whatever they hold. */
export const isPrivatePath = (file) =>
  (/(?:^|\/)\.env(?:\.|$)/.test(file) && !/\.env\.example$/.test(file)) ||
  /\.(?:pem|key|p12|pfx|crt|cer|kdbx?)$|(?:^|\/)(?:id_rsa|id_ed25519|credentials|secrets?)(?:\.|$)/i.test(file) ||
  /(?:^|\/)(?:\.auth|Claude outputs|\.claude\/evidence)\//.test(file)
