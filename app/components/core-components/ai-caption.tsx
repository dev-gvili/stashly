/**
 * The caption the browser model wrote for an image, shown as a quoted card
 * under an "AI CAPTION" label. The card uses the sidebar storage badge's
 * background (`accent`), with no border.
 *
 * @see app/components/core-components/ai-actions.tsx
 */
import { AIFillIcon } from '@/components/icons'
import type { JSX } from 'react'

export function AiCaption({ text }: { text: string }): JSX.Element {
  return (
    <figure className="flex flex-col gap-2 rounded-lg bg-accent p-3">
      <figcaption className="inline-flex items-center gap-2 font-stashly text-xs font-medium uppercase tracking-wider text-primary">
        <AIFillIcon className="size-4" />
        AI caption
      </figcaption>
      <blockquote className="font-stashly text-sm leading-snug text-foreground">
        “{text}”
      </blockquote>
    </figure>
  )
}
