import {
  applyRestoredMarksToStudioPaper,
  buildStudioMarksForMilestone,
  MAX_NOTE_BYTES,
  noteHexDigest,
  utf8ByteLength,
} from "../utils/studioAnnotations.ts";
import type { Rpc } from "./rpc.ts";
import {
  type HistoryEvent,
  type Mark,
  type Milestone,
  type MilestoneDiff,
  type ExternalOpenOutcome,
  type PaperItem,
  type PaperLinkRequest,
  type StudioHighlight,
  type StudioPaperState,
  type StudioStroke,
  type WorkspaceInfo,
  type ZoteroErrorCode,
  ZoteroError,
} from "./types.ts";

export interface MockRpcOptions {
  initialWorkspace?: string | null;
  chosenFolder?: string | null;
  papers?: PaperItem[];
  failZoteroCode?: ZoteroErrorCode | string | null;
  zoteroDetail?: string;
  zoteroSeconds?: number;
  externalOutcome?: ExternalOpenOutcome;
  noteOutsideEditByPaper?: Record<string, boolean>;
  purgeCleanupByPaper?: Record<string, { hiddenCount: number; hiddenFiles: number }>;
}

/** Standard fixture papers drawn from tests/fixtures/zotero/ */
export const FIXTURE_PAPERS: PaperItem[] = [
  {
    id: "z_6WG6QNHB",
    title: "Attention is all you need",
    authors: "Vaswani et al.",
    year: "2017",
    marksCount: 3,
    doiDisplay: "10.48550/arXiv.1706.03762",
    linkAvailability: { doi: "available", pdf: "available", item: "available" },
  },
  {
    id: "z_KBPLWQT5",
    title: "Deep residual learning for image recognition",
    authors: "He et al.",
    year: "2016",
    marksCount: 2,
    doiDisplay: "10.1109/CVPR.2016.90",
    linkAvailability: { doi: "available", pdf: "available", item: "available" },
  },
  {
    id: "h_HMIBIMH7",
    title: "Language models are few-shot learners",
    authors: "Brown et al.",
    year: "2020",
    marksCount: 0,
    doiDisplay: null,
    linkAvailability: { doi: "no_doi", pdf: "no_zotero_key", item: "no_zotero_key" },
  },
];

/** Backend-only source data used by the mock RPC; never exposed in PaperItem. */
const MOCK_PDF_KEYS: Readonly<Record<string, string>> = {
  "z_6WG6QNHB": "EFGH6789",
  "z_KBPLWQT5": "H3E7BPJW",
  "z_EFGH6789": "EFGH6789",
  "z_H3E7BPJW": "H3E7BPJW",
};

const makeFixtureMark = (index: number): Mark => ({
  key: `mark-${String(index).padStart(3, "0")}`,
  kind: "highlight",
  text: `Reading note ${index}: a stable source helps preserve the argument.`,
  comment: index % 5 === 0 ? `Margin note ${index}.\nThis point is useful context.` : null,
  color: index % 2 === 0 ? "#ffd400" : "#5fbf7a",
  page_index: index % 42,
  added: `2026-10-${String((index % 28) + 1).padStart(2, "0")}T09:00:00Z`,
  modified: null,
});

let cachedBaseMarks: Mark[] | null = null;
function getBaseMilestoneMarks(): Mark[] {
  if (!cachedBaseMarks) {
    cachedBaseMarks = Array.from({ length: 200 }, (_, index) => makeFixtureMark(index + 1));
  }
  return cachedBaseMarks;
}
const editedMark = (index: number, changes: Partial<Mark>) => ({
  ...getBaseMilestoneMarks()[index - 1]!,
  ...changes,
});
const replaceFixtureMark = (marks: Mark[], replacement: Mark) =>
  marks.map((mark) => mark.key === replacement.key ? replacement : mark);

