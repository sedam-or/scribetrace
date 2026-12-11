import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { APP_VERSION, RELEASES_URL } from "./appVersion.ts";
import { AppShell } from "./components/AppShell.tsx";
import { Button } from "./components/Button.tsx";
import { EmptyState } from "./components/EmptyState.tsx";
import { PaperListRow } from "./components/PaperListRow.tsx";
import { SetupView } from "./components/SetupView.tsx";
import { PaperPage, type DirectPdfOpenResult, type PaperPageError } from "./components/PaperPage.tsx";
import { importPaper, type ViewState } from "./model.ts";
import type { Rpc } from "./rpc/rpc.ts";
import type { EngagementEventName } from "./rpc/web-telemetry.ts";
import {
  ZoteroError,
  type PaperItem,
  type PaperLinkKind,
  type StudioPaperState,
  type WorkspaceInfo,
} from "./rpc/types.ts";
import { createPaperLinkAdapter } from "./rpc/paper-link-adapter.ts";
import { setupReducer, type SetupState } from "./setupMachine.ts";
import { t, useLocale } from "./strings.ts";

const SAMPLE_WORKSPACE_PATH = "sample://scribetrace-demo";

const PaperStudioView = lazy(() =>
  import("./components/PaperStudioView.tsx").then((m) => ({ default: m.PaperStudioView })),
);
const WebSandboxView = lazy(() =>
  import("./components/WebSandboxView.tsx").then((m) => ({ default: m.WebSandboxView })),
);
const MilestoneTimeline = lazy(() =>
  import("./components/MilestoneTimeline.tsx").then((m) => ({ default: m.MilestoneTimeline })),
);
const HistoryPanel = lazy(() =>
  import("./HistoryPanel.tsx").then((m) => ({ default: m.HistoryPanel })),
);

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

function buildFallbackStudioState(
  paper: PaperItem,
  sampleStudioMap?: Readonly<Record<string, StudioPaperState>>,
): StudioPaperState {
  const preseeded = sampleStudioMap?.[paper.id];
  if (preseeded) {
    return {
      ...preseeded,
      bodyParagraphs: [...preseeded.bodyParagraphs],
      highlights: preseeded.highlights.map((h) => ({ ...h })),
      strokes: preseeded.strokes.map((s) => ({ ...s, points: [...s.points] })),
    };
  }
  return {
    paperId: paper.id,
    title: paper.title,
    authors: paper.authors ?? null,
    year: paper.year !== undefined ? String(paper.year) : null,
    doi: paper.doiDisplay ?? null,
    pdfUrl: null,
    sourceLabel: paper.doiDisplay ? "DOI & Zotero Studio" : "Local Reading Studio",
    bodyParagraphs: [
      `${paper.title}${paper.authors ? ` — ${paper.authors}` : ""}${paper.year ? ` (${paper.year})` : ""}.`,
      "Select text anywhere in this reading sheet to highlight it, switch to Draw Ink for margin sketches, or attach your local PDF copy for side-by-side reference.",
    ],
    highlights: [],
    strokes: [],
    updatedAt: new Date().toISOString(),
  };
}

export interface AppProps {
  rpc: Rpc;
  initialSetupState?: SetupState;
  initialTrack?: "desktop" | "web";
  oaProxyUrl?: string;
  webStorageMode?: boolean;
  engagementEnabled?: boolean;
  onTrackEvent?: (event: EngagementEventName) => void;
}

