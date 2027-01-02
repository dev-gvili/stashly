/**
 * What is recorded about a request that got no reply (`request_unanswered`).
 *
 * Closed values only. The notice names the action in words for the person; a
 * form also carries file names, so an intent this file doesn't know is `other`.
 */
import { isRouteErrorResponse } from 'react-router'

/** Every `intent` our API routes accept. A test compares it with the schemas. */
export const ACTION_INTENTS: ReadonlySet<string> = new Set([
  // items
  'trash_item',
  'trash_items',
  'restore_item',
  'restore_items',
  'delete_item',
  'delete_items',
  'move_item',
  'move_items',
  'rename_item',
  'download_urls',
  'create_upload_item',
  'resolve_upload_folders',
  'create_folder',
  'create_folder_inline',
  'save_media_metadata',
  'save_ocr_page',
  'save_image_caption',
  'record_ai_result',
  'save_sensitive_scan',
  'save_audio_moments',
  'save_speech',
  'save_search_chunk_embeddings',
  'save_space_text',
  'reindex_text',
  // favorites, pins, locks
  'favorite',
  'unfavorite',
  'favorite_items',
  'pin',
  'unpin',
  'reorder',
  'lock',
  'unlock',
  // collections
  'create_collection',
  'rename_collection',
  'trash_collection',
  'restore_collection',
  'delete_collection',
  'clear_collection',
  'add_items_to_collection',
  'remove_item_from_collection',
  'remove_items_from_collection',
  // invitations, shares, permissions, members, workspaces
  'send_item_invitation',
  'send_workspace_invitation',
  'accept_invitation',
  'reject_invitation',
  'undo_invitation_response',
  'cancel_recipient',
  'cancel_invitation',
  'create_view_link',
  'create_edit_link',
  'create_embed_link',
  'create_upload_link',
  'update_link_scope',
  'update_link_type',
  'expire_link',
  'remove_link_expiry',
  'update_link_downloadable',
  'update_link_password',
  'update_link_settings',
  'revoke_link',
  'revoke_all_links',
  'grant_permission',
  'revoke_permission',
  'leave_item',
  'expire_permission',
  'add_member',
  'remove_member',
  'change_role',
  'create_workspace',
  'update_workspace',
  'delete_workspace',
  // comments, versions, notifications, duplicates
  'create_comment',
  'update_comment',
  'delete_comment',
  'create_version',
  'restore_version',
  'delete_version',
  'mark_read',
  'mark_unread',
  'mark_all_read',
  'delete_notification',
  'create_notification',
  'resolve_group',
  // account, settings, plan
  'update_user',
  'delete_user',
  'update_settings',
  'update_profile',
  'set_notification_pref',
  'set_ai_pref',
  'unlink_account',
  'change_plan',
  'update_plan',
  'cancel_subscription',
  // search and AI
  'semantic_search',
  'sound_search',
  'project-config',
  'source-files',
  'caption-image',
  'transcribe-audio',
  'extract-features',
  'translate-text',
  'suggest-items',
  'summarize-text',
  'chat',
])

export interface UnansweredProperties {
  kind: 'action' | 'page' | 'load' | 'navigation'
  reason: 'offline' | 'gateway' | 'cut_off' | 'network'
  /** What the proxy answered, when one did. */
  status?: number
  route_pattern: string
  intent?: string
}

/**
 * Describes a lost request.
 *
 * @param loss - `lost`: from `keepPageOnLostReply`, null for a page that never
 *   opened; `online`: `navigator.onLine`; `pattern`: the route asked for;
 *   `intent`: the form's, if it had one.
 *
 * @example
 * unansweredProperties({ lost: 'action', error, online: false, pattern: 'api/items', intent: 'trash_item' })
 * // → { kind: 'action', reason: 'offline', route_pattern: 'api/items', intent: 'trash_item' }
 */
export function unansweredProperties(loss: {
  lost: 'action' | 'page' | 'load' | null
  error: unknown
  online: boolean
  pattern: string
  intent: unknown
}): UnansweredProperties {
  const { error, intent } = loss
  const gateway = isRouteErrorResponse(error)
  return {
    kind: loss.lost ?? 'navigation',
    reason: !loss.online
      ? 'offline'
      : gateway
        ? 'gateway'
        : error instanceof Error && error.message.startsWith('Unable to decode')
          ? 'cut_off'
          : 'network',
    ...(gateway && { status: error.status }),
    route_pattern: loss.pattern,
    ...(intent != null && {
      intent:
        typeof intent === 'string' && ACTION_INTENTS.has(intent)
          ? intent
          : 'other',
    }),
  }
}