let cachedMilestoneSnapshots: Record<string, Mark[]> | null = null;
function getMilestoneSnapshots(): Record<string, Mark[]> {
  if (!cachedMilestoneSnapshots) {
    const base = getBaseMilestoneMarks();
    cachedMilestoneSnapshots = {
      "milestone-import": base.slice(0, 180),
      "milestone-refresh": base.slice(0, 188),
      "milestone-session": [
        ...replaceFixtureMark(
          base.slice(0, 188).filter((mark) => mark.key !== "mark-004"),
          editedMark(10, { comment: "Margin note 10 revised.\nThis point is useful context." }),
        ),
        ...base.slice(188, 193),
      ],
      "milestone-manual": [
        ...replaceFixtureMark(
          base.slice(0, 188).filter((mark) => !["mark-004", "mark-008"].includes(mark.key)),
          editedMark(10, { comment: "Margin note 10 revised.\nThis point is useful context." }),
        ),
        ...base.slice(188, 195),
      ],
      "milestone-latest": [
        ...replaceFixtureMark(
          base.slice(0, 188).filter((mark) => !["mark-004", "mark-008"].includes(mark.key)),
          editedMark(10, { comment: "Margin note 10 revised for final review.\nThis point is useful context." }),
        ),
        base[3]!,
        base[7]!,
        ...base.slice(188, 200),
      ],
    };
  }
  return cachedMilestoneSnapshots;
}

const MILESTONE_NOTES: Record<string, string> = {
  "milestone-import": "Read-through notes: baseline.",
  "milestone-refresh": "Read-through notes: baseline.\nAdded a question about scope.",
  "milestone-session": "Read-through notes: baseline.\nAdded a question about scope.\nSecond reading clarified the central claim.",
  "milestone-manual": "Read-through notes: baseline.\nSecond reading clarified the central claim.\nPrepared rebuttal outline.",
  "milestone-latest": "Read-through notes: baseline.\nSecond reading clarified the central claim.\nPrepared rebuttal outline.\nUpdated citations.",
};

export const FIXTURE_MILESTONES: Milestone[] = [
  { id: "milestone-import", ts: "2026-10-01T09:00:00Z", reason: "import", label: null, upto: { "mock-device": 180 } },
  { id: "milestone-refresh", ts: "2026-10-08T14:30:00Z", reason: "refresh", label: "Second reading", upto: { "mock-device": 189 } },
  { id: "milestone-session", ts: "2026-10-14T16:15:00Z", reason: "session", label: null, upto: { "mock-device": 195 } },
  { id: "milestone-manual", ts: "2026-10-21T11:20:00Z", reason: "manual", label: "Rebuttal notes", upto: { "mock-device": 198 } },
  { id: "milestone-latest", ts: "2026-11-01T10:05:00Z", reason: "refresh", label: null, upto: { "mock-device": 204 } },
];

let cachedVisibleHistory: HistoryEvent[] | null = null;
function getFixtureVisibleHistory(): HistoryEvent[] {
  if (!cachedVisibleHistory) {
    cachedVisibleHistory = [
      ...getBaseMilestoneMarks().map((mark, index) => ({
        v: 1,
        id: `fixture-mark-${String(index + 1).padStart(3, "0")}`,
        device: "mock-device",
        seq: fixtureMarkSequence(index + 1),
        ts: mark.added ?? "2026-10-01T09:00:00Z",
        author: "Me",
        type: "mark_import" as const,
        payload: mark,
      })),
      ...FIXTURE_MILESTONES.map((milestone) => ({
        v: 1,
        id: milestone.id,
        device: "mock-device",
        seq: (milestone.upto["mock-device"] ?? 0) + 1,
        ts: milestone.ts,
        author: "Me",
        type: "milestone" as const,
        payload: {
          label: milestone.label,
          reason: milestone.reason,
          upto: milestone.upto,
        },
      })),
      {
        v: 1,
        id: "fixture-rename-second-reading",
        device: "mock-device",
        seq: 206,
        ts: "2026-11-02T10:05:00Z",
        author: "Me",
        type: "milestone_rename" as const,
        payload: { milestone: "milestone-refresh", label: "Second reading" },
      },
    ].sort((left, right) => left.ts.localeCompare(right.ts) || left.seq - right.seq);
  }
  return cachedVisibleHistory;
}

