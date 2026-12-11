import { useEffect, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

import { t, useLocale, type Locale } from "../strings.ts";
import { Button } from "./Button.tsx";

export type ThemeMode = "system" | "light" | "sepia" | "dark";

export interface AppShellProps {
  navContent: ReactNode;
  children: ReactNode;
  headerActions?: ReactNode;
  defaultTheme?: ThemeMode;
  hideSidebar?: boolean;
}

const MIN_NAV_WIDTH = 220;
const MAX_NAV_WIDTH = 440;
const DEFAULT_NAV_WIDTH = 300;
const THEME_STORAGE_KEY = "scribetrace.theme";

function loadInitialTheme(defaultTheme: ThemeMode): ThemeMode {
  if (typeof window === "undefined") return defaultTheme;
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "system" || saved === "light" || saved === "sepia" || saved === "dark") {
      return saved;
    }
  } catch {
    // Ignore storage restrictions.
  }
  return defaultTheme;
}

export function AppShell({
  navContent,
  children,
  headerActions,
  defaultTheme = "system",
  hideSidebar = false,
}: AppShellProps) {
  const [locale, setLocale] = useLocale();
  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme(defaultTheme));
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 760 : true,
  );
  const [navWidth, setNavWidth] = useState(DEFAULT_NAV_WIDTH);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(max-width: 760px)");
    const onChange = (event: MediaQueryListEvent) => {
      setSidebarOpen(!event.matches);
    };
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;

    if (theme === "system") {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = theme;
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage restrictions.
    }
  }, [theme]);

  const handleResizePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = navWidth;
    setIsDragging(true);

    const onMove = (moveEvent: globalThis.PointerEvent) => {
      const next = Math.min(MAX_NAV_WIDTH, Math.max(MIN_NAV_WIDTH, startWidth + (moveEvent.clientX - startX)));
      setNavWidth(next);
    };

    const onUp = () => {
      setIsDragging(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleResizeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setNavWidth((prev) => Math.max(MIN_NAV_WIDTH, prev - 20));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setNavWidth((prev) => Math.min(MAX_NAV_WIDTH, prev + 20));
    } else if (event.key === "Home") {
      event.preventDefault();
      setNavWidth(DEFAULT_NAV_WIDTH);
    }
  };

  const showNav = !hideSidebar && sidebarOpen;
  const bodyStyle = { "--st-nav-width": `${navWidth}px` } as CSSProperties;

  return (
    <div className={`st-app-shell ${isDragging ? "is-resizing" : ""}`.trim()}>
      <a href="#main-content" className="st-skip-link">
        {t("app.skip_to_content")}
      </a>

      <header className="st-header" role="banner">
        <div className="st-header-brand">
          {!hideSidebar && (
            <Button
              size="small"
              variant="ghost"
              className="st-sidebar-toggle"
              onClick={() => setSidebarOpen((open) => !open)}
              aria-label={t("app.sidebar.toggle")}
              aria-expanded={sidebarOpen}
              title={t("app.sidebar.toggle")}
              data-testid="sidebar-toggle-btn"
            >
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <rect x="2" y="2.5" width="12" height="11" rx="2" />
                <line x1="6" y1="2.5" x2="6" y2="13.5" />
              </svg>
            </Button>
          )}
          <div className="st-header-logo" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="24" height="24" role="presentation">
              <rect width="16" height="16" rx="3.2" fill="#B44318" />
              <rect x="4" y="2.75" width="1.4" height="8.5" rx="0.2" fill="#FDFBF7" opacity="0.58" />
              <rect x="7.25" y="2.75" width="4.25" height="2.25" rx="0.2" fill="#FDFBF7" opacity="0.45" />
              <rect x="7.25" y="6.75" width="5.75" height="2.25" rx="0.2" fill="#FDFBF7" opacity="0.76" />
              <rect x="3" y="10.75" width="10" height="2.5" rx="0.2" fill="#FDFBF7" />
            </svg>
          </div>
          <div className="st-brand-text">
            <span className="st-header-title">{t("app.name")}</span>
            <span className="st-header-tagline">{t("app.tagline")}</span>
          </div>
        </div>

        <div className="st-header-controls">
          {headerActions}
          <select
            className="st-theme-select st-locale-select"
            aria-label={t("app.locale.label")}
            value={locale}
            onChange={(event) => setLocale(event.currentTarget.value as Locale)}
            data-testid="locale-select"
          >
            <option value="en">EN</option>
            <option value="id">ID</option>
          </select>
          <select
            className="st-theme-select"
            aria-label={t("app.theme.label")}
            value={theme}
            onChange={(event) => setTheme(event.currentTarget.value as ThemeMode)}
            data-testid="theme-select"
          >
            <option value="system">{t("app.theme.system")}</option>
            <option value="light">{t("app.theme.light")}</option>
            <option value="sepia">{t("app.theme.sepia")}</option>
            <option value="dark">{t("app.theme.dark")}</option>
          </select>
        </div>
      </header>

      <div className={`st-app-body ${showNav ? "has-nav" : "nav-collapsed"}`.trim()} style={bodyStyle}>
        {showNav && (
          <>
            <aside className="st-nav-pane" aria-label={t("app.nav.papers")}>
              {navContent}
            </aside>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t("app.sidebar.resize")}
              aria-valuemin={MIN_NAV_WIDTH}
              aria-valuemax={MAX_NAV_WIDTH}
              aria-valuenow={navWidth}
              tabIndex={0}
              className="st-pane-resizer"
              onPointerDown={handleResizePointerDown}
              onKeyDown={handleResizeKeyDown}
            />
          </>
        )}

        <main id="main-content" className="st-detail-pane" tabIndex={-1}>
          {!hideSidebar && !sidebarOpen && (
            <div className="st-detail-compact-bar">
              <Button
                size="small"
                variant="secondary"
                onClick={() => setSidebarOpen(true)}
                data-testid="show-papers-btn"
              >
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M10 3.5L5.5 8L10 12.5" />
                </svg>
                {t("app.sidebar.back")}
              </Button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
