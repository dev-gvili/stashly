import type { AiTier } from '@/ai/capabilities'
import {
  STASHLY_FEATURES,
  TIER_META,
  type StashlyFeature,
} from '@/ai/roadmap/features'
import {
  buildPipelineGraph,
  type GraphNodeKind,
  type PipelineEdgeSpec,
  type PipelineNodeSpec,
} from '@/ai/roadmap/pipeline-graph'
import { TIER_ORDER } from '@/ai/roadmap/roadmap'
import {
  PauseFillIcon,
  RefreshIcon,
  ResumeFillIcon,
  SkipFillIcon,
  ZoomInFillIcon,
  ZoomOutFillIcon,
} from '@/components/icons'
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion'
import { Button } from '@/ui/button'
import { SegmentedControl, SegmentedControlItem } from '@/ui/segmented-control'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/ui/select'
import { cn } from '@/utils/styles'
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { PANEL, featureNumber } from './roadmap-parts'

const NODE_WIDTH = 224
const NODE_HEIGHT = 104
const CANVAS_WIDTH = 1340
const CANVAS_HEIGHT = 430
const DEFAULT_ZOOM = 0.92
const LAST_STEP = 6

const STAGES = [
  'Input & decode',
  'OPFS & ai-queue',
  'Runtime session',
  'GPU tensor buffers',
  'WGSL shaders',
  'Data honesty gate',
  'Artifact sink',
] as const

const KIND_LABELS: Record<GraphNodeKind, string> = {
  source: 'Input',
  cache: 'Storage',
  scheduler: 'Scheduler',
  runtime: 'Runtime',
  buffer: 'Memory buffer',
  shader: 'Shader / kernel',
  verify: 'Verification',
  sink: 'Output sink',
}

type Positions = Record<string, { x: number; y: number }>

const defaultPositions = (nodes: readonly PipelineNodeSpec[]): Positions =>
  Object.fromEntries(nodes.map((n) => [n.id, { x: n.defaultX, y: n.defaultY }]))

const ORDERED = [...STASHLY_FEATURES].sort(
  (a, b) =>
    TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier) || a.num - b.num
)

interface PipelineGraphPanelProps {
  featureNum: number
  onFeatureNumChange: (num: number) => void
  tier: AiTier
  onInspect: (feature: StashlyFeature) => void
}

/**
 * The stages one feature's job passes through on a tier, as a diagram: drag
 * the nodes, step or play through the stages, inspect a node or a pipe.
 */