function fixtureMarkSequence(markNumber: number): number {
  if (markNumber <= 180) return markNumber;
  if (markNumber <= 188) return markNumber + 1;
  if (markNumber <= 193) return markNumber + 2;
  if (markNumber <= 195) return markNumber + 3;
  return markNumber + 4;
}

function diffMilestoneMarks(fromId: string, toId: string, before: Mark[], after: Mark[]): MilestoneDiff {
  const beforeByKey = new Map(before.map((mark) => [mark.key, mark]));
  const afterByKey = new Map(after.map((mark) => [mark.key, mark]));
  const added: Mark[] = [];
  const removed: Mark[] = [];
  const edited: MilestoneDiff["edited"] = [];

  for (const mark of after) {
    const previous = beforeByKey.get(mark.key);
    if (!previous) {
      added.push(mark);
    } else if (markContentChanged(previous, mark)) {
      const noteDiff = diffNoteLines(previous.comment, mark.comment);
      edited.push({ key: mark.key, before: previous, after: mark, noteDiff });
    }
  }

  for (const mark of before) {
    if (!afterByKey.has(mark.key)) removed.push(mark);
  }

  const sortByKey = (left: Mark, right: Mark) => left.key.localeCompare(right.key);
  added.sort(sortByKey);
  removed.sort(sortByKey);
  edited.sort((left, right) => left.key.localeCompare(right.key));
  return {
    from: fromId,
    to: toId,
    added,
    removed,
    edited,
    noteDiff: diffNoteLines(MILESTONE_NOTES[fromId] ?? "", MILESTONE_NOTES[toId] ?? ""),
  };
}

function markContentChanged(before: Mark, after: Mark): boolean {
  return before.kind !== after.kind
    || before.text !== after.text
    || before.comment !== after.comment
    || before.color !== after.color
    || before.page_index !== after.page_index;
}

function diffNoteLines(before: string | null, after: string | null): MilestoneDiff["edited"][number]["noteDiff"] {
  const oldLines = before?.split(/\r?\n/) ?? [];
  const newLines = after?.split(/\r?\n/) ?? [];
  const lcs: number[][] = Array.from({ length: oldLines.length + 1 }, () => Array(newLines.length + 1).fill(0));

  for (let i = oldLines.length - 1; i >= 0; i--) {
    for (let j = newLines.length - 1; j >= 0; j--) {
      lcs[i]![j] = oldLines[i] === newLines[j]
        ? (lcs[i + 1]?.[j + 1] ?? 0) + 1
        : Math.max(lcs[i + 1]?.[j] ?? 0, lcs[i]?.[j + 1] ?? 0);
    }
  }

  const lines: MilestoneDiff["edited"][number]["noteDiff"] = [];
  let i = 0;
  let j = 0;
  while (i < oldLines.length && j < newLines.length) {
    if (oldLines[i] === newLines[j]) {
      lines.push({ op: "equal", text: oldLines[i]! });
      i++;
      j++;
    } else if ((lcs[i + 1]?.[j] ?? 0) >= (lcs[i]?.[j + 1] ?? 0)) {
      lines.push({ op: "remove", text: oldLines[i]! });
      i++;
    } else {
      lines.push({ op: "add", text: newLines[j]! });
      j++;
    }
  }
  while (i < oldLines.length) lines.push({ op: "remove", text: oldLines[i++]! });
  while (j < newLines.length) lines.push({ op: "add", text: newLines[j++]! });
  return lines;
}

export const SAMPLE_WORKSPACE_PATH = "sample://scribetrace-demo";

function anchoredHighlight(
  paragraphs: string[],
  id: string,
  page: number,
  color: string,
  paragraphIndex: number,
  quote: string,
  note: string,
  ts: string,
) {
  const idx = paragraphs[paragraphIndex]?.indexOf(quote) ?? -1;
  return {
    id,
    page,
    color,
    quote,
    note,
    ts,
    paragraphIndex,
    startOffset: idx >= 0 ? idx : null,
    endOffset: idx >= 0 ? idx + quote.length : null,
  };
}

