import { AiRoadmapView } from '@/components/views/ai-roadmap/ai-roadmap-view'

export const meta = () => [{ title: 'Stashly - Local AI roadmap' }]

/** The planned on-device AI features (docs/local-ai-features.md). Static: no loader. */
export default function AiRoadmapRoute() {
  return <AiRoadmapView />
}
