/**
 * Builds the pipeline diagram for one roadmap feature on one hardware tier:
 * the stages a job would pass through, from its input to the saved result.
 */
import type { AiTier } from '@/ai/capabilities'
import { HARDWARE_TIERS, type StashlyFeature } from './features'

export type GraphNodeKind =
  | 'source'
  | 'cache'
  | 'scheduler'
  | 'runtime'
  | 'buffer'
  | 'shader'
  | 'verify'
  | 'sink'

export interface PipelineNodeSpec {
  id: string
  title: string
  subtitle: string
  kind: GraphNodeKind
  stepIndex: number
  defaultX: number
  defaultY: number
  memoryLocation: string
  dataFormat: string
  details: string
  specs: { label: string; value: string }[]
}

export interface PipelineEdgeSpec {
  id: string
  from: string
  to: string
  label: string
  payload: string
  stepIndex: number
  transport: string
}

export interface FeatureGraphModel {
  nodes: PipelineNodeSpec[]
  edges: PipelineEdgeSpec[]
  executionSummary: string
}

function getInputDescription(feature: StashlyFeature): {
  title: string
  subtitle: string
  format: string
  details: string
} {
  if (feature.num === 1) {
    return {
      title: 'Share Payload & OCR Text',
      subtitle: 'Text chunks · decoded bitmap',
      format: 'UTF-8 chunks + RGBA8 bitmap',
      details:
        'Intercepts the active file or folder inside XState shareMachine before a share token is minted.',
    }
  }
  if (feature.num === 2) {
    return {
      title: 'Document Text Stream',
      subtitle: 'Markdown · GLM-OCR text',
      format: 'Sentence-split UTF-8 stream',
      details:
        'Reads extracted OCR or Markdown text blocks without re-fetching raw PDFs unless needed.',
    }
  }
  if (feature.num === 3 || feature.num === 6) {
    return {
      title: 'Decoded PCM Audio',
      subtitle:
        feature.num === 3
          ? '48 kHz mono · 10 s / 5 s hop'
          : '16 kHz mono · 10 s windows',
      format: 'Float32Array PCM frames',
      details:
        'WebCodecs / AudioContext resamples media tracks in worker memory and skips silent frames via VAD.',
    }
  }
  if (feature.num === 4) {
    return {
      title: 'Decoded Image Bitmap',
      subtitle: 'Reuses viewer ImageBitmap',
      format: 'RGBA8 texture · 256–518 px',
      details:
        'Consumes the already-decoded bitmap on the page to avoid duplicate S3/Tigris downloads.',
    }
  }
  if (feature.num === 10 || feature.num === 17) {
    return {
      title: 'Range-Fetched Media Frames',
      subtitle: 'VideoDecoder · AudioBuffer · pdf.js',
      format: 'VideoFrame + PCM + Canvas bitmap',
      details:
        'Streams byte ranges via HTTP Range requests into WebCodecs decoders for frame-accurate processing.',
    }
  }
  if (feature.num === 18) {
    return {
      title: 'E2EE Vault Chunks & Key',
      subtitle: 'AES-256-GCM ciphertexts · WebCrypto',
      format: 'Encrypted shards + ephemeral RAM',
      details:
        'Vault key unwraps locally in SubtleCrypto; plaintext chunks and query vectors live strictly in ephemeral RAM.',
    }
  }
  if (feature.num === 19) {
    return {
      title: 'Local Feedback Triples',
      subtitle: 'Librarian · Ledger · Kin · clicks',
      format: '(query, pos_chunk, neg_chunk)',
      details:
        'Collects confirmed user corrections and clicks locally while plugged into AC power and idle.',
    }
  }
  if (feature.num === 20) {
    return {
      title: 'E2EE Peer Task Envelope',
      subtitle: 'T0 mobile / trusted mesh peer',
      format: 'ECDH-encrypted chunk stream',
      details:
        'Streams encrypted file chunks over WebRTC DataChannels to an online WebGPU peer desktop.',
    }
  }
  return {
    title: 'Multimodal File Inputs',
    subtitle: `${feature.modalities.join(' · ')} inputs`,
    format: 'Text chunks · page rasters · frames',
    details:
      'Pulls existing OCR page renders, transcripts, or media frames queued by upload, backfill, or user action.',
  }
}

