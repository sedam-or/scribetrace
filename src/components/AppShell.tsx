import { useEffect, useState, type ReactNode } from "react";

import { t } from "../strings.ts";
import { Button } from "./Button.tsx";

export type ThemeMode = "system" | "light" | "dark";

export interface AppShellProps {
  navContent: ReactNode;
  children: ReactNode;
  headerActions?: ReactNode;
  defaultTheme?: ThemeMode;
}

export function AppShell({
  navContent,
  children,
  headerActions,
  defaultTheme = "system",
}: AppShellProps) {
  const [theme, setTheme] = useState<ThemeMode>(defaultTheme);

  useEffect(() => {
    if (typeof document === "undefined") return;

    if (theme === "system") {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = theme;
    }
  }, [theme]);

  const cycleTheme = () => {
    setTheme((prev) => {
      if (prev === "system") return "light";
      if (prev === "light") return "dark";
      return "system";
    });
  };

  const themeLabel =
    theme === "system"
      ? t("app.theme.system")
      : theme === "light"
        ? t("app.theme.light")
        : t("app.theme.dark");

  return (
    <div className="st-app-shell">
      <a href="#main-content" className="st-skip-link">
        {t("app.skip_to_content")}
      </a>

      <header className="st-header" role="banner">
        <div className="st-header-brand">
          <div className="st-header-logo" aria-hidden="true">
            <svg
              viewBox="0 0 16 16"
              width="20"
              height="20"
              fill="currentColor"
            >
              <rect x="4" y="2.75" width="1.4" height="8.5" rx="0.2" opacity="0.58" />
              <rect x="7.25" y="2.75" width="4.25" height="2.25" rx="0.2" opacity="0.45" />
              <rect x="7.25" y="6.75" width="5.75" height="2.25" rx="0.2" opacity="0.76" />
              <rect x="3" y="10.75" width="10" height="2.5" rx="0.2" />
            </svg>
          </div>
          <span className="st-header-title">{t("app.name")}</span>
          <span className="st-header-tagline">{t("app.tagline")}</span>
        </div>

        <div className="st-header-controls">
          {headerActions}
          <Button
            size="small"
            variant="ghost"
            onClick={cycleTheme}
            title={themeLabel}
          >
            {themeLabel}
          </Button>
        </div>
      </header>

      <div className="st-app-body">
        <aside className="st-nav-pane" aria-label={t("app.nav.papers")}>
          {navContent}
        </aside>

        <main id="main-content" className="st-detail-pane" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
