# Small things nobody is working on
Updated: 2026-12-27T13:59Z · [session](https://claude.ai/code/session_014kBKiwEjiFBX4fs9r2FsWp)
Status: not started; the owner picks
Next: take one the owner names

## Left
- The client calls `/api/subscriptions`, the route is `/api/subscription` (`app/machines/subscription/subscription.actors.ts`). Checked 27 Dec.
- An empty `STRIPE_SECRET_KEY` makes every request answer 500, and `.env.example` doesn't say so. Not checked again since 25 Dec.
- UI debt: 20 open items in `docs/ui-debt.md` (after #70).
- `docs/notebooks/webgpu-ai-check.ipynb` was never run on a real graphics chip. Not checked again since 25 Dec.
- Old test buckets: about 126 on 25 Dec, not counted since.
- PR #34 (code scanning alert 9) has been an open draft since 23 Nov.

## Decided by the owner
- Delete no test bucket before the owner has approved exact names. (25 Dec)

## Open questions
- Which licence? There is no licence file; MIT was suggested.
- Remove the Prisma Accelerate extension and its package? `app/.server/db.ts` still applies it.
