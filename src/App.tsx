import { useEffect, useMemo, useState } from "react";

import { AppShell } from "./components/AppShell.tsx";
import { Button } from "./components/Button.tsx";
import { EmptyState } from "./components/EmptyState.tsx";
import { PaperListRow } from "./components/PaperListRow.tsx";
import { SetupView } from "./components/SetupView.tsx";
import { HistoryPanel } from "./HistoryPanel.tsx";
import { PaperPage, type PaperPageError } from "./components/PaperPage.tsx";
import { MilestoneTimeline } from "./components/MilestoneTimeline.tsx";
import { WebSandboxView } from "./components/WebSandboxView.tsx";
import { importPaper, type ViewState } from "./model.ts";
import { createSampleRpc, SAMPLE_WORKSPACE_PATH } from "./rpc/mock.ts";
import type { Rpc } from "./rpc/rpc.ts";
import { ZoteroError, type PaperItem, type PaperLinkKind, type WorkspaceInfo } from "./rpc/types.ts";
import { createPaperLinkAdapter } from "./rpc/paper-link-adapter.ts";
import { setupReducer, type SetupState } from "./setupMachine.ts";
import { t } from "./strings.ts";

function getPaperLinkError(error: unknown): PaperPageError {
  const code = error instanceof ZoteroError ? error.code : "internal";
  const bodyKey = code === "no_doi"
    ? "paper.error.no_doi"
    : code === "no_zotero_key"
      ? "paper.error.no_zotero_key"
      : code === "no_pdf"
        ? "paper.missing.no_pdf"
      : code === "refused" || code === "zotero_not_running"
        ? "paper.error.zotero_not_running"
        : null;

  return {
    title: t("paper.error.title"),
    body: bodyKey ? t(bodyKey) : t("error.generic", { detail: code }),
  };
}

function formatWorkspaceName(ws: WorkspaceInfo): string {
  if (ws.isSample || ws.path === SAMPLE_WORKSPACE_PATH) {
    return t("workspace.sample.name");
  }
  if (ws.name) return ws.name;
  const segments = ws.path.split(/[\\/]/).filter(Boolean);
  return segments[segments.length - 1] ?? ws.path;
}

export interface AppProps {
  rpc: Rpc;
  initialSetupState?: SetupState;
  initialTrack?: "desktop" | "web";
  oaProxyUrl?: string;
}

