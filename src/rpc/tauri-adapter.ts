import { invoke } from "@tauri-apps/api/core";

import type { Rpc } from "./rpc.ts";
import type {
  ExternalOpenOutcome,
  HistoryEvent,
  ImportReport,
  Milestone,
  MilestoneDiff,
  ObsidianExportReport,
  PaperItem,
  PaperLinkRequest,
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
  forgetPaper: (paperId) => wrap(invoke<number>("forget_paper", { paperId })),
  readNote: (paperId) => wrap(invoke<string>("read_note", { paperId })),
  saveNote: (paperId, content) => wrap(invoke<void>("save_note", { paperId, content })),
  exportObsidian: (paperId, title) =>
    wrap(invoke<ObsidianExportReport | null>("export_obsidian", { paperId, title })),
  open_external: (request: PaperLinkRequest) =>
    wrap(invoke<ExternalOpenOutcome>("open_external", { target: request.target, paperId: request.paperId })),
};