export function App({
  rpc,
  initialSetupState,
  initialTrack = "desktop",
  oaProxyUrl,
  webStorageMode = false,
  engagementEnabled = false,
  onTrackEvent,
}: AppProps) {
  useLocale();
  const sampleRpcRef = useRef<Rpc | null>(null);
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
  const [readerInitialLink, setReaderInitialLink] = useState<string | null>(null);
  const [readerLocalFile, setReaderLocalFile] = useState<File | null>(null);
  const [readerFromPaper, setReaderFromPaper] = useState(false);
  const [readerFromSetup, setReaderFromSetup] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(true);
  const [onFocusNotice, setOnFocusNotice] = useState(false);
  const [pendingFocusPapers, setPendingFocusPapers] = useState<PaperItem[] | null>(null);
  const [paperQuery, setPaperQuery] = useState("");
  const [selectedPaperId, setSelectedPaperId] = useState<string | null>(null);
  const [historyState, setHistoryState] = useState<ViewState>({ kind: "idle" });
  const [showHistory, setShowHistory] = useState(false);
  const [showAllEvents, setShowAllEvents] = useState(false);
  const [showStudio, setShowStudio] = useState(false);
  const [studioState, setStudioState] = useState<StudioPaperState | null>(null);
  const [studioLocalPdfUrl, setStudioLocalPdfUrl] = useState<string | null>(null);
  const [paperError, setPaperError] = useState<PaperPageError | null>(null);
  const [showUpdateCheck, setShowUpdateCheck] = useState(false);

  const activeRpc = sampleActive && sampleRpcRef.current ? sampleRpcRef.current : rpc;
  const paperLinks = useMemo(() => createPaperLinkAdapter(activeRpc), [activeRpc]);

  const upsertWorkspace = (ws: WorkspaceInfo) => {
    setWorkspaces((prev) => (prev.some((item) => item.path === ws.path) ? prev : [...prev, ws]));
  };

  useEffect(() => {
    return () => {
      if (studioLocalPdfUrl) URL.revokeObjectURL(studioLocalPdfUrl);
    };
  }, [studioLocalPdfUrl]);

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

  const openUrlWithHostOrBrowser = async (url: string) => {
    if (rpc.openPdfUrl) {
      await rpc.openPdfUrl(url);
      return;
    }
    if (typeof window !== "undefined") {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const handleOpenDirectPdf = async (paper: PaperItem): Promise<DirectPdfOpenResult | null> => {
    if (!paper.doiDisplay) return null;
    setPaperError(null);
    const { resolveDirectPdfUrl } = await import("./rpc/web-oa-adapter.ts");
    const resolved = await resolveDirectPdfUrl(paper.doiDisplay);
    await openUrlWithHostOrBrowser(resolved.url);
    return { sourceLabel: resolved.sourceLabel, isDirectPdf: resolved.isDirectPdf };
  };

  const handleOpenStudioForPaper = useCallback(
    async (paper: PaperItem) => {
      setSelectedPaperId(paper.id);
      setShowHistory(false);
      setShowStudio(true);
      setPaperError(null);

      let loaded: StudioPaperState | null = null;
      if (activeRpc.loadStudioPaper) {
        loaded = await activeRpc.loadStudioPaper(paper.id).catch(() => null);
      }

      if (!loaded) {
        const mockMod = sampleActive ? await import("./rpc/mock.ts") : null;
        loaded = buildFallbackStudioState(paper, mockMod?.SAMPLE_STUDIO_PAPERS);
        if (paper.doiDisplay && !mockMod?.SAMPLE_STUDIO_PAPERS[paper.id]) {
          try {
            const { resolvePaperLink } = await import("./rpc/web-oa-adapter.ts");
            const resolved = await resolvePaperLink(paper.doiDisplay, oaProxyUrl);
            loaded = {
              ...loaded,
              pdfUrl: resolved.kind === "oa_pdf" ? resolved.pdfUrl : null,
              sourceLabel: resolved.kind === "oa_pdf" ? resolved.sourceLabel : "DOI Metadata",
              bodyParagraphs: resolved.bodyParagraphs,
            };
          } catch {
            // Keep graceful local abstract/instructions when offline.
          }
        }
        if (activeRpc.saveStudioPaper) {
          void activeRpc.saveStudioPaper(loaded).catch(() => {});
        }
      }

      setStudioState(loaded);
    },
    [activeRpc, oaProxyUrl, sampleActive],
  );

  const handleUpdateStudioState = useCallback(
    (next: StudioPaperState) => {
      setStudioState(next);
      if (activeRpc.saveStudioPaper) {
        void activeRpc.saveStudioPaper(next).catch(() => {});
      }
    },
    [activeRpc],
  );

  const handlePreviewPdfInApp = (paper: PaperItem) => {
    if (!paper.doiDisplay) return;
    setReaderInitialLink(paper.doiDisplay);
    setReaderLocalFile(null);
    setReaderFromPaper(true);
    setReaderFromSetup(false);
    setTrack("web");
  };

  const handleChooseFolder = async (): Promise<boolean> => {
    try {
      const chosen = await rpc.chooseFolder();
      if (chosen) {
        setSampleActive(false);
        setShowHistory(false);
        setShowAllEvents(false);
        setShowStudio(false);
        setPaperError(null);
        setPaperQuery("");
        setTrack("desktop");
        upsertWorkspace(chosen);
        setSetupState((prev) =>
          setupReducer(prev, { type: "CHOOSE_FOLDER", workspacePath: chosen.path }),
        );
        return true;
      }
      return false;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setSetupState((prev) =>
        setupReducer(prev, { type: "CONNECT_ERROR", errorCode: "internal", detail: msg }),
      );
      return false;
    }
  };

  const handleChooseFolderForStudio = async (): Promise<boolean> => {
    try {
      const chosen = await rpc.chooseFolder();
      if (chosen) {
        setSampleActive(false);
        upsertWorkspace(chosen);
        setSetupState((prev) =>
          prev.kind === "connected"
            ? { ...prev, workspacePath: chosen.path }
            : setupReducer(prev, { type: "CHOOSE_FOLDER", workspacePath: chosen.path }),
        );
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const handleTrySample = async () => {
    const mockMod = await import("./rpc/mock.ts");
    const sampleClient = sampleRpcRef.current ?? mockMod.createSampleRpc();
    sampleRpcRef.current = sampleClient;

    const sampleWs: WorkspaceInfo = {
      path: SAMPLE_WORKSPACE_PATH,
      name: t("workspace.sample.name"),
      isSample: true,
    };
    upsertWorkspace(sampleWs);
    setSampleActive(true);
    setShowOnboarding(true);
    setShowHistory(false);
    setShowAllEvents(false);
    setPaperError(null);
    setPaperQuery("");
    setTrack("desktop");
    const papers = await sampleClient.connectZotero();
    setSetupState({
      kind: "connected",
      workspacePath: SAMPLE_WORKSPACE_PATH,
      papers,
    });
    const first = papers[0];
    setSelectedPaperId(first?.id ?? null);
    if (first) {
      const loaded =
        (await sampleClient.loadStudioPaper?.(first.id)) ??
        buildFallbackStudioState(first, mockMod.SAMPLE_STUDIO_PAPERS);
      setStudioState(loaded);
      setShowStudio(true);
    }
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
      setShowStudio(false);
      setPaperError(null);
      setPaperQuery("");
      setTrack("desktop");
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
    setSampleActive(false);
    setShowHistory(false);
    setShowAllEvents(false);
    setShowStudio(false);
    setPaperError(null);
    setTrack("desktop");
    setSetupState((prev) => {
      if (prev.kind === "connected") {
        return prev.workspacePath === SAMPLE_WORKSPACE_PATH
          ? { kind: "unconfigured" }
          : { kind: "folder_chosen", workspacePath: prev.workspacePath };
      }
      return setupReducer(prev, { type: "BACK_TO_SETUP" });
    });
  };

  const handleImport = (paperId: string) => {
    setHistoryState({ kind: "busy" });
    const folder = setupState.kind !== "unconfigured" ? setupState.workspacePath : undefined;
    void importPaper(activeRpc, folder, paperId).then(setHistoryState);
  };

  const handleOpenExternal = async (paperId: string, kind: PaperLinkKind) => {
    setPaperError(null);
    if (sampleActive && kind === "doi") {
      const paper = papers.find((p) => p.id === paperId);
      if (paper?.doiDisplay) {
        await handleOpenDirectPdf(paper);
        return "opened";
      }
    }
    try {
      return await paperLinks.openExternal(paperId, kind);
    } catch (e) {
      setPaperError(getPaperLinkError(e));
      throw e;
    }
  };

  const handleShowHistory = (paperId: string) => {
    setSelectedPaperId(paperId);
    setShowStudio(false);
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

  const navContent = isConnected ? (
    <>
      <div className="st-nav-status-row" data-testid="connected-status">
        <span className="st-nav-status-text">
          {papers.length === 1
            ? t("setup.connected.one")
            : t("setup.connected", { count: papers.length })}
        </span>
        <Button
          size="small"
          variant="ghost"
          className="st-back-setup-btn"
          onClick={handleBackToSetup}
          data-testid="nav-back-setup-btn"
        >
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 3.5L5.5 8L10 12.5" />
          </svg>
          {t("app.back_to_setup")}
        </Button>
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
                      setTrack("desktop");
                      if (showStudio) {
                        const chosen = papers.find((item) => item.id === id);
                        if (chosen) void handleOpenStudioForPaper(chosen);
                      }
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
        title={t("setup.hero.kicker")}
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
        <button
          type="button"
          role="tab"
          aria-selected={track === "desktop" && !showStudio}
          className={`st-track-tab ${track === "desktop" && !showStudio ? "is-active" : ""}`.trim()}
          onClick={() => {
            setTrack("desktop");
            setShowStudio(false);
            setReaderFromPaper(false);
            setReaderFromSetup(false);
          }}
          data-testid="track-desktop-btn"
        >
          {t("track.desktop")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={track === "web" || (track === "desktop" && showStudio)}
          className={`st-track-tab ${track === "web" || (track === "desktop" && showStudio) ? "is-active" : ""}`.trim()}
          onClick={() => {
            if (isConnected && activePaper) {
              setTrack("desktop");
              void handleOpenStudioForPaper(activePaper);
            } else {
              setTrack("web");
            }
          }}
          data-testid="track-web-btn"
        >
          {t("track.web")}
        </button>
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
      {webStorageMode ? (
        <a
          className="st-btn st-btn-secondary st-btn-sm"
          href="../#download"
          data-testid="web-desktop-download-link"
        >
          {t("web.desktop.cta")}
        </a>
      ) : (
        <Button
          size="small"
          variant="secondary"
          onClick={() => void handleChooseFolder()}
          data-testid="add-workspace-btn"
        >
          {t("workspace.add.action")}
        </Button>
      )}
      <Button
        size="small"
        variant="ghost"
        onClick={() => setShowUpdateCheck((prev) => !prev)}
        aria-expanded={showUpdateCheck}
        data-testid="check-updates-btn"
      >
        {t("update.check.action")}
      </Button>
    </div>
  );

  return (
    <AppShell navContent={navContent} headerActions={headerActions} hideSidebar={track === "web" && !isConnected}>
      {showUpdateCheck && (
        <section
          className="st-update-check-panel"
          role="region"
          aria-label={t("update.check.action")}
          data-testid="update-check-panel"
        >
          <p>{t("update.check.body", { version: APP_VERSION })}</p>
          <div className="st-update-check-actions">
            <Button
              size="small"
              variant="primary"
              onClick={() => void openUrlWithHostOrBrowser(RELEASES_URL)}
              data-testid="open-releases-btn"
            >
              {t("update.check.action")}
            </Button>
            <Button
              size="small"
              variant="ghost"
              onClick={() => setShowUpdateCheck(false)}
              data-testid="dismiss-update-panel-btn"
              aria-label={t("forget.banner.dismiss")}
            >
              ×
            </Button>
          </div>
        </section>
      )}
      {track === "web" ? (
        <Suspense fallback={<div className="st-detail-pane" />}>
          <WebSandboxView
            rpc={activeRpc}
            hasWorkspace={webStorageMode ? true : setupState.kind !== "unconfigured" || sampleActive}
            webStorageMode={webStorageMode}
            engagementEnabled={engagementEnabled}
            onTrackEvent={onTrackEvent}
            onRequestWorkspace={handleChooseFolderForStudio}
            oaProxyUrl={oaProxyUrl}
            initialLink={readerInitialLink}
            initialLocalFile={readerLocalFile}
            onBack={readerFromPaper || readerFromSetup ? () => {
              setTrack("desktop");
              setReaderFromPaper(false);
              setReaderFromSetup(false);
            } : undefined}
            onOpenPdfUrl={(url) => void openUrlWithHostOrBrowser(url)}
          />
        </Suspense>
      ) : isConnected ? (
        <div className="st-history-view">
          {showOnboarding && !showStudio && (
            <div className={`st-onboarding-banner ${sampleActive ? "is-demo" : ""}`.trim()} role="region" aria-label={sampleActive ? t("onboarding.demo.title") : t("onboarding.connected.title")} data-testid="onboarding-banner">
              <div className="st-onboarding-copy">
                <strong>{sampleActive ? t("onboarding.demo.title") : t("onboarding.connected.title")}</strong>
                <span>{sampleActive ? t("onboarding.demo.body") : t("onboarding.connected.body")}</span>
              </div>
              <div className="st-onboarding-actions">
                {sampleActive && (
                  <Button size="small" variant="accent" onClick={handleBackToSetup} data-testid="onboarding-connect-btn">
                    {t("onboarding.demo.connect")}
                  </Button>
                )}
                <Button size="small" variant="ghost" onClick={() => setShowOnboarding(false)} data-testid="onboarding-dismiss-btn">
                  {t("onboarding.dismiss")}
                </Button>
              </div>
            </div>
          )}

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

          {activePaper && showStudio && studioState ? (
            <Suspense fallback={<div className="st-detail-pane" />}>
              <PaperStudioView
                paper={studioState}
                zoteroPaper={activePaper}
                rpc={activeRpc}
                localPdfUrl={studioLocalPdfUrl}
                onChangePaper={handleUpdateStudioState}
                onUploadLocalPdf={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (!file) return;
                  if (studioLocalPdfUrl) URL.revokeObjectURL(studioLocalPdfUrl);
                  setStudioLocalPdfUrl(URL.createObjectURL(file));
                }}
                onOpenExternalPdf={(url) => void openUrlWithHostOrBrowser(url)}
                onOpenZoteroLink={async (id, kind) => { await handleOpenExternal(id, kind); }}
                onImportZoteroMarks={handleImport}
                onBack={() => setShowStudio(false)}
                backLabel={t("paper.back")}
              />
            </Suspense>
          ) : activePaper && !showHistory ? (
            <PaperPage
              paper={activePaper}
              onOpenExternal={handleOpenExternal}
              onOpenDirectPdf={handleOpenDirectPdf}
              onPreviewPdf={handlePreviewPdfInApp}
              onOpenStudio={(paper) => void handleOpenStudioForPaper(paper)}
              onImportMarks={handleImport}
              importing={historyState.kind === "busy"}
              onShowHistory={handleShowHistory}
              onReadNote={activeRpc.readNote}
              onSaveNote={activeRpc.saveNote}
              onReadNoteStatus={activeRpc.readNoteStatus}
              onSaveNoteStatus={activeRpc.saveNoteStatus}
              onCheckPurgeCleanup={activeRpc.checkPurgeCleanup}
              onCleanupPurgedFiles={activeRpc.cleanupPurgedFiles}
              onExportObsidian={activeRpc.exportObsidian}
              onForgetPaper={activeRpc.forgetPaper ? handleForgetPaper : undefined}
              error={paperError}
            />
          ) : showHistory && activePaper ? (
            <>
              <div className="st-detail-toolbar st-history-topbar">
                <div className="st-breadcrumb">
                  <Button
                    variant="secondary"
                    size="small"
                    onClick={() => setShowHistory(false)}
                    data-testid="history-back-btn"
                  >
                    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M10 3.5L5.5 8L10 12.5" />
                    </svg>
                    {t("paper.back")}
                  </Button>
                  <span className="st-breadcrumb-sep" aria-hidden="true">/</span>
                  <span className="st-breadcrumb-title">{activePaper.title}</span>
                </div>
                <Button variant="secondary" size="small" onClick={() => void handleShowAllEvents(activePaper.id)}>
                  {showAllEvents ? t("history.timeline.open") : t("history.events.open")}
                </Button>
              </div>
              <Suspense fallback={<div className="st-detail-pane" />}>
                {showAllEvents
                  ? <HistoryPanel state={historyState} />
                  : (
                    <MilestoneTimeline
                      rpc={activeRpc}
                      paperId={activePaper.id}
                      paperTitle={activePaper.title}
                      onRestored={() => {
                        if (activeRpc.loadStudioPaper && studioState?.paperId === activePaper.id) {
                          void activeRpc.loadStudioPaper(activePaper.id).then((reloaded) => {
                            if (reloaded) setStudioState(reloaded);
                          });
                        }
                      }}
                    />
                  )}
              </Suspense>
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
          onQuickOpenPaper={(link) => {
            setReaderInitialLink(link);
            setReaderLocalFile(null);
            setReaderFromPaper(false);
            setReaderFromSetup(true);
            setTrack("web");
          }}
          onQuickOpenLocalPdf={(file) => {
            setReaderInitialLink(null);
            setReaderLocalFile(file);
            setReaderFromPaper(false);
            setReaderFromSetup(true);
            setTrack("web");
          }}
        />
      )}
    </AppShell>
  );
}
