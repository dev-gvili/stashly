# `app/ai/`: in-browser AI features

Everything here runs in the browser. The server only stores what a feature saves
and the `DerivedArtifact` row that says it ran. For the GPU queue, the model
workers, OCR engines and measured numbers, load the `stashly-ai-inference` skill.

## What a feature is

A feature is one folder, `features/<id>/`, whose `index.ts` exports one
`defineAiFeature({...})` (the contract is `feature.ts`). It is listed once in
`registry.ts`. The queue, the item panel and the backfill run it without
naming it.

| Feature    | Switch (`gate`) | After an upload, by default                           | Also runs from                                                         |
| ---------- | --------------- | ----------------------------------------------------- | ---------------------------------------------------------------------- |
| `caption`  | `caption`       | this feature (registry)                               | the item panel button, backfill                                        |
| `ocr`      | `index`         | this feature (registry)                               | backfill                                                               |
| `tripwire` | `shareScan`     | nothing: it scans at share time only                  | the share dialog (`useTripwireScan` calls `runTripwire`), backfill     |
| `parallax` | none            | nothing                                               | the "Depth map" button only (`manualOnly`)                             |
| `echo`     | none            | nothing                                               | the "Listen" button only (`manualOnly`)                                |
| `earmark`  | `soundSearch`   | this feature (registry)                               | the "Index sounds" button, backfill                                    |
| `transcribe` | none          | nothing                                               | the "Transcribe" button only, with `stashly:speech` on (`preview`)     |

The upload column is `DEFAULT_REGISTRY_FEATURES` (`registry-switch.ts`); the
`stashly:ai-registry` switch can change it in one browser.

## How a run starts

- **After an upload**, `deferFollowUps` in
  `machines/indexing/indexing-queue.machine.ts` asks `selectFeatures`
  (`registry.ts`): switch on, not `manualOnly`, `appliesTo` true. It then keeps
  only the ids that `isRegistryFeatureEnabled` allows (`registry-switch.ts`, a
  temporary developer switch in localStorage). With nothing stored, that is
  `DEFAULT_REGISTRY_FEATURES`, so a feature missing from it gets no upload run yet, whatever the table above says.
- **A button**: `manualFeatures` lists the buttons for an item
  (`components/core-components/ai-actions.tsx`), and `useAiFeature` calls
  `runFeatureNow` (`machines/indexing/client.ts`). A button ignores the switch,
  because the person asked for the run.
- **The share dialog**: `useTripwireScan` (`hooks/useTripwireScan.ts`) shows
  Tripwire's stored scan, or calls `runTripwire` at `interactive` priority, with
  the model only when `shareScan` is on. Not through the indexing queue, and
  not through `shareFeatures`, which nothing calls yet.
- **The idle backfill**: `useAiBackfill` runs `drainBackfill` (`backfill.ts`)
  on files saved earlier that have no current `DerivedArtifact`. It follows the
  switch and never downloads a model.

Upload, button and backfill runs all go through the indexing queue's deferred
lane, and each is one `featureMachine` (`feature.machine.ts`).

## Adding a feature

1. **Folder**: `features/<id>/index.ts` with `defineAiFeature`. The id starts with a letter and holds lower-case letters, digits and single dashes. Put the work in `run.ts` and
   any `/api/items` calls in `api.ts`, like the existing features.
2. **Registry**: import it in `registry.ts` and add it to `aiFeatures`. The
   list's order is the queue and backfill order.
3. **Models**: declare every file it loads in `models`, each an `AiModelSpec`
   pinned to a 40-character commit, with `bytes` and `sha256` (`models.ts`).
   Load them through `model-cache.ts` (`loadModelFile`, or `withVerifiedFiles`
   for transformers.js), never with a bare `fetch` or `caches.open`.
4. **Switch**: `gate` is an `AiGates` key (`machines/indexing/ai-gates.ts`).
   A new switch is also a `UserPreference` column, `AI_PREF_COLUMNS` in
   `.server/settings-actions.ts`, `aiPrefKeys` in `schemas/api.schemas.ts` and a
   row in `components/settings/ai-settings.tsx`. The column is a schema change,
   which needs the owner's approval first.
5. **Results**: every saved result leaves a `DerivedArtifact` row with the
   model files that ran. Send `madeBy` (`results.ts`) with a save the server
   records itself, or call `recordResult` for work the browser finishes alone.
   Add the id to `AI_RESULT_VERSIONS`, and raise its number when old results
   should be made again.
6. **Writes**: retry server writes inside `run` with `retryAsync` (`retry.ts`).
   Don't retry a model call: one that failed once won't succeed on a second try.
7. **Backfill** (optional): declare `backfill`, and add the server's condition
   to `BACKFILL_WORK` in `.server/derived-artifact-actions.ts`.
8. **Not for everyone yet**: `preview: true` keeps its models out of Settings.
   Have `appliesTo` read a developer switch, as `transcribe` does.
9. **Failures**: add the id to `AI_FEATURES` and `DEGRADED_STAGES` in
   `utils/report-degraded.ts`, so a failed run is counted.
10. **Tests**: `features/<id>/__tests__/` for the feature, and
   `__tests__/registry.test.ts` covers the list.

## Files

| File                                    | What it holds                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `feature.ts`                            | The `AiFeature` contract and `defineAiFeature`                                                          |
| `registry.ts`                           | The feature list, `selectFeatures`, `manualFeatures`, `shareFeatures`                                   |
| `registry-switch.ts`                    | The temporary `stashly:ai-registry` switch between the registry and the legacy caption and OCR machines |
| `feature.machine.ts`                    | The one machine that runs any feature                                                                   |
| `feature-state.ts`, `model-progress.ts` | What a button shows while a run downloads and works                                                     |
| `backfill.ts`                           | The idle backfill over files saved earlier                                                              |
| `models.ts`, `capabilities.ts`          | Model declarations, and what this browser's GPU can run                                                 |
| `model-cache.ts`, `model-library.ts`    | The checked model cache, and Settings' view of it                                                       |
| `embedding-model.ts`                    | The search embedder, which isn't a feature                                                              |
| `results.ts`, `retry.ts`                | `madeBy`, `recordResult`, `retryAsync`                                                                  |
| `roadmap/`                              | The AI roadmap page's catalogue                                                                         |
