# Sharing & Invitations

This document covers the two mechanisms by which users can grant others access to their items: **Share Links** (URL-based, anonymous or scoped) and **Invitations** (addressed to an email, direct access grants).

> **Status.** Share links open at `/s/:linkId` since 26 Dec 2026 ([Opening a Link](#opening-a-link)). `view` and `edit` links open a file or folder to look at and download; `embed` and `upload` links, and links to a collection, answer "can't be opened yet". Invitations work end to end inside the app; **no email is sent**, so the recipient finds the invitation in their notifications or at `/:me/stash/invitations` (nothing imports `app/.server/email.ts`).

---

## Table of Contents

1. [Concepts](#1-concepts)
2. [Share Links](#2-share-links)
   - [Link Types](#link-types)
   - [Scopes](#scopes)
   - [Creating Links](#creating-links)
   - [Managing Links](#managing-links)
   - [Revoking Links](#revoking-links)
   - [Opening a Link](#opening-a-link)
   - [Share Link Flows](#share-link-flows)
3. [Invitations](#3-invitations)
   - [Multi-Recipient Model](#multi-recipient-model)
   - [Invitation Types](#invitation-types)
   - [Sending Invitations](#sending-invitations)
   - [Recipient Lifecycle](#recipient-lifecycle)
   - [Invitation Flows](#invitation-flows)
4. [Data Model](#4-data-model)
5. [API Reference](#5-api-reference)

---

## 1. Concepts

Both mechanisms use the `Permission` model as the common access record:

```
ShareLink ──────┐
                ├── Permission ──── Item
Invitation ─────┘         │
                          └──── User[]  (connected on accept/use)
```

- A **ShareLink** creates a Permission at link-creation time. Users are connected to it when they use the link (or when the owner adds them via `scope: 'users'`).
- An **Invitation** creates a Permission at send time, but the user is only connected when they **accept**. Until then the Permission exists but grants no access.
- **A grant on a folder covers everything inside it, at any depth**, and every check decides this in one place (`itemAccessSql`, `app/.server/permission-actions.ts`). Workspace items keep their own rule: a grant on the item itself, plus membership.
- **Workspace invitations** are the exception — they do not create a Permission at all. On accept they create a `WorkspaceMember` record instead.

### Who may do what in a personal folder

Decided 27 Dec 2026; the reasons are in `docs/shared-folders-plan.md`.

| | Can view (`read`) | Can edit (`write`) | Owner |
| --- | --- | --- | --- |
| Open and download everything inside | yes | yes | yes |
| Upload, rename, make folders, move things inside the folder | | yes | yes |
| Invite people and make links, to view or to edit | | yes | yes |
| Move to Trash | | only what they uploaded | yes |
| Restore, or delete for good | | | yes |
| Change or remove someone's access; change or revoke a link | | | yes |
| Leave | yes | yes | |

- **The owner is whoever's drive the item sits in**, not who uploaded it. An upload also writes an `owner` Permission for its uploader; in a personal drive that row gives nothing.
- **Removing someone takes their access to everything inside too** (`revokeItemPermission`) and cancels the invitation they accepted, so taking back their answer can't let them in again. What they uploaded stays with the owner.
- Access that comes from a folder above is removed there: the request answers 409 and names that folder.
- **An invitation is worth what its sender may still give.** If the sender loses the right to share, accepting it answers 410. The owner can cancel any invitation to their items. Links an editor made stay until the owner revokes them.
- `GET /api/permissions` answers with `permissions` (on the item), `inherited` (from folders above that the caller can open), `inside` (people given only something inside; for the owner), `owner` and the caller's `role`.
- **Leaving** is `revoke_permission` with one's own user id.

Tests: `shared-folder-access.test.ts`, `shared-folder-sharing.test.ts`, `share-access.test.ts`.

---

## 2. Share Links

### Link Types

| Type     | What it allows                                                                                        | Default permission role |
| -------- | ----------------------------------------------------------------------------------------------------- | ----------------------- |
| `view`   | Read-only access. Optionally downloadable.                                                            | `read`                  |
| `edit`   | Read + write content (upload files, update file content). Cannot modify item settings or permissions. | `write`                 |
| `embed`  | Embed the item in an external page. Always anonymous, never downloadable.                             | `read`                  |
| `upload` | Folder drop zone — anyone can add files but cannot view contents.                                     | `write`                 |

### Scopes

| Scope          | Who can use the link                                   |
| -------------- | ------------------------------------------------------ |
| `anonymous`    | Anyone with the URL, no login required                 |
| `organization` | Any workspace member (login required)                  |
| `users`        | Only specific users explicitly added to the Permission |

### Creating Links

All creation is handled in `app/.server/share-actions.ts` and exposed via `POST /api/shares`.

| Intent               | Function                                    | Notes                     |
| -------------------- | ------------------------------------------- | ------------------------- |
| `create_view_link`   | `createViewLink(actorId, itemId, scope, options?)`   | `downloadable` optional   |
| `create_edit_link`   | `createEditLink(actorId, itemId, scope, options?)`   |                           |
| `create_embed_link`  | `createEmbedLink(actorId, itemId, options?)`         | scope always `anonymous`  |
| `create_upload_link` | `createUploadLink(actorId, itemId, scope, options?)` | folder-only by convention |

Every function checks the actor first (`assertCanManageItemShares`: the right to edit the item; `assertCanManageShareLink` for an existing link: the item's owner, or `write` on a workspace item), then the creators call `createShareLinkForItem`, which runs in a `$transaction` — the `ShareLink` and its `Permission` are always created atomically.

Optional properties available on all link types:

```ts
type ShareLinkOptions = {
  url?: string // public URL (e.g. /s/abc123)
  downloadable?: boolean
  password?: string // password-protect the link
  expiresAt?: Date // auto-expire after this date
}
```

### Managing Links

| Intent                     | Function                                                | What it changes                                                                                         |
| -------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `update_link_scope`        | `updateShareLinkScope(actorId, linkId, scope)`          | Restricts/expands who can use the URL                                                                   |
| `update_link_type`         | `updateShareLinkType(actorId, linkId, type)`            | Downgrades edit→view or upgrades. Atomically syncs Permission role: view/embed→read, edit/upload→write. |
| `expire_link`              | `expireShareLink(actorId, linkId, expiresAt)`           | Sets a future expiry                                                                                    |
| `remove_link_expiry`       | `updateShareLinkSettings(actorId, linkId, { expiresAt: null })` | Removes the expiry                                                                                      |
| `update_link_downloadable` | `updateShareLinkSettings(...)`                          | Toggles download permission                                                                             |
| `update_link_password`     | `updateShareLinkSettings(...)`                          | Sets or changes the link password. An omitted `password` leaves it as it is |
| `update_link_settings`     | `updateShareLinkSettings(...)`                          | What the share window's Apply sends: any of end date, download and password in one request. `expiresAt: null` and `removePassword` take one off |

### Revoking Links

| Intent             | Function                             | What it does                                                              |
| ------------------ | ------------------------------------ | ------------------------------------------------------------------------- |
| `revoke_link`      | `revokeShareLink(actorId, linkId)`   | Deletes the link and all its Permission records in a `$transaction`       |
| `revoke_all_links` | `revokeAllShareLinksForItem(actorId, itemId)` | Finds all links for the item, bulk-deletes permissions + links atomically |

---

### Opening a Link

`/s/:linkId` is outside the app layout, because it also opens for people with no account. Every function in `app/.server/share-visit-actions.ts` runs the whole gate itself (`checkShareLink`), in this order; the first check that fails is the answer, and no answer but `open` names the item:

| Check | Refused with |
| --- | --- |
| The link exists, is not revoked (its `Permission` is live) or past `expiresAt` | `unavailable` |
| Its item is not in Trash | `unavailable` |
| `organization`: a member, now, of the **item's** workspace; a private item only opens for its owner. `users`: the owner, or a live grant on the item (plus membership for a workspace item) | `sign-in` when signed out, else `unavailable` |
| The password was given in this browser | `password` |
| It is a `view` or `edit` link to a file or folder | `unsupported` |

- **`unavailable` is one answer for "no such link" and "not for you"**, with the same text and a 404.
- **A folder link opens what is inside the folder, at any depth**, never above or beside it (`findInside` walks up the parents). Each item is `/s/:linkId/items/:itemId`; its `/download` redirects to a 5-minute signed address, only when `downloadable` isn't `false`. With downloads off the file still reaches the browser to be shown, so a determined visitor can keep it. A signed address works until it ends (viewing: 1 hour), even if the link is revoked meanwhile.
- **Passwords** are stored as `scrypt$salt$hash` (`share-password.ts`) and never returned by `/api/shares`. One saved as plain text before 26 Dec 2026 still opens and is hashed the first time it does. An empty one is refused (400). The right one leaves a signed 12-hour cookie made from the stored hash, so changing the password shuts everyone out. Five tries per address and 100 per link in 15 minutes, counted before checking; the count is in the server's memory, so a restart clears it and each machine counts alone.
- **The id is the key to the link**, so it is kept out of analytics, error reports (`withoutShareIds`, `app/utils/share-paths.ts`) and the request log, and someone who can only read an item sees that it has a link, not which (`listItemPermissionsForUser`).
- Sign-in comes back to the link through `?next=`, which accepts only share pages (`safeNextPath`).

Tests: `share-visit.test.ts` (every check), `share-paths.test.ts`, `tests/e2e/share-link.spec.ts`.

### Share Link Flows

#### Flow A — Create a public view link

```
Owner
  │
  ├─ POST /api/shares { intent: 'create_view_link', itemId, scope: 'anonymous' }
  │    → createShareLinkForItem (transaction)
  │         ├─ ShareLink { type: 'view', scope: 'anonymous' }
  │         └─ Permission { roles: 'read', itemId, linkId }
  │
  └─ Any user with the URL can view the item (no login required)
       └─ URL: /s/<link-id>  — built client-side by `buildShareUrl` in
          share-dialog.tsx and copied to the clipboard (falls back to
          `ShareLink.url` when the record carries one).
          ⚠ No route currently serves `/s/:linkId` — the link is issued
            and stored, but consuming it is not wired up yet.
```

#### Flow B — Create a users-scoped edit link (invite specific people)

```
Owner
  │
  ├─ POST /api/shares { intent: 'create_edit_link', itemId, scope: 'users' }
  │    → ShareLink { type: 'edit', scope: 'users' }
  │    → Permission { roles: 'write', itemId, linkId, users: [] }
  │
  ├─ Owner adds specific users to the permission:
  │    addUserToShareLink(linkId, userId)
  │         → meant to connect the user to the link's Permission
  │    ⚠ Nothing calls it, and it would fail as written: it passes
  │      `updatePermission` no permission id.
  │      The share dialog grants per-user access through
  │      POST /api/permissions { intent: 'grant_permission', userId, itemId, role }
  │      instead.
  │
  └─ Only those connected users can use the link
```

#### Flow C — Change scope from public to organization

```
Owner
  │
  ├─ POST /api/shares { intent: 'update_link_scope', linkId, scope: 'organization' }
  │    → ShareLink.scope = 'organization'
  │
  └─ Link now requires the user to be a workspace member
       └─ Previously anonymous uses are no longer valid
```

#### Flow D — Downgrade edit link to view

```
Owner
  │
  ├─ POST /api/shares { intent: 'update_link_type', linkId, type: 'view' }
  │    → $transaction:
  │         ├─ ShareLink.type   = 'view'
  │         └─ Permission.roles = 'read'   ← synced atomically
  │
  └─ type and permission role are always kept in step:
       view | embed  →  roles: read
       edit | upload →  roles: write
```

#### Flow E — Set expiry on a link

```
Owner
  │
  ├─ POST /api/shares { intent: 'expire_link', linkId, expiresAt: '2026-05-01' }
  │    → ShareLink.expiresAt = 2026-05-01
  │
  └─ After expiry:
       findActiveShareLink(id) returns null
       isShareLinkActive(id) returns false
       (both live in share-actions.ts — no public share route consumes
        them yet, so expiry is currently enforced only where a caller
        checks it)
```

#### Flow F — Revoke a single link

```
Owner
  │
  ├─ POST /api/shares { intent: 'revoke_link', linkId }
  │    → $transaction:
  │         ├─ permission.deleteMany({ where: { linkId } })
  │         └─ shareLink.delete({ where: { id: linkId } })
  │
  └─ Link URL is now dead. Anyone who bookmarked it gets 404/403.
```

#### Flow G — Revoke all links (on item delete or full lockdown)

```
Owner
  │
  ├─ POST /api/shares { intent: 'revoke_all_links', itemId }
  │    → $transaction:
  │         ├─ findShareLinksForItem(itemId)  → linkIds
  │         ├─ permission.deleteMany({ where: { linkId: { in: linkIds } } })
  │         └─ shareLink.deleteMany({ where: { id: { in: linkIds } } })
  │
  └─ All share URLs for the item are dead
```

#### Flow H — Embed link (public, no download)

```
Owner
  │
  ├─ POST /api/shares { intent: 'create_embed_link', itemId }
  │    → ShareLink { type: 'embed', scope: 'anonymous', downloadable: false }
  │    → Permission { roles: 'read' }
  │
  └─ Embed snippet:  <iframe src="/s/<linkId>" />
       Scope is always anonymous — embed links cannot be scoped to org/users.
       downloadable is forced false at creation (createEmbedLink omits it
       from its options type); `update_link_downloadable` can still flip it
       on any link afterwards.
```

---

## 3. Invitations

### Multi-Recipient Model

Invitations support **batch sending** — one invitation can include multiple recipients, each with their own role and independent lifecycle status. This is implemented via a dedicated `InvitationRecipient` model.

### Invitation Types

| Type                 | What it grants                        | Permission created?                                     | Member record created?             |
| -------------------- | ------------------------------------- | ------------------------------------------------------- | ---------------------------------- |
| Item invitation      | Access to a specific item             | Yes, one per recipient (on send, inactive until accept) | No                                 |
| Workspace invitation | Membership in a workspace with a role | No                                                      | Yes, one per recipient (on accept) |

### Sending Invitations

Both types are handled in `app/.server/invitation-actions.ts` and exposed via `POST /api/invitations`.

**Item invitation guards:**

- Sender must be able to edit the item, directly or through a folder above it
- On a personal item: roles are `read` or `write` only, and someone who isn't the owner can't invite a person who already has access (409), or themselves
- No existing `pending` recipient for the same `email + itemId` across any invitation

**Workspace invitation guards:**

- Sender must be a workspace `admin` or `owner`
- No email is already a workspace member
- No existing `pending` recipient for the same `email + workspaceId` across any invitation

Both senders may attach an optional `message` — a personal note stored on the `Invitation` and surfaced in the invitation detail panel.

**Notification fan-out** runs *after* the invitation transaction commits, using the shared `prisma` client so a notification failure can never roll back the invitation. `notifyInvitationSent` creates a `kind: 'invitation'` Notification for every recipient email that maps to an existing user (invitees without an account see the invitation once they sign up); `notifyInvitationAccepted` notifies the sender (`kind: 'member'` for workspaces, `'invitation'` for items). Inserting the row pushes it live via the DB `NOTIFY` → SSE stream — see `docs/notifications-sse.md`.

### Recipient Lifecycle

```
pending ──accept──→ accepted   (connects user to Permission / creates WorkspaceMember)
        ──reject──→ rejected
        ──cancel──→ canceled   (sender or owner cancels; soft-deletes the Permission)
        ──expire──→ expired    (checked on accept when invitation.expiresAt < now)

accepted ─┐
rejected ─┴─undo──→ pending    (recipient reverses their own response)
accepted ──removed─→ canceled   (the owner removes the person, or they leave)
```

`accepted` and `rejected` are **not** terminal: the recipient can call `undo_invitation_response` to return the entry to `pending`. Undoing an acceptance also revokes what it granted — the user is disconnected from the item Permission, or their `WorkspaceMember` row is deleted. Undo is refused once the invitation has expired. `canceled` and `expired` are terminal.

The sender, or the item's owner, can cancel one pending recipient with `cancel_recipient`, or all pending recipients in a batch with `cancel_invitation` (which throws `GONE` if none are pending).

### Invitation Flows

#### Flow I — Item invitation: multi-recipient, accepted

```
Sender (owner or write-access user)
  │
  ├─ POST /api/invitations
  │    { intent: 'send_item_invitation', itemId,
  │      recipients: [
  │        { email: 'alice@example.com', role: 'read' },
  │        { email: 'bob@example.com', role: 'write' }
  │      ] }
  │         → Invitation { senderId, itemId }
  │         → InvitationRecipient × 2 { email, role, status: 'pending' }
  │         → Permission × 2 { roles, recipientId, itemId, users: [] }
  │              ⚠ Permissions exist but users[] is empty → no access yet
  │
Alice (logs in, email matches)
  │
  ├─ sees invitation at /:me/stash/invitations → Received tab
  │
  ├─ POST /api/invitations { intent: 'accept_invitation', recipientId }
  │         → verifies session.user.email === recipient.email
  │         → $transaction:
  │              ├─ permission.update({ users: { connect: { id: userId } } })
  │              └─ recipient.update({ status: 'accepted' })
  │
  └─ item now appears in Alice's shared-with-me view
       Bob's recipient is still pending (independent lifecycle)
```

#### Flow J — Item invitation: declined

```
Recipient
  │
  ├─ POST /api/invitations { intent: 'reject_invitation', recipientId }
  │         → verifies email match
  │         → InvitationRecipient.status = 'rejected'
  │
  └─ Permission record remains in DB with users: []
       → never grants access (no user connected)
       → sender sees status: 'rejected' in the Sent tab of the
         invitations page
```

#### Flow K — Item invitation: sender cancels all

```
Sender
  │
  ├─ POST /api/invitations { intent: 'cancel_invitation', invitationId }
  │         → verifies the caller is the sender or the item's owner
  │         → one $transaction, for every pending recipient:
  ���                ├─ permission.update({ deletedAt: now() })  ← soft-delete
  │                └─ recipient.update({ status: 'canceled' })
  │
  └─ All pending recipients are canceled. Already accepted/rejected
       recipients are not affected. If no recipient is pending, the whole
       call throws GONE (410).

To cancel one person instead of the whole batch:
  POST { intent: 'cancel_recipient', recipientId }
       → same sender check, same soft-delete + status: 'canceled',
         scoped to a single InvitationRecipient.
```

#### Flow L — Item invitation: expired

```
Sender sets expiresAt when creating:
  POST { intent: 'send_item_invitation', ..., expiresAt: '2026-04-15' }

Recipient tries to accept after expiry:
  │
  ├─ POST { intent: 'accept_invitation', recipientId }
  │         → acceptInvitation checks: invitation.expiresAt < new Date()
  │         → marks InvitationRecipient.status = 'expired'
  │         → throws GONE (410)
  │
  └─ Access denied. Sender must create a new invitation.
```

#### Flow M — Workspace invitation: multi-recipient, accepted

```
Workspace admin/owner
  │
  ├─ POST /api/invitations
  │    { intent: 'send_workspace_invitation', workspaceId,
  │      recipients: [
  │        { email: 'alice@example.com', role: 'member' },
  │        { email: 'bob@example.com', role: 'admin' }
  │      ] }
  │         → Invitation { senderId, workspaceId }
  │         → InvitationRecipient × 2 { email, role, status: 'pending' }
  │              ⚠ No Permission records — workspace uses WorkspaceMember not Permission
  │
Recipient
  │
  ├─ POST { intent: 'accept_invitation', recipientId }
  │         → $transaction:
  │              ├─ workspaceMember.create({ memberId: userId, workspaceId, role })
  │              └─ recipient.update({ status: 'accepted' })
  │
  └─ user is now a workspace member; can access workspace items per their role
```

#### Flow N — Duplicate invite prevention

```
Sender tries to invite the same email to the same item twice:
  │
  ├─ First invite: created with alice@example.com, status: pending
  │
  ├─ Second invite includes alice@example.com (pending recipient exists):
  │    → CONFLICT (409): 'A pending invitation for alice@example.com already exists'
  │
  └─ Must cancel or wait for first to resolve before sending a new one.
       Other emails in the batch are also rejected (atomic operation).
```

#### Flow O — Recipient undoes their own response

```
Recipient (already accepted or rejected)
  │
  ├─ POST /api/invitations { intent: 'undo_invitation_response', recipientId }
  │         → verifies email match
  │         → refuses if status is pending/canceled/expired  → GONE (410)
  │         → refuses if invitation.expiresAt < now          → GONE (410)
  │         → $transaction (only if status was 'accepted'):
  │              ├─ item:      permission.update({ users: { disconnect } })
  │              ├─ workspace: workspaceMember.deleteMany({ workspaceId, memberId })
  │              └─ recipient.update({ status: 'pending' })
  │
  └─ Access granted by the acceptance is revoked; the invitation is
       actionable again from the Received tab.
```

---

## 4. Data Model

```
Invitation (batch envelope)
  ├─ id, createdAt, expiresAt
  ├─ message?      (optional personal note shown in the detail panel)
  ├─ senderId → User
  ├─ itemId? → Item            (for item invitations)
  ├─ workspaceId? → Workspace  (for workspace invitations)
  └─ recipients[] → InvitationRecipient[]

InvitationRecipient (per-person)
  ├─ id, createdAt
  ├─ email         (recipient's email address)
  ├─ status        (pending | accepted | rejected | canceled | expired)
  ├─ role          (string: PermissionRole for items, WorkspaceMemberRole for workspaces)
  ├─ invitationId → Invitation
  └─ permission?   (present for item invitations; absent for workspace invitations)
       └─ Permission
            ├─ id, roles, recipientId, itemId
            ├─ users[]    (empty until accepted)
            ├─ expiresAt  (mirrors the invitation's expiresAt)
            └─ deletedAt  (set when invitation is canceled)

ShareLink
  ├─ id, type, scope, url, downloadable, password, expiresAt
  └─ permission[]
       └─ Permission
            ├─ id, roles, linkId, itemId
            └─ users[]   (for scope: 'users' — specific people granted access)
```

### Entity Relationship Diagram

The following Mermaid diagram illustrates the relationships between users, items, workspaces, invitations, share links, and permissions in the Stashly sharing and invitation system:

```mermaid
erDiagram
    User ||--o{ Invitation : "sends"
    User }o--o{ Permission : "granted via"
    User }o--o{ WorkspaceMember : "joins"

    Item ||--o{ Permission : "shared via link or invitation"

    Workspace ||--o{ Invitation : "invited to"
    Workspace ||--o{ WorkspaceMember : "has members"

    Invitation ||--|{ InvitationRecipient : "has recipients"
    InvitationRecipient ||--o| Permission : "creates (item only)"

    ShareLink ||--|{ Permission : "creates"
    Permission }o--o{ User : "connected users"

    User {
        string id PK
        string name
        string email
    }

    Item {
        string id PK
        string name
        string type
        string ownerId FK
    }

    Workspace {
        string id PK
        string name
    }

    ShareLink {
        string id PK
        ShareLinkType type "view | edit | embed | upload"
        ShareScope scope "anonymous | organization | users"
        string url
        boolean downloadable
        string password
        datetime expiresAt
    }

    Invitation {
        string id PK
        datetime createdAt
        datetime expiresAt
        string message "optional personal note"
        string senderId FK
        string itemId FK "null for workspace invitations"
        string workspaceId FK "null for item invitations"
    }

    InvitationRecipient {
        string id PK
        string email
        InvitationStatus status "pending | accepted | rejected | canceled | expired"
        string role "PermissionRole or WorkspaceMemberRole"
        string invitationId FK
    }

    Permission {
        string id PK
        PermissionRole roles "owner | read | write"
        string recipientId FK "set for invitation permissions"
        string linkId FK "set for share link permissions"
        string itemId FK
        datetime expiresAt
        datetime deletedAt "soft-delete on cancel"
    }

    WorkspaceMember {
        string id PK
        string memberId FK
        string workspaceId FK
        WorkspaceMemberRole role "viewer | member | admin | owner"
    }
```


## 5. API Reference

### `GET /api/shares?itemId=<id>`

Returns all share links for an item with their permission details.

**Auth:** Must be item owner or have `write` permission.

**Response:**

```json
{ "links": [ ShareLink & { permission: (Permission & { users: User[] })[] } ] }
```

---

### `POST /api/shares`

| Intent                     | Required fields          | Optional fields                         |
| -------------------------- | ------------------------ | --------------------------------------- |
| `create_view_link`         | `itemId`, `scope`        | `downloadable`, `password`, `expiresAt` |
| `create_edit_link`         | `itemId`, `scope`        | `password`, `expiresAt`                 |
| `create_embed_link`        | `itemId`                 | `password`, `expiresAt`                 |
| `create_upload_link`       | `itemId`, `scope`        | `password`, `expiresAt`                 |
| `update_link_scope`        | `linkId`, `scope`        |                                         |
| `update_link_type`         | `linkId`, `type`         |                                         |
| `expire_link`              | `linkId`, `expiresAt`    |                                         |
| `remove_link_expiry`       | `linkId`                 |                                         |
| `update_link_downloadable` | `linkId`, `downloadable` |                                         |
| `update_link_password`     | `linkId`                 | `password` (omitted: no change)         |
| `update_link_settings`     | `linkId`                 | `expiresAt`, `downloadable`, `password`, `removePassword` |
| `revoke_link`              | `linkId`                 |                                         |
| `revoke_all_links`         | `itemId`                 |                                         |

---

### `GET /api/invitations?type=sent|received[&itemId=<id>]`

Returns invitations with nested `recipients[]`. `type` defaults to `received` — every invitation with a recipient matching the user's email whose status is not `canceled`, so the view can show resolved (accepted/rejected) history and offer undo, not just pending ones. `itemId` overrides `type` and returns all invitations for that item regardless of status; it needs the item's owner or a live `write` permission.

Every finder returns the **enriched** `InvitationWithDetails` shape, not the raw row: the sender's `title`, the invitation `message`, single-item meta (`mimeType` / `fileCount` / `thumbnailUrl`), workspace roll-ups (`size` / `fileCount` / `memberCount`), and a `previews[]` array of thumbnail-backed children that render through the standard `ItemCard`.

**Response:**

```json
{ "invitations": [ Invitation & { sender, recipients: InvitationRecipient[], previews: [], item?, workspace? } ] }
```

---

### `POST /api/invitations`

| Intent                      | Required fields                              | Optional fields          | Who can call                                 |
| --------------------------- | -------------------------------------------- | ------------------------ | -------------------------------------------- |
| `send_item_invitation`      | `itemId`, `recipients: [{email, role}]`      | `expiresAt`, `message`   | Item owner or write-access user              |
| `send_workspace_invitation` | `workspaceId`, `recipients: [{email, role}]` | `expiresAt`, `message`   | Workspace admin/owner                        |
| `accept_invitation`         | `recipientId`                                |                          | Recipient (email must match)                 |
| `reject_invitation`         | `recipientId`                                |                          | Recipient (email must match)                 |
| `undo_invitation_response`  | `recipientId`                                |                          | Recipient (email must match), accepted/rejected only |
| `cancel_recipient`          | `recipientId`                                |                          | Sender only (cancels one pending recipient)  |
| `cancel_invitation`         | `invitationId`                               |                          | Sender only (cancels all pending recipients) |
