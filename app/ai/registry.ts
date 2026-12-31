/**
 * The one place that lists the AI features. Adding a feature is one import and
 * one entry in `aiFeatures`; removing it is deleting those two lines and its
 * folder.
 *
 * The pure helpers (`createRegistry`, `selectFeatures`, `featureJobKey`) take
 * the list as an argument so tests can pass their own.
 */
import { getAiGates, type AiGates } from '@/machines/indexing/ai-gates'
import type { AiFeature, AiFeatureTarget } from './feature'
import { captionFeature } from './features/caption'
import { earmarkFeature } from './features/earmark'
import { echoFeature } from './features/echo'
import { ocrFeature } from './features/ocr'
import { parallaxFeature } from './features/parallax'
import { transcribeFeature } from './features/transcribe'
import { tripwireFeature } from './features/tripwire'

/** Every feature the app runs, in the order their jobs are queued. */
export const aiFeatures: readonly AiFeature[] = createRegistry([captionFeature, ocrFeature, tripwireFeature, parallaxFeature, echoFeature, earmarkFeature, transcribeFeature])

/**
 * Checks a feature list and returns it frozen.
 *
 * @throws On a duplicate id: two features sharing a job key would silently
 *   replace each other's running job.
 */
export function createRegistry(features: readonly AiFeature[]): readonly AiFeature[] {
  const seen = new Set<string>()
  for (const feature of features) {
    if (seen.has(feature.id)) {
      throw new Error(`Duplicate AI feature id "${feature.id}"`)
    }
    seen.add(feature.id)
  }
  return Object.freeze([...features])
}

/**
 * The features that should run for a file: those whose switch is on (or that
 * have none), that aren't `manualOnly`, and whose `appliesTo` says yes. A feature that throws in
 * `appliesTo` is skipped rather than blocking the others.
 *
 * @param gates - Defaults to the tab's current switches.
 */
export function selectFeatures(
  features: readonly AiFeature[],
  target: AiFeatureTarget,
  gates: Readonly<AiGates> = getAiGates()
): AiFeature[] {
  return features.filter((feature) => {
    if (feature.manualOnly) return false
    if (feature.gate && !gates[feature.gate]) return false
    try {
      return feature.appliesTo(target)
    } catch (error) {
      console.error('[ai] appliesTo threw', feature.id, error)
      return false
    }
  })
}

/**
 * The features that offer a button for a file: `manual` is set and
 * `appliesTo` says yes. The AI & privacy switch is ignored on purpose: that
 * switch governs automatic runs, and a button press is an explicit request.
 */
export function manualFeatures(
  features: readonly AiFeature[],
  target: AiFeatureTarget
): AiFeature[] {
  return features.filter((feature) => {
    if (!feature.manual) return false
    try {
      return feature.appliesTo(target)
    } catch (error) {
      console.error('[ai] appliesTo threw', feature.id, error)
      return false
    }
  })
}

/**
 * The features that run when an item is about to be shared: `share` is set
 * and the feature's switch is on (or it has none). There is no `appliesTo`
 * check: the file isn't in memory at share time, so each `share.run` decides
 * from what the server stored whether it has anything to say.
 *
 * Planned, not wired yet: no runtime code calls this. The share dialog runs
 * Tripwire through `useTripwireScan`, which also runs the exact detectors
 * when the switch is off, where this filter drops the feature. See `share`
 * in `feature.ts` for what wiring it needs.
 *
 * @param gates - Defaults to the tab's current switches.
 */
export function shareFeatures(
  features: readonly AiFeature[],
  gates: Readonly<AiGates> = getAiGates()
): AiFeature[] {
  return features.filter((feature) => feature.share && (!feature.gate || gates[feature.gate]))
}

/** The queue key of a feature's job for an item: one running job per pair. */
export function featureJobKey(feature: AiFeature, itemId: string): string {
  return `${feature.id}-${itemId}`
}
