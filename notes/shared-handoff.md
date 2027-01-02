# This shared handoff itself
Updated: 2026-12-27T14:34Z · [session](https://claude.ai/code/session_014kBKiskYzQbdLLMEdXxLJ6)
Status: finished and in use since 27 Dec (#68); the backup fix is merged too (#75, 1f6205da)
Next: nothing planned; change the script only when a session reports a problem with it

## Done
- The `handoff` branch, the script, the privacy check, the hooks, the skill and a section in `CLAUDE.md`, with 25 tests in CI.
- Seen in real use on 27 Dec: other sessions read and saved notes, and a hook backed up the unpushed code of one (#62) by itself. A fresh clone restored it.
- #75: a session that had just merged `main` backed up all of main's files too, close to the size limit. Those files are now only named and fetched again on a restore.

## Left
- Branches made before #75 get that fix only after merging `main` in. It matters most for #62, whose backup is large.
- Not seen yet: the hook that shows the handoff at the start of a brand-new session.

## Decided by the owner
- One fixed handoff in the repo for every session, kept outside the session's own files. Nothing personal in it, ever. (27 Dec)
