# Tasks

> What is open, one line each. The registers decide, and every line links to its full entry:
> [Tech Debt](docs/tech-debt.md), [UI Debt](docs/ui-debt.md), and the [Roadmap](docs/roadmap.md#next-features-and-ideas) for features.
> Change the register first, then the line here (skill `task-management`). Finished before 27 Dec 2026: [tasks-done.md](docs/tasks-done.md).

## Active

- [ ] **Copy and Details in a card's menu do nothing** · [UI Debt 34](docs/ui-debt.md#34-copy-and-details-in-a-cards-menu-do-nothing)
- [ ] **The share dialog makes links nobody can open** · [UI Debt 35](docs/ui-debt.md#35-the-share-dialog-makes-links-nobody-can-open)
- [ ] **Storage is written as 15 GB and 16 GB on one page** · [UI Debt 13](docs/ui-debt.md#13-storage-is-15-gb-and-16-gb-on-one-page)
- [ ] **Buttons are small to tap on a phone** · [UI Debt 14](docs/ui-debt.md#14-touch-targets-are-small)
- [ ] **The initials in the sidebar use the wrong font** · [UI Debt 18](docs/ui-debt.md#18-small-slips)
- [ ] **Workspace pages are placeholders** — hide the links until they are built · [UI Debt 17](docs/ui-debt.md#17-workspace-pages-are-placeholders)
- [ ] **A refused action says nothing** · [UI Debt 19](docs/ui-debt.md#19-a-refused-action-says-nothing)
- [ ] **The phone header is crowded** · [UI Debt 20](docs/ui-debt.md#20-the-phone-header-is-crowded)
- [ ] **The floating bar covers the text of a Markdown page** · [UI Debt 21](docs/ui-debt.md#21-the-floating-bar-covers-the-text)
- [ ] **Search shows AI notices that contradict each other** · [UI Debt 22](docs/ui-debt.md#22-search-shows-ai-notices-that-contradict-each-other)
- [ ] **Shares shows the layout switch when it is empty** · [UI Debt 23](docs/ui-debt.md#23-the-layout-switch-shows-where-it-does-nothing)
- [ ] **Browser tabs don't say which page they are** · [UI Debt 39](docs/ui-debt.md#39-browser-tabs-dont-say-which-page-they-are)
- [ ] **A failed upload gives its reason only on hover** · [UI Debt 41](docs/ui-debt.md#41-a-failed-upload-gives-its-reason-only-on-hover)
- [ ] **The item panel may still cover the file** — needs a look in a browser, then the accessibility item can close · [Tech Debt 10](docs/tech-debt.md#10-ui-accessibility-and-responsive-debt)
- [ ] **Low contrast in light mode** · [UI Debt 25](docs/ui-debt.md#25-low-contrast-in-light-mode)
- [ ] **Half a settings tab on a phone** · [UI Debt 26](docs/ui-debt.md#26-half-a-settings-tab-on-a-phone)
- [ ] **Pages have no single heading and main area for screen readers** · [UI Debt 27](docs/ui-debt.md#27-page-structure-for-screen-readers)
- [ ] **Small slips on Sign-in and Storage** · [UI Debt 42](docs/ui-debt.md#42-small-slips-second-round)
- [ ] **Some quotas may still count uploads that never got a row** · [Tech Debt 114](docs/tech-debt.md#114-some-quotas-may-still-count-uploads-that-never-got-a-row)
- [ ] **Deleting a folder waits on storage** · [Tech Debt 115](docs/tech-debt.md#115-deleting-a-folder-waits-on-storage)
- [ ] **Try a real new-account sign-up** — the session cache has only unit tests there · [Tech Debt 116](docs/tech-debt.md#116-a-real-new-account-sign-up-was-never-tried-with-the-session-cache)
- [ ] **The current folder name is cut on a phone** · [UI Debt 29](docs/ui-debt.md#29-the-current-folder-name-is-cut-on-a-phone)
- [ ] **Tests are missing where the risk is** — quota, routes and components · [Tech Debt 13](docs/tech-debt.md#13-tests-are-missing-where-the-risk-is)
- [ ] **An unknown `?layout=` in Trash answers 500** · [Tech Debt 113](docs/tech-debt.md#113-an-unknown-layout-in-trash-answers-500)
- [ ] **Practice pages can be opened by address** · [UI Debt 30](docs/ui-debt.md#30-practice-pages-can-be-opened-by-address)
- [ ] **Workspace addresses that don't exist** · [UI Debt 40](docs/ui-debt.md#40-workspace-addresses-that-dont-exist)
- [ ] **Overlapping UI primitives** — 5 files still import `@radix-ui/*` · [Tech Debt 16](docs/tech-debt.md#16-overlapping-ui-primitives)
- [ ] **Fully rounded corners are still in 32 files** · [UI Debt 31](docs/ui-debt.md#31-fully-rounded-corners-are-still-in-32-files)
- [ ] **Echo highlights each word as it is read** — must be done sometime · [Roadmap F1](docs/roadmap.md#f1-echo-highlights-each-word-as-it-is-read)
- [ ] **Transcribe audio and video from Home** · [Roadmap F2](docs/roadmap.md#f2-transcribe-audio-and-video-from-home)

## Waiting On

- [ ] **The first real deploy to Fly** — the app and its secrets · [Tech Debt 2](docs/tech-debt.md#2-deploy-path-is-broken-and-runs-an-end-of-life-node)
- [ ] **Drop the throwaway database `stashly_p51`** — the owner's word · [Tech Debt 109](docs/tech-debt.md#109-the-throwaway-database-stashly_p51-is-still-on-the-dev-server)
- [ ] **Clean up old test users and uploads** — only when the owner asks · [Tech Debt 117](docs/tech-debt.md#117-old-test-users-and-uploads-are-still-in-the-dev-data)
- [ ] **A server that just started can lose its first database connection** — about ten preview deploys with the fix, then a look in Vinktar · [Tech Debt 121](docs/tech-debt.md#121-a-server-that-just-started-can-lose-its-first-database-connection)
- [ ] **A database login that can't drop tables** — the owner's word; the locks of 27 Dec don't stop SQL that hides itself · [Tech Debt 120](docs/tech-debt.md#120-sql-that-hides-itself-can-still-empty-a-database)
- [ ] **Delete the old home overview code** — the owner's word · [Tech Debt 118](docs/tech-debt.md#118-the-old-home-overview-is-unused-code)
- [ ] **A design for select-all past phase 1** — a proposal to the owner before any code · [Tech Debt 108](docs/tech-debt.md#108-select-all-has-no-design-past-phase-1)
- [ ] **Comments and shares in Home's "Needs you"** — a schema change the owner approves · [Roadmap F3](docs/roadmap.md#f3-comments-and-shares-in-homes-needs-you)

## Someday

- [ ] **The Stripe webhook saves nothing** — before paid plans go live · [Tech Debt 19](docs/tech-debt.md#19-the-stripe-webhook-acknowledges-events-and-saves-nothing)
- [ ] **"Add to collection" shows the error screen after a lost request** — parked by the owner · [UI Debt 43](docs/ui-debt.md#43-add-to-collection-shows-the-error-screen-after-a-lost-request)
- [ ] **Workspace pages, workspace uploads and doubled API addresses** — after the personal stash · [Tech Debt 17](docs/tech-debt.md#17-unfinished-migrations-left-in-place)
- [ ] **A large user's activity feed sorts its whole history** — when a feed grows · [Tech Debt 57](docs/tech-debt.md#57-a-large-users-activity-feed-sorts-its-whole-history)
- [ ] **Page loaders repeat their cursor and filter code** · [Tech Debt 119](docs/tech-debt.md#119-page-loaders-repeat-their-cursor-and-filter-code)
- [ ] **One table for short addresses** · [Roadmap F4](docs/roadmap.md#f4-one-table-for-short-addresses)
