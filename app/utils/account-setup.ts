import { user } from '@/schemas/machine.schemas'

/**
 * The account fields the upload manager needs that are missing or malformed.
 * Uploads stay off while there are any; the rest of the app works without them.
 *
 * @example
 * missingAccountFields({ ...account, rootId: null }) // → ['rootId']
 */
export function missingAccountFields(account: unknown): string[] {
  const parsed = user.safeParse(account)
  if (parsed.success) return []
  return [...new Set(parsed.error.issues.map((issue) => issue.path.join('.')))]
}