const ATTENTION_PARAGRAPHS = [
  "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder. The best performing models also connect the encoder and decoder through an attention mechanism.",
  "We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely. Experiments on two machine translation tasks show these models to be superior in quality while being more parallelizable and requiring significantly less time to train.",
  "Self-attention connects all positions with a constant number of sequentially executed operations, whereas a recurrent layer requires O(n) sequential operations. Multi-head attention allows the model to jointly attend to information from different representation subspaces at different positions.",
  "1 Introduction",
  "Recurrent neural networks, long short-term memory, and gated recurrent neural networks have been firmly established as state of the art approaches in sequence modeling and transduction problems such as language modeling and machine translation. Recurrent models typically factor computation along the symbol positions of the input and output sequences, generating a sequence of hidden states h_t as a function of the previous hidden state h_{t-1} and the input for position t.",
  "This inherently sequential nature precludes parallelization within training examples, which becomes critical at longer sequence lengths as memory constraints limit batching across examples. Recent work has achieved significant improvements in computational efficiency through factorization tricks and conditional computation, while still leaving the fundamental constraint of sequential computation unchanged.",
  "2 Background",
  "The goal of reducing sequential computation forms the foundation of Extended Neural GPU, ByteNet, and ConvS2S, all of which use convolutional neural networks as basic building blocks. In those models, the number of operations required to relate signals from two arbitrary input or output positions grows linearly or logarithmically with distance, making it harder to learn dependencies between distant positions. In the Transformer this is reduced to a constant number of operations.",
  "3 Model Architecture",
  "Most competitive neural sequence transduction models have an encoder-decoder structure. Here, the encoder maps an input sequence of symbol representations (x_1, ..., x_n) to a sequence of continuous representations z = (z_1, ..., z_n). Given z, the decoder then generates an output sequence (y_1, ..., y_m) of symbols one element at a time.",
  "3.1 Encoder and Decoder Stacks",
  "The encoder is composed of a stack of N = 6 identical layers. Each layer has two sub-layers: a multi-head self-attention mechanism and a simple, position-wise fully connected feed-forward network. Residual connections wrap each sub-layer followed by layer normalization, LayerNorm(x + Sublayer(x)), with model dimension d_model = 512. The decoder inserts a third sub-layer performing multi-head attention over the output of the encoder stack, and masks future positions in self-attention so predictions for position i depend only on known outputs less than i.",
  "3.2 Scaled Dot-Product and Multi-Head Attention",
  "An attention function maps a query and a set of key-value pairs to an output. Scaled Dot-Product Attention computes dot products of queries with keys, divides each by sqrt(d_k), and applies a softmax function to obtain weights on values: Attention(Q, K, V) = softmax((Q K^T) / sqrt(d_k)) V. Dividing by sqrt(d_k) counteracts small gradients when d_k is large. Instead of performing a single attention function with d_model-dimensional keys, values, and queries, Multi-Head Attention linearly projects Q, K, V h = 8 times with learned projections into d_k = d_v = 64 dimensions and executes attention in parallel.",
  "4 Why Self-Attention",
  "Comparing self-attention, recurrent, and convolutional layers on complexity per layer, minimum sequential operations, and maximum path length between long-range dependencies shows that self-attention layers connect all positions with O(1) sequential operations and O(1) maximum path length, compared to O(n) for recurrent layers. Because self-attention operates in constant sequential depth and is faster whenever sequence length n is smaller than representation dimension d, it scales efficiently and produces more interpretable attention heads.",
  "5 Training and Results",
  "Models were trained on WMT 2014 English-German (4.5M sentence pairs) and English-French (36M sentence pairs) using Adam (beta_1 = 0.9, beta_2 = 0.98) with a warmup learning-rate schedule across 8 P100 GPUs. On WMT 2014 English-German, the big Transformer achieved 28.4 BLEU while training in 3.5 days; on WMT 2014 English-French, a single big model reached 41.8 BLEU at a small fraction of the training cost of prior state-of-the-art architectures.",
  "6 Conclusion",
  "The Transformer is the first sequence transduction model based entirely on attention, replacing recurrent layers in encoder-decoder architectures with multi-headed self-attention. Beyond machine translation, attention-based models generalize strongly to English constituency parsing and transfer naturally across multimodal sequence tasks.",
];

