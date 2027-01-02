# Upload: no freeze with 10,000 files
Updated: 2027-01-02T15:32Z · [session](https://claude.ai/code/session_014kBKisPN1sdQd2WGbadN3T)

Status: 93 and 94 are on main. 95 (the memory fix) has main in it; every check runs on both together.
Next: merge 95 once its checks and main's preview deploy are green (the owner said yes, 2 Jan); then an answer on tech debt 123.
Branch: claude/upload-no-freeze-od34hy

## Done

- A file is only listed when added; it is prepared when it gets one of the 100 slots, ten per page
  turn (`startWaitingFiles`). The manager keeps counts and ids; nothing walks the list per event.
- 10,000 picked files: longest stall 41 s before, 0.6 to 1.2 s after, which is Chrome's own list of
  the files. At a quarter speed 171 s before, 2.4 to 3.3 s after. Whole upload 506 s, now 442 s.
- A dragged folder's files are opened 50 at a time: a 2.9 s stall gone.
- New rows are shown in groups in an open folder: 1,000 files 228 s, now about 42 s.
- Guards: `upload-many-files.test.ts`, `tests/e2e/upload-many-files.spec.ts`.
- Merges cleanly with main and with claude/speech-tinyasr-9dh1us (checked 31 Dec).
- Memory (1 Jan, pull request 95, tech debt 126): the "7% more" compared an app that had read 591 files
  with one that had read all 10,000. Both kept every file's text until the tab closed: finished machines
  were never stopped, and waiting embed jobs carried the text. Fixed: 10,000 files peak at 504 to 625 MB,
  940 to 1,045 on main; whole upload 449 and 444 s against 460 and 454; no new stalls.
- Fewer files at once on a weak phone: 10 instead of 100 saves about 40 MB of 390 and is slower. Keep 100.
- Pause, resume, cancel and a picked folder are now tested in a real browser. No retry button exists.

## Left

- Tech debt 123: an open folder draws a card for every file. Drawing 200 and leaving the rest to
  Load More removes the last stalls; built, measured and reverted (7ff6ffc1), because it is visible.
- 10,000 loose files dragged in: about 1.9 s, the browser's hand-over during the drop event.
