import type {
  ExternalOpenOutcome,
  HistoryEvent,
  ImportReport,
  Mark,
  Milestone,
  MilestoneDiff,
  NoteReadResult,
  NoteSaveResult,
  ObsidianExportReport,
  PaperItem,
  PaperLinkRequest,
  PurgeCleanupStatus,
  RestoreReport,
  StudioPaperState,
  WorkspaceInfo,
} from "./types.ts";

/**
 * The only way the UI reaches the core. Tauri `invoke` is one adapter (tauri-adapter.ts);
 * an HTTP adapter for the `scribetrace serve` fallback would be the second.
 */
export interface Rpc {
  chooseFolder(): Promise<WorkspaceInfo | null>;
  getWorkspace(): Promise<WorkspaceInfo | null>;
  listWorkspaces?(): Promise<WorkspaceInfo[]>;
  switchWorkspace?(path: string): Promise<WorkspaceInfo>;
  connectZotero(): Promise<PaperItem[]>;
  importMarks(paperId: string): Promise<ImportReport>;
  readHistory(paperId: string): Promise<HistoryEvent[]>;
  list_milestones?(paperId: string): Promise<Milestone[]>;
  milestone_diff?(paperId: string, fromId: string, toId: string): Promise<MilestoneDiff>;
  renameMilestone?(paperId: string, milestoneId: string, label: string | null): Promise<boolean>;
  restoreMilestone?(paperId: string, milestoneId: string): Promise<RestoreReport>;
  forgetPaper?(paperId: string): Promise<number>;
  checkPurgeCleanup?(paperId: string): Promise<PurgeCleanupStatus>;
  cleanupPurgedFiles?(paperId: string): Promise<number>;
  readNote?(paperId: string): Promise<string>;
  saveNote?(paperId: string, content: string): Promise<void>;
  readNoteStatus?(paperId: string): Promise<NoteReadResult>;
  saveNoteStatus?(
    paperId: string,
    content: string,
    expectedHash?: string | null,
  ): Promise<NoteSaveResult>;
  exportObsidian?(paperId: string, title: string): Promise<ObsidianExportReport | null>;
  open_external(request: PaperLinkRequest): Promise<ExternalOpenOutcome>;
  openPdfUrl?(url: string): Promise<ExternalOpenOutcome>;
  loadStudioPaper?(paperId: string): Promise<StudioPaperState | null>;
  saveStudioPaper?(state: StudioPaperState): Promise<void>;
  listStudioPapers?(): Promise<StudioPaperState[]>;
  recordStudioMilestone?(
    paperId: string,
    doi: string | null,
    label: string | null,
    marks: Mark[],
  ): Promise<ImportReport>;
  importJsonlPaper?(jsonl: string, filename?: string): Promise<StudioPaperState | null>;
}