const RESNET_PARAGRAPHS = [
  "Deeper neural networks are more difficult to train. We present a residual learning framework to ease the training of networks that are substantially deeper than those used previously.",
  "We explicitly reformulate the layers as learning residual functions with reference to the layer inputs, instead of learning unreferenced functions. We provide comprehensive empirical evidence showing that these residual networks are easier to optimize and can gain accuracy from considerably increased depth.",
];

export const SAMPLE_STUDIO_PAPERS: Readonly<Record<string, StudioPaperState>> = {
  z_6WG6QNHB: {
    paperId: "z_6WG6QNHB",
    title: "Attention Is All You Need",
    authors: "Vaswani et al.",
    year: "2017",
    doi: "10.48550/arXiv.1706.03762",
    pdfUrl: "https://arxiv.org/pdf/1706.03762",
    sourceLabel: "arXiv Direct PDF",
    bodyParagraphs: ATTENTION_PARAGRAPHS,
    highlights: [
      anchoredHighlight(
        ATTENTION_PARAGRAPHS,
        "hl_sample_1",
        1,
        "yellow",
        1,
        "dispensing with recurrence and convolutions entirely",
        "Core architectural claim — pure attention removes sequential bottlenecks.",
        "2026-10-08T14:30:00Z",
      ),
      anchoredHighlight(
        ATTENTION_PARAGRAPHS,
        "hl_sample_2",
        2,
        "green",
        2,
        "constant number of sequentially executed operations",
        "Compare path length complexity vs RNN O(n) and conv O(log_k n).",
        "2026-10-14T16:15:00Z",
      ),
    ],
    strokes: [],
    updatedAt: "2026-11-01T10:05:00Z",
  },
  z_KBPLWQT5: {
    paperId: "z_KBPLWQT5",
    title: "Deep Residual Learning for Image Recognition",
    authors: "He et al.",
    year: "2016",
    doi: "10.1109/CVPR.2016.90",
    pdfUrl: "https://openaccess.thecvf.com/content_cvpr_2016/papers/He_Deep_Residual_Learning_CVPR_2016_paper.pdf",
    sourceLabel: "CVF Open Access PDF",
    bodyParagraphs: RESNET_PARAGRAPHS,
    highlights: [
      anchoredHighlight(
        RESNET_PARAGRAPHS,
        "hl_resnet_1",
        1,
        "yellow",
        1,
        "learning residual functions with reference to the layer inputs",
        "Skip connections address degradation without extra parameters.",
        "2026-10-10T09:15:00Z",
      ),
    ],
    strokes: [],
    updatedAt: "2026-10-10T09:15:00Z",
  },
  h_HMIBIMH7: {
    paperId: "h_HMIBIMH7",
    title: "Language Models Are Few-Shot Learners",
    authors: "Brown et al.",
    year: "2020",
    doi: null,
    pdfUrl: null,
    sourceLabel: "Local Reading Studio",
    bodyParagraphs: [
      "Scaling up language models greatly improves task-agnostic, few-shot performance, sometimes even reaching competitiveness with prior state-of-the-art fine-tuning approaches.",
      "Specifically, we train GPT-3, an autoregressive language model with 175 billion parameters, 10x more than any previous non-sparse language model, and test its performance in the few-shot setting without any gradient updates or fine-tuning.",
    ],
    highlights: [],
    strokes: [],
    updatedAt: "2026-10-12T11:00:00Z",
  },
};

/** Built-in sample workspace used by "Try with Sample Project" (R-36). */
export function createSampleRpc(): Rpc {
  return createMockRpc(getBaseMilestoneMarks().slice(0, 3), {
    initialWorkspace: SAMPLE_WORKSPACE_PATH,
    papers: FIXTURE_PAPERS,
  });
}

