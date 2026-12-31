---
name: ui-verify
description: Use to verify a UI change in the browser in light and dark mode before calling it done or pushing — "/ui-verify <url>", "check this in the browser", "verify the UI". Delegates to the ui-verifier subagent. Stashly repo.
---

# UI verify

CLAUDE.md → UI Verification: a UI change is not done until it has been seen rendering correctly in both themes.

**Core principle: measure the live DOM, don't infer from the source.** Stale Tailwind CSS has caused false negatives, and a signed-in-as-another-account browser answers 403 that looks like a bug.

## Steps

1. Give the `ui-verifier` subagent: the URL(s) (the dev server is on port 80; never start or restart one), and what the change should look like (new classes, text, elements, states). It returns a pass/fail table and one `VERDICT:` line, with no screenshots.
2. For a change built from a design, also run `mockup-diff-auditor` with the design source.
3. Act on the verdict:
   - **pass**: say what was checked (both themes, console, class resolution, account) and that is the evidence.
   - **fail**: fix the first failing check, re-run only that URL.
   - **blocked** (sign-in, pane issues, wrong account): say so explicitly and **don't push**. Ask the owner to sign in to the MCP Chrome; browser verification doesn't need a session for static checks (`http://localhost/auth/sign-in` loads the same stylesheet), but an authenticated page does.
4. A "Tailwind class not applying" result is usually a stale stylesheet: hard reload (Ctrl+Shift+R) before changing any code.

## Measuring and other traps

- **Tailwind v4 + Vite stale CSS**: a *newly introduced* class string (`lg:grid-cols-7`, `md:col-span-2`) can HMR into the DOM before the regenerated stylesheet lands, so the page renders as if the class doesn't exist — a `col-span-N` child then manufactures implicit auto-width columns and the layout looks broken. Confirm the class actually resolves before rewriting working markup; the fix is a hard reload (Ctrl+Shift+R), not a code change.
- For UI changes, verify in the browser via the chrome-devtools MCP (or playwright MCP) before declaring done — both require Chrome installed.
- Browser verification doesn't need a session: chrome-devtools MCP opens a fresh unauthenticated Chrome, but `http://localhost/auth/sign-in` loads the same stylesheet. Append a throwaway `div` with the classes and read `getComputedStyle` to prove a Tailwind class resolves, or inject a mock grid there to measure geometry (column widths, row count, card sizes) before and after a layout change. **To verify a real authenticated page, ask the user to sign in to the MCP Chrome** — they can, and it turns inference into measurement.
- Measuring in the browser: `performance.getEntriesByType('resource')` caps at **250 entries** and drops the rest with no warning — call `performance.setResourceTimingBufferSize()` in `navigate_page`'s `initScript` first. To count Web Worker boots, patch `window.Worker` there too; counting network requests is inference, counting constructions is fact.
- MCP Chrome may be signed in as a **different account** than the URL's `:me` — `meMiddleware` then answers 403, which looks like a bug. Check `fetch('/api/auth/get-session')` → `user.id` before debugging a 403.
- Detecting a hung tab: in `initScript`, write `Date.now()` to `localStorage` every 250 ms (plus a rolling log of long tasks/errors); read it from a **second same-origin tab** — a stale heartbeat is a frozen main thread. Note the second tab arms its own once-per-tab background work (embedding backfill).

## Report

Pages checked, theme(s), console errors, and the verdict. If nothing was seen rendering, say "unverified".
