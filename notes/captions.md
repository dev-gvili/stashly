# Captions: the first photo in a fresh browser got none
Updated: 2026-12-27T20:36Z · [session](https://claude.ai/code/session_014kBKivuqfY81YjekxqtY6X)
Status: fixed as far as we can tell (#67, on main); passed on real uploads on 27 Dec; nothing is waiting
Next: nothing planned; if a first photo gets no caption again, record the model downloads, the caption worker's messages and page reloads
PR: #67

## Done
- Captions run for new uploads (#61, merged).
- #67: a silent model download restarts after 30 s, and a caption worker that is silent for 3 minutes is ended. Three of its four new tests fail on the old code.
- Real run on `main` (593acadc) in headless Chrome 159 on an Intel gen-12lp GPU, 27 Dec. Empty profile: first JPEG captioned in 50.7 s, second in 39.7 s. Model already stored: 28.5 s and 26.2 s. An SVG and an upload with the switch off got none, as intended. No caption worker errors.
- The leftovers of the 26 and 27 Dec runs are removed: the test user, its 27 items and bucket, the scratch copy and the Chrome profiles.

## Left
- The cause on 26 Dec is likely (a stalled download), not proven: the 357 MB download didn't stall on 27 Dec, so #67's restart has only been seen working in tests.
- Not checked in a browser: a description typed before the caption arrives is kept.
- Three users from the same E2E setup (the shared other user and the two visual ones) are still in the dev database. The next E2E teardown removes them.

## Dead ends
- CI can't test this: its browser has no WebGPU.
- A dev-server page reload as the cause: Vite 8.3.8 with the main packages finds the SVG worker's package late, but sends no reload. Not tried with the whole app.
- #61 as the cause: the older caption path has the same missing time limit.
