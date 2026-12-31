# Tasks

> What is open, one line each. The registers decide, and every line links to its full entry:
> [Tech Debt](docs/tech-debt.md), [UI Debt](docs/ui-debt.md), and the [Roadmap](docs/roadmap.md#next-features-and-ideas) for features.
> Change the register first, then the line here (skill `task-management`). Finished before 27 Dec 2026: [tasks-done.md](docs/tasks-done.md).

## Active

- [ ] **The initials in the sidebar use the wrong font** · [UI Debt 18](docs/ui-debt.md#18-small-slips)
- [ ] **Workspace pages are placeholders** — hide the links until they are built · [UI Debt 17](docs/ui-debt.md#17-workspace-pages-are-placeholders)
- [ ] **The phone header is crowded** · [UI Debt 20](docs/ui-debt.md#20-the-phone-header-is-crowded)
- [ ] **The floating bar covers the text of a Markdown page** · [UI Debt 21](docs/ui-debt.md#21-the-floating-bar-covers-the-text)
- [ ] **Search shows AI notices that contradict each other** · [UI Debt 22](docs/ui-debt.md#22-search-shows-ai-notices-that-contradict-each-other)
- [ ] **Shares shows the layout switch when it is empty** · [UI Debt 23](docs/ui-debt.md#23-the-layout-switch-shows-where-it-does-nothing)
- [ ] **Browser tabs don't say which page they are** · [UI Debt 39](docs/ui-debt.md#39-browser-tabs-dont-say-which-page-they-are)
- [ ] **The item panel may still cover the file** — needs a look in a browser, then the accessibility item can close · [Tech Debt 10](docs/tech-debt.md#10-ui-accessibility-and-responsive-debt)
- [ ] **Half a settings tab on a phone** · [UI Debt 26](docs/ui-debt.md#26-half-a-settings-tab-on-a-phone)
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
- [ ] **A quick second change in the share window may be undone** — not proven yet; reproduce it first · [Tech Debt 124](docs/tech-debt.md#124-a-change-made-while-the-share-window-saves-may-be-undone)
- [ ] **Echo highlights each word as it is read** — must be done sometime · [Roadmap F1](docs/roadmap.md#f1-echo-highlights-each-word-as-it-is-read)
- [ ] **Transcribe audio and video from Home** · [Roadmap F2](docs/roadmap.md#f2-transcribe-audio-and-video-from-home)

## Waiting On

- [ ] **The first real deploy to Fly** — the app and its secrets · [Tech Debt 2](docs/tech-debt.md#2-deploy-path-is-broken-and-runs-an-end-of-life-node)
- [ ] **Drop the throwaway database `stashly_p51`** — the owner's word · [Tech Debt 109](docs/tech-debt.md#109-the-throwaway-database-stashly_p51-is-still-on-the-dev-server)
- [ ] **Clean up old test users and uploads** — only when the owner asks · [Tech Debt 117](docs/tech-debt.md#117-old-test-users-and-uploads-are-still-in-the-dev-data)
- [ ] **A database login that can't drop tables** — the owner's word; the locks of 27 Dec don't stop SQL that hides itself · [Tech Debt 120](docs/tech-debt.md#120-sql-that-hides-itself-can-still-empty-a-database)
- [ ] **Keep an open folder smooth while thousands of files land in it** — the owner's yes to showing the first 200 and the rest behind Load More · [Tech Debt 123](docs/tech-debt.md#123-an-upload-draws-a-card-for-every-file-in-the-open-folder)
- [ ] **Word search is slow in a drive with a lot of text** — the owner's yes: the fix can change the order of results · [Tech Debt 125](docs/tech-debt.md#125-word-search-reads-every-files-whole-text)
- [ ] **Delete the old home overview code** — the owner's word · [Tech Debt 118](docs/tech-debt.md#118-the-old-home-overview-is-unused-code)
- [ ] **A design for select-all past phase 1** — a proposal to the owner before any code · [Tech Debt 108](docs/tech-debt.md#108-select-all-has-no-design-past-phase-1)
- [ ] **Comments and shares in Home's "Needs you"** — a schema change the owner approves · [Roadmap F3](docs/roadmap.md#f3-comments-and-shares-in-homes-needs-you)

## Someday

- [ ] **Copy and Details in a card's menu** — hidden until connected · [UI Debt 34](docs/ui-debt.md#34-copy-and-details-in-a-cards-menu-do-nothing)
- [ ] **Upload links and links to a collection** — hidden until connected · [UI Debt 35](docs/ui-debt.md#35-the-share-dialog-makes-links-nobody-can-open)
- [ ] **The Stripe webhook saves nothing** — before paid plans go live · [Tech Debt 19](docs/tech-debt.md#19-the-stripe-webhook-acknowledges-events-and-saves-nothing)
- [ ] **"Add to collection" shows the error screen after a lost request** — parked by the owner · [UI Debt 43](docs/ui-debt.md#43-add-to-collection-shows-the-error-screen-after-a-lost-request)
- [ ] **Workspace pages, workspace uploads and doubled API addresses** — after the personal stash · [Tech Debt 17](docs/tech-debt.md#17-unfinished-migrations-left-in-place)
- [ ] **A large user's activity feed sorts its whole history** — when a feed grows · [Tech Debt 57](docs/tech-debt.md#57-a-large-users-activity-feed-sorts-its-whole-history)
- [ ] **Page loaders repeat their cursor and filter code** · [Tech Debt 119](docs/tech-debt.md#119-page-loaders-repeat-their-cursor-and-filter-code)
- [ ] **One table for short addresses** · [Roadmap F4](docs/roadmap.md#f4-one-table-for-short-addresses)
