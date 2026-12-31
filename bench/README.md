# Throwaway: what reading files costs an upload, in a real browser

Never merged. `run.mjs` drives real Chromium against the built app, with a storage stand-in and a
shaped uplink (`net.mjs`), and reads text beside the upload with the real MPNet model on the
processor (one thread, as the app would run it). `.github/workflows/measure.yml` runs it on GitHub.
No repository secret, no real storage, a database that lives only for the run.
