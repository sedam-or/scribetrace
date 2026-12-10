import { invoke } from "@tauri-apps/api/core";

import type { Rpc } from "./rpc.ts";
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
import { wrap } from "./wrap.ts";

/** The single place that talks to Tauri. Lint rule: no other file may import @tauri-apps. */
export const tauriRpc: Rpc = {
  chooseFolder: () => wrap(invoke<WorkspaceInfo | null>("choose_folder")),
  getWorkspace: () => wrap(invoke<WorkspaceInfo | null>("get_workspace")),
  listWorkspaces: () => wrap(invoke<WorkspaceInfo[]>("list_workspaces")),
  switchWorkspace: (path) => wrap(invoke<WorkspaceInfo>("switch_workspace", { path })),
  connectZotero: () => wrap(invoke<PaperItem[]>("list_zotero_papers")),
  importMarks: (paperId) =>
    wrap(invoke<ImportReport>("import_marks", { paperId })),
  readHistory: (paperId) => wrap(invoke<HistoryEvent[]>("read_history", { paperId })),
  list_milestones: (paperId) => wrap(invoke<Milestone[]>("list_milestones", { paperId })),
  milestone_diff: (paperId, fromId, toId) =>
    wrap(invoke<MilestoneDiff>("milestone_diff", { paperId, fromId, toId })),
  renameMilestone: (paperId, milestoneId, label) =>
    wrap(invoke<boolean>("rename_milestone", { paperId, milestoneId, label })),
  restoreMilestone: (paperId, milestoneId) =>
    wrap(invoke<RestoreReport>("restore_milestone", { paperId, milestoneId })),
  forgetPaper: (paperId) => wrap(invoke<number>("forget_paper", { paperId })),
  checkPurgeCleanup: (paperId) =>
    wrap(invoke<PurgeCleanupStatus>("check_purge_cleanup", { paperId })),
  cleanupPurgedFiles: (paperId) =>
    wrap(invoke<number>("cleanup_purged_files", { paperId })),
  readNote: (paperId) => wrap(invoke<string>("read_note", { paperId })),
  saveNote: (paperId, content) => wrap(invoke<void>("save_note", { paperId, content })),
  readNoteStatus: (paperId) =>
    wrap(invoke<NoteReadResult>("read_note_status", { paperId })),
  saveNoteStatus: (paperId, content, expectedHash = null) =>
    wrap(invoke<NoteSaveResult>("save_note_status", { paperId, content, expectedHash })),
  exportObsidian: (paperId, title) =>
    wrap(invoke<ObsidianExportReport | null>("export_obsidian", { paperId, title })),
  open_external: (request: PaperLinkRequest) =>
    wrap(invoke<ExternalOpenOutcome>("open_external", { target: request.target, paperId: request.paperId })),
  openPdfUrl: (url: string) =>
    wrap(invoke<ExternalOpenOutcome>("open_pdf_url", { url })),
  loadStudioPaper: (paperId: string) =>
    wrap(invoke<StudioPaperState | null>("load_studio_paper", { paperId })),
  saveStudioPaper: (state: StudioPaperState) =>
    wrap(invoke<void>("save_studio_paper", { state })),
  listStudioPapers: () =>
    wrap(invoke<StudioPaperState[]>("list_studio_papers")),
  recordStudioMilestone: (paperId: string, doi: string | null, label: string | null, marks: Mark[]) =>
    wrap(invoke<ImportReport>("record_studio_milestone", { paperId, doi, label, marks })),
};