function getRuntimeLabel(
  feature: StashlyFeature,
  hwTier: AiTier
): {
  title: string
  subtitle: string
  details: string
} {
  if (hwTier === 'T0' && feature.minGpuTier !== 'T0') {
    if (feature.num === 20) {
      return {
        title: 'WebRTC PeerWorkerTransport',
        subtitle: 'DTLS + ECDH P-256 offload',
        details:
          'Routes the AIFeature job over WebRTC DataChannels to a signed-in desktop WebGPU peer.',
      }
    }
    return {
      title: 'Server Deferral Queue',
      subtitle: 'WASM >100 MB skipped · deferred',
      details:
        'Honors Data Honesty on T0 devices: jobs wait in the user queue until a WebGPU desktop signs in.',
    }
  }

  if (feature.num === 1) {
    return {
      title: 'GLiNER worker + exact detectors',
      subtitle: 'ORT Web (WebGPU fp32, WASM quint8 fallback)',
      details:
        'Runs GLiNER PII Edge in a worker, one AI-queue job per chunk, merged with exact card / Israeli ID / IBAN / phone / credential detectors.',
    }
  }
  if (feature.num === 2) {
    return {
      title: 'Echo worker + AudioEncoder',
      subtitle:
        'ORT Web: BlueV3 (WebGPU) + RenikudPlus (WASM) → WebCodecs Opus',
      details:
        'Turns each sentence into phonemes on the CPU (RenikudPlus for Hebrew, eSpeak NG for English), synthesises it with BlueV3 fp32, then encodes 48 kHz Opus.',
    }
  }
  if (feature.num === 10 || feature.num === 17) {
    return {
      title: 'ORT Web + WebCodecs Pipeline',
      subtitle: 'VideoDecoder → Canvas → VideoEncoder',
      details:
        'Coordinates frame-by-frame ONNX inference with hardware-accelerated WebCodecs muxing inside a Web Worker.',
    }
  }
  if (feature.num === 18) {
    return {
      title: 'SubtleCrypto + Transformers.js v4',
      subtitle: 'In-RAM decryption + SIMD/WebGPU scan',
      details:
        'Decrypts OPFS shards inside browser memory and evaluates cosine kNN + reranking with zero plaintext sent to Postgres.',
    }
  }
  if (feature.num === 20) {
    return {
      title: 'WebRTC Mesh + ai-queue.ts',
      subtitle: 'PeerWorkerTransport + Transformers.js v4',
      details:
        'Negotiates signed TierManifest cards across peers and executes the remote AIFeature inside the host GPU worker.',
    }
  }
  return {
    title: 'Transformers.js v4 Runtime',
    subtitle:
      hwTier === 'T0'
        ? 'Multi-threaded WASM (COOP/COEP)'
        : 'C++ WebGPU Execution Provider',
    details:
      'Executes the pinned ONNX graph via Transformers.js v4 with runtime dtype selection from ModelRegistry.',
  }
}

