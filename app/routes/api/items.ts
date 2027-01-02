import { aiBackfillQuery, cardItemOutput, itemsApiRouteInput } from '@/schemas/api.schemas'
import { authMiddleware } from '@/services/middleware/auth'
import { sessionContext } from '@/services/middleware/context'
import { track } from '@/services/vinktar'
import { findAiBackfillCandidate, recordAiResult } from '@/services/derived-artifact-actions'
import { saveAudioMoments } from '@/services/earmark-actions'
import { log } from '@/services/log'
import { getSpeechProgress, saveSpeech } from '@/services/speech-actions'
import { findPendingSpaceText, saveSpaceVectors } from '@/services/space-actions'
import { headUploadedObject } from '@/services/s3'
import { withRoles } from '@/services/permission-actions'
import {
  createFolder,
  createUploadedItem,
  deleteItem,
  discardUploadedObject,
  getCardItems,
  deleteItems,
  listMoveTargets,
  moveItem,
  moveItems,
  renameItem,
  resolveUploadFolders,
  restoreItem,
  restoreItems,
  searchFolders,
  trashItem,
  trashItems,
  getDownloadUrls,
} from '@/services/item-actions'
import {
  appendSearchPage,
  saveImageCaption,
  findMetadataBackfillCandidates,
  findReindexCandidates,
  findItemChunksToEmbed,
  findUnembeddedChunks,
  reindexTextItems,
  saveMediaMetadata,
  setSearchChunkVectors,
} from '@/services/search-actions'
import {
  getSensitiveScan,
  getSensitiveScanText,
  saveSensitiveScan,
} from '@/services/sensitivity-actions'
import {
  parseOrRespond,
  rethrowAsResponse,
  StashlyErrorCode,
  toErrorInfo,
  toRouteError,
} from '@/utils/api.errors'
import { toMovedRedirectUrl } from '@/utils/move-urls'
import { toTrashRedirectUrl } from '@/utils/trash-urls'
import { clampPendingLimit } from '@/utils/embedding-backfill'
import { parseFormData, parseSearchParams } from '@/utils/parsers'
import { SPACE_TEXT_MODEL_ID } from '@/utils/space'
import { removeQueryParam, removeQueryParamValue } from '@/utils/query-params'
import { data, redirect } from 'react-router'
import type { Route } from './+types/items'

// Resolves the session once and forwards the cache cookie it refreshed, which
// a bare `getSession` here would drop: an upload is a long run of API calls
// with no page load in between (tech-debt item 35).
export const middleware: Route.MiddlewareFunction[] = [authMiddleware]