export function PipelineGraphPanel({
  featureNum,
  onFeatureNumChange,
  tier,
  onInspect,
}: PipelineGraphPanelProps) {
  const feature =
    STASHLY_FEATURES.find((f) => f.num === featureNum) ?? STASHLY_FEATURES[0]
  const graph = useMemo(
    () => buildPipelineGraph(feature, tier),
    [feature, tier]
  )
  const reducedMotion = usePrefersReducedMotion()

  const [positions, setPositions] = useState<Positions>(() =>
    defaultPositions(graph.nodes)
  )
  const [zoom, setZoom] = useState(DEFAULT_ZOOM)
  const [step, setStep] = useState(3)
  const [playing, setPlaying] = useState(false)
  const [nodeId, setNodeId] = useState('gpu-buffers')
  const [edgeId, setEdgeId] = useState<string | null>(null)
  const drag = useRef<{
    nodeId: string
    x0: number
    y0: number
    ox: number
    oy: number
    moved: boolean
  } | null>(null)

  // A feature on another tier can have other nodes: keep the moved ones, place new ones.
  useEffect(() => {
    setPositions((prev) => ({
      ...defaultPositions(graph.nodes),
      ...pick(prev, graph.nodes),
    }))
  }, [graph.nodes])

  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(
      () => setStep((s) => (s >= LAST_STEP ? 0 : s + 1)),
      1350
    )
    return () => window.clearInterval(timer)
  }, [playing])

  const select = (id: string, stepIndex: number) => {
    setNodeId(id)
    setEdgeId(null)
    setStep(stepIndex)
  }

  const onPointerDown = (
    e: PointerEvent<HTMLDivElement>,
    node: PipelineNodeSpec
  ) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const pos = positions[node.id] ?? { x: node.defaultX, y: node.defaultY }
    drag.current = {
      nodeId: node.id,
      x0: e.clientX,
      y0: e.clientY,
      ox: pos.x,
      oy: pos.y,
      moved: false,
    }
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.x0) / zoom
    const dy = (e.clientY - d.y0) / zoom
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) d.moved = true
    const x = Math.max(12, Math.min(CANVAS_WIDTH - NODE_WIDTH - 12, d.ox + dx))
    const y = Math.max(
      12,
      Math.min(CANVAS_HEIGHT - NODE_HEIGHT - 12, d.oy + dy)
    )
    setPositions((prev) => ({
      ...prev,
      [d.nodeId]: { x: Math.round(x), y: Math.round(y) },
    }))
  }

  const onPointerUp = (node: PipelineNodeSpec) => {
    const d = drag.current
    drag.current = null
    if (d && !d.moved) select(node.id, node.stepIndex)
  }

  const selectedNode = edgeId
    ? null
    : (graph.nodes.find((n) => n.id === nodeId) ?? null)
  const selectedEdge: PipelineEdgeSpec | null = edgeId
    ? (graph.edges.find((e) => e.id === edgeId) ?? null)
    : null

  const ends = (edge: PipelineEdgeSpec) => {
    const from = positions[edge.from]
    const to = positions[edge.to]
    if (!from || !to) return null
    return {
      x1: from.x + NODE_WIDTH,
      y1: from.y + NODE_HEIGHT / 2,
      x2: to.x,
      y2: to.y + NODE_HEIGHT / 2,
    }
  }

  return (
    <div className="font-stashly flex flex-col gap-6">
      <section
        aria-label="Pipeline graph controls"
        className={cn(PANEL, 'flex flex-col gap-4 p-4')}
      >
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
            <Select
              value={String(feature.num)}
              onValueChange={(v) => {
                onFeatureNumChange(Number(v))
                setStep(0)
              }}
            >
              <SelectTrigger
                aria-label="Feature pipeline"
                className="min-w-0 sm:w-80"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ORDERED.map((f) => (
                  <SelectItem key={f.num} value={String(f.num)}>
                    {featureNumber(f.num)} {f.name} ({TIER_META[f.tier].label} ·{' '}
                    {f.vramLabel})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="link"
              className="h-auto justify-start p-0"
              onClick={() => onInspect(feature)}
            >
              Open full specs
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => setPlaying((p) => !p)}>
              {playing ? (
                <PauseFillIcon className="size-4" />
              ) : (
                <ResumeFillIcon className="size-4" />
              )}
              {playing ? 'Pause' : 'Play'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setPlaying(false)
                setStep((s) => (s >= LAST_STEP ? 0 : s + 1))
              }}
            >
              <SkipFillIcon className="size-4" />
              Next step
            </Button>
            <div className="inline-flex items-center rounded-md border border-input bg-card">
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Zoom out"
                onClick={() =>
                  setZoom((z) => Math.max(0.65, Number((z - 0.1).toFixed(2))))
                }
              >
                <ZoomOutFillIcon className="size-4" />
              </Button>
              <span className="w-12 text-center text-xs tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Zoom in"
                onClick={() =>
                  setZoom((z) => Math.min(1.2, Number((z + 0.1).toFixed(2))))
                }
              >
                <ZoomInFillIcon className="size-4" />
              </Button>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setPositions(defaultPositions(graph.nodes))
                setZoom(DEFAULT_ZOOM)
              }}
            >
              <RefreshIcon className="size-4" />
              Reset layout
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-input pt-3">
          <p className="text-xs text-muted-foreground">
            {graph.executionSummary}
          </p>
          <SegmentedControl
            size="sm"
            aria-label="Pipeline stages"
            value={String(step)}
            onValueChange={(v) => {
              setPlaying(false)
              setStep(Number(v))
            }}
          >
            {STAGES.map((label, i) => (
              <SegmentedControlItem
                key={label}
                value={String(i)}
                className="tabular-nums"
              >
                {i + 1}. {label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
      </section>

      <section aria-label="Pipeline graph" className={PANEL}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-input bg-sidebar px-4 py-2.5 text-xs text-muted-foreground">
          <span>
            Drag nodes to rearrange · select a node or a pipe label to inspect
            it
          </span>
          <span className="tabular-nums">
            {tier} · stage {step + 1}: {STAGES[step]}
          </span>
        </div>
        <div className="overflow-x-auto bg-background">
          <div
            className="relative select-none"
            style={{
              width: Math.round(CANVAS_WIDTH * zoom),
              height: Math.round(CANVAS_HEIGHT * zoom),
            }}
          >
            <div
              className="relative origin-top-left text-border"
              style={{
                width: CANVAS_WIDTH,
                height: CANVAS_HEIGHT,
                transform: `scale(${zoom})`,
                backgroundImage:
                  'radial-gradient(circle, currentColor 1px, transparent 1px)',
                backgroundSize: '20px 20px',
              }}
            >
              <svg
                width={CANVAS_WIDTH}
                height={CANVAS_HEIGHT}
                className="pointer-events-none absolute inset-0"
                aria-hidden="true"
              >
                <defs>
                  {(['idle', 'active'] as const).map((kind) => (
                    <marker
                      key={kind}
                      id={`roadmap-arrow-${kind}`}
                      viewBox="0 0 10 10"
                      refX="8"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto-start-reverse"
                      className={
                        kind === 'active'
                          ? 'text-primary'
                          : 'text-muted-foreground'
                      }
                    >
                      <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="currentColor" />
                    </marker>
                  ))}
                </defs>
                {graph.edges.map((edge) => {
                  const p = ends(edge)
                  if (!p) return null
                  const dx = Math.max(48, Math.abs(p.x2 - p.x1) * 0.48)
                  const d = `M ${p.x1} ${p.y1} C ${p.x1 + dx} ${p.y1}, ${p.x2 - dx} ${p.y2}, ${p.x2} ${p.y2}`
                  const picked = edgeId === edge.id
                  const active =
                    edge.stepIndex === step || edge.stepIndex === step - 1
                  const done = edge.stepIndex < step
                  return (
                    <g
                      key={edge.id}
                      className={cn(
                        picked
                          ? 'text-foreground'
                          : active
                            ? 'text-primary'
                            : done
                              ? 'text-muted-foreground'
                              : 'text-border'
                      )}
                    >
                      <path
                        d={d}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={active || picked ? 2.25 : 1.5}
                        markerEnd={`url(#roadmap-arrow-${active ? 'active' : 'idle'})`}
                      />
                      {active && !reducedMotion && (
                        <path
                          d={d}
                          fill="none"
                          stroke="currentColor"
                          strokeOpacity={0.55}
                          strokeWidth={2.5}
                          strokeDasharray="6 10"
                        >
                          <animate
                            attributeName="stroke-dashoffset"
                            from="0"
                            to="-32"
                            dur="1.1s"
                            repeatCount="indefinite"
                          />
                        </path>
                      )}
                    </g>
                  )
                })}
              </svg>

              {graph.edges.map((edge) => {
                const p = ends(edge)
                if (!p) return null
                const picked = edgeId === edge.id
                const active = edge.stepIndex === step
                return (
                  <button
                    key={`${edge.id}-label`}
                    type="button"
                    onClick={() => {
                      setEdgeId(edge.id)
                      setStep(edge.stepIndex)
                    }}
                    style={{
                      left: (p.x1 + p.x2) / 2,
                      top: (p.y1 + p.y2) / 2,
                      transform: 'translate(-50%, -50%)',
                    }}
                    className={cn(
                      'absolute z-10 rounded-[4px] border px-2 py-0.5 text-xs whitespace-nowrap transition-colors',
                      picked
                        ? 'border-foreground bg-foreground text-background'
                        : active
                          ? 'border-primary bg-card font-medium text-primary'
                          : 'border-input bg-card text-muted-foreground hover:border-foreground/40'
                    )}
                  >
                    {edge.label}
                  </button>
                )
              })}

              {graph.nodes.map((node) => {
                const pos = positions[node.id] ?? {
                  x: node.defaultX,
                  y: node.defaultY,
                }
                const picked = !edgeId && nodeId === node.id
                const active = node.stepIndex === step
                const done = node.stepIndex < step
                return (
                  <div
                    key={node.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={picked}
                    onPointerDown={(e) => onPointerDown(e, node)}
                    onPointerMove={onPointerMove}
                    onPointerUp={() => onPointerUp(node)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        select(node.id, node.stepIndex)
                      }
                    }}
                    style={{
                      left: pos.x,
                      top: pos.y,
                      width: NODE_WIDTH,
                      height: NODE_HEIGHT,
                    }}
                    className={cn(
                      'absolute z-20 flex cursor-grab flex-col justify-between rounded-md border bg-card p-3.5 text-left text-foreground transition-shadow focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing',
                      picked
                        ? 'border-foreground shadow-md'
                        : active
                          ? 'border-primary shadow-sm'
                          : done
                            ? 'border-foreground/30'
                            : 'border-input'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="truncate font-medium">
                        {KIND_LABELS[node.kind]}
                      </span>
                      <span
                        className={cn(
                          'tabular-nums',
                          active && 'font-medium text-primary'
                        )}
                      >
                        Stage {node.stepIndex + 1}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold">
                        {node.title}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">
                        {node.subtitle}
                      </div>
                    </div>
                    <div className="truncate border-t border-input pt-1.5 text-xs text-muted-foreground">
                      {node.memoryLocation}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      <section aria-label="Selected node or pipe" className={cn(PANEL, 'p-5')}>
        {selectedEdge ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div>
              <div className="text-xs text-muted-foreground">
                Pipe · stage {selectedEdge.stepIndex + 1}
              </div>
              <h3 className="mt-1 text-base font-semibold">
                {selectedEdge.label}: {selectedEdge.from} → {selectedEdge.to}
              </h3>
              <p className="mt-1.5 text-sm text-muted-foreground">
                {selectedEdge.transport}
              </p>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Payload</div>
              <div className="mt-1 text-sm">{selectedEdge.payload}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Context</div>
              <p className="mt-1 text-sm text-muted-foreground">
                Moves data between browser contexts. No file goes to an outside
                inference API.
              </p>
            </div>
          </div>
        ) : selectedNode ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="flex flex-col gap-2 lg:col-span-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {KIND_LABELS[selectedNode.kind]}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  Stage {selectedNode.stepIndex + 1}
                </span>
                <span aria-hidden="true">·</span>
                <span>{selectedNode.memoryLocation}</span>
              </div>
              <h3 className="text-base font-semibold">{selectedNode.title}</h3>
              <p className="text-sm leading-relaxed">{selectedNode.details}</p>
            </div>
            <div className="flex flex-col gap-3 lg:border-l lg:border-input lg:pl-6">
              <div>
                <div className="text-xs text-muted-foreground">
                  Data representation
                </div>
                <div className="mt-0.5 text-xs">{selectedNode.dataFormat}</div>
              </div>
              {selectedNode.specs.map((spec) => (
                <div key={spec.label}>
                  <div className="text-xs text-muted-foreground">
                    {spec.label}
                  </div>
                  <div className="mt-0.5 text-xs tabular-nums">
                    {spec.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}

function pick(
  positions: Positions,
  nodes: readonly PipelineNodeSpec[]
): Positions {
  return Object.fromEntries(
    nodes.filter((n) => positions[n.id]).map((n) => [n.id, positions[n.id]])
  )
}
