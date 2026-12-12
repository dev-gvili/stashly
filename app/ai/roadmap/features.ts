/**
 * The local-AI feature roadmap (docs/local-ai-features.md), as data for the
 * AI roadmap page. Estimates and plans, not measurements: nothing here is read
 * from a running model.
 */
import type { AiTier } from '@/ai/capabilities'

export type FeatureTier = 'advanced' | 'complex' | 'moonshot' | 'easy'

export type Modality = 'text' | 'pdf' | 'image' | 'audio' | 'video' | 'code'

export interface ModelSpec {
  id: string
  role: string
  licence: string
  dtype: string
  sizeLabel: string
  vramMB: number
  downloadMB: number
  note?: string
}

export interface StashlyFeature {
  num: number
  id: string
  name: string
  subtitle: string
  tier: FeatureTier
  isNew: boolean
  effort: string
  effortDaysAvg: number
  modalities: Modality[]
  triggers: string[]
  minGpuTier: AiTier
  vramLabel: string
  vramPeakMB: number
  downloadLabel: string
  downloadEstMB: number
  coreModelsSummary: string
  summary: string
  description: string
  useCase: string
  models: ModelSpec[]
  avoidModels?: string[]
  costSummary: string
  implementation: string
  dataHonestyRule: string
  codeSnippet?: string
  dependsOn: number[]
  unlocks: number[]
}

export interface HardwareTierSpec {
  id: AiTier
  label: string
  vramBudgetMB: number
  description: string
  runtimeBehavior: string
}

export const HARDWARE_TIERS: HardwareTierSpec[] = [
  {
    id: 'T0',
    label: 'T0 · No WebGPU',
    vramBudgetMB: 100,
    description: 'Mobile browsers or older systems without WebGPU adapter.',
    runtimeBehavior:
      'Runs models under 100 MB via WASM; larger pipelines defer to the user’s signed-in WebGPU desktop queue.',
  },
  {
    id: 'T1',
    label: 'T1 · ≤4 GB VRAM',
    vramBudgetMB: 3000,
    description:
      'Entry discrete GPUs (e.g. GTX 1650) with ~3,000 MB usable WebGPU budget.',
    runtimeBehavior:
      'Runs one 2B q4 decoder or a stack of encoders at a time via LRU model swapping (1–3 s swap cost).',
  },
  {
    id: 'T2',
    label: 'T2 · 6–8 GB VRAM',
    vramBudgetMB: 6000,
    description: 'Mid-range desktop & Apple Silicon unified memory setups.',
    runtimeBehavior:
      'Unlocks Qwen3-4B / Qwen3.5-2B / AuraFace opt-ins and keeps multiple encoders resident without eviction.',
  },
  {
    id: 'T3',
    label: 'T3 · ≥12 GB VRAM',
    vramBudgetMB: 10500,
    description: 'Workstation GPUs & high-memory Apple Silicon.',
    runtimeBehavior:
      'Supports co-resident reranker + generator + multimodal indexers and Tier-B WebGPU LoRA fine-tuning.',
  },
]

export const TIER_META: Record<
  FeatureTier,
  {
    label: string
    pluralLabel: string
    effortWindow: string
    description: string
  }
> = {
  advanced: {
    label: 'Advanced',
    pluralLabel: 'Advanced Tier',
    effortWindow: '1–3 weeks each',
    description:
      'Foundational multimodal indexes, voiceprints, structured document extraction, temporal tracking, translation overlays, and semantic deduplication.',
  },
  complex: {
    label: 'Complex',
    pluralLabel: 'Complex Tier',
    effortWindow: '1–3 months each',
    description:
      'Multi-model pipelines combining retrieval, cross-encoder verification, WebCodecs media rendering, claim graphs, and zero-knowledge encrypted search.',
  },
  moonshot: {
    label: 'Moonshot',
    pluralLabel: 'Moonshot Tier',
    effortWindow: '3–5 months each',
    description:
      'Frontier local-AI systems: idle-GPU personal retrieval/LoRA adaptation and peer-to-peer WebRTC compute meshes across trusted devices.',
  },
  easy: {
    label: 'Easy',
    pluralLabel: 'Easy Tier (Quick Wins)',
    effortWindow: '1–5 days each',
    description:
      'Standalone high-impact features that prove the local-first thesis before deeper index infrastructure lands.',
  },
}

