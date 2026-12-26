/** `/…/folders/:folderId/files/:fileId`, a file's page in the stash or a workspace. */
const FILE_PAGE_PATH = /^(.*\/folders\/)([^/]+)\/files\/([^/]+)\/?$/

/**
 * Where moving one item sends the page it was made from.
 *
 * A file's page is addressed by its folder, so after the file moves, the old
 * address answers 404. A move made on that page follows the file to its new
 * folder. Anywhere else the page reloads where it is.
 *
 * @param url - The page the move was made from (the request's referer), with
 *   the query already cleaned of the moved `selectedItem`.
 * @param move - The moved item, and the folders it left and went to.
 * @returns The path and query to redirect to.
 *
 * @example
 * toMovedRedirectUrl(new URL('http://x/usr_1/stash/folders/item_a/files/item_f'), {
 *   itemId: 'item_f', fromFolderId: 'item_a', toFolderId: 'item_b',
 * })
 * // → '/usr_1/stash/folders/item_b/files/item_f'
 */
export function toMovedRedirectUrl(
  url: URL,
  move: { itemId: string; fromFolderId: string; toFolderId: string }
): string {
  const query = url.searchParams.toString()
  const suffix = query ? `?${query}` : ''
  const page = url.pathname.match(FILE_PAGE_PATH)
  // A link inside a Markdown document opens a file by its name, so the folder
  // is compared too.
  if (page && (page[3] === move.itemId || page[2] === move.fromFolderId))
    return `${page[1]}${move.toFolderId}/files/${move.itemId}${suffix}`
  return `${url.pathname}${suffix}`
}
