# Deploy

Infrastructure for running Stashly on Fly.io. Stand these up **in order** —
each step produces the connection details the next one needs.

| # | Component | Dir | Produces |
| --- | --- | --- | --- |
| 1 | **Postgres** (unmanaged Fly Postgres, pgvector) | [`postgres/`](./postgres/README.md) | `DIRECT_DATABASE_URL` + `DB_*` creds |
| 2 | **PgBouncer** (transaction pooling, private) | [`pgbouncer/`](./pgbouncer/README.md) | `stashly-pgbouncer.flycast:6432` |
| 3 | **Main app** (set secrets, deploy) | repo root ([below](#main-app)) | — |

## Connection topology

```
main app ──DATABASE_URL──────▶ stashly-pgbouncer.flycast:6432 ──▶ stashly-postgres.flycast:5432
   │                                                                        ▲
   └──DIRECT_DATABASE_URL───────────────────────────────────────────────────┘
        (LISTEN client + Prisma migrations only — bypass the pooler)
```

- **`DATABASE_URL`** → PgBouncer. All normal queries; high multiplexing so a
  burst of concurrent requests can't exhaust Postgres connections.
- **`DIRECT_DATABASE_URL`** → Postgres directly. The session-pinned `LISTEN`
  client (`app/.server/notification-events.ts`) and migrations (`prisma.config.ts`),
  both of which break under transaction pooling. Falls back to `DATABASE_URL`
  when unset, so local dev needs neither the pooler nor this var.

## Main app

Built from the repo-root `Dockerfile` and deployed with the repo-root
`fly.toml`. The image runs as a non-root user on port **8080**.

1. Create the app once: `fly apps create stashly`.
2. Set the secrets. They're read with `process.env` across `app/`, `server/` and `server.js`:

   | Secret | Used for |
   | --- | --- |
   | `DATABASE_URL` | All queries, through PgBouncer (`stashly-pgbouncer.flycast:6432`) |
   | `DIRECT_DATABASE_URL` | Migrations and the `LISTEN` client, going straight to Postgres |
   | `BETTER_AUTH_SECRET`, `SESSION_SECRET` | Sessions. `SESSION_SECRET` signs the `color-scheme` and `last-account` cookies; **the server refuses to boot without it** (`cookieSecret()` in `app/.server/env.ts`) |
   | `BETTER_AUTH_URL` | The public origin, e.g. `https://stashly.fly.dev`. Better Auth reads it itself, not through `process.env` in our code. Without it Better Auth warns at boot and takes the origin from each request, which can break OAuth callbacks and redirects |
   | `GITHUB_CLIENT_ID`/`_SECRET`, `GOOGLE_CLIENT_ID`/`_SECRET`, `MICROSOFT_CLIENT_ID`/`_SECRET` | OAuth sign-in |
   | `AWS_ACCESS_KEY`, `AWS_SECRET_KEY`, `AWS_REGION`, `AWS_ENDPOINT_URL` | Tigris object storage |
   | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Billing and the `/api/stripe` webhook. **The server can't boot without `STRIPE_SECRET_KEY`:** `app/.server/stripe.ts` creates the client when the module loads, and every request 500s |
   | `EMAIL_SERVICE_URL`, `EMAIL_SERVICE_TOKEN` | Outgoing email |
   | `METRICS_TOKEN` | `/api/metrics`, which 404s without it |
   | `DATABASE_POOL_MAX`, `DATABASE_POOL_TIMEOUT_MS` | Optional pool tuning |

   ```sh
   fly secrets set DATABASE_URL=... DIRECT_DATABASE_URL=... --app stashly
   ```
3. Deploy with `fly deploy`. Before any machine is replaced, `release_command` runs
   `prisma migrate deploy` in a temporary machine, and a failing migration
   aborts the deploy. CI's `docker` job builds this same image on every push
   and checks that it boots and answers `/api/health`, which is also Fly's
   health check.

## Preview app

`https://stashly-preview.fly.dev` is one shared copy of the app that shows the
last push to `main` or to a pull request (`fly.preview.toml`,
`.github/workflows/preview.yml`). A pull request is deployed merged with `main`.
It has its own database, `stashly_preview`, on `stashly-postgres`, and its own
login, which has no rights on production's tables. It connects to Postgres
directly, because PgBouncer is set up for one database.

First time, all doable from a phone:

1. **Fly token.** Create an organization token in the Fly dashboard, for the
   organization that owns `stashly-postgres`, and save it as the repository
   secret `FLY_API_TOKEN` (GitHub → Settings → Secrets and variables → Actions).
2. **Setup.** GitHub → Actions → Preview → Run workflow, with `setup` ticked. It
   creates the app, the database, its login and every secret except GitHub's,
   then deploys. Storage uses the repository's Tigris keys (CI's), and Stripe gets
   a placeholder, so billing doesn't work until you replace it.
3. **GitHub sign-in.** GitHub → Settings → Developer settings → OAuth Apps → New.
   Homepage `https://stashly-preview.fly.dev`, callback
   `https://stashly-preview.fly.dev/api/auth/callback/github`. Use a new OAuth app
   rather than production's: an OAuth app has one callback URL.
4. **Secrets.** In the Fly dashboard, on `stashly-preview` → Secrets, add the
   GitHub pair. The others are optional replacements for what setup filled in:

   | Secret | Value |
   | --- | --- |
   | `AWS_ACCESS_KEY`, `AWS_SECRET_KEY` | Tigris keys, preferably a pair made for the preview |
   | `STRIPE_SECRET_KEY` | A **test** key (`sk_test_…`), never the live one |
   | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | From the OAuth app in step 3 |

5. **Error reports.** Two keys from the Vinktar project. Without them the preview
   deploys as usual, and the workflow run says what is missing.

   | Key | Where | Value |
   | --- | --- | --- |
   | `VINKTAR_KEY` | Secret on the Fly app | The project's write key (`vnk_pk_…`). Without it nothing that breaks is recorded. Reports are filed under the environment `staging` (`fly.preview.toml`) |
   | `VINKTAR_CLI_KEY` | GitHub repository secret, beside `FLY_API_TOKEN` | A key with the "cli" scope (`vnk_sk_…`). It uploads the source maps during the build, so a stack trace names our files instead of minified ones |

6. **Deploy.** Run the workflow again without `setup`, or push to a pull request.

Only GitHub sign-in works there. Anyone with the address and a GitHub account can
sign up, as in production. The database keeps every migration it was given, so a
pull request that edits a migration it already deployed needs that database
recreated.

## Observability

The app exposes `GET /api/metrics` (Prometheus text; `app/.server/metrics.ts`),
guarded by `METRICS_TOKEN` — with the token unset the route **404s in
production**, so set it before scraping. Gauges include `stashly_db_pool_total`
/ `_idle` / `_waiting` (sampled from the owned `pg.Pool` in `app/.server/db.ts`),
`stashly_sse_connections`, and `stashly_eventloop_lag_seconds_*`. To scrape with
Fly's managed Prometheus, add to the main app's `fly.toml`:

```toml
[metrics]
  port = 8080
  path = "/api/metrics"
```

Rationale and the metric catalog: [`../docs/notifications-sse.md`](../docs/notifications-sse.md)
→ _Operations: metrics & connection pooling_.