/** In-memory Rpc for tests and for running the UI without the shell. */
export function createMockRpc(
  marks: Mark[] = [],
  options: MockRpcOptions = {},
): Rpc {
  const history: HistoryEvent[] = [];
  const notesByPaper = new Map<string, string>();
  const studioByPaper = new Map<string, StudioPaperState>(
    Object.entries(SAMPLE_STUDIO_PAPERS).map(([id, state]) => [
      id,
      { ...state, bodyParagraphs: [...state.bodyParagraphs], highlights: state.highlights.map((h) => ({ ...h })), strokes: state.strokes.map((s) => ({ ...s, points: [...s.points] })) },
    ]),
  );
  const customMilestonesByPaper = new Map<string, Milestone[]>();
  const customSnapshots = new Map<string, Mark[]>();
  const customStudioSnapshots = new Map<
    string,
    { highlights: StudioHighlight[]; strokes: StudioStroke[] }
  >();
  const renamedLabels = new Map<string, string | null>();
  const purgedPapers = new Set<string>();
  const outsideEditByPaper = new Map<string, boolean>(
    Object.entries(options.noteOutsideEditByPaper ?? {}),
  );
  const purgeCleanupByPaper = new Map<string, { hiddenCount: number; hiddenFiles: number }>(
    Object.entries(options.purgeCleanupByPaper ?? {}),
  );
  let currentWorkspace: string | null = options.initialWorkspace !== undefined ? options.initialWorkspace : "/mock/workspace";
  const workspaces: string[] = currentWorkspace ? [currentWorkspace] : [];
  const papers = options.papers ?? FIXTURE_PAPERS;

  return {
    chooseFolder: () => {
      const selected = options.chosenFolder !== undefined ? options.chosenFolder : "/home/user/research";
      currentWorkspace = selected;
      if (selected && !workspaces.includes(selected)) {
        workspaces.push(selected);
      }
      return Promise.resolve(selected ? { path: selected } : null);
    },
    getWorkspace: () => {
      return Promise.resolve(currentWorkspace ? { path: currentWorkspace } : null);
    },
    listWorkspaces: () => {
      return Promise.resolve(workspaces.map((path) => ({ path })));
    },
    switchWorkspace: (path) => {
      if (!workspaces.includes(path)) {
        return Promise.reject(new ZoteroError("internal"));
      }
      currentWorkspace = path;
      return Promise.resolve({ path });
    },
    connectZotero: () => {
      if (options.failZoteroCode) {
        return Promise.reject(
          new ZoteroError(
            options.failZoteroCode,
            options.zoteroDetail,
            options.zoteroSeconds,
          ),
        );
      }
      return Promise.resolve([...papers]);
    },
    importMarks: (paperId) => {
      if (!currentWorkspace) {
        return Promise.reject(new Error("No project folder is open."));
      }
      if (!MOCK_PDF_KEYS[paperId]) {
        return Promise.reject(new ZoteroError("attachment_unresolved"));
      }
      for (const mark of marks) {
        history.push({
          v: 1,
          id: `mock-${history.length + 1}`,
          device: "local-1",
          seq: history.length + 1,
          ts: "2026-11-06T10:00:00Z",
          author: "Me",
          type: "mark_import",
          payload: mark,
        });
      }
      return Promise.resolve({ imported: marks.length, milestone: marks.length ? "mock-milestone" : null });
    },
    readHistory: (paperId) => Promise.resolve(
      purgedPapers.has(paperId)
        ? []
        : paperId === FIXTURE_PAPERS[0]?.id
          ? [...getFixtureVisibleHistory(), ...history].sort((left, right) => left.ts.localeCompare(right.ts) || left.seq - right.seq)
          : [...history],
    ),
    list_milestones: (paperId) => {
      if (purgedPapers.has(paperId)) return Promise.resolve([]);
      const extra = customMilestonesByPaper.get(paperId) ?? [];
      return Promise.resolve(
        [...FIXTURE_MILESTONES, ...extra].map((milestone) => ({
          ...milestone,
          label: renamedLabels.has(milestone.id) ? renamedLabels.get(milestone.id) ?? null : milestone.label,
          upto: { ...milestone.upto },
        })),
      );
    },
    milestone_diff: (paperId, fromId, toId) => {
      const snapshots = getMilestoneSnapshots();
      const baseSnap = snapshots[fromId] ?? customSnapshots.get(`${paperId}:${fromId}`);
      const nextSnap = snapshots[toId] ?? customSnapshots.get(`${paperId}:${toId}`);
      if (!baseSnap || !nextSnap) return Promise.reject(new ZoteroError("milestone_missing"));
      return Promise.resolve(diffMilestoneMarks(fromId, toId, baseSnap, nextSnap));
    },
    renameMilestone: (paperId, milestoneId, label) => {
      const hasFixture = FIXTURE_MILESTONES.some((m) => m.id === milestoneId);
      const hasCustom = (customMilestonesByPaper.get(paperId) ?? []).some((m) => m.id === milestoneId);
      if (!hasFixture && !hasCustom) return Promise.resolve(false);
      renamedLabels.set(milestoneId, label);
      return Promise.resolve(true);
    },
    restoreMilestone: (paperId, milestoneId) => {
      const snapshots = getMilestoneSnapshots();
      const targetMarks =
        snapshots[milestoneId] ?? customSnapshots.get(`${paperId}:${milestoneId}`);
      const known =
        (paperId === FIXTURE_PAPERS[0]?.id && FIXTURE_MILESTONES.some((m) => m.id === milestoneId)) ||
        (customMilestonesByPaper.get(paperId) ?? []).some((m) => m.id === milestoneId);
      if (!known || !targetMarks) {
        return Promise.resolve({ restored: false, beforeRestoreMilestone: null, restoredMarks: [] });
      }

      const existingCustom = customMilestonesByPaper.get(paperId) ?? [];
      const currentStudio = studioByPaper.get(paperId);
      const currentMarks = currentStudio
        ? buildStudioMarksForMilestone(currentStudio)
        : customSnapshots.get(`${paperId}:${existingCustom.at(-1)?.id ?? ""}`) ?? [];
      const lastId = existingCustom.at(-1)?.id ?? FIXTURE_MILESTONES.at(-1)?.id ?? "";
      const lastMarks =
        snapshots[lastId] ?? customSnapshots.get(`${paperId}:${lastId}`) ?? [];

      let beforeRestoreMilestone: string | null = null;
      if (JSON.stringify(currentMarks) !== JSON.stringify(lastMarks)) {
        beforeRestoreMilestone = `before-restore-${existingCustom.length + 1}`;
        existingCustom.push({
          id: beforeRestoreMilestone,
          ts: new Date().toISOString(),
          reason: "before_restore",
          label: null,
          upto: { "mock-device": 210 + existingCustom.length * 10 },
        });
        customMilestonesByPaper.set(paperId, existingCustom);
        customSnapshots.set(`${paperId}:${beforeRestoreMilestone}`, currentMarks);
        if (currentStudio) {
          customStudioSnapshots.set(`${paperId}:${beforeRestoreMilestone}`, {
            highlights: currentStudio.highlights.map((h) => ({ ...h })),
            strokes: currentStudio.strokes.map((s) => ({
              ...s,
              points: s.points.map((pt) => ({ ...pt })),
            })),
          });
        }
      }

      if (currentStudio) {
        const savedStudio = customStudioSnapshots.get(`${paperId}:${milestoneId}`);
        if (savedStudio) {
          studioByPaper.set(paperId, {
            ...currentStudio,
            highlights: savedStudio.highlights.map((h) => ({ ...h })),
            strokes: savedStudio.strokes.map((s) => ({
              ...s,
              points: s.points.map((pt) => ({ ...pt })),
            })),
            updatedAt: new Date().toISOString(),
          });
        } else {
          studioByPaper.set(paperId, applyRestoredMarksToStudioPaper(currentStudio, targetMarks));
        }
      }

      return Promise.resolve({
        restored: true,
        beforeRestoreMilestone,
        restoredMarks: targetMarks.map((m) => ({ ...m })),
      });
    },
    forgetPaper: (paperId) => {
      purgedPapers.add(paperId);
      notesByPaper.delete(paperId);
      studioByPaper.delete(paperId);
      customMilestonesByPaper.delete(paperId);
      purgeCleanupByPaper.delete(paperId);
      return Promise.resolve(1);
    },
    checkPurgeCleanup: (paperId) => {
      const entry = purgeCleanupByPaper.get(paperId);
      return Promise.resolve(entry ? { ...entry } : { hiddenCount: 0, hiddenFiles: 0 });
    },
    cleanupPurgedFiles: (paperId) => {
      const entry = purgeCleanupByPaper.get(paperId);
      const removed = entry?.hiddenFiles ?? 0;
      purgeCleanupByPaper.delete(paperId);
      return Promise.resolve(removed);
    },
    readNote: (paperId) => Promise.resolve(notesByPaper.get(paperId) ?? ""),
    saveNote: (paperId, content) => {
      if (utf8ByteLength(content) > MAX_NOTE_BYTES) {
        return Promise.reject(new ZoteroError("too_large"));
      }
      notesByPaper.set(paperId, content);
      return Promise.resolve();
    },
    readNoteStatus: (paperId) => {
      const content = notesByPaper.get(paperId) ?? "";
      return Promise.resolve({
        content,
        outsideEdit: outsideEditByPaper.get(paperId) ?? false,
        hash: noteHexDigest(content),
      });
    },
    saveNoteStatus: (paperId, content, expectedHash = null) => {
      if (utf8ByteLength(content) > MAX_NOTE_BYTES) {
        return Promise.reject(new ZoteroError("too_large"));
      }
      const prev = notesByPaper.get(paperId) ?? "";
      const outside =
        Boolean(expectedHash && prev.length > 0 && noteHexDigest(prev) !== expectedHash) ||
        (outsideEditByPaper.get(paperId) ?? false);
      notesByPaper.set(paperId, content);
      outsideEditByPaper.set(paperId, false);
      return Promise.resolve({ hash: noteHexDigest(content), outsideEdit: outside });
    },
    exportObsidian: (paperId) =>
      Promise.resolve({ written: 1, skipped: 0, targetPath: `/mock/obsidian/ScribeTrace/${paperId}.md` }),
    open_external: ({ paperId, target }: PaperLinkRequest) => {
      const paper = papers.find((item) => item.id === paperId);
      if (!paper) return Promise.reject(new ZoteroError("attachment_unresolved"));
      const availabilityCode = paper.linkAvailability[target === "doi" ? "doi" : target === "pdf" ? "pdf" : "item"];
      if (availabilityCode !== "available") return Promise.reject(new ZoteroError(availabilityCode));
      return Promise.resolve(options.externalOutcome ?? "opened");
    },
    openPdfUrl: () => Promise.resolve(options.externalOutcome ?? "opened"),
    loadStudioPaper: (paperId) => Promise.resolve(studioByPaper.get(paperId) ?? null),
    saveStudioPaper: (state) => {
      studioByPaper.set(state.paperId, state);
      return Promise.resolve();
    },
    listStudioPapers: () =>
      Promise.resolve(
        Array.from(studioByPaper.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      ),
    recordStudioMilestone: (paperId, _doi, label, studioMarks) => {
      purgedPapers.delete(paperId);
      const existing = customMilestonesByPaper.get(paperId) ?? [];
      const seqBase = 210 + existing.length * 10 + studioMarks.length;
      const msId = `studio-ms-${existing.length + 1}`;
      for (const mark of studioMarks) {
        history.push({
          v: 1,
          id: `studio-ev-${history.length + 1}`,
          device: "mock-device",
          seq: history.length + 1,
          ts: new Date().toISOString(),
          author: "Me",
          type: "mark_import",
          payload: mark,
        });
      }
      const milestone: Milestone = {
        id: msId,
        ts: new Date().toISOString(),
        reason: "manual",
        label,
        upto: { "mock-device": seqBase },
      };
      existing.push(milestone);
      customMilestonesByPaper.set(paperId, existing);
      customSnapshots.set(`${paperId}:${msId}`, studioMarks);
      const liveStudio = studioByPaper.get(paperId);
      if (liveStudio) {
        customStudioSnapshots.set(`${paperId}:${msId}`, {
          highlights: liveStudio.highlights.map((h) => ({ ...h })),
          strokes: liveStudio.strokes.map((s) => ({
            ...s,
            points: s.points.map((pt) => ({ ...pt })),
          })),
        });
      }
      return Promise.resolve({ imported: studioMarks.length, milestone: msId });
    },
  };
}
