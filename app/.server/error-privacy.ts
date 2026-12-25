/**
 * Prisma writes the values a query was given into its error text: a whole
 * `where` or `data` object for a wrong argument, the offending value for a
 * refusal by the database. Those are file names, search text and emails, which
 * never leave for Vinktar. stdout keeps the full text.
 */

const isDatabaseError = (name: string, text: string) =>
  name.startsWith('Prisma') ||
  name === 'DriverAdapterError' ||
  /^\s*Invalid `prisma\./.test(text)

/** A quoted value, but not the name of a rule or table: `constraint "Favorite_itemId_fkey"`. */
const QUOTED =
  /(\b(?:constraint|relation|column|table|function|index) )?"(?:[^"\\]|\\.)*"/g
/** Postgres's `Key (email)=(dana@example.com)`. */
const KEY_VALUE = /\)=\([^)]*\)/g

/** Prisma's text as one line: the call and the reason, without the query between them. */
function reasonOnly(text: string): string {
  const call = text.match(/Invalid `prisma\.[^`]*` invocation/)?.[0]
  const reason = text
    .trim()
    .split(/\n\s*\n/)
    .at(-1)!
  return (call && !reason.startsWith(call) ? `${call}: ${reason}` : reason)
    .replace(QUOTED, (quoted, isName) => (isName ? quoted : '"…"'))
    .replace(KEY_VALUE, ')=(…)')
}

/** The lines of code in a stack, which begins with the error's own text. */
const framesOf = (stack: string) =>
  stack.split('\n').filter((line) => /^\s+at /.test(line))

/**
 * An error's name, message and stack, safe to send to Vinktar.
 *
 * @example
 * withoutValues(error).message
 * // → 'Invalid `prisma.item.findFirst()` invocation: Unknown argument `bogus`. …'
 */
export function withoutValues({ name, message, stack }: Error) {
  if (!isDatabaseError(name, message)) return { name, message, stack }
  const reason = reasonOnly(message)
  return {
    name,
    message: reason,
    stack: stack && [`${name}: ${reason}`, ...framesOf(stack)].join('\n'),
  }
}

/**
 * The same for a report the SDK built itself, with each error and its causes
 * in `exceptions`. Meant for `init({ beforeSend })`.
 */
export function withoutValuesInReport(
  report: Record<string, unknown>
): Record<string, unknown> {
  const exceptions = report.exceptions as
    { type: string; value: string; stack_raw?: string }[] | undefined
  // A cause repeats the text of the error around it, so one is enough for all.
  if (!exceptions?.some(({ type, value }) => isDatabaseError(type, value)))
    return report
  return {
    ...report,
    exceptions: exceptions.map(({ stack_raw, ...exception }) => ({
      ...exception,
      value: reasonOnly(exception.value),
      ...(stack_raw && { stack_raw: framesOf(stack_raw).join('\n') }),
    })),
  }
}