export function App({ rpc, initialSetupState, initialTrack = "desktop", oaProxyUrl }: AppProps) {
  const sampleRpc = useMemo(() => createSampleRpc(), []);
  const [setupState, setSetupState] = useState<SetupState>(
    initialSetupState ?? { kind: "unconfigured" },
  );
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>(() => {
    if (initialSetupState && initialSetupState.kind !== "unconfigured") {
      return [{ path: initialSetupState.workspacePath }];
    }
    return [];
  });
  const [sampleActive, setSampleActive] = useState(false);
  const [track, setTrack] = useState<"desktop" | "web">(initialTrack);
  const [onFocusNotice, setOnFocusNotice] = useState(false);
  const [pendingFocusPapers, setPendingFocusPapers] = useState<PaperItem[] | null>(null);
  const [paperQuery, setPaperQuery] = useState("");
  const [selectedPaperId, setSelectedPaperId] = useState<string | null>(null);
  const [historyState, setHistoryState] = useState<ViewState>({ kind: "idle" });
  const [showHistory, setShowHistory] = useState(false);
  const [showAllEvents, setShowAllEvents] = useState(false);
  const [paperError, setPaperError] = useState<PaperPageError | null>(null);

  const activeRpc = sampleActive ? sampleRpc : rpc;
  const paperLinks = useMemo(() => createPaperLinkAdapter(activeRpc), [activeRpc]);

  const upsertWorkspace = (ws: WorkspaceInfo) => {
    setWorkspaces((prev) => (prev.some((item) => item.path === ws.path) ? prev : [...prev, ws]));
  };

  useEffect(() => {
    if (initialSetupState) return;
    void rpc.getWorkspace().then((ws) => {
      if (ws) {
        upsertWorkspace(ws);
        setSetupState((prev) =>
          prev.kind === "unconfigured"
            ? setupReducer(prev, { type: "CHOOSE_FOLDER", workspacePath: ws.path })
            : prev,
        );
      }
    });
    if (rpc.listWorkspaces) {
      void rpc.listWorkspaces().then((list) => {
        for (const ws of list) upsertWorkspace(ws);
      });
    }
  }, [rpc, initialSetupState]);

  // On-Focus Zotero Refresh Check (R-37): single check when window gains focus, zero background polling.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (track !== "desktop" || sampleActive || setupState.kind !== "connected") return;

    const currentSignature = setupState.papers.map((p) => `${p.id}:${p.marksCount}`).join("|");
    const onFocus = () => {
      void rpc.connectZotero().then(
        (freshPapers) => {
          const nextSignature = freshPapers.map((p) => `${p.id}:${p.marksCount}`).join("|");
          if (nextSignature !== currentSignature) {
            setPendingFocusPapers(freshPapers);
            setOnFocusNotice(true);
          }
        },
        () => {
          // Zotero not running; stay quiet on focus check.
        },
      );
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [track, sampleActive, setupState, rpc]);

  const handleChooseFolder = async () => {
    try {
      const chosen = await rpc.chooseFolder();
      if (chosen) {
        setSampleActive(false);
        upsertWorkspace(chosen);
        setShowHistory(false);
        setShowAllEvents(false);
        setPaperError(null);
        setPaperQuery("");
        setSetupState((prev) =>
          setupReducer(prev, { type: "CHOOSE_FOLDER", workspacePath: chosen.path }),
        );
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setSetupState((prev) =>
        setupReducer(prev, { type: "CONNECT_ERROR", errorCode: "internal", detail: msg }),
      );
    }
  };

  const handleTrySample = async () => {
    const sampleWs: WorkspaceInfo = {
      path: SAMPLE_WORKSPACE_PATH,
      name: t("workspace.sample.name"),
      isSample: true,
    };
    upsertWorkspace(sampleWs);
    setSampleActive(true);
    setShowHistory(false);
    setShowAllEvents(false);
    setPaperError(null);
    setPaperQuery("");
    const papers = await sampleRpc.connectZotero();
    setSetupState({
      kind: "connected",
      workspacePath: SAMPLE_WORKSPACE_PATH,
      papers,
    });
    setSelectedPaperId(papers[0]?.id ?? null);
  };

  const handleSwitchWorkspace = async (path: string) => {
    if (path === SAMPLE_WORKSPACE_PATH) {
      await handleTrySample();
      return;
    }
    try {
      const switched = rpc.switchWorkspace ? await rpc.switchWorkspace(path) : { path };
      setSampleActive(false);
      setShowHistory(false);
      setShowAllEvents(false);
      setPaperError(null);
      setPaperQuery("");
      setSetupState((prev) =>
        prev.kind === "connected"
          ? { ...prev, workspacePath: switched.path }
          : { kind: "folder_chosen", workspacePath: switched.path },
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setSetupState((prev) =>
        setupReducer(prev, { type: "CONNECT_ERROR", errorCode: "internal", detail: msg }),
      );
    }
  };

  const handleConnect = async () => {
    setSetupState((prev) => setupReducer(prev, { type: "CONNECT_START" }));
    try {
      const papers = await activeRpc.connectZotero();
      setSetupState((prev) =>
        setupReducer(prev, { type: "CONNECT_SUCCESS", papers }),
      );
      if (papers.length > 0 && !selectedPaperId) {
        setSelectedPaperId(papers[0]?.id ?? null);
      }
    } catch (e) {
      if (e instanceof ZoteroError) {
        setSetupState((prev) =>
          setupReducer(prev, {
            type: "CONNECT_ERROR",
            errorCode: e.code,
            detail: e.detail,
            seconds: e.seconds,
          }),
        );
      } else {
        const msg = e instanceof Error ? e.message : String(e);
        setSetupState((prev) =>
          setupReducer(prev, {
            type: "CONNECT_ERROR",
            errorCode: "refused",
            detail: msg,
          }),
        );
      }
    }
  };

  const handleBackToSetup = () => {
    setSetupState((prev) => setupReducer(prev, { type: "BACK_TO_SETUP" }));
  };

  const handleImport = (paperId: string) => {
    setHistoryState({ kind: "busy" });
    const folder = setupState.kind !== "unconfigured" ? setupState.workspacePath : undefined;
    void importPaper(activeRpc, folder, paperId).then(setHistoryState);
  };

  const handleOpenExternal = async (paperId: string, kind: PaperLinkKind) => {
    setPaperError(null);
    try {
      return await paperLinks.openExternal(paperId, kind);
    } catch (e) {
      setPaperError(getPaperLinkError(e));
      throw e;
    }
  };

  const handleShowHistory = (paperId: string) => {
    setSelectedPaperId(paperId);
    setShowHistory(true);
    setShowAllEvents(false);
  };

  const handleShowAllEvents = async (paperId: string) => {
    if (showAllEvents) {
      setShowAllEvents(false);
      return;
    }

    setShowAllEvents(true);
    setHistoryState({ kind: "busy" });
    try {
      const events = await activeRpc.readHistory(paperId);
      setHistoryState({ kind: "done", imported: 0, events });
    } catch (e) {
      setHistoryState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  };

  const isConnected = setupState.kind === "connected";
  const papers = isConnected ? setupState.papers : [];
  const normalizedQuery = paperQuery.trim().toLowerCase();
  const filteredPapers = normalizedQuery
    ? papers.filter((paper) =>
        `${paper.title} ${paper.authors ?? ""} ${paper.doiDisplay ?? ""}`
          .toLowerCase()
          .includes(normalizedQuery),
      )
    : papers;
  const activePaperId = selectedPaperId ?? filteredPapers[0]?.id ?? papers[0]?.id ?? null;
  const activePaper = papers.find((paper) => paper.id === activePaperId) ?? null;
  const activeWorkspacePath = setupState.kind !== "unconfigured" ? setupState.workspacePath : "";
  const importUnavailableReason = activePaper?.linkAvailability.pdf === "no_pdf"
    ? t("paper.missing.no_pdf")
    : activePaper?.linkAvailability.pdf === "no_zotero_key"
      ? t("paper.missing.no_zotero_key")
      : null;

  const navContent = isConnected ? (
    <>
      <div className="st-nav-status" data-testid="connected-status">
        {papers.length === 1
          ? t("setup.connected.one")
          : t("setup.connected", { count: papers.length })}
      </div>

      {papers.length === 0 ? (
        <EmptyState
          title={t("papers.empty.title")}
          body={t("papers.empty.body")}
          actionLabel={t("papers.empty.action")}
          onAction={handleConnect}
        />
      ) : (
        <>
          <div className="st-nav-toolbar">
            <input
              type="search"
              className="st-nav-search"
              value={paperQuery}
              onChange={(event) => setPaperQuery(event.target.value)}
              placeholder={t("papers.search.placeholder")}
              aria-label={t("papers.search.placeholder")}
              data-testid="paper-search-input"
            />
          </div>
          {filteredPapers.length === 0 ? (
            <p className="st-nav-search-empty" data-testid="paper-search-empty">
              {t("papers.search.empty", { query: paperQuery.trim() })}
            </p>
          ) : (
            <div className="st-nav-list" role="list" aria-label={t("app.nav.papers")} data-testid="paper-list">
              {filteredPapers.map((paper) => {
                const hasMarks = paper.marksCount > 0;
                return (
                  <PaperListRow
                    key={paper.id}
                    id={paper.id}
                    title={paper.title}
                    authors={paper.authors}
                    year={paper.year}
                    marksCount={paper.marksCount}
                    statusText={!hasMarks ? t("papers.no_marks") : undefined}
                    active={selectedPaperId === paper.id || (selectedPaperId === null && paper.id === filteredPapers[0]?.id)}
                    onSelect={(id) => {
                      setSelectedPaperId(id);
                      setShowHistory(false);
                      setShowAllEvents(false);
                      setPaperError(null);
                    }}
                    onRefresh={
                      hasMarks
                        ? () => handleImport(paper.id)
                        : undefined
                    }
                  />
                );
              })}
            </div>
          )}
        </>
      )}
    </>
  ) : (
    <div className="st-nav-list" role="list" aria-label={t("app.nav.papers")}>
      <EmptyState
        title={t("setup.title")}
        body={t("setup.waiting")}
      />
    </div>
  );

  const handleForgetPaper = async (paperId: string) => {
    if (!activeRpc.forgetPaper) return 0;
    const removed = await activeRpc.forgetPaper(paperId);
    setShowHistory(false);
    setShowAllEvents(false);
    return removed;
  };

  const handleApplyFocusRefresh = () => {
    if (pendingFocusPapers) {
      setSetupState((prev) =>
        prev.kind === "connected" ? { ...prev, papers: pendingFocusPapers } : prev,
      );
    }
    setPendingFocusPapers(null);
    setOnFocusNotice(false);
  };

  const headerActions = (
    <div className="st-workspace-bar">
      <div className="st-track-tabs" role="tablist" aria-label={t("track.desktop")}>
        <Button
          size="small"
          variant={track === "desktop" ? "primary" : "ghost"}
          onClick={() => setTrack("desktop")}
          data-testid="track-desktop-btn"
        >
          {t("track.desktop")}
        </Button>
        <Button
          size="small"
          variant={track === "web" ? "primary" : "ghost"}
          onClick={() => setTrack("web")}
          data-testid="track-web-btn"
        >
          {t("track.web")}
        </Button>
      </div>
      {workspaces.length > 0 && (
        <select
          className="st-workspace-select"
          aria-label={t("workspace.switcher.label")}
          value={activeWorkspacePath}
          onChange={(event) => void handleSwitchWorkspace(event.target.value)}
          data-testid="workspace-select"
        >
          {workspaces.map((ws) => (
            <option key={ws.path} value={ws.path}>
              {formatWorkspaceName(ws)}
            </option>
          ))}
        </select>
      )}
      <Button
        size="small"
        variant="secondary"
        onClick={() => void handleChooseFolder()}
        data-testid="add-workspace-btn"
      >
        {t("workspace.add.action")}
      </Button>
    </div>
  );

  return (
    <AppShell navContent={navContent} headerActions={headerActions}>
      {track === "web" ? (
        <WebSandboxView oaProxyUrl={oaProxyUrl} />
      ) : isConnected ? (
        <div className="st-history-view">
          {onFocusNotice && (
            <div className="st-onfocus-banner" role="status" data-testid="onfocus-banner">
              <span>{t("zotero.onfocus.notice")}</span>
              <div className="st-onfocus-actions">
                <Button size="small" variant="primary" onClick={handleApplyFocusRefresh}>
                  {t("zotero.onfocus.refresh")}
                </Button>
                <Button size="small" variant="ghost" onClick={() => setOnFocusNotice(false)}>
                  {t("zotero.onfocus.dismiss")}
                </Button>
              </div>
            </div>
          )}
          {activePaper && !showHistory ? (
            <>
              <div className="st-detail-toolbar">
                <Button
                  variant="primary"
                  size="small"
                  onClick={() => handleImport(activePaper.id)}
                  disabled={historyState.kind === "busy" || activePaper.linkAvailability.pdf !== "available"}
                  data-testid="import-marks-btn"
                >
                  {t("papers.import.action")}
                </Button>
                {importUnavailableReason && <p className="st-paper-disabled-reason">{importUnavailableReason}</p>}
              </div>
              <PaperPage
                paper={activePaper}
                onOpenExternal={handleOpenExternal}
                onShowHistory={handleShowHistory}
                onReadNote={activeRpc.readNote}
                onSaveNote={activeRpc.saveNote}
                onExportObsidian={activeRpc.exportObsidian}
                onForgetPaper={activeRpc.forgetPaper ? handleForgetPaper : undefined}
                error={paperError}
              />
            </>
          ) : showHistory && activePaper ? (
            <>
              <div className="st-detail-toolbar">
                <Button variant="ghost" size="small" onClick={() => setShowHistory(false)}>
                  {activePaper.title}
                </Button>
                <Button variant="secondary" size="small" onClick={() => void handleShowAllEvents(activePaper.id)}>
                  {showAllEvents ? t("history.timeline.open") : t("history.events.open")}
                </Button>
              </div>
              {showAllEvents
                ? <HistoryPanel state={historyState} />
                : <MilestoneTimeline rpc={activeRpc} paperId={activePaper.id} paperTitle={activePaper.title} />}
            </>
          ) : null}
        </div>
      ) : (
        <SetupView
          state={setupState}
          onChooseFolder={handleChooseFolder}
          onConnect={handleConnect}
          onBackToSetup={handleBackToSetup}
          onTrySample={() => void handleTrySample()}
        />
      )}
    </AppShell>
  );
}
