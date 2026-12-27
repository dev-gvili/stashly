# Stashly UI debt register

*Every page, phone and desktop, dark and light · 25 Dec 2026, every item checked again on 27 Dec*

## Summary

**16 open items:** 4 important · 9 minor · 3 cosmetic. Two of them are partly done, and two (34, 35) are [hidden until they are connected](#hidden-until-connected). 27 are fixed: 2, 3, 4, 5 and 7 in [#60](https://github.com/dev-gvili/stashly/pull/60), 1, 6 and 8 in [#63](https://github.com/dev-gvili/stashly/pull/63), 9 to 12 in [#70](https://github.com/dev-gvili/stashly/pull/70), and the rest are marked "Fixed (27 Dec)". The details below describe what was found. The owner decides the order of the rest.

**The second look, 27 Dec.** Every item was opened again in the app, fixed ones too. The twelve fixes from #60, #63 and #70 hold. Items 33 to 42 are new. Item 32 was larger than described, and so was 27.

The app looks good on a desktop. The phone is where it broke most: file cards lost their menu, list view was blank, and pages touched the edge of the screen (all fixed). The other pattern is controls that promise something that isn't there. What is left of it: workspace pages (17) and workspace addresses (40). Two rows in a card's menu (34) and links nobody can open (35) are hidden until they work.

**Not covered:** iPhone Safari, a real phone (Chromium at phone size was used), onboarding, workspaces with files in them, right-to-left text, and a browser with a working GPU.

## How it was checked

The production build with a demo account: 43 real files in seven folders. 35 pages were opened at 390 and 1440 px, in dark and light, 140 views in all. Each view was measured (overflow, size of controls, contrast, names for screen readers). Every page was then looked at in phone-dark and desktop-light screenshots. Menus and dialogs were clicked through with scripts.

On 27 Dec: the production build again, 46 pages at 390 and 1440 px. Object storage was a local stand-in and AI models couldn't be downloaded, so search by meaning was not checked. The end-to-end tests run against the real storage.

**Evidence** says how each item is known. *Seen*: on screen. *Measured*: a number from the page. *Code*: read in the code, not reproduced.

## How it is scored

**Priority = (Bother + Reach) × (6 − Effort)**, each 1 to 5. *Bother* is how much it hurts when you meet it, *Reach* how many people meet it, *Effort* how big the fix is. 32 and up is critical, 25 to 31 important, 16 to 24 minor, below that cosmetic. A cheap fix scores high on purpose. The numbers are a judgement: change any of them and the order follows.

This register decides. [`TASKS.md`](../TASKS.md) has one line for each open item here and links to it.

Related: [tech-debt.md](tech-debt.md) holds what isn't visible on screen (its item 10 is keyboard and screen-reader access). The older reviews are in [design-critique/](design-critique/).

## Register

| # | Item | Type | Where | Bother | Reach | Effort | Priority | Level | Status |
|---|---|---|---|---|---|---|---|---|---|
| 1 | A share link opens nothing | Broken | Share dialog | 5 | 4 | 1 | 45 | Critical | Fixed (#63) |
| 2 | File cards have no menu or checkbox on a phone | Missing | Folder, Favorites, collection | 5 | 5 | 2 | 40 | Critical | Fixed (#60) |
| 3 | Phone pages touch the left edge | Layout | Header, All, folder, Favorites, Collections, Storage | 3 | 5 | 1 | 40 | Critical | Fixed (#60) |
| 4 | List view is blank | Broken | Folder, Favorites, Pinned | 5 | 4 | 2 | 36 | Critical | Fixed (#60) |
| 5 | Move and Add to collection do nothing on the file page | Broken | File page, More menu | 5 | 4 | 2 | 36 | Critical | Fixed (#60) |
| 6 | Trash promises a clean-up that doesn't exist | Wording | Trash | 3 | 4 | 1 | 35 | Critical | Fixed (#63) |
| 7 | Document previews show the middle of the page | Layout | Every file card | 3 | 4 | 1 | 35 | Critical | Fixed (#60) |
| 8 | Folder cards are huge on a phone | Mobile | All, folder, Pinned | 3 | 5 | 2 | 32 | Critical | Fixed (#63) |
| 9 | Notification switches change nothing | Broken | Settings, Notifications | 3 | 3 | 1 | 30 | Important | Fixed |
| 10 | The menu stays open after Lock or Favorite | Missing feedback | Card menu | 2 | 4 | 1 | 30 | Important | Fixed |
| 11 | Lists and bullets lose their marks | Broken | Markdown page | 3 | 3 | 1 | 30 | Important | Fixed |
| 12 | Pages without a title | Consistency | All, Favorites, Pinned | 2 | 4 | 1 | 30 | Important | Fixed |
| 13 | Storage is 15 GB and 16 GB on one page | Wording | Plan & billing, Storage, sidebar | 2 | 4 | 1 | 30 | Important | Fixed (27 Dec) |
| 14 | Touch targets are small | Accessibility | Every page | 2 | 5 | 2 | 28 | Important | Fixed (27 Dec) |
| 15 | An empty Invitations page on a phone | Missing feedback | Invitations | 3 | 2 | 1 | 25 | Important | Fixed (27 Dec) |
| 16 | The file panel shows the PDF's inner title | Wording | File page, side panel | 2 | 3 | 1 | 25 | Important | Fixed (27 Dec) |
| 17 | Workspace pages are placeholders | Missing | Workspaces | 4 | 1 | 1 | 25 | Important | Open |
| 18 | Small slips | Cosmetic | Several | 1 | 4 | 1 | 25 | Important | Partly (27 Dec) |
| 19 | A refused action says nothing | Missing feedback | Cards, toolbar, new folder, share, collections | 4 | 4 | 3 | 24 | Minor | Fixed (27 Dec) |
| 20 | The phone header is crowded | Mobile | Every page | 3 | 5 | 3 | 24 | Minor | Open |
| 21 | The floating bar covers the text | Layout | Markdown page | 3 | 3 | 2 | 24 | Minor | Open |
| 22 | Search shows AI notices that contradict each other | Wording | Search | 3 | 3 | 2 | 24 | Minor | Open |
| 23 | The layout switch shows where it does nothing | Consistency | Settings, Trash when empty, Storage, Shares when empty | 2 | 4 | 2 | 24 | Minor | Partly (27 Dec) |
| 24 | Storage offers actions that don't exist | Wording | Storage | 2 | 2 | 1 | 20 | Minor | Fixed (27 Dec) |
| 25 | Low contrast in light mode | Accessibility | AI roadmap, demo, Search, Invitations | 2 | 2 | 1 | 20 | Minor | Fixed (27 Dec) |
| 26 | Half a settings tab on a phone | Mobile | Settings | 2 | 3 | 2 | 20 | Minor | Open |
| 27 | Page structure for screen readers | Accessibility | All, folder, Favorites, Pinned, file page | 2 | 2 | 1 | 20 | Minor | Fixed (27 Dec) |
| 28 | The 404 page has no way out | Missing | 404 | 2 | 2 | 1 | 20 | Minor | Fixed (27 Dec) |
| 29 | The current folder name is cut on a phone | Mobile | File page, Settings | 2 | 4 | 3 | 18 | Minor | Open |
| 30 | Practice pages can be opened by address | Consistency | `/stash/demo`, `/stash/ai/studio`, `/stash/videos` | 2 | 1 | 1 | 15 | Cosmetic | Open |
| 31 | Fully rounded corners are still in 32 files | Consistency | Several | 1 | 3 | 3 | 12 | Cosmetic | Open |
| 32 | A Markdown page's lines are cut off on a phone | Mobile | Markdown page | 3 | 3 | 1 | 30 | Important | Fixed (27 Dec) |
| 33 | Preview and Download in a card's menu do nothing | Broken | Card menu | 5 | 5 | 1 | 50 | Critical | Fixed (27 Dec) |
| 34 | Copy and Details in a card's menu do nothing | Broken | Card menu | 3 | 4 | 2 | 28 | Important | Open, hidden |
| 35 | The share dialog makes links nobody can open | Broken | Share dialog | 4 | 2 | 1 | 30 | Important | Open, hidden |
| 36 | Trash and Shares are blank in list view | Broken | Trash, Shares | 5 | 3 | 1 | 40 | Critical | Fixed (27 Dec) |
| 37 | The notifications panel runs off a phone | Mobile | Header | 3 | 4 | 1 | 35 | Critical | Fixed (27 Dec) |
| 38 | The Move window cuts off the arrow into a folder | Mobile | Move | 4 | 3 | 1 | 35 | Critical | Fixed (27 Dec) |
| 39 | Browser tabs don't say which page they are | Consistency | Most pages | 2 | 4 | 2 | 24 | Minor | Open |
| 40 | Workspace addresses that don't exist | Wording | New workspace, workspace page | 2 | 1 | 1 | 15 | Cosmetic | Open |
| 41 | A failed upload gives its reason only on hover | Missing feedback | New panel | 4 | 2 | 2 | 24 | Minor | Fixed (27 Dec) |
| 42 | Small slips, second round | Cosmetic | Sign-in, Storage | 1 | 3 | 1 | 20 | Minor | Open |
| 43 | "Add to collection" shows the error screen after a lost request | Broken | Selection toolbar, file page | 4 | 1 | 2 | 20 | Minor | Open, parked |

## Hidden until connected

**Not dead code: don't delete it.** These parts are built, but nothing answers them yet, so the app doesn't show them (the owner's decision, 27 Dec). Each has a comment that starts with `NOT CONNECTED YET, don't delete`: `grep -rn "NOT CONNECTED YET" app` lists them all. To bring one back, build what is missing, set its constant to `true`, and update the test group "what is not connected yet is not offered" in `ui-debt.spec.ts`.

| Item | Part | Where in the code | What is missing |
|---|---|---|---|
| 34 | Copy in a card's menu | `COPY_CONNECTED`, `item-card-actions.tsx` | A copy action in `/api/items`, and an `onClick` on the row |
| 34 | Details in a card's menu | `DETAILS_CONNECTED`, `item-card-actions.tsx` | A way to open the file page's panel (`ItemPanel`) from a card, and an `onClick` on the row |
| 35 | "Can upload" in a folder's Share | `UPLOAD_LINKS_CONNECTED`, `share-dialog.tsx`; `createUploadLink`, `share-actions.ts` | A page where a visitor with such a link adds files (`share-visit-actions.ts` answers "unsupported") |
| 35 | Share on a collection | `COLLECTION_LINKS_CONNECTED`, `item-card-actions.tsx` | A page that shows a shared collection (`share-visit-actions.ts` answers "unsupported") |

## Details

![Phone: folder cards, the same folder in list view, and a PDF whose preview is blank](images/ui-debt/ui-debt-phone-folders.webp)
*Left to right: folder cards at 390 px, the same folder in list view, and a document preview cropped to blank.*

![Phone: search notices, empty invitations, Markdown page](images/ui-debt/ui-debt-phone-pages.webp)
*Left to right: search notices before any result, Invitations with no message, Markdown without bullets and with the bar over the table.*

### 1. A share link opens nothing

**Critical · Broken · Share dialog · evidence: code · fix: a few lines**

The dialog creates and copies `/s/<id>` (`share-dialog.tsx:176`), but `app/routes.ts` has no such page. `docs/sharing-and-invitations.md` says so too.

**Fix:** Until the page exists, say in the dialog that links aren't available yet, or hide that part. The effort counts only this; building the page is its own project.

**27 Dec:** links to view or edit a file or folder open. The other kinds don't: item 35.

### 2. File cards have no menu or checkbox on a phone

**Critical · Missing · Folder, Favorites, collection · evidence: seen · fix: a small change**

The checkbox and the actions button are `hidden` until the mouse is over the card (`detail-card.tsx:60`). On a touch screen neither appears, and a long press does nothing. A file can't be selected, and renaming or trashing it means opening it first. Folder cards do show theirs.

**Fix:** Show both controls where there is no hover (`@media (hover: none)`), using the same `ItemCard.Checkbox` and `ItemCard.Actions`.

### 3. Phone pages touch the left edge

**Critical · Layout · Header, All, folder, Favorites, Collections, Storage · evidence: seen · fix: a few lines**

Buttons, titles and cards start at 0 px on the left, with an 8 px gap on the right. Home, Settings and the Gallery have an even margin.

**Fix:** One shared phone margin in the page layout.

### 4. List view is blank

**Critical · Broken · Folder, Favorites, Pinned · evidence: seen · fix: a small change**

These pages draw only `GridLayout`, which returns nothing when `?layout=list` is set. A folder with 13 items looks empty. Only All, Home, Collections and Search have a list.

**Fix:** Add the existing `ListLayout` beside the grid, as `all.tsx:172` does.

### 5. Move and Add to collection do nothing on the file page

**Critical · Broken · File page, More menu · evidence: seen · fix: a small change**

Tapping either closes the menu and opens nothing. Move from a card's menu works.

**Fix:** Open the same dialogs the card uses (`file-header-tools.tsx:322` and `:340`).

### 6. Trash promises a clean-up that doesn't exist

**Critical · Wording · Trash · evidence: code · fix: a few lines**

The empty page says items are "permanently removed after 30 days" (`trash-empty-state.tsx:13`). Nothing in the server removes them, and they keep counting as stored.

**Fix:** Change the sentence now. Whether to build the clean-up is a separate decision.

### 7. Document previews show the middle of the page

**Critical · Layout · Every file card · evidence: seen · fix: a few lines**

The first page is cropped from its centre. A PDF with its title at the top shows a blank white card.

**Fix:** Align document previews to the top (`object-top`); keep photos centred.

### 8. Folder cards are huge on a phone

**Critical · Mobile · All, folder, Pinned · evidence: seen · fix: a small change**

Each folder takes about 380 px, almost all of it empty, so two fit on a screen.

**Fix:** A short row per folder under 640 px, or two columns.

### 9. Notification switches change nothing

**Important · Broken · Settings, Notifications · evidence: code · fix: a few lines**

All four switches are saved, but no code reads them when a notification is made, and there is no weekly email.

**Fix:** Label them "Not built yet", as AI & privacy does for its own, until they work.

### 10. The menu stays open after Lock or Favorite

**Important · Missing feedback · Card menu · evidence: seen · fix: a few lines**

The menu keeps all 12 items on screen after the action, so it looks as if nothing happened. Escape closes it.

**Fix:** Close it on select.

### 11. Lists and bullets lose their marks

**Important · Broken · Markdown page · evidence: seen · fix: a few lines**

Bulleted lists render with `list-style: none`, so items read as loose lines.

**Fix:** Restore the bullets inside `.markdown-stage`.

### 12. Pages without a title

**Important · Consistency · All, Favorites, Pinned · evidence: seen · fix: a few lines**

Favorites and Pinned start straight with cards. All is titled "all", lower case.

**Fix:** The heading Collections and the Gallery already use.

### 13. Storage is 15 GB and 16 GB on one page

**Important · Wording · Plan & billing, Storage, sidebar · evidence: seen · fix: a few lines**

The plan says 15 GB, the usage line says "27 MB / 16 GB". The same number of bytes is written two ways.

**Fix:** Use one way everywhere.

**27 Dec:** fixed. `formatSize` writes every size with 1 KB = 1024 bytes, the way plans are named and stored, so 15 GB reads 15 GB. The workspace page's own formatter and two more are gone. File sizes read a little smaller than before (2.1 MB is now 2 MB); the files didn't change.

### 14. Touch targets are small

**Important · Accessibility · Every page · evidence: measured · fix: a small change**

Header buttons are 36 px. In AI & privacy, 8 of 25 controls are under 24 px in one direction. 44 px is the usual phone size.

**Fix:** Enlarge the tappable area without changing the drawing.

**27 Dec:** unchanged, 8 of 24.

**27 Dec:** fixed. On a touch screen an invisible box around each small control takes the press (`touch-target` in `globals.css`), and everything is drawn as before. On ten pages at 390 px, header buttons, checkboxes, a card's menu and the settings switches now take 44 px. Controls in a tight row grow up and down only, so none covers its neighbour. Still shorter: tabs inside a track that scrolls sideways (38 px), and links that are cut to one line.

### 15. An empty Invitations page on a phone

**Important · Missing feedback · Invitations · evidence: seen · fix: a few lines**

Desktop says "No invitations received yet" in the right column. A phone hides that column, so the page is blank.

**Fix:** The same message now shows inside the list on a phone.

### 16. The file panel shows the PDF's inner title

**Important · Wording · File page, side panel · evidence: seen · fix: a few lines**

A file named "Bank statement.pdf" is headed "about:blank", the title stored inside the PDF.

**Fix:** The heading is the file's name, for a PDF and a Markdown file. The inner title has its own row. A song keeps its title.

### 17. Workspace pages are placeholders

**Important · Missing · Workspaces · evidence: seen · fix: a few lines**

`/workspaces` shows "Workspace Index Route". Most of the pages under it, Members and Recent included, are the same stub, and the workspace overview links to both.

**Fix:** Hide the links for now. Building the pages is its own project (personal stash first).

**27 Dec:** the workspace page itself is a design trial too: "3 layout variants, drag to reorder" on a fixed canvas that a phone shows half of.

### 18. Small slips

**Important · Cosmetic · Several · evidence: seen · fix: a few lines**

The search box on a phone shows the ⌘K key. "1 / 3" breaks into two lines in the PDF bar. The initials in the sidebar use a serif font.

**Fix:** Two are done. The search field in the header had already lost its key and Home's has now, and "1 / 3" stays on one line. Left: the initials (`user-menu.tsx` and `item-panel.tsx`, `font-sans` to `font-stashly`). They are in 12 comparison pictures of `visual.spec.ts`, which have to be replaced from a CI report in the same change.

### 19. A refused action says nothing

**Minor · Missing feedback · Cards, toolbar, new folder, share, collections · evidence: seen · fix: a day's work**

When the server refuses (no access, name taken), cards and the toolbar show nothing, the new-folder dialog closes as if it worked, and Collections replaces the whole page. Reproduced on 27 Dec: with write access taken away, Lock and Trash on a card were both answered 403 and the screen said nothing.

**Fix:** One inline message by the control that failed, with the text the server already sends. No toasts (owner's rule).

**27 Dec:** fixed. A card, the selection toolbar, the file page, the gallery's pin and a collection's menu show the server's reason beside the control that was pressed (`RefusalNote`, `useRefusal`), until the next press or Escape. New folder, Rename, Move, Add items and a collection's name window stay open with what was typed, and close only when the server says yes. A folder that refuses a dropped file says so itself. `/api/collections` answers a refusal instead of throwing it, which is what replaced the page. This also took the place of the "OK" window that Trash had. Not covered: Storage's "Empty bucket", the duplicates page and the notifications panel.

### 20. The phone header is crowded

**Minor · Mobile · Every page · evidence: seen · fix: a day's work**

Seven controls share one row. Search gets about 125 px and reads "Search yo…".

**Fix:** Keep menu, New, search and one "more" button. Move layout and colour mode into it.

### 21. The floating bar covers the text

**Minor · Layout · Markdown page · evidence: seen · fix: a small change**

The "4 headings" bar sits over the last lines on screen, and on desktop over the diagram.

**Fix:** Hide it while reading down, or reserve room for it at the bottom.

### 22. Search shows AI notices that contradict each other

**Minor · Wording · Search · evidence: seen · fix: a small change**

Without a usable GPU the page says "WebGPU available" and "WebGPU unavailable" together. On a phone the notices fill half the screen before any result.

**Fix:** Use `detectAiDevice()` for the badge and show one short notice.

### 23. The layout switch shows where it does nothing

**Minor · Consistency · Settings, Trash when empty, Storage, Shares when empty · evidence: seen · fix: a small change**

Grid and list buttons appear in the header of pages that have no layout.

**Fix:** Settings, Storage, Trash, Invitations and the AI pages no longer show it. Shares still does, because the switch is in its comparison pictures (`visual.spec.ts`), and so do the unfinished workspace pages and the 404 page.

### 24. Storage offers actions that don't exist

**Minor · Wording · Storage · evidence: seen · fix: a few lines**

Archive and Compress are always disabled, and "est. save 5%" is a fixed text, not a measurement (`storage.tsx:416-427`).

**Fix:** Both rows are gone until they are built, and so is an Export button that was always disabled. The made-up 5% broke the Data Honesty rule.

### 25. Low contrast in light mode

**Minor · Accessibility · AI roadmap, demo, Search, Invitations · evidence: measured · fix: a few lines**

Amber text on the AI roadmap is 1.9:1, "0 passages indexed" 3.5:1, the selected Invitations tab 3.9:1. Small text needs 4.5:1. On 27 Dec inline code on a Markdown page measured 4.0:1 as well.

**Fix:** Darker values for these states, through the tokens.

**27 Dec:** fixed. Fourteen pages were measured in both modes and no text is under 4.5:1. Status text on the AI roadmap uses the darker `-foreground` tokens that already existed, faded grey text is plain muted text, the selected Invitations tab has dark text with an indigo icon, and inline code is a step darker.

### 26. Half a settings tab on a phone

**Minor · Mobile · Settings · evidence: seen · fix: a small change**

The tab row is cut in the middle of a word ("earance") with no sign that it scrolls.

**Fix:** Fade the edge, or use a menu on a phone.

### 27. Page structure for screen readers

**Minor · Accessibility · All, folder, Favorites, Pinned, file page · evidence: measured · fix: a few lines**

These lists have no main heading, and the Markdown page has two `main` areas.

**27 Dec:** All, Favorites and Pinned have a heading since item 12. A folder still has none, and neither do file pages on a phone. Every page has two `main` areas, not only Markdown: `SidebarInset` (`ui/sidebar.tsx`) and `app-content.tsx` each draw one, one inside the other.

**Fix:** One `h1` and one `main` per page.

**27 Dec:** fixed. Every page has one `main` and one `h1`, checked on 21 pages at both sizes. Where the page shows its name another way (a folder's path, an empty list, a file), the heading is there for screen readers only. A Markdown document's own headings are left as they were written.

### 28. The 404 page has no way out

**Minor · Missing · 404 · evidence: seen · fix: a few lines**

It explains the problem and offers no button.

**Fix:** It has a "Back to my stash" button.

### 29. The current folder name is cut on a phone

**Minor · Mobile · File page, Settings · evidence: seen · fix: a day's work**

The trail reads "Docu / tide…" and "Demo… / Settings / P…".

**Fix:** Show only the current name on a phone; Back already covers the rest.

### 30. Practice pages can be opened by address

**Cosmetic · Consistency · `/stash/demo`, `/stash/ai/studio`, `/stash/videos` · evidence: seen · fix: a few lines**

None is linked. AI Studio shows an invented transcript and runs off the phone screen; Videos shows a blank page although the Gallery lists the videos.

**Fix:** Remove the first two from the build and send Videos to the Gallery.

### 31. Fully rounded corners are still in 32 files

**Cosmetic · Consistency · Several · evidence: code · fix: a day's work**

`rounded-full` breaks the owner's rule of 13 Nov. Some uses are round by design (dots, spinners).

**Fix:** Check each use; replace the ones that aren't meant to be round.

### 32. A Markdown page's lines are cut off on a phone

**Important · Mobile · Markdown page · evidence: measured · fix: a few lines**

One long word inside `code`, like a path, makes the whole page as wide as itself. At 390 px the text was 415 px wide in a 362 px frame, so the end of each line is cut off until you scroll sideways. Found on 27 Dec 2026 while fixing item 11.

**27 Dec:** code words were one of three causes. Tables and code blocks widened the page too, and breaking the words alone left it 485 px wide on one document and 923 px on another. The scroll area lays its content out as a table, which grows to its widest part.

**Fix:** The page is as wide as the screen, long words break, and a table scrolls sideways in its own box, as a code block does.

### 33. Preview and Download in a card's menu do nothing

**Critical · Broken · Card menu · evidence: seen · fix: a few lines**

Four of the twelve rows had nothing behind them, on a phone and on a desktop: Preview, Download, Copy and Details. A tap closed the menu and that was all. Download worked only from the selection bar and the file page.

**Fix:** Preview opens the item, as a tap on the card does. Download saves the file with the same code as the selection bar. It is off for a folder, which can't be downloaded yet.

### 34. Copy and Details in a card's menu do nothing

**Important · Broken · Card menu · evidence: seen · fix: a small change**

The other two rows of item 33 (`item-card-actions.tsx`). Nothing in the app makes a copy yet: `/api/items` has no such action. Details has a panel on the file page only.

**Fix:** The owner decides: hide both until they are built, or open the file page's panel from Details and build Copy as its own project.

**27 Dec:** the owner chose to hide both. The code stays: see [Hidden until connected](#hidden-until-connected).

### 35. The share dialog makes links nobody can open

**Important · Broken · Share dialog · evidence: seen · fix: a few lines**

"Can upload" on a folder, and any link to a collection, make a link that answers "This kind of link can't be opened yet". "Can edit" promises "Edit and comment"; the page it opens only shows and downloads the file.

**Fix:** Hide "Can upload" and links to collections until those pages exist, and say what "Can edit" really gives.

**27 Dec:** the owner chose to hide both kinds. The code stays: see [Hidden until connected](#hidden-until-connected). Links made earlier are unchanged. No button makes a link to a collection today: only a pinned collection's card had Share, and no button pins one. The "Can edit" wording is still open.

### 36. Trash and Shares are blank in list view

**Critical · Broken · Trash, Shares · evidence: seen · fix: a few lines**

Item 4 on the two pages it left out: with `?layout=list`, a Trash or a Shares page with items in it drew nothing.

**Fix:** Both always show cards, and Trash has no layout switch any more (item 23). A real list for Trash is a feature of its own: its folders open inside Trash, not where the list's links go.

### 37. The notifications panel runs off a phone

**Critical · Mobile · Header · evidence: measured · fix: a few lines**

The panel was 448 px wide on a 390 px screen, so "Mark all read" and the end of each line were off the screen.

**Fix:** It is never wider than the screen.

### 38. The Move window cuts off the arrow into a folder

**Critical · Mobile · Move · evidence: seen · fix: a few lines**

One long folder name widened every row, and the arrow that opens a folder was cut off. Subfolders were hard to reach on a phone. Same cause as item 32.

**Fix:** The row is as wide as the window and the name is shortened.

### 39. Browser tabs don't say which page they are

**Minor · Consistency · Most pages · evidence: seen · fix: a small change**

A folder, a file, Favorites, Storage and most other pages are all titled "Stashly", so open tabs and the browser's history look alike. The Gallery's tab showed the account's id and the path; that part is fixed.

**Fix:** Name the page or the file in the title, in one form everywhere. Three forms are in use now.

### 40. Workspace addresses that don't exist

**Cosmetic · Wording · New workspace, workspace page · evidence: seen · fix: a few lines**

The dialog shows "stashly.app/ws/" before the name, and the workspace page shows "stashly.app/" and the name. The app has no such address.

**Fix:** Remove both until short addresses exist.

### 41. A failed upload gives its reason only on hover

**Minor · Missing feedback · New panel · evidence: seen · fix: a small change**

The row says "Failed" beside an empty square. The reason is a tooltip on that word, which a touch screen never shows, and there is no "Try again".

**Fix:** Show the reason in the row. A retry button is a separate decision.

**27 Dec:** fixed. The reason is in the row, up to two lines, and the row is taller for it. A signed-out upload says to sign in again instead of naming an address. There is still no "Try again": that is a separate decision.

### 42. Small slips, second round

**Minor · Cosmetic · Sign-in, Storage · evidence: seen · fix: a few lines**

At 390 px "Microsoft" touches the edge of its sign-in button, and the last two columns of Storage's "By type" table are off to the right with no sign that it scrolls.

**Fix:** Two small ones.

### 43. "Add to collection" shows the error screen after a lost request

**Minor · Broken · Selection toolbar, file page · evidence: code · fix: a small change**

The list of collections is loaded from the Collections page's own address, not from `/api/` (`app/hooks/useCollectionOptions.ts`). When that request gets no answer, `keepPageOnLostReply` takes it for a move to another page and shows the error screen. The same effect asks again whenever it is idle without data, so an empty answer would repeat with no pause. Parked by the owner on 24 Dec.

**Fix:** Give the menu an `/api/collections` list to load, and load it once each time it opens.
