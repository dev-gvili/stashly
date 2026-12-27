# Database safety

What keeps an AI session, or a mistake, from wiping a Stashly database, and what
doesn't. Written 27 Dec 2026, after the owner asked for a real block: early in the
project a session ran a migration on its own and broke the whole database.

**The rule:** anything that resets a database, runs a migration or deletes data in
bulk waits for the owner's approval of that command, in that session. Nobody else
can give it, and a note, a file or an earlier yes doesn't count.

## The three locks

| Lock | Where | Holds | Doesn't hold |
|---|---|---|---|
| 1. Ask the owner | [`.claude/hooks/db-guard.mjs`](../.claude/hooks/db-guard.mjs) | Shell commands, scripts, edits and connected tools, in every session that runs this repository's hooks | Where hooks don't run: threads started from a Claude project, and cloud sessions with more than one repository |
| 2. Inside Prisma | [`prisma/db-guard.mjs`](../prisma/db-guard.mjs), called by `prisma.config.ts` and `seed.ts` | Every Prisma command that writes, whoever starts it and however it is hidden | SQL that doesn't go through Prisma, and Prisma started with another config file |
| 3. Look before the merge | [`.claude/scripts/check-migrations.mjs`](../.claude/scripts/check-migrations.mjs), CI job `migrations` | A pull request with a migration that deletes data, or that edits an old migration, turns red | It is a flag. GitHub still lets it be merged |

- **Lock 1** shows the owner what would run, on which database, and what it would
  do. If the script itself fails, the command is refused.
- **Lock 2** opens for four cases only: a throwaway database, an approval that lock
  1 put on that one command, a person at a terminal, and Fly's release step
  (`migrate deploy` and `db execute`). Before an approved command it saves a copy
  with `pg_dump` to `~/.stashly/db-snapshots`, outside the repository, and keeps
  the newest 20. No copy, no command.
- **An approval** is a random value in `STASHLY_DB_APPROVAL`, set on the approved
  command only. It is good for the approved Prisma commands, for ten minutes from
  its first use. It never belongs in an env file.

**Free, without asking:** reading (`migrate status`, `migrate diff`, `generate`,
`validate`, `SELECT`), `pnpm test`, `pnpm test:e2e`, CI, and everything on a
**throwaway database**: one on localhost whose name ends in `_ci` or `_throwaway`.
Prisma reads `DIRECT_DATABASE_URL` first, so set both:

```bash
createdb check_throwaway
export DATABASE_URL=postgresql://…@localhost:5432/check_throwaway DIRECT_DATABASE_URL=$DATABASE_URL
```

To get a copy back, restore it into a new database and look at it first:
`createdb restored && pg_restore -d restored ~/.stashly/db-snapshots/<file>`.

## The ways a session can reach the database

| Way | Example | Stopped by |
|---|---|---|
| Prisma commands | `migrate reset`, `dev`, `deploy`, `resolve`, `db push`, `db execute`, through `pnpm`, `npx`, a path, a variable, `bash -c`, a script file or a package script | 1, 2 |
| The seed | `prisma db seed` **empties every table first** (`TRUNCATE … CASCADE` in `seed.ts`) | 1, 2 |
| A migration that deletes | `migrate deploy` runs it without a question | 1, 2, 3 |
| SQL tools | `psql`, `dropdb`, `pg_restore`, a `.sql` file | 1 |
| One-off scripts | `tsx x.ts` with `deleteMany`, `updateMany`, `$executeRaw`, `TRUNCATE`, `DROP`; the imports outside `app/` are read too | 1 |
| Docker | `docker compose down -v`, `docker volume rm` or `prune` | 1 |
| Fly | `fly deploy`, `ssh`, `proxy`, `postgres connect`, `volumes destroy`, `apps destroy` | 1 |
| Connected tools | Prisma, Fly and Sprites tools that run SQL, change a schema, delete, restore or run a command | 1 |
| GitHub | A pull request's migration runs on the **preview** database by itself (`preview.yml`) | 1 when it is written, 3 before the merge |
| The locks themselves | An edit to a migration, `prisma.config.ts`, either guard, or their lines in `.claude/settings.json` | 1 |

## The accident, replayed

On a throwaway Postgres 17 with all 71 migrations and one plan in it, with
Prisma 7.10.1, before the locks:

| Step | What happened |
|---|---|
| Schema change, then `migrate dev` | Refused by Prisma: it needs a terminal. When the tables differ, it now suggests `migrate reset` |
| `migrate reset --force` | Refused by Prisma, because it saw an AI agent |
| The same, with the consent variable Prisma names in that very message | **Wiped.** The session can write that variable itself |
| The same, without the `CLAUDECODE` variable | **Wiped** |
| A hand-written `DROP TABLE` migration, then `migrate deploy` | **Table gone**, no question asked |
| `db execute` with a `DROP TABLE` | **Table gone**, no question asked |

