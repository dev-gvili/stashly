import type { SoundSearchState } from '@/hooks/useSoundSearch'
import { formatSize } from '@/utils/formaters'
import { MatchGroup } from './match-group'
import { SoundEvidenceCard } from './sound-evidence-card'

const STAGE_LABEL = {
  text: 'Getting sound search ready',
  translator: 'Getting the Hebrew translator ready for sound search',
} as const

/** Whether a sound search has files to show. */
export function hasSoundResults(
  state: SoundSearchState
): state is Extract<SoundSearchState, { status: 'ready' }> {
  return state.status === 'ready' && state.results.length > 0
}

/**
 * The "Sounds like" group of the search page (Earmark): files whose audio
 * sounds like the query, one card per file with its closest moments. It runs
 * beside the text search on every query, so it shows nothing unless it has
 * something: no heading while it reads, none for no match.
 *
 * The one thing it says on its own is a first-time model download, so a
 * search that seems slow has a reason on screen; the model stays in the
 * browser after that.
 */
export function SoundSearchResults({ state }: { state: SoundSearchState }) {
  if (state.status === 'reading') {
    const download = state.download
    if (!download || download.total <= 0 || download.loaded >= download.total)
      return null
    return (
      <p
        role="status"
        className="font-stashly text-muted-foreground text-sm tabular-nums"
      >
        {STAGE_LABEL[download.stage]}:{' '}
        {formatSize('byte', 'unit', download.loaded)} of{' '}
        {formatSize('byte', 'unit', download.total)}. This happens once.
      </p>
    )
  }

  if (state.status === 'error') {
    return (
      <p role="status" className="font-stashly text-muted-foreground text-sm">
        Couldn’t search by sound: {state.message}
      </p>
    )
  }

  if (!hasSoundResults(state)) return null

  return (
    <div className="flex flex-col gap-2">
      <MatchGroup kind="sound" count={state.results.length}>
        {state.results.map((match) => (
          <SoundEvidenceCard key={match.itemId} match={match} />
        ))}
      </MatchGroup>
      {/* What the model read, when it read a translation, so a surprising
          result can be explained. */}
      {state.english && (
        <p className="font-stashly text-muted-foreground text-xs">
          Listened for “<span className="text-foreground">{state.english}</span>
          ”, translated from Hebrew.
        </p>
      )}
    </div>
  )
}
