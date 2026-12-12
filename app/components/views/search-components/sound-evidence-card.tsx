import { useEffect, useMemo, useState } from 'react'
import { FileCardDetail } from '@/components/core-components/file-card-variants'
import { formatClock } from '@/utils/formaters'
import {
  soundLinkSearch,
  soundMarkers,
  soundPercent,
} from '@/utils/search-evidence'
import { cn } from '@/utils/styles'
import type { SoundMatch } from '@/types/stash.types'
import { ExtensionChip } from './evidence-parts'
import { ScoreBadge } from './score-badge'

const SOUND_SCORE_TITLE =
  'How close this stretch of the sound track is to the words you typed (cosine similarity, measured by CLAP). Sound matches score lower than text ones, so compare it with the other results here.'

/**
 * One sound search result: the file's card (`FileCardDetail`, as text search
 * uses it) with its closest moments welded below. The score is the best
 * moment's real cosine similarity, not a rank.
 *
 * The track shows where each moment sits in the indexed length of the file.
 * Pressing a moment selects it without opening the file, as the passage
 * stepper does for text; the card then opens the file at that moment (`?t=`).
 */
export function SoundEvidenceCard({
  match,
  className,
}: {
  match: SoundMatch
  className?: string
}) {
  const { item, moments, indexedSeconds } = match
  const markers = useMemo(
    () => soundMarkers(moments, indexedSeconds),
    [moments, indexedSeconds]
  )
  const [selected, setSelected] = useState(0)
  useEffect(() => setSelected(0), [match])
  const current = moments[selected] ?? moments[0]

  return (
    <FileCardDetail
      item={item}
      className={cn('bg-card', className)}
      overlay={
        <div className="absolute inset-x-2.5 bottom-2 z-20 flex items-center gap-2">
          <ScoreBadge
            score={soundPercent(match.score)}
            title={SOUND_SCORE_TITLE}
          />
        </div>
      }
      name={
        <span className="text-foreground font-stashly truncate text-sm font-semibold">
          {item.name}
        </span>
      }
      leading={<ExtensionChip extension={item.file?.extension} />}
      coverClassName="aspect-16/10"
      linkSearch={current ? soundLinkSearch(current.tStart) : undefined}
    >
      <div className="bg-muted/60 mx-3.5 mt-2 mb-3.5 flex flex-col gap-2.5 rounded-xl p-4">
        <div className="text-muted-foreground flex items-center justify-between text-xs">
          <span>Closest moments</span>
          <span className="tabular-nums">{formatClock(indexedSeconds)}</span>
        </div>
        {markers.length > 0 && (
          // Decorative: the buttons below carry the same moments with their times.
          <div
            aria-hidden
            className="bg-border relative h-1.5 w-full overflow-hidden rounded-[2px]"
          >
            {markers.map((marker, index) => (
              <span
                key={marker.tStart}
                className={cn(
                  'absolute inset-y-0 min-w-1 rounded-[2px] transition-colors',
                  index === selected ? 'bg-primary' : 'bg-primary/35'
                )}
                style={{ left: `${marker.left}%`, width: `${marker.width}%` }}
              />
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-1.5">
          {moments.map((moment, index) => (
            <button
              key={moment.tStart}
              type="button"
              aria-pressed={index === selected}
              aria-label={`Moment at ${formatClock(moment.tStart)}, ${soundPercent(moment.score)}% match`}
              onClick={(e) => {
                e.stopPropagation()
                setSelected(index)
              }}
              onMouseDown={(e) => e.stopPropagation()}
              className={cn(
                'font-stashly inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-[4px] border px-2 text-xs tabular-nums transition-colors',
                index === selected
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-input bg-card text-foreground hover:bg-accent'
              )}
            >
              {formatClock(moment.tStart)}–{formatClock(moment.tEnd)}
              <span
                className={
                  index === selected ? 'opacity-80' : 'text-muted-foreground'
                }
              >
                {soundPercent(moment.score)}%
              </span>
            </button>
          ))}
        </div>
      </div>
    </FileCardDetail>
  )
}
