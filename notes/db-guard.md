# A database login that cannot drop a table
Updated: 2026-12-27T22:49Z · [session](https://claude.ai/code/session_014kBKisS3FtpmjB42GsmHdS)
Status: #84 is on main; no real database uses the login yet
Next: ask the owner about the switch once a dev database exists again; it is a yes of its own
Branch: main
PR: #84

## Done
- The locks (#82) and the login (#84) are on main. CI runs the app and every test on the login: 2,980 unit and 244 E2E tests green.
- main's first run on #84 failed on time limits only (a 22,000-item trash, and a test bucket Tigris was slow to delete); the second run of the same commit passed. The login was measured and is not slower.

## Left
- The switch: what changes and how to undo it is in `docs/database-safety.md`, "The app's own login" (tech-debt item 120).
- The approval question of the hook was not seen in a real session yet.
- The 22,000-item trash test needs about 19 s in CI against a 20 s limit, so a slow runner can turn any PR red.

## Decided by the owner
- Anything that resets, migrates or drops waits for their approval, live data included. (27 Dec)
- The preview and its daily copies stay as they are. (28 Dec)