export async function loader({ request, context }: Route.LoaderArgs) {
  const session = context.get(sessionContext)

  const user = session.user
  const url = new URL(request.url)
  const intent = url.searchParams.get('intent')

  if (intent === 'list_folders') {
    const parentId = url.searchParams.get('parentId')
    const { folders, ...root } = await listMoveTargets(user, {
      parentId: parentId === 'root' ? null : parentId,
      itemId: url.searchParams.get('itemId'),
    }).catch(rethrowAsResponse)
    return data({
      ...root,
      folders: folders.map((f) => ({
        id: f.id,
        name: f.name,
        parentId: f.parentId,
        childFolderCount: f._count.children,
      })),
    })
  }

  // Feeds the client-side embedding backfill: chunks whose text was saved but
  // whose vector never got written because the tab closed mid-run. Scoped to
  // the session owner, so one user can never read another's passages.
  // With an `itemId`: all of that file's, for the embed job its upload queued.
  if (intent === 'pending_search_embeddings') {
    const itemId = url.searchParams.get('itemId')
    if (itemId) {
      try {
        return data({ chunks: await findItemChunksToEmbed(user.id, itemId) })
      } catch (e) {
        const err = toErrorInfo(e)
        return data({ error: err.message }, { status: err.status ?? 500 })
      }
    }
    const limit = clampPendingLimit(url.searchParams.get('limit'))
    const chunks = await findUnembeddedChunks(user.id, limit)
    return data({ chunks })
  }

  // The next passages One Space's model hasn't read, of one of the session
  // owner's files. `next: null` when the drive is done.
  if (intent === 'pending_space_text') {
    return data({ next: await findPendingSpaceText(user.id, SPACE_TEXT_MODEL_ID) })
  }

  // An item's stored Tripwire scan, or `scan: null` when it hasn't been
  // scanned since its text last changed. `textVersion` goes back with
  // `save_sensitive_scan` so a scan of text that has since changed is refused.
  if (intent === 'sensitive_scan') {
    const itemId = url.searchParams.get('itemId')
    if (!itemId) {
      return data({ error: 'itemId is required' }, { status: 400 })
    }
    try {
      return data(await getSensitiveScan(user.id, itemId))
    } catch (e) {
      const err = toErrorInfo(e)
      return data({ error: err.message }, { status: err.status ?? 500 })
    }
  }

  // The indexed text a Tripwire scan reads, in chunk order, with the text
  // version to pass back to `save_sensitive_scan`. Same access as opening
  // the file.
  if (intent === 'sensitive_scan_text') {
    const itemId = url.searchParams.get('itemId')
    if (!itemId) {
      return data({ error: 'itemId is required' }, { status: 400 })
    }
    try {
      return data(await getSensitiveScanText(user.id, itemId))
    } catch (e) {
      const err = toErrorInfo(e)
      return data({ error: err.message }, { status: err.status ?? 500 })
    }
  }

  // How far a recording's speech has been written, for a run that goes on
  // after a closed tab. Needs `write`, like saving the text.
  if (intent === 'speech_progress') {
    const itemId = url.searchParams.get('itemId')
    if (!itemId) {
      return data({ error: 'itemId is required' }, { status: 400 })
    }
    try {
      return data(await getSpeechProgress(user.id, itemId))
    } catch (e) {
      const err = toErrorInfo(e)
      return data({ error: err.message }, { status: err.status ?? 500 })
    }
  }

  // Video and audio files that were never given metadata (the in-tab step did
  // not run). The client reads each file's header and saves it through
  // `save_media_metadata`; see `useMetadataBackfill`.
  if (intent === 'metadata_backfill_candidates') {
    const limit = clampPendingLimit(url.searchParams.get('limit'))
    const candidates = await findMetadataBackfillCandidates(
      user.id,
      url.searchParams.get('after'),
      limit
    )
    return data({ candidates })
  }

  // The caller's next file an AI feature has no current result for; see
  // `useAiBackfill`.
  if (intent === 'ai_backfill_candidate') {
    const { featureId, after } = parseOrRespond(() =>
      parseSearchParams({ request, schema: aiBackfillQuery })
    )
    return data({ candidate: await findAiBackfillCandidate(user.id, featureId, after) })
  }

  // Text documents whose index is missing or was truncated by an older
  // extractor. Read-only — the rebuild itself is a POST, since it writes.
  if (intent === 'reindex_candidates') {
    const limit = clampPendingLimit(url.searchParams.get('limit'))
    const candidates = await findReindexCandidates(user.id, limit)
    return data({ candidates })
  }

  if (intent === 'search_folders') {
    const q = url.searchParams.get('q') ?? ''
    const driveId: string = user.driveId
    const rootId: string = user.rootId
    const results = await searchFolders(q, driveId)
    return data({
      rootId,
      folders: results.map((f) => ({
        id: f.id,
        name: f.name,
        parentId: f.parentId,
        childFolderCount: f._count.children,
      })),
    })
  }

  return null
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const session = context.get(sessionContext)
  let { user } = session

  // A malformed body is the caller's error: parseFormData throws INVALID_INPUT,
  // which answers with its own status (400) here instead of escaping the action,
  // where React Router turns any unhandled throw into a 500.
  let parsedData = await parseFormData({ request, schema: itemsApiRouteInput }).catch(
    rethrowAsResponse
  )
  let referer = request.headers.get('referer')
  let url = new URL(referer || request.url)
  let searchParams = url.searchParams

  switch (parsedData.intent) {
    case 'rename_item': {
      try {
        await renameItem(parsedData.itemId, parsedData.newName, user.id)
        return redirect(`${url.pathname}`)
      } catch (e) {
        const err = toErrorInfo(e)
        const status = err.status ?? 500
        if (status >= 500) log.error('item rename failed', { itemId: parsedData.itemId, error: e })
        return data({ success: false, error: err.message ?? 'Rename failed' }, { status })
      }
    }
    case 'trash_item': {
      try {
        await trashItem(parsedData.selectedItem, user.id)
        return redirect(`${url.pathname}${url.search}`)
      } catch (e) {
        const err = toErrorInfo(e)
        const status = err.status ?? 500
        if (status >= 500) log.error('item trash failed', { itemId: parsedData.selectedItem, error: e })
        return data({ success: false, error: err.message ?? 'Trash failed' }, { status })
      }
    }
    case 'restore_item': {
      try {
        await restoreItem(parsedData.selectedItem, user.id)
        searchParams = removeQueryParamValue(
          searchParams,
          'selectedItems',
          parsedData.selectedItem
        )
        url.search = searchParams.toString()
        // From inside a trashed folder this goes back to Trash: the restore
        // took the folder out of Trash too, and its view would 404.
        return redirect(toTrashRedirectUrl(url))
      } catch (e) {
        const err = toErrorInfo(e)
        const status = err.status ?? 500
        if (status >= 500) log.error('item restore failed', { itemId: parsedData.selectedItem, error: e })
        return data({ success: false, error: err.message ?? 'Restore failed' }, { status })
      }
    }
    case 'delete_item':
      try {
        await deleteItem(parsedData.selectedItem, user.id)
        searchParams = removeQueryParamValue(
          searchParams,
          'selectedItems',
          parsedData.selectedItem
        )
        return redirect(`${url.pathname}${url.search}`)
      } catch (e) {
        const err = toErrorInfo(e)
        const status = err.status ?? 500
        if (status >= 500) log.error('item delete failed', { itemId: parsedData.selectedItem, error: e })
        return data({ success: false, error: err.message ?? 'Delete failed' }, { status })
      }
    case 'trash_items':
      try {
        await trashItems(parsedData.selectedItems, user.id)
        searchParams = removeQueryParam(searchParams, 'selectedItems')
        return redirect(`${url.pathname}?${searchParams.toString()}`)
      } catch (e) {
        const err = toErrorInfo(e)
        const status = err.status ?? 500
        if (status >= 500) log.error('items trash failed', { count: parsedData.selectedItems.length, error: e })
        return data({ success: false, error: err.message ?? 'Trash failed' }, { status })
      }
    case 'download_urls':
      try {
        const files = await getDownloadUrls(user.id, parsedData.selectedItems)
        return data({ files })
      } catch (e) {
        const err = toErrorInfo(e)
        return data(
          { files: [], error: err.message ?? 'Download failed' },
          { status: err.status ?? 500 }
        )
      }
    case 'move_items':
      try {
        await moveItems(
          parsedData.selectedItems,
          parsedData.targetFolderId,
          user.id
        )
        searchParams = removeQueryParam(searchParams, 'selectedItems')
        return redirect(`${url.pathname}?${searchParams.toString()}`)
      } catch (e) {
        const err = toErrorInfo(e)
        const status = err.status ?? 500
        if (status >= 500) log.error('items move failed', { count: parsedData.selectedItems.length, targetFolderId: parsedData.targetFolderId, error: e })
        return data({ success: false, error: err.message ?? 'Move failed' }, { status })
      }
    case 'restore_items':
      try {
        await restoreItems(parsedData.selectedItems, user.id)
        searchParams = removeQueryParam(searchParams, 'selectedItems')
        url.search = searchParams.toString()
        // Same as `restore_item`: from inside a trashed folder, back to Trash.
        return redirect(toTrashRedirectUrl(url))
      } catch (e) {
        const err = toErrorInfo(e)
        const status = err.status ?? 500
        if (status >= 500) log.error('items restore failed', { count: parsedData.selectedItems.length, error: e })
        return data({ success: false, error: err.message ?? 'Restore failed' }, { status })
      }
    case 'delete_items':
      try {
        await deleteItems(parsedData.selectedItems, user.id)
        searchParams = removeQueryParam(searchParams, 'selectedItems')
        return redirect(`${url.pathname}${url.search}`)
      } catch (e) {
        const err = toErrorInfo(e)
        const status = err.status ?? 500
        if (status >= 500) log.error('items delete failed', { count: parsedData.selectedItems.length, error: e })
        return data({ success: false, error: err.message ?? 'Delete failed' }, { status })
      }
    case 'move_item':
      try {
        await moveItem(
          parsedData.selectedItem,
          parsedData.targetFolderId,
          user.id
        )
        url.search = removeQueryParam(searchParams, 'selectedItem').toString()
        // From the file's own page this goes to the file in its new folder:
        // the old address would 404.
        return redirect(
          toMovedRedirectUrl(url, {
            itemId: parsedData.selectedItem,
            fromFolderId: parsedData.currentParentId,
            toFolderId: parsedData.targetFolderId,
          })
        )
      } catch (e) {
        const err = toErrorInfo(e)
        const status = err.status ?? 500
        if (status >= 500) log.error('item move failed', { itemId: parsedData.selectedItem, targetFolderId: parsedData.targetFolderId, error: e })
        return data({ success: false, error: err.message ?? 'Move failed' }, { status })
      }
    case 'create_folder': {
      try {
        await createFolder(
          parsedData.name,
          parsedData.parentId,
          user.id,
          user.driveId
        )
        return redirect(`${url.pathname}?${searchParams.toString()}`)
      } catch (e) {
        const err = toErrorInfo(e)
        return data({ success: false, error: err.message }, { status: err.status ?? 500 })
      }
    }
    case 'create_folder_inline': {
      try {
        const folder = await createFolder(
          parsedData.name,
          parsedData.parentId,
          user.id,
          parsedData.driveId
        )
        return data({
          folder: {
            id: folder.id,
            name: folder.name,
            parentId: folder.parentId,
            childFolderCount: 0,
          },
        })
      } catch (e) {
        const err = toErrorInfo(e)
        return data({ error: err.message }, { status: err.status ?? 500 })
      }
    }
    case 'create_upload_item': {
      // Every S3 call of an upload uses the session user's bucket
      // (`/api/s3/upload`), so that is where the bytes are. The form's `bucket`
      // is only the client's claim of it.
      if (!user.bucket) {
        return { success: false, error: 'Your account has no storage bucket' }
      }
      const refusalProps = {
        size_bytes: Number(parsedData.size),
        mime_type: parsedData.mimeType ?? null,
        category: parsedData.category ?? null,
        has_parent: Boolean(parsedData.parentId),
      }
      // The charge and `Item.size` are the stored object's, read from storage:
      // the form's size is the client's claim, and a claim of 0 stored any
      // file for free. Read before the `try`, whose refusal deletes the bytes:
      // no row serves this object yet, so a storage blip must not delete a
      // good upload. A missing or unreadable object is left to the sweep.
      let stored: Awaited<ReturnType<typeof headUploadedObject>>
      try {
        stored = await headUploadedObject(user.bucket, parsedData.key)
      } catch (e) {
        const err = toErrorInfo(e)
        track('upload_item_refused', { status: err.status ?? 503, ...refusalProps }, { userId: user.id })
        return { success: false, error: err.message }
      }
      if (!stored) {
        track('upload_item_refused', { status: 404, ...refusalProps }, { userId: user.id })
        return { success: false, error: 'The uploaded file was not found in storage' }
      }
      const etagMatches =
        !parsedData.etag || parsedData.etag.replace(/"/g, '') === stored.etag?.replace(/"/g, '')
      if (stored.size !== parsedData.size || !etagMatches) {
        // An honest client always matches (223 of 223 in the 31 Oct probe).
        log.warn('upload claim differs from the stored object', {
          itemId: parsedData.id,
          claimed_bytes: Number(parsedData.size),
          stored_bytes: Number(stored.size),
          etag_matches: etagMatches,
        })
      }
      try {
        const item = await createUploadedItem({
          id: parsedData.id,
          name: parsedData.name,
          key: parsedData.key,
          uploadPath: parsedData.uploadPath,
          size: stored.size,
          mimeType: parsedData.mimeType,
          // The stored object's, like the size; none rather than the claim.
          etag: stored.etag,
          hash: parsedData.hash,
          bucket: user.bucket,
          parentId: parsedData.parentId,
          // The session's user, never the form's `ownerId`: the form is the
          // client's word, and `createUploadedItem` checks access as this user.
          ownerId: user.id,
          category: parsedData.category,
          uploadId: parsedData.uploadId,
        })
        // The page inserts this row instead of reloading the folder (tech-debt
        // item 45), so it is the listing's row. The item is filed whatever
        // happens here: without a card the answer carries no row, and the
        // page reloads once the batch ends, since it has nothing to show.
        const card = await getCardItems(user.id, [item.id]).then(
          async (rows) => (await withRoles(user, rows))[0],
          (error) => {
            log.warn('uploaded item card read failed', { itemId: item.id, error })
            return undefined
          }
        )
        return data({ success: true, item: card && cardItemOutput.parse(card) })
      } catch (e) {
        // Nothing retries a refused row, so its bytes would stay in S3 for
        // good. `toErrorInfo`, not `.message`: an access refusal is a
        // `DataWithResponseInit` whose text lives on `data`.
        const err = toErrorInfo(e)
        await discardUploadedObject(user.id, parsedData.key)
        track(
          'upload_item_refused',
          { status: err.status ?? 500, ...refusalProps, size_bytes: Number(stored.size) },
          { userId: user.id }
        )
        return { success: false, error: err.message }
      }
    }
    case 'resolve_upload_folders': {
      // A folder upload's folders, resolved once before its files start.
      try {
        const { folders, createdFolderIds } = await resolveUploadFolders({
          userId: user.id,
          rootId: parsedData.rootId,
          dirs: parsedData.dirs,
        })
        // The rows of the folders this created, for the page to insert like
        // the files' rows (tech-debt item 45). Optional: without them the
        // folders show on the next load.
        const created = await getCardItems(user.id, createdFolderIds).then(
          async (rows) => (await withRoles(user, rows)).map((row) => cardItemOutput.parse(row)),
          (error) => {
            log.warn('created folder cards read failed', { count: createdFolderIds.length, error })
            return []
          }
        )
        return data({ success: true, folders, created })
      } catch (e) {
        const err = toErrorInfo(e)
        return data({ success: false, error: err.message }, { status: err.status ?? 500 })
      }
    }
    // The three index writes answer a refused request with its real status
    // (403), not a 200 carrying `{ success: false }`. `toErrorInfo`, not
    // `.message`: an access refusal is a `DataWithResponseInit`.
    case 'save_media_metadata': {
      try {
        const { intent, ...input } = parsedData
        const chunks = await saveMediaMetadata(user.id, input)
        return data({ success: true, chunks })
      } catch (e) {
        const err = toErrorInfo(e)
        return data(
          { success: false, error: err.message },
          { status: err.status ?? 500 }
        )
      }
    }
    case 'save_ocr_page': {
      try {
        const chunks = await appendSearchPage(user.id, {
          itemId: parsedData.itemId,
          pageNum: parsedData.pageNum,
          text: parsedData.text,
          lines: parsedData.lines,
          madeBy: parsedData.madeBy,
        })
        return data({ success: true, chunks })
      } catch (e) {
        const err = toErrorInfo(e)
        return data(
          { success: false, error: err.message },
          { status: err.status ?? 500 }
        )
      }
    }
    case 'save_sensitive_scan': {
      try {
        const { modelRepo, modelRevision, modelFile } = parsedData
        const modelFields = [modelRepo, modelRevision, modelFile].filter(Boolean).length
        if (modelFields !== 0 && modelFields !== 3) {
          return data(
            { success: false, error: 'modelRepo, modelRevision and modelFile come together' },
            { status: 400 }
          )
        }
        const result = await saveSensitiveScan(user.id, {
          itemId: parsedData.itemId,
          status: parsedData.status,
          chunksScanned: parsedData.chunksScanned,
          detectorsVersion: parsedData.detectorsVersion,
          model:
            modelRepo && modelRevision && modelFile
              ? {
                  repo: modelRepo,
                  revision: modelRevision,
                  file: modelFile,
                  dtype: parsedData.modelDtype,
                  backend: parsedData.modelBackend,
                }
              : undefined,
          textVersion: parsedData.textVersion ?? null,
          findings: parsedData.findings,
        })
        return data({ success: true, ...result })
      } catch (e) {
        const err = toErrorInfo(e)
        return data(
          { success: false, error: err.message },
          { status: err.status ?? 500 }
        )
      }
    }
    case 'record_ai_result': {
      try {
        await recordAiResult(user.id, parsedData)
        return data({ success: true })
      } catch (e) {
        const err = toErrorInfo(e)
        return data(
          { success: false, error: err.message },
          { status: err.status ?? 500 }
        )
      }
    }
    case 'save_image_caption': {
      try {
        const result = await saveImageCaption(user.id, {
          itemId: parsedData.itemId,
          caption: parsedData.caption,
          durationMs: parsedData.durationMs,
          madeBy: parsedData.madeBy,
        })
        return data({ success: true, ...result })
      } catch (e) {
        const err = toErrorInfo(e)
        return data(
          { success: false, error: err.message },
          { status: err.status ?? 500 }
        )
      }
    }
    case 'save_audio_moments': {
      try {
        const result = await saveAudioMoments(user.id, {
          itemId: parsedData.itemId,
          moments: parsedData.moments,
          replace: parsedData.replace,
        })
        return data({ success: true, ...result })
      } catch (e) {
        const err = toErrorInfo(e)
        return data(
          { success: false, error: err.message },
          { status: err.status ?? 500 }
        )
      }
    }
    case 'save_speech': {
      try {
        const { itemId, after = null, passages, done, madeBy } = parsedData
        const chunks = await saveSpeech(user.id, { itemId, after, passages, done, madeBy })
        return data({ success: true, chunks })
      } catch (e) {
        const err = toErrorInfo(e)
        return data({ success: false, error: err.message }, { status: err.status ?? 500 })
      }
    }
    case 'save_search_chunk_embeddings': {
      try {
        let parsed: { chunkId: string; vector: number[] }[]
        try {
          parsed = JSON.parse(parsedData.embeddings)
        } catch {
          throw toRouteError(StashlyErrorCode.INVALID_INPUT, 'Malformed search embeddings')
        }
        if (!Array.isArray(parsed) || parsed.length === 0) {
          return data({ success: true, written: 0 })
        }
        const written = await setSearchChunkVectors(user.id, parsed)
        return data({ success: true, written })
      } catch (e) {
        const err = toErrorInfo(e)
        return data(
          { success: false, error: err.message },
          { status: err.status ?? 500 }
        )
      }
    }
    case 'save_space_text': {
      try {
        const { itemId, model, vectors } = parsedData
        return data({
          success: true,
          ...(await saveSpaceVectors(user.id, { itemId, model, kind: 'text', vectors })),
        })
      } catch (e) {
        const err = toErrorInfo(e)
        return data({ success: false, error: err.message }, { status: err.status ?? 500 })
      }
    }
    case 'reindex_text': {
      try {
        // Chunks come back with a NULL vector, which is exactly what
        // `pending_search_embeddings` looks for — so the existing embedding
        // backfill picks them up without being told about this at all.
        const result = await reindexTextItems(user.id, parsedData.limit)
        return data({ success: true, ...result })
      } catch (e) {
        const err = toErrorInfo(e)
        return data({ success: false, error: err.message }, { status: err.status ?? 500 })
      }
    }
    default:
      break
  }
}
