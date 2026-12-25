# Postgres on Fly.io

The database Stashly runs on. Provisioned as an **unmanaged Fly Postgres** app
so it pairs cleanly with the standalone PgBouncer pooler (`../pgbouncer/`) —
you own the cluster and front it yourself.

> **Order of operations:** create this Postgres **first**, then the PgBouncer
> app, then point the main app at both. See [`../README.md`](../README.md).

## ⚠️ pgvector is required

Stashly's Prisma schema declares:

```prisma
datasource db {
  provider   = "postgresql"
  extensions = [vector, pg_trgm]
}
```

So migrations run `CREATE EXTENSION vector` (pgvector) and `pg_trgm`.

- **`pg_trgm`** ships with Postgres `contrib` — always available.
- **`vector`** (pgvector) must be **built into the Postgres image**. The stock
  `flyio/postgres-flex` image does **not** guarantee it. Verify before relying
  on it (step 3); if `CREATE EXTENSION vector` fails, use the
  [custom-image path](#pgvector-not-in-the-image) below.

## 1. Create the cluster

```bash
fly postgres create \
  --name stashly-postgres \
  --region iad \
  --initial-cluster-size 1 \
  --vm-size shared-cpu-1x \
  --volume-size 10
```

Fly prints the **superuser connection details** once — store them in your secret
manager immediately; they are not shown again.

> For HA, use `--initial-cluster-size 2` (or 3). The primary is reachable at
> `stashly-postgres.flycast:5432`, which routes writes to the leader.

## 2. Create the app database + role

Open a psql shell on the cluster:

```bash
fly postgres connect --app stashly-postgres
```

Then, as superuser:

```sql
CREATE ROLE stashly WITH LOGIN PASSWORD '<strong-password>';
CREATE DATABASE stashly OWNER stashly;
```

## 3. Enable extensions (and verify pgvector)

```bash
fly postgres connect --app stashly-postgres --database stashly
```

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS vector;   -- fails if pgvector isn't in the image
```

If the `vector` line errors, jump to [pgvector not in the image](#pgvector-not-in-the-image).

> The migration also needs the role to create extensions. Since `stashly` owns
> the database, the `CREATE EXTENSION` in migrations will run under it; if you
> prefer, pre-create the extensions here as superuser (as above) and the
> migration's `CREATE EXTENSION IF NOT EXISTS` becomes a no-op.

## 4. Connection strings

Both point at **this** cluster (PgBouncer sits in front for normal queries):

| Variable | Value |
| --- | --- |
| `DIRECT_DATABASE_URL` | `postgres://stashly:<password>@stashly-postgres.flycast:5432/stashly?sslmode=disable` |
| PgBouncer `DB_*` secrets | `DB_HOST=stashly-postgres.flycast`, `DB_NAME=stashly`, `DB_USER=stashly`, `DB_PASSWORD=<password>` |

`sslmode=disable` is correct here — traffic over Fly's private 6PN network is
already WireGuard-encrypted, and unmanaged Fly Postgres runs without TLS.

Feed these into the PgBouncer app and the main app per
[`../pgbouncer/README.md`](../pgbouncer/README.md). `DATABASE_URL` on the main
app points at PgBouncer (`stashly-pgbouncer.flycast:6432`), **not** here.

## 5. Run migrations

Migrations must use the **direct** URL (they run DDL + advisory locks that a
transaction pooler breaks). `prisma.config.ts` already prefers
`DIRECT_DATABASE_URL`:

```bash
DIRECT_DATABASE_URL="postgres://stashly:<password>@stashly-postgres.flycast:5432/stashly?sslmode=disable" \
  pnpm prisma migrate deploy
```

Run this from somewhere on the Fly private network (e.g. `fly ssh console` on
the main app, or a `fly proxy` tunnel) so `.flycast` resolves.

## 6. Connection budget

Check the cluster's ceiling with `SHOW max_connections;` and size everything
under it:

- **PgBouncer** opens up to `DEFAULT_POOL_SIZE` (`25` in `../pgbouncer/fly.toml`)
  server connections **per machine, per user/db pair**.
- The **`LISTEN` client** holds one long-lived direct session per app machine.
  It is what consumes the `pg_notify('notifications', …)` emitted by the
  `notification_change_notify` trigger on `Notification`, so it must reach
  Postgres directly — never through the pooler.
- **Migrations** take a further direct session plus an advisory lock.

Watch `stashly_db_pool_waiting` on `/api/metrics` (see [`../README.md`](../README.md)
→ Observability) — a non-zero value means the app side is queueing for
connections.

## 7. Memory on a 256 MB machine

The machine above has 256 MB, and Postgres's defaults don't fit in it: on
25 Dec 2026 six connections pushed it into waiting on memory, a query took 14 s
and all six were cut off. Give it swap and settings of its own size:

```bash
fly machine update <machine id> --app stashly-postgres --swap-size 512
```

```sql
ALTER SYSTEM SET max_connections = 60;
ALTER SYSTEM SET jit = off;
ALTER SYSTEM SET maintenance_work_mem = '16MB';
ALTER SYSTEM SET autovacuum_max_workers = 1;
ALTER SYSTEM SET max_parallel_workers_per_gather = 0;
ALTER SYSTEM SET effective_cache_size = '128MB';
```

Restart Postgres to apply them. The same six connections then finished in 7 s,
with the slowest query at 0.11 s. Keep `max_connections` at 100 or lower: the
storage limit's safety margin counts on it (`stashly_charge_upload()`).

---

## pgvector not in the image

The stock `flyio/postgres-flex` image ships Postgres, contrib, repmgr and PostGIS,
but not pgvector, so `CREATE EXTENSION vector` fails on a fresh cluster.
[`Dockerfile`](./Dockerfile) adds it as the `postgresql-<major>-pgvector` package
from the apt.postgresql.org repository the image already carries.

Build it with the postgres app's **own** config: a plain `fly deploy` from the repo
root reads the main app's `fly.toml` (its HTTP service and `prisma migrate deploy`
release command). Then swap each machine's image in place, which keeps its volume,
env and secrets:

```sh
fly image show --app stashly-postgres          # note the tag, e.g. 18.1
cd deploy/postgres                             # config save writes ./fly.toml
fly config save --app stashly-postgres
fly deploy --dockerfile Dockerfile --build-arg PG_FLEX_TAG=18.1 \
  --build-only --push --image-label pgvector
fly machine list --app stashly-postgres        # machine ids
fly machine update <machine-id> --app stashly-postgres \
  --image registry.fly.io/stashly-postgres:pgvector --yes
```

`deploy/postgres/fly.toml` is a snapshot of the postgres app's live config: don't
commit it, re-save it the next time.

The tag must be the one the cluster already runs: a different Postgres major
can't open the existing data volume. With several machines, update the
replicas first and the primary last. Then re-run step 3.

> **Alternative:** Fly **Managed Postgres (MPG)** advertises pgvector support and
> avoids the custom-image maintenance. Trade-off: with MPG you typically use its
> own connection endpoint rather than fronting it with your own PgBouncer app —
> confirm the pooling model fits before switching. Verify pgvector availability
> for your MPG plan first.
