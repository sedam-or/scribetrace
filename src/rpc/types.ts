// Wire types. They mirror the serde output of scribetrace-core (snake_case fields).

export interface Mark {
  key: string;
  kind: string;
  text: string | null;
  comment: string | null;
  color: string | null;
  page_index: number | null;
  added: string | null;
  modified: string | null;
}

interface HistoryEventBase {
  v: number;
  id: string;
  device: string;
  seq: number;
  ts: string;
  author: string;
}

export type HistoryEvent =
  | (HistoryEventBase & { type: "mark_import"; payload: Mark })
  | (HistoryEventBase & { type: "milestone"; payload: MilestoneEventPayload })
  | (HistoryEventBase & { type: "milestone_rename"; payload: MilestoneRenameEventPayload })
  | (HistoryEventBase & { type: "milestone_restore"; payload: MilestoneRestoreEventPayload });

export interface MilestoneEventPayload {
  label: string | null;
  reason: MilestoneReason;
  upto: Record<string, number>;
}

export interface MilestoneRenameEventPayload {
  milestone: string;
  label: string | null;
}

export interface MilestoneRestoreEventPayload {
  milestone: string;
  seen: Record<string, number>;
}

export interface RestoreReport {
  restored: boolean;
  beforeRestoreMilestone: string | null;
  restoredMarks: Mark[];
}

export interface NoteReadResult {
  content: string;
  outsideEdit: boolean;
  hash: string;
}

export interface NoteSaveResult {
  hash: string;
  outsideEdit: boolean;
}

export interface PurgeCleanupStatus {
  hiddenCount: number;
  hiddenFiles: number;
}

export interface WorkspaceInfo {
  path: string;
  name?: string;
  isSample?: boolean;
}

export interface ObsidianExportReport {
  written: number;
  skipped: number;
  targetPath: string;
}

export interface ImportReport {
  imported: number;
  milestone: string | null;
}

export type MilestoneReason = "import" | "refresh" | "session" | "manual" | "before_restore";

export interface Milestone {
  id: string;
  ts: string;
  reason: MilestoneReason;
  label: string | null;
  upto: Record<string, number>;
}

export interface DiffLine {
  op: "equal" | "add" | "remove";
  text: string;
}

export interface EditedMark {
  key: string;
  before: Mark;
  after: Mark;
  noteDiff: DiffLine[];
}

export interface MilestoneDiff {
  from: string;
  to: string;
  added: Mark[];
  removed: Mark[];
  edited: EditedMark[];
  noteDiff: DiffLine[];
}

export interface PaperItem {
  id: string;
  title: string;
  authors?: string;
  year?: string | number;
  marksCount: number;
  doiDisplay: string | null;
  linkAvailability: LinkAvailability;
}

export type LinkAvailabilityCode = "available" | "no_doi" | "no_pdf" | "no_zotero_key";

export interface LinkAvailability {
  doi: LinkAvailabilityCode;
  pdf: LinkAvailabilityCode;
  item: LinkAvailabilityCode;
}

export type PaperLinkKind = "doi" | "zotero_pdf" | "zotero_select";
export type PaperLinkTarget = "doi" | "pdf" | "item";

export interface PaperLinkRequest {
  target: PaperLinkTarget;
  paperId: string;
}

export type ExternalOpenOutcome = "opened" | "cancelled";

export type StudioHighlightColor = "yellow" | "green" | "red";

export interface StudioHighlight {
  id: string;
  page: number;
  color: StudioHighlightColor | string;
  quote: string;
  note: string;
  ts: string;
  paragraphIndex?: number | null;
  startOffset?: number | null;
  endOffset?: number | null;
}

export interface StudioStrokePoint {
  x: number;
  y: number;
}

export interface StudioStroke {
  id: string;
  color: string;
  width: number;
  points: StudioStrokePoint[];
}

export interface StudioPaperState {
  paperId: string;
  title: string;
  authors?: string | null;
  year?: string | null;
  doi?: string | null;
  pdfUrl?: string | null;
  sourceLabel?: string | null;
  bodyParagraphs: string[];
  highlights: StudioHighlight[];
  strokes: StudioStroke[];
  updatedAt: string;
}

export type ZoteroErrorCode =
  | "refused"
  | "forbidden"
  | "timeout"
  | "version"
  | "too_large"
  | "bad_answer"
  | "no_doi"
  | "no_zotero_key"
  | "zotero_not_running"
  | "attachment_unresolved"
  | "milestone_missing"
  | "internal";

export class ZoteroError extends Error {
  readonly code: ZoteroErrorCode | string;
  readonly detail?: string;
  readonly seconds?: number;

  constructor(code: ZoteroErrorCode | string, detail?: string, seconds?: number) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "ZoteroError";
    this.code = code;
    this.detail = detail;
    this.seconds = seconds;
  }
}