function getShaderDetails(
  feature: StashlyFeature,
  hwTier: AiTier
): {
  title: string
  subtitle: string
  details: string
  kernelNote: string
} {
  if (hwTier === 'T0' && feature.minGpuTier !== 'T0') {
    return {
      title:
        feature.num === 20
          ? 'Remote Peer WGSL Compute'
          : 'Deferred Desktop GPU Pass',
      subtitle:
        feature.num === 20
          ? 'Executes on host peer GPU'
          : 'Awaits T1–T3 WebGPU adapter',
      details:
        'Local T0 device skips heavy shader compilation; compute occurs on the user’s WebGPU desktop.',
      kernelNote: '0 MB local GPU shaders',
    }
  }
  if (hwTier === 'T0') {
    return {
      title: 'SIMD WASM Kernels',
      subtitle: 'SharedArrayBuffer multi-thread CPU',
      details:
        'Lightweight models (<100 MB) run via multi-threaded ONNX Runtime WASM SIMD when crossOriginIsolated is enabled.',
      kernelNote: 'WASM SIMD128 · CPU threads',
    }
  }
  if (feature.num === 2) {
    return {
      title: 'BlueV3 fp32 WebGPU kernels',
      subtitle: '8 flow-matching steps per sentence',
      details:
        'Runs the duration predictor, text encoder, vector estimator and vocoder in fp32 on WebGPU; int8 was measured slower there.',
      kernelNote: 'fp32 · 44.1 kHz · ~570 MB measured',
    }
  }
  if (feature.num === 4) {
    return {
      title: 'Depth + Parallax mesh',
      subtitle: 'WebGPU q4f16 depth + WebGL forward warp',
      details:
        'Computes a 256 px depth map with Depth Anything V3 Mono Large, then warps the photo as a mesh on pointer movement, respecting reduced motion.',
      kernelNote: 'Depth Anything V3 (q4f16, shader-f16) + WebGL mesh',
    }
  }
  if (feature.num === 19) {
    return {
      title:
        hwTier === 'T1'
          ? 'WGSL Contrastive SGD Shaders'
          : 'Gradient-Checkpointed LoRA Kernels',
      subtitle:
        hwTier === 'T1'
          ? '256×256 projection update (<50 MB)'
          : 'Rank-4 forward + backward pass',
      details:
        hwTier === 'T1'
          ? 'Trains a compact projection matrix and lexical weights inside T1’s 3 GB limit using custom WGSL AdamW shaders.'
          : 'Runs memory-checkpointed rank-4 LoRA fine-tuning across Qwen3-0.6B / EmbeddingGemma layers on T2/T3.',
      kernelNote:
        hwTier === 'T1' ? 'WGSL AdamW · <50 MB VRAM' : 'LoRA rank-4 · fp16/q4',
    }
  }
  if (feature.num === 7 || feature.num === 9 || feature.num === 16) {
    return {
      title: 'VLM / Cross-Encoder WGSL Kernels',
      subtitle: 'Hybrid recurrent + attention q4 ops',
      details:
        'Executes quantized q4/q4f16 matrix multiplications and hybrid recurrent contrib kernels; swaps reranker and generator models sequentially on T1.',
      kernelNote: 'q4 / shader-f16 · sequential swap',
    }
  }
  return {
    title: 'WGSL Compute Shaders',
    subtitle: 'Quantized MatMul · Attention · Pooling',
    details:
      'Executes ONNX WebGPU compute passes using shader-f16 when supported, writing normalized embeddings or spans to staging readback.',
    kernelNote: 'WGSL MatMul + LayerNorm + Softmax',
  }
}

