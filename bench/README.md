Throwaway measuring code for the 10,000-file upload (tech debt: the page freezes on a huge drop).
It runs on GitHub's test computer from `.github/workflows/measure-upload.yml` and leaves this
branch before review. Real: the built app and server, Postgres, Chromium, the files and the upload
calls. A stand-in: storage (it counts and drops the bytes, 40 ms an answer) and the line's speed.