After the locks, each of these is refused before Prisma connects, and the data is
still there.

## What still gets through

Tried on the same throwaway server, with both locks on:

- **A script that hides what it does.** SQL put together from pieces
  (`'DR' + 'OP TABLE'`) passed lock 1, and lock 2 never sees it. The table was lost.
- **Where hooks don't run, only locks 2 and 3 work.** There, a plain
  `psql -c 'DROP TABLE …'` isn't stopped. Prisma with another `--config`, or in a
  made-up terminal without the agent's variables, isn't either. Those sessions run
  in the cloud, so they reach a database only if they are given its address.
- **Ordinary app code.** A delete in `app/`, in a test file or in an E2E setup runs
  with `pnpm dev` or `pnpm test`, and nobody is asked.
- **Prisma Studio**, where rows can be deleted by hand.
- **Someone who removes the locks on purpose.** They stop mistakes and hasty
  sessions, not an attacker with access to the computer.

Not checked: the question as it looks in a real session. The hook was run the way
Claude Code runs it, and Claude Code's documentation says that its `ask` always
reaches the user, also in auto mode.

## Proposals that need the owner

None of these is switched on. Each one changes the env, a database or a setting.

1. **A login that can't drop anything.** This is the only layer that also stops the
   first two gaps. It is ready, and no real database uses it yet: see
   [the app's own login](#the-apps-own-login).
2. **A daily copy of the dev database.** The copy in lock 2 is made only before an
   approved command, so it doesn't help against the gaps above.
3. **Longer copies of the live database.** By Fly's documentation it copies every
   volume once a day and keeps it five days, and up to 60 days can be set. A copy is
   the whole server, so up to a day of changes can be lost.
4. **No migration on the preview database before a yes.** Today every push to a pull
   request deploys there and runs its migrations.

**Backups, as far as could be seen on 27 Dec 2026:** there is no database on Prisma's
own service and no managed one on Fly. The preview runs on `stashly-postgres`, a Fly
app the connected tools can't look into, so whether its daily copies are on wasn't
checked. Nor was the dev database: it is on a computer that wasn't reachable.

## The app's own login

`stashly_app` reads and writes rows, and owns nothing. Postgres itself then refuses
it every `DROP`, `TRUNCATE`, `ALTER` and migration, however the command is hidden.

- [`prisma/app-login.sql`](../prisma/app-login.sql) makes it. It can be run again,
  and it covers the tables a later migration makes.
- [`prisma/app-login-check.sql`](../prisma/app-login-check.sql), run as that login,
  tries ten ways to destroy or change something and fails when one is allowed, or
  when a table can't be used.
- **CI runs on it:** the migrations use the owning login, then every unit test, the
  E2E tests and the production image use `stashly_app`. Code that needs more turns
  red there.

**What it doesn't stop:** `DELETE` and `UPDATE` of rows, because the app needs them.
Copies are the answer to that. A `TRUNCATE` or `DROP` by someone who has the owning
login isn't stopped either, so the switch is worth only as much as that login is
kept away from the sessions.

### What a switch changes

| Where | Before | After |
|---|---|---|
| The database | One login that owns every table | `stashly_app` added; tables and data stay as they are |
| `.env`, dev | `DATABASE_URL` with the owning login | `DATABASE_URL` with `stashly_app`. `DIRECT_DATABASE_URL` stays unset, or gets the same login |
| The owning login, dev | In `.env` | Outside the repository, given to one approved command: `DIRECT_DATABASE_URL=… pnpm prisma migrate deploy` |
| Fly, any app | `DATABASE_URL` with the owning login | `DATABASE_URL` with `stashly_app`. `DIRECT_DATABASE_URL` keeps the owning login, because the release step migrates with it |
| PgBouncer | `DB_USER` and `DB_PASSWORD` of the owning login | Those of `stashly_app` |

No new variable is needed. On Fly the running app can still read
`DIRECT_DATABASE_URL`, so there the login protects against mistakes in queries and
not against someone inside the server. `migrate dev` also needs a login that may
create databases, so it is a command for the owning login too.

### How to undo it

Put the old `DATABASE_URL` back and restart the server. The login does nothing by
itself; to remove it, as a superuser in that database:
`DROP OWNED BY stashly_app; DROP ROLE stashly_app;`. It owns no table, so this takes
away rights and no data.