function getVerificationAndSink(feature: StashlyFeature): {
  verifyTitle: string
  verifySubtitle: string
  verifyDetails: string
  sinkTitle: string
  sinkSubtitle: string
  sinkDetails: string
} {
  const sinkMap: Record<
    number,
    { verify: [string, string]; sink: [string, string] }
  > = {
    1: {
      verify: [
        '4 s Timeout & Check-Digit Gate',
        'Never fakes clean on timeout',
      ],
      sink: [
        'SensitiveFinding + Share Alert',
        'Prisma rows + sensitivity facet',
      ],
    },
    2: {
      verify: [
        'Phoneme Duration Word Align',
        'Locale check (hides unsupported he)',
      ],
      sink: ['Opus Rendition in Tigris S3', 'Rendition + wordTimings jsonb'],
    },
    3: {
      verify: ['Silero / Energy VAD Filter', 'Skips silent 10 s audio windows'],
      sink: ['AudioMoment halfvec(512)', 'pgvector HNSW sound timeline'],
    },
    4: {
      verify: [
        'prefers-reduced-motion Guard',
        'Leaves original photo untouched',
      ],
      sink: ['256-px Depth PNG + Cutout', 'DerivedArtifact(kind:"depth")'],
    },
    5: {
      verify: [
        'Separated RRF Score Legs',
        'Never compares raw cross-model cosines',
      ],
      sink: [
        'MediaVector halfvec(256) HNSW',
        'Unified multimodal search + Lens Lasso',
      ],
    },
    6: {
      verify: [
        'Low-Confidence Turn Flagging',
        'User confirms cross-file merges',
      ],
      sink: [
        'SpeakerProfile + SpeakerTurn',
        '256-d centroids + speaker:<id> facet',
      ],
    },
    7: {
      verify: [
        'OCR BBox Grounding Check',
        'Line-sum & date deterministic validation',
      ],
      sink: [
        'DocRecord Spreadsheet & CSV',
        'Verified cells + unverified flags',
      ],
    },
    8: {
      verify: [
        'Anchor-Cited Bullet Filter',
        'Drops summary bullets lacking change IDs',
      ],
      sink: ['VersionDiff JSON Cache', 'Semantic clause diff + numeric flags'],
    },
    9: {
      verify: ['Qwen3-Reranker Self-Audit', 'Strikes unsupported sentences'],
      sink: [
        'ChatTurn + Cited Evidence',
        'BBox/timestamp links + audit status',
      ],
    },
    10: {
      verify: [
        'Mandatory Re-OCR / ASR Check',
        'Refuses finish if any target leaks',
      ],
      sink: [
        'Redacted Copy Rendition',
        'Raster PDF/A, blurred img, bleeped MP4',
      ],
    },
    11: {
      verify: [
        'Explicit Link Confirmation',
        'No auto-merge across face/voice/name',
      ],
      sink: [
        'Person & PersonLink Graph',
        'Identity hub + 1-click biometric wipe',
      ],
    },
    12: {
      verify: [
        'Strict Op Union Schema Guard',
        'Never deletes or shares; AC-gated',
      ],
      sink: ['Reversible Proposal Inbox', 'Dry-run diff + activity feed undo'],
    },
    13: {
      verify: [
        'Ambiguous Date & BBox Check',
        'Flags DD/MM vs MM/DD uncertainty',
      ],
      sink: [
        'TimelineEvent + .ics Feed',
        'Indexed deadlines + due:<30d facets',
      ],
    },
    14: {
      verify: ['Numeric & Currency Parity', 'Flags translation mismatches'],
      sink: [
        'TranslationRendition & .vtt',
        'BBox bilingual overlay + subtitles',
      ],
    },
    15: {
      verify: [
        'Non-Destructive Cluster Gate',
        'Preserves highest-res + share URLs',
      ],
      sink: ['DuplicateGroup Workbench', 'Atomic tag/share transfer + Trash'],
    },
    16: {
      verify: [
        'Dual-Span Grounding Gate',
        'Allow "intentional update" override',
      ],
      sink: ['GraphEntity & ClaimEdge', 'Side-by-side contradiction alerts'],
    },
    17: {
      verify: [
        'Source Timestamp Binding',
        'VAD silence snap prevents clipped words',
      ],
      sink: [
        'StoryCut JSON + MP4 / EDL',
        'Client-muxed reel or FCPXML timeline',
      ],
    },
    18: {
      verify: [
        'Verified Recovery Key Gate',
        'Zero plaintext vectors on host DB',
      ],
      sink: ['Encrypted OPFS/S3 ShardLog', 'AES-256-GCM 128-d int8 shards'],
    },
    19: {
      verify: ['Holdout MRR@10 Eval Gate', 'Discards checkpoints that regress'],
      sink: [
        'Personal Adapter Delta (OPFS)',
        '5–20 MB weights + A/B reset in AI Lab',
      ],
    },
    20: {
      verify: [
        'Cryptographic Peer Signature',
        'Spot-audits remote DerivedArtifacts',
      ],
      sink: [
        'Synced Vault & Live Response',
        '4 s mobile Witness + shared mesh index',
      ],
    },
  }

  const entry = sinkMap[feature.num] ?? {
    verify: [
      'Data Honesty Verification',
      'Tracks modelId, modelRev & schemaVersion',
    ],
    sink: ['DerivedArtifact Table', 'Prisma + pgvector + Tigris S3'],
  }

  return {
    verifyTitle: entry.verify[0],
    verifySubtitle: entry.verify[1],
    verifyDetails: feature.dataHonestyRule,
    sinkTitle: entry.sink[0],
    sinkSubtitle: entry.sink[1],
    sinkDetails: `${feature.implementation} ${feature.costSummary}`,
  }
}