export const STASHLY_FEATURES: StashlyFeature[] = [
  // ADVANCED (5-8 original + 13-15 new)
  {
    num: 5,
    id: 'one-space',
    name: 'One Space',
    subtitle:
      'A single semantic index for text, images, PDF pages, audio and video',
    tier: 'advanced',
    isNew: false,
    effort: '2–3 wk',
    effortDaysAvg: 17,
    modalities: ['text', 'pdf', 'image', 'audio', 'video'],
    triggers: ['upload', 'backfill', 'on-demand'],
    minGpuTier: 'T1',
    vramLabel: '~0.7–1 GB',
    vramPeakMB: 950,
    downloadLabel: '~175–473 MB',
    downloadEstMB: 473,
    coreModelsSummary: 'EmbeddingGemma 2 (text + vision + audio)',
    summary:
      'Shared 768-d (truncated to 256-d) vector space across all modalities, plus Lens Lasso region search.',
    description:
      'Adds one shared 768-d vector space for every modality so a query like "whiteboard sketch of the Q3 pricing tiers" returns the phone photo, slide 14 of a PDF (matched visually without OCR), and the 3-minute mark of the meeting recording together. Includes Lens Lasso to drag-search any cropped region.',
    useCase:
      'A researcher with 6 years of lab photos, poster PDFs, and talk recordings searches "western blot with smeared lane 3" and finds the figure, raw photo, and lab discussion.',
    models: [
      {
        id: 'onnx-community/embeddinggemma-2-ONNX',
        role: 'Unified text (270M), vision (170M), audio (300M) encoders',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '175 MB text + 109 MB vision + 189 MB audio',
        vramMB: 950,
        downloadMB: 473,
      },
      {
        id: 'onnx-community/siglip2-base-patch16-224-ONNX',
        role: 'Optional image–text complement',
        licence: 'Apache-2.0',
        dtype: 'q4f16',
        sizeLabel: '~150 MB',
        vramMB: 420,
        downloadMB: 150,
      },
    ],
    avoidModels: [
      'jinaai/jina-clip-v2 (CC BY-NC 4.0)',
      'EmbeddingGemma 1 (Gemma licence)',
    ],
    costSummary:
      'Host: halfvec(256) is 512 B/vector (~0.5 GB per 100k files × 10 vectors + HNSW). User: 175–473 MB once.',
    implementation:
      'Sub-jobs per modality reuse OCR page renders and video keyframes. Prisma MediaVector {id, fileId, modality, anchor jsonb, emb halfvec(256)} forms a third RRF leg alongside trigram and dense text search.',
    dataHonestyRule:
      'Keep old text embeddings separate in RRF fusion; never compare raw cosine scores across different model families.',
    codeSnippet: `const model = await AutoModel.from_pretrained('onnx-community/embeddinggemma-2-ONNX', {\n  device: 'webgpu',\n  dtype: 'q4',\n});`,
    dependsOn: [],
    unlocks: [9, 11, 12, 15, 16, 17, 18, 19],
  },
  {
    num: 6,
    id: 'who-said-what',
    name: 'Who Said What',
    subtitle: 'Library-wide persistent speaker voiceprints',
    tier: 'advanced',
    isNew: false,
    effort: '2 wk',
    effortDaysAvg: 14,
    modalities: ['audio', 'video'],
    triggers: ['upload', 'backfill'],
    minGpuTier: 'T0',
    vramLabel: '<300 MB',
    vramPeakMB: 280,
    downloadLabel: '~34 MB',
    downloadEstMB: 34,
    coreModelsSummary: 'pyannote-seg-3.0 + WeSpeaker ResNet34',
    summary:
      'Language-agnostic diarisation whose speaker identities persist across every past and future recording.',
    description:
      'Layers diarisation on top of Whisper transcripts with persistent speaker centroids. Name "Speaker 2" as "Dana" once and every past and future recording where Dana speaks updates automatically—enabling queries like "Dana talking about budget" across 100+ languages including Hebrew.',
    useCase:
      'A small agency owner has 200 recorded client calls and asks for every call where the client CFO spoke, newest first, with action items.',
    models: [
      {
        id: 'onnx-community/pyannote-segmentation-3.0',
        role: 'Audio frame speaker segmentation',
        licence: 'MIT',
        dtype: 'fp32',
        sizeLabel: '~6 MB',
        vramMB: 120,
        downloadMB: 6,
      },
      {
        id: 'onnx-community/wespeaker-voxceleb-resnet34-LM',
        role: '256-d speaker voiceprint embeddings',
        licence: 'CC BY 4.0 (commercial OK w/ attribution)',
        dtype: 'fp32',
        sizeLabel: '~28 MB',
        vramMB: 160,
        downloadMB: 28,
      },
    ],
    avoidModels: ['Xenova/wavlm-base-plus-sv (CC BY-SA 3.0 share-alike)'],
    costSummary:
      'Host: one 256-d centroid per speaker per file (a few KB per recording). User: 34 MB once; faster than real time on WebGPU/WASM.',
    implementation:
      '10 s segmentation windows → turn embeddings → agglomerative clustering → cosine match against SpeakerProfile centroids with user confirmation. Prisma: SpeakerProfile & SpeakerTurn.',
    dataHonestyRule:
      'Render overlapping speech and short low-confidence turns greyed out rather than forcing an unverified speaker label.',
    dependsOn: [],
    unlocks: [11, 14, 17],
  },
  {
    num: 7,
    id: 'ledger',
    name: 'Ledger',
    subtitle: 'Receipts and invoices become grounded spreadsheet rows',
    tier: 'advanced',
    isNew: false,
    effort: '2–3 wk',
    effortDaysAvg: 17,
    modalities: ['pdf', 'image'],
    triggers: ['upload', 'backfill', 'on-demand'],
    minGpuTier: 'T1',
    vramLabel: '~1–2 GB',
    vramPeakMB: 1650,
    downloadLabel: '~0.5–1.5 GB',
    downloadEstMB: 1500,
    coreModelsSummary: 'Qwen3.5-0.8B (→2B) VLM',
    summary:
      'Turns receipt and invoice collections into verified CSV/XLSX tables where every cell links to an OCR bounding box.',
    description:
      'Drop receipts, invoices, payslips, or utility bills into a collection and Ledger extracts vendor, date, total, VAT, currency, and invoice number into a spreadsheet view. Every extracted value must match the OCR text layer at a bounding box.',
    useCase:
      'An Israeli freelancer prepares annual VAT filings from 600 mixed Hebrew/English receipts without uploading financial records to US cloud parsers.',
    models: [
      {
        id: 'onnx-community/Qwen3.5-0.8B-ONNX',
        role: 'Default vision-language extractor (T1)',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~500 MB',
        vramMB: 1100,
        downloadMB: 500,
      },
      {
        id: 'onnx-community/Qwen3.5-2B-ONNX',
        role: 'High-accuracy VLM extractor (T2+)',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~1.5 GB',
        vramMB: 1950,
        downloadMB: 1500,
      },
      {
        id: 'onnx-community/Qwen3-0.6B-ONNX',
        role: 'Text-only fallback over GLM-OCR output',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~400 MB',
        vramMB: 750,
        downloadMB: 400,
      },
    ],
    costSummary:
      'Beats $30/1,000 pages (Google Form Parser) or $0.10/doc specialized parsers. Host: 1–3 KB JSON per doc.',
    implementation:
      'Depends on OCR. Strict JSON schema prompt with single retry, fuzzy Hebrew/digit grounding against OCR tokens, and arithmetic line-sum validation. Prisma: DocRecord.',
    dataHonestyRule:
      'Values not found in the OCR layer are marked "unverified" and excluded from CSV/XLSX exports by default.',
    codeSnippet: `interface ReceiptV1 {\n  vendor: Cell<string>; date: Cell<string>; total: Cell<number>;\n  vat?: Cell<number>; currency: Cell<'ILS'|'USD'|'EUR'>;\n}`,
    dependsOn: [],
    unlocks: [12, 13, 16, 19],
  },
  {
    num: 8,
    id: 'redline',
    name: 'Redline',
    subtitle: 'Semantic version diff across PDFs and OCR scans',
    tier: 'advanced',
    isNew: false,
    effort: '1.5–2 wk',
    effortDaysAvg: 12,
    modalities: ['pdf', 'text', 'code'],
    triggers: ['on-demand'],
    minGpuTier: 'T1',
    vramLabel: 'reuses (~600 MB optional)',
    vramPeakMB: 600,
    downloadLabel: '0 MB (reuse)',
    downloadEstMB: 0,
    coreModelsSummary:
      'Existing embeddings + tiny-aya + optional Qwen3-Reranker',
    summary:
      'Aligns moved clauses semantically, flags numeric/date edits deterministically, and generates anchor-cited summaries.',
    description:
      'Compares two file versions or any two PDFs—even OCR’d scans—by aligning paragraphs by meaning so moved clauses render as moves rather than delete+add noise. Numbers, dates, and party names are diffed deterministically.',
    useCase:
      'A lawyer receives "v4_final_FINAL.pdf" back as a flat scan and immediately sees the moved liability clause and the cap reduced from 2M to 1M.',
    models: [
      {
        id: 'tiny-aya 3.35B (existing)',
        role: 'Anchor-cited summary generation over change list',
        licence: 'Existing platform model',
        dtype: 'q4',
        sizeLabel: 'Already cached',
        vramMB: 2100,
        downloadMB: 0,
      },
      {
        id: 'onnx-community/Qwen3-Reranker-0.6B-ONNX',
        role: 'Optional tie-breaker for ambiguous paragraph alignments',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~400 MB',
        vramMB: 600,
        downloadMB: 400,
      },
    ],
    costSummary:
      'Host: one cached JSON diff per version pair (KBs). User: zero new required downloads.',
    implementation:
      'Cosine similarity matrix + Hungarian assignment over chunks (`same|moved|edited|added|removed`), char diff on edited pairs, regex entity diff on numbers/dates, and citation-enforced LLM bullet synthesis.',
    dataHonestyRule:
      'Any LLM summary bullet without a verified change-ID anchor is automatically dropped before rendering.',
    dependsOn: [],
    unlocks: [],
  },
  {
    num: 13,
    id: 'chronicle',
    name: 'Chronicle',
    subtitle: 'Temporal timeline & expiry radar',
    tier: 'advanced',
    isNew: true,
    effort: '2 wk',
    effortDaysAvg: 14,
    modalities: ['pdf', 'image', 'text'],
    triggers: ['upload', 'backfill', 'on-demand'],
    minGpuTier: 'T1',
    vramLabel: '~0.5–1 GB',
    vramPeakMB: 750,
    downloadLabel: '0–500 MB',
    downloadEstMB: 400,
    coreModelsSummary: 'Date/duration parser + Qwen3-0.6B / Qwen3.5-0.8B',
    summary:
      'Extracts grounded renewal cutoffs, expiries, warranties, and deadlines into a private calendar timeline.',
    description:
      'Turns static folders of leases, passports, insurance policies, and vendor contracts into a live chronological deadline radar ("Lease auto-renews in 42 days · 60-day notice window starts Friday"), with private .ics export.',
    useCase:
      'A studio owner catches an automatic annual SaaS contract renewal three days before the cancellation cutoff without forwarding legal PDFs to a cloud AI calendar.',
    models: [
      {
        id: 'Deterministic Hebrew/English date & span parser',
        role: 'Candidate extraction & DD/MM locale heuristics',
        licence: 'Internal OSS',
        dtype: 'CPU',
        sizeLabel: '<1 MB',
        vramMB: 0,
        downloadMB: 0,
      },
      {
        id: 'onnx-community/Qwen3-0.6B-ONNX',
        role: 'Clause role classification & notice-window binding',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~400 MB (reuses #7/#8)',
        vramMB: 750,
        downloadMB: 400,
      },
    ],
    costSummary:
      'Host: ~500 B per TimelineEvent row. User: 0–400 MB; skips docs with no candidate dates.',
    implementation:
      'Only chunks with deterministic date/duration hits enter the LLM classifier. Prisma TimelineEvent indexed by (ownerId, isoDate) with due:<30d|90d|expired facets.',
    dataHonestyRule:
      'Ambiguous numeric dates (e.g. 04/05/2027 without locale confirmation) are marked ambiguous:true for user selection rather than silently guessing US vs IL order.',
    codeSnippet: `interface TimelineEvent {\n  fileId: string; kind: 'expiry'|'renewal'|'notice_cutoff'|'payment_due'|'warranty_end';\n  isoDate: string; noticeDays?: number; ambiguous: boolean; grounded: boolean;\n}`,
    dependsOn: [7],
    unlocks: [16],
  },
  {
    num: 14,
    id: 'rosetta',
    name: 'Rosetta',
    subtitle: 'On-device bilingual overlay & subtitle translator',
    tier: 'advanced',
    isNew: true,
    effort: '2–3 wk',
    effortDaysAvg: 17,
    modalities: ['pdf', 'image', 'audio', 'video', 'text'],
    triggers: ['on-demand'],
    minGpuTier: 'T1',
    vramLabel: '~0.5–1.4 GB',
    vramPeakMB: 1350,
    downloadLabel: '~70 MB–1.1 GB',
    downloadEstMB: 1100,
    coreModelsSummary: 'Qwen3-1.7B / Qwen3-0.6B + optional OPUS-MT pairs',
    summary:
      'Renders bilingual PDF bounding-box overlays and speaker-aligned .vtt subtitles entirely on-device.',
    description:
      'Translates confidential foreign-language contracts, civil records, medical labs, or recorded calls without touching Google Translate or DeepL. Paints translations over original PDF regions or syncs with Who Said What (#6) speaker turns.',
    useCase:
      'A family navigating overseas immigration or medical care translates 40 pages of birth certificates and lab reports in place with full privacy.',
    models: [
      {
        id: 'onnx-community/Qwen3-1.7B-ONNX',
        role: '100+ language contextual translator (T2+)',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~1.1 GB',
        vramMB: 1350,
        downloadMB: 1100,
      },
      {
        id: 'onnx-community/Qwen3-0.6B-ONNX',
        role: 'Compact translator fallback (T1)',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~400 MB',
        vramMB: 750,
        downloadMB: 400,
      },
      {
        id: 'Xenova/opus-mt-* (selected permissive pairs)',
        role: 'Optional ultra-fast T0/T1 WASM pair packs',
        licence: 'CC BY 4.0 / MIT (verify per pair)',
        dtype: 'q8',
        sizeLabel: '~70–150 MB per pair',
        vramMB: 220,
        downloadMB: 110,
      },
    ],
    avoidModels: ['facebook/nllb-200-* / Xenova/nllb-200-* (CC BY-NC 4.0)'],
    costSummary:
      'Beats ~$20/1M chars Cloud Translation API. Host: cached translation JSON/VTT (KBs/page).',
    implementation:
      'Groups OCR blocks in column-aware reading order, translates in 512-token streaming batches, and emits DerivedArtifact(kind:"translation") + .vtt subtitles.',
    dataHonestyRule:
      'Deterministic check verifies numbers, dates, and currency codes against source blocks and flags mismatches with check_numbers.',
    dependsOn: [6],
    unlocks: [20],
  },
  {
    num: 15,
    id: 'duplicate-radar',
    name: 'Duplicate Radar',
    subtitle: 'Exact, perceptual & semantic deduplication',
    tier: 'advanced',
    isNew: true,
    effort: '1.5–2 wk',
    effortDaysAvg: 12,
    modalities: ['image', 'pdf', 'audio'],
    triggers: ['upload', 'backfill', 'on-demand'],
    minGpuTier: 'T0',
    vramLabel: 'reuses (~420 MB fallback)',
    vramPeakMB: 420,
    downloadLabel: '0 MB (or ~150 MB)',
    downloadEstMB: 0,
    coreModelsSummary: 'One Space vectors + Canvas pHash + Laplacian sharpness',
    summary:
      'Catches burst shots, WhatsApp forwards, and re-scanned PDFs with an atomic "Merge & Keep Best" inspector.',
    description:
      'Goes far beyond SHA-256 byte hashes to spot resized image forwards, cropped screenshots, contracts re-scanned at different DPIs, and clipped audio duplicates. Side-by-side comparison scores resolution, blur, EXIF richness, and active shares.',
    useCase:
      'After importing 10 years of phone backups, a user reclaims 38 GB of compressed duplicates without breaking any shared folder links.',
    models: [
      {
        id: 'One Space (#5) MediaVector + Canvas 64-bit pHash',
        role: 'Near-duplicate candidate discovery & sharpness ranking',
        licence: 'Apache-2.0',
        dtype: 'Reuse + CPU/WASM',
        sizeLabel: '0 MB extra',
        vramMB: 0,
        downloadMB: 0,
      },
      {
        id: 'onnx-community/siglip2-base-patch16-224-ONNX',
        role: 'Optional standalone visual embedder if #5 is off',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~150 MB',
        vramMB: 420,
        downloadMB: 150,
      },
    ],
    costSummary:
      'Host: 8 B bigint pHash + DuplicateGroup metadata. User: 0 MB extra when One Space is active.',
    implementation:
      'Pre-filters via Hamming distance ≤6 on pHash or cosine ≥0.94 on MediaVector, verified by aspect ratio and OCR Jaccard similarity. Transfers tags/shares atomically on merge.',
    dataHonestyRule:
      'Never auto-deletes files; every cluster enters DuplicateGroup as pending review and soft-deletes replicas to Trash.',
    dependsOn: [5, 4],
    unlocks: [],
  },

  // COMPLEX (9-12 original + 16-18 new)
  {
    num: 9,
    id: 'witness',
    name: 'Witness',
    subtitle: 'Cited folder chat that self-audits every sentence',
    tier: 'complex',
    isNew: false,
    effort: '4–6 wk',
    effortDaysAvg: 35,
    modalities: ['text', 'pdf', 'image', 'audio', 'video', 'code'],
    triggers: ['on-demand'],
    minGpuTier: 'T1',
    vramLabel: '~2.5–3 GB peak (swapped)',
    vramPeakMB: 2800,
    downloadLabel: '~1.5–2.5 GB',
    downloadEstMB: 1900,
    coreModelsSummary: 'Qwen3-Reranker-0.6B + Qwen3.5-2B / Qwen3-4B',
    summary:
      'Answers questions with page/bbox/timestamp citations, then cross-encoder audits every sentence and strikes unsupported claims.',
    description:
      'Ask a folder anything. Answers cite PDF page and bounding box, audio timestamp, code line, or image region. After generation, a self-audit pass re-scores every sentence against its cited passage using a cross-encoder and strikes through unsupported sentences.',
    useCase:
      'A journalist searching 900 leaked documents asks "who approved the March transfer?" and sees 2 verified cited sentences plus 1 struck unsupported sentence she knows not to trust.',
    models: [
      {
        id: 'onnx-community/Qwen3-Reranker-0.6B-ONNX',
        role: 'Passage reranking & sentence-level self-audit',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~400 MB',
        vramMB: 650,
        downloadMB: 400,
      },
      {
        id: 'onnx-community/Qwen3.5-2B-ONNX',
        role: 'Cited answer generator (T1 4 GB cards)',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~1.5 GB',
        vramMB: 2150,
        downloadMB: 1500,
      },
      {
        id: 'onnx-community/Qwen3-4B-ONNX',
        role: 'Higher-capacity generator (T2+)',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~2.4 GB',
        vramMB: 2900,
        downloadMB: 2400,
      },
    ],
    costSummary:
      'Host: ChatThread & ChatTurn JSON rows (KBs). User: ~1.5–2.5 GB once; T0 falls back to evidence-only.',
    implementation:
      'XState witnessMachine: retrieve → rerank → swapModels → generate(stream) → swapModels → audit → done. Enforces [c3] citations per sentence and server-side permission scoping.',
    dataHonestyRule:
      'Sentences below the reranker verification threshold render struck through with "not found in your files". T0 runs evidence-only.',
    dependsOn: [5],
    unlocks: [16, 18, 20],
  },
  {
    num: 10,
    id: 'blackout',
    name: 'Blackout',
    subtitle: 'Cross-modal redaction, verified by re-inspection',
    tier: 'complex',
    isNew: false,
    effort: '5–8 wk',
    effortDaysAvg: 45,
    modalities: ['pdf', 'image', 'audio', 'video'],
    triggers: ['on-demand'],
    minGpuTier: 'T1',
    vramLabel: '~1 GB',
    vramPeakMB: 1000,
    downloadLabel: '~100–400 MB',
    downloadEstMB: 380,
    coreModelsSummary: 'GLiNER-PII + YuNet/BlazeFace + Whisper + WebCodecs',
    summary:
      'Creates redacted copies across PDFs, images, audio bleeps, and frame-blurred video—refusing to finish if re-OCR/ASR still detects PII.',
    description:
      'Never touches the original file. Burns black boxes into rasterised PDF pages (stripping text layers), blurs faces/plates in images, splices 1 kHz bleeps over spoken ID/card numbers in audio, and frame-blurs + bleeps video via WebCodecs.',
    useCase:
      'An HR manager shares an investigation video with external counsel with complainant names bleeped and bystanders’ faces blurred entirely inside the browser.',
    models: [
      {
        id: 'onnx-community/gliner_multi_pii-v1',
        role: 'Multilingual PII entity span detection',
        licence: 'Apache-2.0',
        dtype: 'uint8',
        sizeLabel: '~365 MB',
        vramMB: 650,
        downloadMB: 365,
      },
      {
        id: 'opencv/face_detection_yunet',
        role: 'Frame-by-frame face detection (note WIDER FACE data terms)',
        licence: 'MIT',
        dtype: 'fp32',
        sizeLabel: '~233 KB',
        vramMB: 90,
        downloadMB: 1,
      },
    ],
    costSummary:
      'Host: one redacted rendition per share. User: ~100–400 MB; video processes via WebCodecs + frame tracking.',
    implementation:
      'Editable RedactionPlan {targets[], method:"box"|"blur"|"bleep"} → pdf.js raster / OffscreenCanvas / AudioBuffer splice / WebCodecs MP4 muxer → mandatory verification pass.',
    dataHonestyRule:
      'Re-runs OCR, Whisper, and GLiNER on the generated output and refuses to publish the redacted copy if any target still leaks.',
    dependsOn: [1],
    unlocks: [],
  },
  {
    num: 11,
    id: 'kin',
    name: 'Kin',
    subtitle: 'One identity graph across faces, voices and names',
    tier: 'complex',
    isNew: false,
    effort: '6–10 wk',
    effortDaysAvg: 56,
    modalities: ['image', 'video', 'audio', 'pdf', 'text'],
    triggers: ['upload', 'backfill'],
    minGpuTier: 'T1',
    vramLabel: '~0.5–1.2 GB',
    vramPeakMB: 900,
    downloadLabel: '~50–300 MB',
    downloadEstMB: 270,
    coreModelsSummary: 'YuNet + SFace/AuraFace + #6 Voiceprints + GLiNER',
    summary:
      'Links face clusters, speaker voiceprints, and document person mentions into one user-confirmed identity graph.',
    description:
      'Connects Dana’s face cluster in photos, Dana’s voiceprint in meetings (#6), and "Dana Levi" in contracts into a unified Person page—strictly after the user confirms each cross-modal link. Includes per-person opt-out and one-click biometric wipe.',
    useCase:
      'A family archivist compiles "Grandpa Moshe" across 1,200 photos spanning 60 years, 14 digitised cassette recordings, and 30 scanned letters.',
    models: [
      {
        id: 'opencv/face_recognition_sface',
        role: 'Default 128-d face embeddings (disclose training provenance issue #313)',
        licence: 'Apache-2.0',
        dtype: 'int8',
        sizeLabel: '~9.9 MB',
        vramMB: 140,
        downloadMB: 10,
      },
      {
        id: 'fal/AuraFace-v1 (glintr100.onnx only)',
        role: 'Opt-in 512-d face embeddings on T2+',
        licence: 'Apache-2.0',
        dtype: 'fp32',
        sizeLabel: '~261 MB',
        vramMB: 620,
        downloadMB: 261,
      },
    ],
    avoidModels: [
      'InsightFace buffalo_l / antelopev2 (non-commercial research only)',
      'EdgeFace (CC BY-NC-SA 4.0)',
      'AuraFace bundled SCRFD/landmark files',
    ],
    costSummary:
      'Host: 128-d halfvec is 256 B/face (~26 MB per 100k faces). User: 10–270 MB once.',
    implementation:
      'Face detection → 5-point alignment → FaceInstance embeddings → worker HDBSCAN/leader clustering → Person & PersonLink confirmation tables.',
    dataHonestyRule:
      'Co-occurrence suggestions are never auto-merged across modalities without explicit user confirmation; includes a single "delete all biometric data" control.',
    dependsOn: [1, 5, 6],
    unlocks: [19],
  },
  {
    num: 12,
    id: 'librarian',
    name: 'Librarian',
    subtitle: 'An organiser agent that drafts plans in idle GPU time',
    tier: 'complex',
    isNew: false,
    effort: '6–10 wk',
    effortDaysAvg: 56,
    modalities: ['text', 'pdf', 'image', 'audio', 'video'],
    triggers: ['idle', 'on-demand'],
    minGpuTier: 'T1',
    vramLabel: '~2–3 GB',
    vramPeakMB: 2500,
    downloadLabel: '~0.4–2.5 GB',
    downloadEstMB: 2400,
    coreModelsSummary: 'Qwen3-4B / Qwen3-0.6B + One Space',
    summary:
      'Clusters recent uploads while idle on AC power and drafts typed, reversible move/tag/collection proposals.',
    description:
      'When the tab is idle and plugged in, Librarian clusters recent uploads in One Space (#5) using Ledger (#7) metadata hints and drafts clear organisation proposals with dry-run diffs. Executes nothing until approved, with one-click undo.',
    useCase:
      'A small-business owner opens Stashly on Monday morning to 3 tidy proposals covering 200 weekend scans, approves 2, edits 1, and finishes in a minute.',
    models: [
      {
        id: 'onnx-community/Qwen3-4B-ONNX',
        role: 'Cluster naming & typed Op tool-calling (T2+)',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~2.4 GB',
        vramMB: 2700,
        downloadMB: 2400,
      },
      {
        id: 'onnx-community/Qwen3-0.6B-ONNX',
        role: 'Lightweight planner for T1 4 GB cards',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~400 MB',
        vramMB: 750,
        downloadMB: 400,
      },
      {
        id: 'onnx-community/granite-4.0-350m-ONNX-web',
        role: 'Optional tiny Hermes-style tool router',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: '~250 MB',
        vramMB: 450,
        downloadMB: 250,
      },
    ],
    costSummary:
      'Host: Proposal JSON rows. User: 0.4–2.5 GB once; gated by AC power via Battery API.',
    implementation:
      'Embedding clusters are discovered deterministically; the LLM only names and justifies them against strict Op union schemas (`move|tag|collect`).',
    dataHonestyRule:
      'Hard guardrails: never delete, never share, cap Ops per proposal, and show explicit evidence per file.',
    codeSnippet: `type Op =\n  | { op: 'move'; fileIds: string[]; to: string }\n  | { op: 'tag'; fileIds: string[]; tag: string }\n  | { op: 'collect'; fileIds: string[]; collection: string };`,
    dependsOn: [5, 7],
    unlocks: [19],
  },
  {
    num: 16,
    id: 'watchtower',
    name: 'Watchtower',
    subtitle: 'Local knowledge graph & contradiction detector',
    tier: 'complex',
    isNew: true,
    effort: '5–7 wk',
    effortDaysAvg: 42,
    modalities: ['pdf', 'text', 'image'],
    triggers: ['backfill', 'idle', 'on-demand'],
    minGpuTier: 'T1',
    vramLabel: '~2–3 GB peak (swapped)',
    vramPeakMB: 2800,
    downloadLabel: '0 MB (reuses #1, #7, #9)',
    downloadEstMB: 0,
    coreModelsSummary: 'GLiNER + Qwen3.5-2B/Qwen3-4B + Qwen3-Reranker-0.6B',
    summary:
      'Compiles grounded entity-claim graphs inside sensitive folders and alerts on conflicting IBANs, terms, dates, or dosages.',
    description:
      'Continuously builds a private entity-and-claim graph across Legal, Medical, or Vendor folders and surfaces cross-document anomalies: an invoice IBAN differing from the master contract, conflicting insurance deductibles, or changed medical dosages.',
    useCase:
      'Before wiring $45,000, a finance lead catches a spoofed IBAN on a vendor PDF invoice that contradicts the original signed supplier onboarding agreement.',
    models: [
      {
        id: 'onnx-community/Qwen3.5-2B-ONNX',
        role: 'Structured {subject, predicate, object, effectiveDate} triple extraction',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: 'Reuses #7 / #9',
        vramMB: 2150,
        downloadMB: 0,
      },
      {
        id: 'onnx-community/Qwen3-Reranker-0.6B-ONNX',
        role: 'Cross-claim contradiction verification',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: 'Reuses #9',
        vramMB: 650,
        downloadMB: 0,
      },
    ],
    costSummary:
      'Host: GraphEntity & ClaimEdge rows (~1–2 KB/doc). User: 0 MB extra if #1, #7, #9 cached.',
    implementation:
      'Opt-in per folder. Sequential VRAM-swapped extractor → OCR grounding check → deterministic numeric/IBAN inequality + cross-encoder contradiction pairing.',
    dataHonestyRule:
      'Every claim requires a grounded OCR span before entering the graph; contradictions offer "Intentional update (supersedes older doc)" to suppress false alarms.',
    dependsOn: [1, 5, 7, 9, 13],
    unlocks: [],
  },
  {
    num: 17,
    id: 'vault-script',
    name: 'Vault Script',
    subtitle: 'Visual & audio storyboard editor for raw footage',
    tier: 'complex',
    isNew: true,
    effort: '6–9 wk',
    effortDaysAvg: 52,
    modalities: ['video', 'audio'],
    triggers: ['on-demand'],
    minGpuTier: 'T1',
    vramLabel: '~0.7–1.2 GB',
    vramPeakMB: 1100,
    downloadLabel: '~2 MB (reuses #3, #5, #6)',
    downloadEstMB: 2,
    coreModelsSummary: 'Silero VAD + #3 CLAP + #5 One Space + #6 + WebCodecs',
    summary:
      'Assemble rough-cut highlight reels by searching spoken words, speakers, sound cues, and visual keyframes—exported locally via WebCodecs.',
    description:
      'Turns folders of NDA customer interviews or family footage into a text-and-moment rough-cut editor. Search quotes, speaker turns (#6), laughter/applause (#3), or visual frames (#5), reorder clips like paragraphs, snap cuts to silence, and export MP4 or EDL/FCPXML.',
    useCase:
      'A product researcher edits 18 hours of confidential user interviews into a 4-minute highlight reel with optional Blackout (#10) face blurring—without uploading 4K footage.',
    models: [
      {
        id: 'snakers4/silero-vad (ONNX)',
        role: 'Speech pause snapping for clean non-clipped cuts',
        licence: 'MIT',
        dtype: 'fp32',
        sizeLabel: '~2 MB',
        vramMB: 60,
        downloadMB: 2,
      },
      {
        id: 'Reuses #3 CLAP, #5 One Space, #6 Diarize + WebCodecs',
        role: 'Multimodal moment retrieval & hardware-accelerated MP4 muxing',
        licence: 'Apache-2.0 / MIT',
        dtype: 'Reuse + WebCodecs',
        sizeLabel: '0 MB extra',
        vramMB: 950,
        downloadMB: 0,
      },
    ],
    costSummary:
      'Host: StoryCut JSON timelines (KBs). User: 2 MB Silero VAD; byte-range HTTP reads avoid full downloads.',
    implementation:
      'XState vaultScriptMachine: queryMoments → assembleEditList → snapVadBoundaries → preview → encodeMp4 | exportEdl. Optional Blackout pass hooks into the Canvas frame loop.',
    dataHonestyRule:
      'Timeline clips preserve exact source fileId + millisecond timestamps so reviewers can jump straight to unedited original context.',
    dependsOn: [3, 5, 6],
    unlocks: [],
  },
  {
    num: 18,
    id: 'sentinel',
    name: 'Sentinel',
    subtitle: 'Zero-knowledge encrypted search & vaults',
    tier: 'complex',
    isNew: true,
    effort: '6–10 wk',
    effortDaysAvg: 56,
    modalities: ['text', 'pdf', 'image', 'audio', 'video', 'code'],
    triggers: ['upload', 'on-demand'],
    minGpuTier: 'T1',
    vramLabel: '~0.7–1 GB',
    vramPeakMB: 950,
    downloadLabel: '0 MB (reuses #5, #9)',
    downloadEstMB: 0,
    coreModelsSummary:
      'EmbeddingGemma 2 (int8 MRL-128) + WebCrypto + OPFS Shards',
    summary:
      'Client-side encrypts both files and search vectors with AES-256-GCM; semantic search runs in browser RAM over compact OPFS shards.',
    description:
      'For ultra-sensitive vaults ("Medical", "Legal", "Personal Keys"), Sentinel encrypts files AND derived artifacts (text chunks, embeddings, JSON records) before upload. Queries download compact encrypted int8 MRL-128 index shards into OPFS and run kNN + Witness (#9) purely in client RAM.',
    useCase:
      'A therapist or investigative journalist gets full semantic search and cited Q&A across synced devices while proving Stashly’s database cannot inspect files or search indexes.',
    models: [
      {
        id: 'onnx-community/embeddinggemma-2-ONNX (128-d int8 MRL)',
        role: 'Ultra-compact 128 B/vector embeddings (~12.8 MB per 100k chunks)',
        licence: 'Apache-2.0',
        dtype: 'q4',
        sizeLabel: 'Reuses #5',
        vramMB: 950,
        downloadMB: 0,
      },
      {
        id: 'Browser SubtleCrypto (AES-256-GCM + HKDF + Argon2id)',
        role: 'Zero-knowledge shard & chunk encryption',
        licence: 'Web Standard',
        dtype: 'Native',
        sizeLabel: '0 MB',
        vramMB: 0,
        downloadMB: 0,
      },
    ],
    costSummary:
      'Host: opaque encrypted shard blobs on S3/Tigris (no plaintext pgvector rows). User: ~12.8 MB shard per 100k chunks.',
    implementation:
      'Vault encryptionMode: "zero-knowledge". Append-only encrypted ShardLog synced via ETag cursors and compacted in background; SIMD/WebGPU scan decrypts shards in ephemeral RAM.',
    dataHonestyRule:
      'Explicitly discloses trade-offs: server-side SQL facets are disabled in Sentinel vaults, and a lost recovery key permanently locks vault data.',
    dependsOn: [1, 5, 9],
    unlocks: [20],
  },

  // MOONSHOT (19-20 new)
  {
    num: 19,
    id: 'foundry',
    name: 'Foundry',
    subtitle: 'Personal idle-GPU retrieval & LoRA adapter',
    tier: 'moonshot',
    isNew: true,
    effort: '3–4 mo',
    effortDaysAvg: 105,
    modalities: ['text', 'pdf', 'image', 'audio', 'video'],
    triggers: ['idle'],
    minGpuTier: 'T1',
    vramLabel: '<50 MB (T1) / ~3 GB (T2+)',
    vramPeakMB: 50,
    downloadLabel: '0–400 MB',
    downloadEstMB: 0,
    coreModelsSummary:
      'Contrastive Projection Adapter (T1) / Qwen3-0.6B LoRA (T2+)',
    summary:
      'Learns your archive’s private jargon, project codenames, and visual motifs during idle AC time—never leaving your encrypted profile.',
    description:
      'Trains a lightweight personal adaptation layer strictly from your own local feedback signals: accepted Librarian (#12) moves, corrected Ledger (#7) cells, confirmed Kin (#11) links, and search clicks. Uses a <50 MB contrastive projection adapter on 4 GB T1 GPUs and rank-4 WebGPU LoRA on T2/T3.',
    useCase:
      'An architecture studio with decades of bespoke material codes and shorthand aliases sees internal queries like "Tamar facade pre-municipality" rank the exact CAD PDF first after two weeks.',
    models: [
      {
        id: 'Tier A: Contrastive Linear/MLP Residual Adapter (256×256) + Lexicon',
        role: 'T1 4 GB compatible online metric learning over One Space vectors',
        licence: 'Internal OSS',
        dtype: 'fp32 (WebGPU/WASM)',
        sizeLabel: '<1 MB weights',
        vramMB: 50,
        downloadMB: 0,
      },
      {
        id: 'Tier B: Rank-4 LoRA on Qwen3-0.6B / EmbeddingGemma 2 (T2/T3)',
        role: 'Gradient-checkpointed WebGPU/ORT Training delta (~8–20 MB)',
        licence: 'Apache-2.0 base',
        dtype: 'fp16/q4',
        sizeLabel: '~400 MB base + 12 MB delta',
        vramMB: 3100,
        downloadMB: 400,
      },
    ],
    costSummary:
      'Host: ~5–20 MB encrypted personal adapter blob. User: runs strictly idle + AC-plugged.',
    implementation:
      'XState foundryMachine: collectFeedbackPairs → validateHoldout → trainEpoch(idleSlice) → evalBeforeAfter → promote | discard.',
    dataHonestyRule:
      'Every epoch is gated by MRR@10 evaluation on a held-out golden slice; AI Lab provides a "Compare Base vs Personalised" toggle and one-click adapter reset.',
    dependsOn: [5, 7, 11, 12],
    unlocks: [],
  },
  {
    num: 20,
    id: 'swarm',
    name: 'Swarm',
    subtitle: 'Peer-to-peer WebRTC compute & encrypted vault mesh',
    tier: 'moonshot',
    isNew: true,
    effort: '3–5 mo',
    effortDaysAvg: 120,
    modalities: ['text', 'pdf', 'image', 'audio', 'video', 'code'],
    triggers: ['on-demand', 'backfill'],
    minGpuTier: 'T0',
    vramLabel: 'Host-tier dependent',
    vramPeakMB: 0,
    downloadLabel: '0 MB (shared runtime)',
    downloadEstMB: 0,
    coreModelsSummary:
      'E2EE WebRTC DataChannels + PeerWorkerTransport on ai-queue.ts',
    summary:
      'Lets T0 mobile/thin clients borrow your desktop GPU—or a trusted team’s WebGPU mesh—over E2EE WebRTC with zero cloud inference.',
    description:
      'Turns passive server deferral into live peer-to-peer GPU offload across two modes: (1) your phone streams encrypted chunks straight to your home desktop GPU for 4-second Witness (#9) or Blackout (#10) runs; (2) trusted small teams share Sentinel (#18) vaults where online members’ GPUs form a serverless private AI cluster.',
    useCase:
      'A lawyer in court on an iPad (T0) queries a 600-page encrypted case folder; her iPad connects via WebRTC to her office RTX workstation and gets cited bounding boxes in 4 seconds.',
    models: [
      {
        id: 'PeerWorkerTransport (ai-queue.ts) + WebRTC DTLS + ECDH P-256',
        role: 'End-to-end encrypted remote execution of any registered AIFeature',
        licence: 'Web Standards / OSS',
        dtype: 'Transport',
        sizeLabel: '0 MB',
        vramMB: 0,
        downloadMB: 0,
      },
    ],
    costSummary:
      'Host: WebSocket signalling + optional TURN relay (carries ciphertext only; zero GPU cost).',
    implementation:
      'Peers exchange signed TierManifest cards ({deviceTier, loadedModels, acPower}) so jobs route to whichever trusted node already holds the required weights warm in VRAM.',
    dataHonestyRule:
      'Every remote DerivedArtifact is signed by the computing peer’s key with {modelId, modelRev, inputHash} so recipients can verify provenance or spot-audit locally.',
    dependsOn: [5, 9, 14, 18],
    unlocks: [],
  },

  // EASY (1-4 original)
  {
    num: 1,
    id: 'tripwire',
    name: 'Tripwire',
    subtitle: 'Pre-share leak gate inside the share dialog',
    tier: 'easy',
    isNew: false,
    effort: '3–4 d',
    effortDaysAvg: 3.5,
    modalities: ['pdf', 'image', 'text', 'code'],
    triggers: ['on-share', 'upload', 'backfill'],
    minGpuTier: 'T0',
    vramLabel: '~610 MB (measured)',
    vramPeakMB: 610,
    downloadLabel: '~185 MB (WebGPU) or ~49 MB (WASM)',
    downloadEstMB: 185,
    coreModelsSummary:
      'GLiNER PII Edge + exact detectors (cards, IDs, IBANs, phones, keys)',
    summary:
      'Scans OCR text, code, and pixels right before creating a share link to surface an exposure manifest.',
    description:
      'Acts at the exact moment data leaves: opening Share scans OCR text, transcripts, code, and images to warn "This link exposes 1 Israeli ID number, 2 faces, 1 AWS secret key, 1 IBAN", with one-click handoff to Blackout (#10).',
    useCase:
      'A freelance accountant shares a "Q3 docs" folder with a client and catches a scanned payslip carrying another client’s ID number before the link is generated.',
    models: [
      {
        id: 'knowledgator/gliner-pii-edge-v1.0',
        role: 'PII span NER, chunk by chunk, in a worker (WebGPU)',
        licence: 'Apache-2.0',
        dtype: 'fp32 (WebGPU)',
        sizeLabel: '181 MB + 3.6 MB tokenizer',
        vramMB: 610,
        downloadMB: 185,
        note: 'Pinned at commit 9b7f39b.',
      },
      {
        id: 'knowledgator/gliner-pii-edge-v1.0 (quint8)',
        role: 'Same model on the CPU, used after any WebGPU failure',
        licence: 'Apache-2.0',
        dtype: 'quint8 (WASM)',
        sizeLabel: '46 MB + 3.6 MB tokenizer',
        vramMB: 0,
        downloadMB: 49,
      },
      {
        id: 'knowledgator/gliner-pii-small-v1.0',
        role: 'Higher-accuracy PII NER on T2+',
        licence: 'Verify card before ship',
        dtype: 'quint8',
        sizeLabel: '~86 MB',
        vramMB: 250,
        downloadMB: 86,
        note: 'Planned, not built yet.',
      },
      {
        id: 'MediaPipe BlazeFace short-range',
        role: 'Tiny face presence detector',
        licence: 'Apache-2.0',
        dtype: 'fp32',
        sizeLabel: '~230 KB',
        vramMB: 40,
        downloadMB: 1,
        note: 'Planned, not built yet: Tripwire reads text only so far.',
      },
    ],
    costSummary:
      'Host: one SensitiveScan per item with its findings (offsets, never the value). User: ~185 MB once; about 850 ms per 1,500-character chunk on WebGPU (17 s for a 20-chunk PDF) on a GTX 1650, so most files are scanned at upload, not at share time.',
    implementation:
      'Exact detectors (cards, Israeli IDs, IBANs, Israeli phones, credentials) run over every chunk, then GLiNER chunk by chunk as one AI-queue job each; the two are merged, exact wins on overlap. Any write to the item’s text drops its scan.',
    dataHonestyRule:
      'No scan row means "not scanned yet", never "clean". A stopped run saves what it found as partial.',
    codeSnippet: `const findings = await gliner.inference({\n  texts: chunks,\n  entities: ['person','id number','credit card','iban','email','phone','address'],\n  threshold: 0.5,\n});`,
    dependsOn: [],
    unlocks: [10, 11, 16, 18],
  },
  {
    num: 2,
    id: 'echo',
    name: 'Echo',
    subtitle: 'Render any document to Opus audio once, listen anywhere',
    tier: 'easy',
    isNew: false,
    effort: '3–5 d',
    effortDaysAvg: 4,
    modalities: ['pdf', 'text'],
    triggers: ['on-demand'],
    minGpuTier: 'T1',
    vramLabel: '~570 MB (measured)',
    vramPeakMB: 570,
    downloadLabel: '388 MB (+312 MB once for Hebrew)',
    downloadEstMB: 700,
    coreModelsSummary: 'BlueV3 (fp32) + RenikudPlus (Hebrew) + eSpeak NG',
    summary:
      'Reads Hebrew and English documents aloud on the GPU, saves the narration as Opus, and highlights the sentence being read.',
    description:
      'Turns PDFs, Markdown notes, or OCR scans into narrated audio saved beside the file as an Opus rendition, with the sentence being read highlighted in the viewer. Rendered once on desktop WebGPU and played anywhere, a phone included, with no model there.',
    useCase:
      'A law student renders 30 pages of case PDFs on her desktop at night and listens on her morning commute, following the highlighted sentence.',
    models: [
      {
        id: 'notmax123/BlueV3-onnx',
        role: 'Speech synthesis, voices Noa and Adam (8 flow steps, 44.1 kHz)',
        licence:
          'MIT; vocoder BigScience OpenRAIL-M; voices LibriTTS-R CC BY 4.0',
        dtype: 'fp32 (WebGPU)',
        sizeLabel: '388 MB',
        vramMB: 570,
        downloadMB: 388,
        note: 'int8 was measured slower on WebGPU. Pinned at commit e9fbcd9.',
      },
      {
        id: 'notmax123/RenikudPlus',
        role: 'Hebrew vowels and pronunciation (G2P), loaded only for Hebrew',
        licence: 'Apache-2.0 (weights)',
        dtype: 'int8 (WASM, CPU)',
        sizeLabel: '312 MB',
        vramMB: 0,
        downloadMB: 312,
        note: 'Pinned at commit 679c56c.',
      },
      {
        id: 'eSpeak NG via phonemizer 1.2.1',
        role: 'English pronunciation, and Latin words inside Hebrew text',
        licence: 'GPL-3.0',
        dtype: 'WASM (CPU)',
        sizeLabel: 'npm package',
        vramMB: 0,
        downloadMB: 0,
      },
    ],
    avoidModels: [
      'onnx-community/Kokoro-82M-v1.0-ONNX (fp16 graphs gave NaN audio on the GTX 1650, fp32 ran at 2.6× real time against BlueV3’s 4–6×, and it has no Hebrew)',
    ],
    costSummary:
      'Host: Opus at 64 kbps (7.90 s of speech was 63.9 KB) plus a JSON sidecar, in the user’s bucket. User: 388 MB once, 312 MB more the first time Hebrew is read; 0.8–1.4 s per 5 s Hebrew sentence warm on a GTX 1650.',
    implementation:
      'One sentence per chunk, one background AI-queue job per chunk; G2P runs outside the queue on the CPU. 48 kHz Opus via WebCodecs AudioEncoder and an own Ogg muxer → narration/{itemId}.ogg + narration/{itemId}.json (voice, model repo@revision, sentence segments).',
    dataHonestyRule:
      'Only Hebrew and English documents get a Listen button. The model gives no word timings, so highlighting is per sentence, never per word.',
    dependsOn: [],
    unlocks: [],
  },
  {
    num: 3,
    id: 'earmark',
    name: 'Earmark',
    subtitle: 'Search the sounds, not just the words',
    tier: 'easy',
    isNew: false,
    effort: '4–5 d',
    effortDaysAvg: 4.5,
    modalities: ['audio', 'video'],
    triggers: ['upload', 'backfill', 'on-demand'],
    minGpuTier: 'T1',
    vramLabel: '~500 MB',
    vramPeakMB: 500,
    downloadLabel: '~160 MB (q8)',
    downloadEstMB: 160,
    coreModelsSummary: 'CLAP HTSAT-unfused',
    summary:
      'Zero-shot audio event search ("dog barking", "applause", "baby laughing") plotted on the media timeline.',
    description:
      'Covers the non-speech soundtrack missed by Whisper. Users type any sound description and jump directly to matching timestamps across audio and video files.',
    useCase:
      'A family archivist with 400 hours of home videos searches "baby laughing" and gets a reel of 37 exact moments.',
    models: [
      {
        id: 'Xenova/clap-htsat-unfused',
        role: 'Shared 512-d audio/text embedding towers (48 kHz mono)',
        licence: 'Confirm upstream LAION card',
        dtype: 'q8',
        sizeLabel: '~160 MB',
        vramMB: 500,
        downloadMB: 160,
      },
    ],
    costSummary:
      'Host: 10 s windows (5 s hop) = ~0.7 MB/hour at halfvec(512). User: 160 MB once.',
    implementation:
      'Resample to 48 kHz, skip silent windows via VAD, index AudioMoment {fileId, tStart, tEnd, emb halfvec(512)}, and merge with Whisper hits in `/search?mode=sound`.',
    dataHonestyRule:
      'Merges sound hits alongside transcript hits as timestamped timeline moments with similarity ranking.',
    codeSnippet: `const clap = await pipeline('zero-shot-audio-classification', 'Xenova/clap-htsat-unfused', {\n  dtype: 'q8',\n  device: 'webgpu',\n});`,
    dependsOn: [],
    unlocks: [17],
  },
  {
    num: 4,
    id: 'parallax',
    name: 'Parallax',
    subtitle: 'Living, depth-aware photos & instant cutouts',
    tier: 'easy',
    isNew: false,
    effort: '3–4 d',
    effortDaysAvg: 3.5,
    modalities: ['image'],
    triggers: ['on-demand'],
    minGpuTier: 'T1',
    vramLabel: '~680 MB (measured)',
    vramPeakMB: 680,
    downloadLabel: '352 MB',
    downloadEstMB: 352,
    coreModelsSummary: 'Depth Anything V3 Mono Large (q4f16)',
    summary:
      'Generates depth maps for 2.5D hover parallax, synthetic focus-pull, foreground-aware crops, and transparent PNG cutouts.',
    description:
      'Adds a depth map to every photo for subtle 2.5D gallery parallax, a viewer focus-pull depth-of-field slider, one-click subject PNG cutouts, and improved saliency thumbnail crops.',
    useCase:
      'A wedding photographer sends an interactive gallery and exports transparent subject cutouts for album layouts right inside the drive.',
    models: [
      {
        id: 'Jens-Duttke/Depth-Anything-3-MONO-ONNX',
        role: 'Monocular depth map, 252 px input, 256 px 8-bit PNG out',
        licence: 'Apache-2.0',
        dtype: 'q4f16 (WebGPU only)',
        sizeLabel: '352 MB',
        vramMB: 680,
        downloadMB: 352,
        note: 'Depth Anything V3 Mono Large, pinned at commit 2a8856d. Needs shader-f16.',
      },
      {
        id: 'Xenova/modnet',
        role: 'Subject foreground alpha matting',
        licence: 'Apache-2.0',
        dtype: 'fp32',
        sizeLabel: '~6.6 MB',
        vramMB: 60,
        downloadMB: 7,
        note: 'Planned for cutouts, not built yet.',
      },
    ],
    avoidModels: ['briaai/RMBG-1.4 (non-commercial Creative Commons)'],
    costSummary:
      'Host: a 256 px depth PNG plus a 512 px WebP colour copy per photo, beside the file. User: 352 MB once; no WebGPU, no depth map.',
    implementation:
      'Runs from the item panel’s "Depth map" button, never after an upload. Saves depth/{itemId}.png and depth/{itemId}.webp through a presigned PUT; the item page draws a forward-warped mesh and the Images gallery an always-on sway, respecting prefers-reduced-motion.',
    dataHonestyRule:
      'Respects prefers-reduced-motion and only alters derived renditions, leaving original RAW/JPEG untouched.',
    dependsOn: [],
    unlocks: [15],
  },
]

export interface CostComparisonRow {
  workload: string
  volume: string
  cloudApi: string
  cloudCostUsd: number
  stashlyLocal: string
}

export const COST_COMPARISON_ROWS: CostComparisonRow[] = [
  {
    workload: 'OCR',
    volume: '200k PDF pages',
    cloudApi: 'Google Enterprise Document OCR ($1.50 / 1k pages)',
    cloudCostUsd: 300,
    stashlyLocal: '$0 inference',
  },
  {
    workload: 'Structured extraction (Ledger / Chronicle)',
    volume: '200k pages',
    cloudApi: 'Google Form Parser / Custom Extractor ($30 / 1k pages)',
    cloudCostUsd: 6000,
    stashlyLocal: '$0 inference',
  },
  {
    workload: 'Image labels',
    volume: '40k images',
    cloudApi: 'Cloud Vision label detection ($1.50 / 1k units)',
    cloudCostUsd: 58.5,
    stashlyLocal: '$0 inference',
  },
  {
    workload: 'Transcription',
    volume: '120k min (2,000 hrs)',
    cloudApi: 'gpt-4o-transcribe ($0.006 / min)',
    cloudCostUsd: 720,
    stashlyLocal: '$0 inference',
  },
  {
    workload: 'Machine translation (Rosetta)',
    volume: '10M characters',
    cloudApi: 'Cloud Translation API ($20 / 1M chars)',
    cloudCostUsd: 200,
    stashlyLocal: '$0 inference',
  },
  {
    workload: 'Embeddings',
    volume: '500M tokens',
    cloudApi: 'text-embedding-3-small ($0.02 / 1M tokens)',
    cloudCostUsd: 10,
    stashlyLocal: '$0 inference',
  },
]

export interface LicencePolicyEntry {
  model: string
  licence: string
  status: 'approved' | 'verify' | 'blocked'
  usedIn: string
  note: string
}

export const LICENCE_POLICY: LicencePolicyEntry[] = [
  {
    model: 'onnx-community/embeddinggemma-2-ONNX',
    licence: 'Apache-2.0',
    status: 'approved',
    usedIn: '#5 One Space, #15, #18, #19',
    note: 'Safe for commercial OSS (note: EmbeddingGemma v1 used the Gemma licence, unlike v2).',
  },
  {
    model: 'onnx-community/Qwen3-0.6B / 1.7B / 4B & Qwen3.5-0.8B / 2B',
    licence: 'Apache-2.0',
    status: 'approved',
    usedIn: '#7, #8, #9, #12, #13, #14, #16, #19',
    note: 'Covers VLM extraction, reranking, translation, planning, and Tier-B LoRA.',
  },
  {
    model: 'notmax123/BlueV3-onnx',
    licence: 'MIT; vocoder BigScience OpenRAIL-M; voices CC BY 4.0',
    status: 'approved',
    usedIn: '#2 Echo',
    note: 'The voices are trained on LibriTTS-R (CC BY 4.0): credit them where Echo shows. Settings → AI & privacy does.',
  },
  {
    model: 'notmax123/RenikudPlus & eSpeak NG (phonemizer 1.2.1)',
    licence: 'Apache-2.0 (weights) / GPL-3.0',
    status: 'approved',
    usedIn: '#2 Echo',
    note: 'Hebrew and English pronunciation. eSpeak NG was the owner’s choice over building polyg2p to WASM (7 Dec 2026).',
  },
  {
    model: 'Jens-Duttke/Depth-Anything-3-MONO-ONNX & Xenova/modnet',
    licence: 'Apache-2.0',
    status: 'approved',
    usedIn: '#4 Parallax',
    note: 'Depth Anything V3 Mono Large ships today; MODNet (cutouts, planned) replaces non-commercial RMBG-1.4.',
  },
  {
    model: 'onnx-community/pyannote-segmentation-3.0 & snakers4/silero-vad',
    licence: 'MIT',
    status: 'approved',
    usedIn: '#6 Who Said What, #17 Vault Script',
    note: 'Minimal footprint; safe for WASM and WebGPU.',
  },
  {
    model: 'onnx-community/wespeaker-voxceleb-resnet34-LM',
    licence: 'CC BY 4.0',
    status: 'approved',
    usedIn: '#6 Who Said What',
    note: 'Commercial use permitted; requires attribution in AI Lab.',
  },
  {
    model: 'opencv/face_recognition_sface & fal/AuraFace-v1 glintr100',
    licence: 'Apache-2.0',
    status: 'verify',
    usedIn: '#11 Kin',
    note: 'Disclose SFace training-data provenance (opencv_zoo #313); do not ship AuraFace SCRFD files.',
  },
  {
    model: 'knowledgator/gliner-pii-edge/small & Xenova/clap-htsat-unfused',
    licence: 'Verify card / LAION',
    status: 'verify',
    usedIn: '#1 Tripwire, #3 Earmark',
    note: 'Pin revisions and confirm upstream card licence before commercial release.',
  },
  {
    model: 'jinaai/jina-clip-v2 & facebook/nllb-200-*',
    licence: 'CC BY-NC 4.0',
    status: 'blocked',
    usedIn: 'Excluded (#5, #14)',
    note: 'Non-commercial clause prohibits OSS commercial product bundling.',
  },
  {
    model: 'briaai/RMBG-1.4, InsightFace buffalo_l, EdgeFace',
    licence: 'Non-Commercial / CC BY-NC-SA',
    status: 'blocked',
    usedIn: 'Excluded (#4, #11)',
    note: 'Explicitly prohibited; replaced by MODNet, SFace, and AuraFace glintr100.',
  },
]
