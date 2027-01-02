# Three small fixes from 27 Dec, and what they leave open
Updated: 2026-12-27T14:36Z · [session](https://claude.ai/code/session_014kBKitvnAWSBRwfV3xxqee)
Status: all merged (#72 version sizes, #74 move origins, #76 subscription actors)
Next: when #62 takes `main` in, resolve `app/routes/api/items.ts` by keeping main's side

## Done
- #72: restoring a version, and making, listing or reading one with a size, no longer answers 500.
- #74: a move from several folders records the folder each file left (tech-debt item 112). It is commit fd246d4f from #62, unchanged, on its own.
- #76: the actors in `subscription.actors.ts` call `/api/subscription` with what it takes, and `update_plan` no longer answers 500. Nothing imports them yet.

## Left
- A restore brings back no file contents: `restoreVersion` only updates `updatedAt`, and the route never saves contents. No component calls the route. Ask the owner before building version history.
- `logEventActor` can't work: the route has no intent for it, and its `SubscriptionHistory` type doesn't exist. Build it with billing, or remove it if the owner agrees.
- Changing to a plan id that doesn't exist answers with Prisma's raw error text, not "plan not found": `findStoragePlanById` throws before `updateSubscriptionPlan` can check. Not fixed.

## Decided by the owner
- Only the move history fix goes to `main` for now, not all of #62. (27 Dec)