export function buildPipelineGraph(
  feature: StashlyFeature,
  hwTier: AiTier
): FeatureGraphModel {
  const hw = HARDWARE_TIERS.find((t) => t.id === hwTier) ?? HARDWARE_TIERS[1]
  const input = getInputDescription(feature)
  const runtime = getRuntimeLabel(feature, hwTier)
  const shader = getShaderDetails(feature, hwTier)
  const output = getVerificationAndSink(feature)
  const primaryModel = feature.models[0]

  const isDeferredT0 =
    hwTier === 'T0' && feature.minGpuTier !== 'T0' && feature.num !== 20
  const exceedsBudget = hwTier !== 'T0' && feature.vramPeakMB > hw.vramBudgetMB
  const swapsVram =
    hwTier !== 'T0' &&
    !exceedsBudget &&
    feature.vramPeakMB > hw.vramBudgetMB * 0.75

  const nodes: PipelineNodeSpec[] = [
    {
      id: 'input-stream',
      title: input.title,
      subtitle: input.subtitle,
      kind: 'source',
      stepIndex: 0,
      defaultX: 32,
      defaultY: 64,
      memoryLocation: 'JS ArrayBuffer / OffscreenCanvas',
      dataFormat: input.format,
      details: input.details,
      specs: [
        { label: 'Modalities', value: feature.modalities.join(', ') },
        { label: 'Triggers', value: feature.triggers.join(', ') },
      ],
    },
    {
      id: 'opfs-cache',
      title: 'OPFS Model Cache',
      subtitle: primaryModel ? primaryModel.id : feature.coreModelsSummary,
      kind: 'cache',
      stepIndex: 1,
      defaultX: 32,
      defaultY: 256,
      memoryLocation: 'Origin Private File System (OPFS)',
      dataFormat: `Pinned SHA-256 · ${primaryModel?.dtype ?? 'q4'} ONNX`,
      details:
        'Stores verified model weights keyed by {repo, revision, dtype} with navigator.storage.persist(). Served from HF CDN at $0 host egress.',
      specs: [
        { label: 'Download', value: feature.downloadLabel },
        {
          label: 'Licence',
          value: primaryModel?.licence ?? 'Apache-2.0 / MIT',
        },
      ],
    },
    {
      id: 'ai-queue',
      title: 'ai-queue.ts Scheduler',
      subtitle: `${hwTier} budget: ${
        hwTier === 'T0'
          ? '100 MB WASM'
          : `${hw.vramBudgetMB.toLocaleString()} MB VRAM`
      }`,
      kind: 'scheduler',
      stepIndex: 1,
      defaultX: 292,
      defaultY: 160,
      memoryLocation: 'Main / Worker Priority Queue',
      dataFormat: 'AIFeature<I, O> JobCtx',
      details:
        'Enforces LRU eviction with explicit pipeline.dispose() so ONNX sessions release GPU memory, and listens for WebGPU device.lost to drop dtype.',
      specs: [
        { label: 'Job Peak VRAM', value: feature.vramLabel },
        {
          label: 'Admission',
          value: isDeferredT0
            ? 'Deferred to desktop'
            : exceedsBudget
              ? `Needs >${hwTier} VRAM`
              : swapsVram
                ? 'Admitted (LRU swap)'
                : 'Fits resident budget',
        },
      ],
    },
    {
      id: 'browser-runtime',
      title: runtime.title,
      subtitle: runtime.subtitle,
      kind: 'runtime',
      stepIndex: 2,
      defaultX: 552,
      defaultY: 64,
      memoryLocation: 'Web Worker + ONNX Runtime Web',
      dataFormat: 'ORT Tensor Graph & Session',
      details: runtime.details,
      specs: [
        { label: 'Active Tier', value: hw.label },
        {
          label: 'Models Loaded',
          value: `${feature.models.length} component(s)`,
        },
      ],
    },
    {
      id: 'gpu-buffers',
      title: isDeferredT0 ? 'Queued Input Manifest' : 'WebGPU Memory Buffers',
      subtitle: isDeferredT0
        ? 'Encrypted job metadata'
        : 'GPUBuffer · STORAGE · MAP_READ',
      kind: 'buffer',
      stepIndex: 3,
      defaultX: 552,
      defaultY: 256,
      memoryLocation: isDeferredT0
        ? 'Client IndexedDB / Server Queue'
        : 'Device-Local GPU VRAM Buffers',
      dataFormat: isDeferredT0
        ? 'Deferred job pointer'
        : `Packed ${primaryModel?.dtype ?? 'q4'} weights + activations`,
      details: isDeferredT0
        ? 'Heavy pipelines do not fake results on T0; job descriptors wait until a signed-in desktop WebGPU client executes them.'
        : 'Uploads quantized weights and input tensors via staging buffers within adapter.limits.maxBufferSize; recycles KV/activation arenas between runs.',
      specs: [
        {
          label: 'Peak Allocation',
          value: `${feature.vramPeakMB.toLocaleString()} MB`,
        },
        { label: 'Eviction', value: 'Calls session.dispose()' },
      ],
    },
    {
      id: 'wgsl-shaders',
      title: shader.title,
      subtitle: shader.subtitle,
      kind: 'shader',
      stepIndex: 4,
      defaultX: 816,
      defaultY: 160,
      memoryLocation:
        hwTier === 'T0' ? 'CPU SIMD / Remote Peer' : 'GPU Compute Pipelines',
      dataFormat: shader.kernelNote,
      details: shader.details,
      specs: [
        {
          label: 'Compute Path',
          value: hwTier === 'T0' ? 'WASM / Defer' : 'WebGPU WGSL',
        },
        {
          label: 'Fallback',
          value: feature.minGpuTier === 'T0' ? 'WASM SIMD' : 'Defer to Desktop',
        },
      ],
    },
    {
      id: 'honesty-gate',
      title: output.verifyTitle,
      subtitle: output.verifySubtitle,
      kind: 'verify',
      stepIndex: 5,
      defaultX: 1076,
      defaultY: 64,
      memoryLocation: 'Client Verification Pass',
      dataFormat: 'Grounded / Audited Output',
      details: output.verifyDetails,
      specs: [
        { label: 'Rule', value: 'Data Honesty enforced' },
        { label: 'Provenance', value: 'modelId + modelRev' },
      ],
    },
    {
      id: 'derived-sink',
      title: output.sinkTitle,
      subtitle: output.sinkSubtitle,
      kind: 'sink',
      stepIndex: 6,
      defaultX: 1076,
      defaultY: 256,
      memoryLocation: 'DerivedArtifact / OPFS / S3',
      dataFormat: 'Typed JSON, halfvec, or Rendition',
      details: output.sinkDetails,
      specs: [
        { label: 'Host Inference', value: '$0.00' },
        { label: 'Feature', value: `#${feature.num} ${feature.name}` },
      ],
    },
  ]

  const edges: PipelineEdgeSpec[] = [
    {
      id: 'e-input-queue',
      from: 'input-stream',
      to: 'ai-queue',
      label: 'JobCtx',
      payload: input.format,
      stepIndex: 0,
      transport: 'Structured clone / Transferable',
    },
    {
      id: 'e-opfs-queue',
      from: 'opfs-cache',
      to: 'ai-queue',
      label: 'Weights',
      payload: feature.downloadLabel,
      stepIndex: 1,
      transport: 'OPFS FileSystemSyncAccessHandle',
    },
    {
      id: 'e-queue-runtime',
      from: 'ai-queue',
      to: 'browser-runtime',
      label: 'Admit',
      payload: `Budget ≤ ${hw.vramBudgetMB} MB`,
      stepIndex: 2,
      transport: 'Worker dispatch + AbortSignal',
    },
    {
      id: 'e-runtime-buffers',
      from: 'browser-runtime',
      to: 'gpu-buffers',
      label: 'Stage',
      payload: `${primaryModel?.dtype ?? 'q4'} tensors`,
      stepIndex: 3,
      transport: 'queue.writeBuffer() → GPUBuffer',
    },
    {
      id: 'e-buffers-shader',
      from: 'gpu-buffers',
      to: 'wgsl-shaders',
      label: 'BindGroup',
      payload: shader.kernelNote,
      stepIndex: 4,
      transport: 'GPUCommandEncoder dispatchWorkgroups',
    },
    {
      id: 'e-runtime-shader',
      from: 'browser-runtime',
      to: 'wgsl-shaders',
      label: 'Pipeline',
      payload: 'ORT / WGSL pass',
      stepIndex: 4,
      transport: 'Compiled GPUComputePipeline',
    },
    {
      id: 'e-shader-verify',
      from: 'wgsl-shaders',
      to: 'honesty-gate',
      label: 'Readback',
      payload: 'Logits / embeddings / spans',
      stepIndex: 5,
      transport: 'MAP_READ staging → JS TypedArray',
    },
    {
      id: 'e-verify-sink',
      from: 'honesty-gate',
      to: 'derived-sink',
      label: 'Commit',
      payload: 'Verified DerivedArtifact',
      stepIndex: 6,
      transport: 'sink(out) + pipeline.dispose()',
    },
  ]

  const executionSummary = isDeferredT0
    ? `${feature.name} exceeds T0 WASM bounds (${feature.vramLabel}); job metadata queues safely until a desktop WebGPU node connects.`
    : exceedsBudget
      ? `${feature.name} (${feature.vramLabel}) exceeds ${hwTier}’s ${hw.vramBudgetMB.toLocaleString()} MB budget; switch to T2+ or enable lighter model tier in AI Lab.`
      : swapsVram
        ? `${feature.name} runs on ${hwTier} by evicting idle pipelines via LRU dispose() and swapping models sequentially inside ${hw.vramBudgetMB.toLocaleString()} MB.`
        : `${feature.name} runs end-to-end inside ${hwTier}’s ${hw.vramBudgetMB.toLocaleString()} MB WebGPU budget with zero cloud inference.`

  return { nodes, edges, executionSummary }
}
