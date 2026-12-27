# Stashly UI debt register

*Every page, phone and desktop, dark and light · 25 Dec 2026*

## Summary

**20 open items:** 7 important · 11 minor · 2 cosmetic. Items 9 to 12 were fixed on 27 Dec 2026, and all eight critical items on 26 Dec 2026: 2, 3, 4, 5 and 7 in [#60](https://github.com/dev-gvili/stashly/pull/60), 1, 6 and 8 in [#63](https://github.com/dev-gvili/stashly/pull/63); their details below describe what was found. The owner decides the order of the rest.

The app looks good on a desktop. The phone is where it broke most: file cards lost their menu, list view was blank, and pages touched the edge of the screen (all three fixed). The other pattern is controls that promise something that isn't there: two storage actions (share links, the trash clean-up text and the notification switches are fixed).

**Not covered:** iPhone Safari, a real phone (Chromium at phone size was used), sign-in and onboarding, uploads in progress, a full Trash, workspaces with content, right-to-left text, and a browser with a working GPU.

## How it was checked

The production build with a demo account: 43 real files in seven folders. 35 pages were opened at 390 and 1440 px, in dark and light, 140 views in all. Each view was measured (overflow, size of controls, contrast, names for screen readers). Every page was then looked at in phone-dark and desktop-light screenshots. Menus and dialogs were clicked through with scripts.

**Evidence** says how each item is known. *Seen*: on screen. *Measured*: a number from the page. *Code*: read in the code, not reproduced.

## How it is scored

**Priority = (Bother + Reach) × (6 − Effort)**, each 1 to 5. *Bother* is how much it hurts when you meet it, *Reach* how many people meet it, *Effort* how big the fix is. 32 and up is critical, 25 to 31 important, 16 to 24 minor, below that cosmetic. A cheap fix scores high on purpose. The numbers are a judgement: change any of them and the order follows.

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
| 13 | Storage is 15 GB and 16 GB on one page | Wording | Plan & billing, Storage, sidebar | 2 | 4 | 1 | 30 | Important | Open |
| 14 | Touch targets are small | Accessibility | Every page | 2 | 5 | 2 | 28 | Important | Open |
| 15 | An empty Invitations page on a phone | Missing feedback | Invitations | 3 | 2 | 1 | 25 | Important | Open |
| 16 | The file panel shows the PDF's inner title | Wording | File page, side panel | 2 | 3 | 1 | 25 | Important | Open |
| 17 | Workspace pages are placeholders | Missing | Workspaces | 4 | 1 | 1 | 25 | Important | Open |
| 18 | Small slips | Cosmetic | Several | 1 | 4 | 1 | 25 | Important | Open |
| 19 | A refused action says nothing | Missing feedback | Cards, toolbar, new folder, share, collections | 4 | 4 | 3 | 24 | Minor | Open |
| 20 | The phone header is crowded | Mobile | Every page | 3 | 5 | 3 | 24 | Minor | Open |
| 21 | The floating bar covers the text | Layout | Markdown page | 3 | 3 | 2 | 24 | Minor | Open |
| 22 | Search shows AI notices that contradict each other | Wording | Search | 3 | 3 | 2 | 24 | Minor | Open |
| 23 | The layout switch shows where it does nothing | Consistency | Settings, Trash when empty, Storage, Shares when empty | 2 | 4 | 2 | 24 | Minor | Open |
| 24 | Storage offers actions that don't exist | Wording | Storage | 2 | 2 | 1 | 20 | Minor | Open |
| 25 | Low contrast in light mode | Accessibility | AI roadmap, demo, Search, Invitations | 2 | 2 | 1 | 20 | Minor | Open |
| 26 | Half a settings tab on a phone | Mobile | Settings | 2 | 3 | 2 | 20 | Minor | Open |
| 27 | Page structure for screen readers | Accessibility | All, folder, Favorites, Pinned, file page | 2 | 2 | 1 | 20 | Minor | Open |
| 28 | The 404 page has no way out | Missing | 404 | 2 | 2 | 1 | 20 | Minor | Open |
| 29 | The current folder name is cut on a phone | Mobile | File page, Settings | 2 | 4 | 3 | 18 | Minor | Open |
| 30 | Practice pages can be opened by address | Consistency | `/stash/demo`, `/stash/ai/studio`, `/stash/videos` | 2 | 1 | 1 | 15 | Cosmetic | Open |
| 31 | Fully rounded corners are still in 32 files | Consistency | Several | 1 | 3 | 3 | 12 | Cosmetic | Open |
| 32 | A long word in code cuts the text on a phone | Mobile | Markdown page | 3 | 3 | 1 | 30 | Important | Open |

## Details

![Phone: folder cards, the same folder in list view, and a PDF whose preview is blank](images/ui-debt/ui-debt-phone-folders.webp)
*Left to right: folder cards at 390 px, the same folder in list view, and a document preview cropped to blank.*

![Phone: search notices, empty invitations, Markdown page](images/ui-debt/ui-debt-phone-pages.webp)
*Left to right: search notices before any result, Invitations with no message, Markdown without bullets and with the bar over the table.*

### 1. A share link opens nothing

**Critical · Broken · Share dialog · evidence: code · fix: a few lines**

The dialog creates and copies `/s/<id>` (`share-dialog.tsx:176`), but `app/routes.ts` has no such page. `docs/sharing-and-invitations.md` says so too.

**Fix:** Until the page exists, say in the dialog that links aren't available yet, or hide that part. The effort counts only this; building the page is its own project.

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

### 14. Touch targets are small

**Important · Accessibility · Every page · evidence: measured · fix: a small change**

Header buttons are 36 px. In AI & privacy, 8 of 25 controls are under 24 px in one direction. 44 px is the usual phone size.

**Fix:** Enlarge the tappable area without changing the drawing.

### 15. An empty Invitations page on a phone

**Important · Missing feedback · Invitations · evidence: seen · fix: a few lines**

Desktop says "No invitations received yet" in the right column. A phone hides that column, so the page is blank.

**Fix:** Show the same message inside the list.

### 16. The file panel shows the PDF's inner title

**Important · Wording · File page, side panel · evidence: seen · fix: a few lines**

A file named "Bank statement.pdf" is headed "about:blank", the title stored inside the PDF.

**Fix:** Use the file's name as the heading. The inner title already has its own row.

### 17. Workspace pages are placeholders

**Important · Missing · Workspaces · evidence: seen · fix: a few lines**

`/workspaces` shows "Workspace Index Route". Most of the pages under it, Members and Recent included, are the same stub, and the workspace overview links to both.

**Fix:** Hide the links for now. Building the pages is its own project (personal stash first).

### 18. Small slips

**Important · Cosmetic · Several · evidence: seen · fix: a few lines**

The search box on a phone shows the ⌘K key. "1 / 3" breaks into two lines in the PDF bar. The initials in the sidebar use a serif font.

**Fix:** Three one-line fixes.

### 19. A refused action says nothing

**Minor · Missing feedback · Cards, toolbar, new folder, share, collections · evidence: code · fix: a day's work**

When the server refuses (no access, name taken), cards and the toolbar show nothing, the new-folder dialog closes as if it worked, and Collections replaces the whole page. Read in the code during the 25 Dec error-message review, not reproduced on screen.

**Fix:** One inline message by the control that failed, with the text the server already sends. No toasts (owner's rule).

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

**Fix:** Show it only on pages that support it.

### 24. Storage offers actions that don't exist

**Minor · Wording · Storage · evidence: seen · fix: a few lines**

Archive and Compress are always disabled, and "est. save 5%" is a fixed text, not a measurement (`storage.tsx:416-427`).

**Fix:** Remove both rows until they are built. The made-up 5% breaks the Data Honesty rule.

### 25. Low contrast in light mode

**Minor · Accessibility · AI roadmap, demo, Search, Invitations · evidence: measured · fix: a few lines**

Amber text on the AI roadmap is 1.9:1, "0 passages indexed" 3.5:1, the selected Invitations tab 3.9:1. Small text needs 4.5:1.

**Fix:** Darker values for these states, through the tokens.

### 26. Half a settings tab on a phone

**Minor · Mobile · Settings · evidence: seen · fix: a small change**

The tab row is cut in the middle of a word ("earance") with no sign that it scrolls.

**Fix:** Fade the edge, or use a menu on a phone.

### 27. Page structure for screen readers

**Minor · Accessibility · All, folder, Favorites, Pinned, file page · evidence: measured · fix: a few lines**

These lists have no main heading, and the Markdown page has two `main` areas.

**Fix:** One `h1` and one `main` per page. Comes free with the page titles above.

### 28. The 404 page has no way out

**Minor · Missing · 404 · evidence: seen · fix: a few lines**

It explains the problem and offers no button.

**Fix:** A "Back to my stash" button.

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

### 32. A long word in code cuts the text on a phone

**Important · Mobile · Markdown page · evidence: measured · fix: a few lines**

One long word inside `code`, like a path, makes the whole page as wide as itself. At 390 px the text was 415 px wide in a 362 px frame, so the end of each line is cut off until you scroll sideways. Found on 27 Dec 2026 while fixing item 11.

**Fix:** Let inline code break (`overflow-wrap: anywhere`) inside `.markdown-stage`.
