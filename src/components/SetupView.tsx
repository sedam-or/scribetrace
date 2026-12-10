import { useState, type ChangeEvent } from "react";

import { Button } from "./Button.tsx";
import { ErrorBanner } from "./ErrorBanner.tsx";
import {
  formatZoteroError,
  getConnectionStatusText,
  type SetupState,
} from "../setupMachine.ts";
import { t } from "../strings.ts";

export interface SetupViewProps {
  state: SetupState;
  onChooseFolder: () => void;
  onConnect: () => void;
  onBackToSetup?: () => void;
  onTrySample?: () => void;
  onQuickOpenPaper?: (linkOrDoi: string) => void;
  onQuickOpenLocalPdf?: (file: File) => void;
}

export function SetupView({
  state,
  onChooseFolder,
  onConnect,
  onBackToSetup,
  onTrySample,
  onQuickOpenPaper,
  onQuickOpenLocalPdf,
}: SetupViewProps) {
  const [quickLink, setQuickLink] = useState("");
  const isConnecting = state.kind === "connecting";
  const hasFolder = state.kind !== "unconfigured";
  const folderPath =
    state.kind !== "unconfigured" ? state.workspacePath : "";

  const statusText = getConnectionStatusText(state);
  const errorInfo =
    state.kind === "error"
      ? formatZoteroError(state.errorCode, {
          detail: state.detail,
          seconds: state.seconds,
        })
      : null;

  const handleQuickFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (file && onQuickOpenLocalPdf) {
      onQuickOpenLocalPdf(file);
    }
  };

  return (
    <div className="st-setup-view" data-testid="setup-view">
      {/* Paper-First Onboarding Hero */}
      <section className="st-onboarding-hero" aria-labelledby="setup-hero-heading">
        <div className="st-hero-kicker">{t("setup.hero.kicker")}</div>
        <h1 id="setup-hero-heading" className="st-setup-title">{t("setup.title")}</h1>
        <p className="st-setup-intro">{t("setup.intro")}</p>

        <ul className="st-onboarding-pillars" aria-label={t("setup.pillars.aria")}>
          <li>{t("setup.pillar.doi")}</li>
          <li>{t("setup.pillar.annotate")}</li>
          <li>{t("setup.pillar.history")}</li>
        </ul>

        {(onQuickOpenPaper || onQuickOpenLocalPdf || onTrySample) && (
          <div className="st-quick-start-box">
            {onQuickOpenPaper && (
              <form
                className="st-quick-link-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const trimmed = quickLink.trim();
                  if (trimmed) onQuickOpenPaper(trimmed);
                }}
              >
                <input
                  type="text"
                  className="st-input st-quick-link-input"
                  value={quickLink}
                  onChange={(event) => setQuickLink(event.currentTarget.value)}
                  placeholder={t("web.link.placeholder")}
                  aria-label={t("web.link.placeholder")}
                  data-testid="onboarding-link-input"
                />
                <Button
                  type="submit"
                  variant="accent"
                  disabled={isConnecting}
                  data-testid="onboarding-open-paper-btn"
                >
                  {t("setup.quick.open_doi")}
                </Button>
              </form>
            )}

            <div className="st-setup-sample">
              {onTrySample && (
                <Button
                  variant="primary"
                  size="small"
                  onClick={onTrySample}
                  disabled={isConnecting}
                  data-testid="try-sample-btn"
                >
                  {t("setup.sample.label")}
                </Button>
              )}
              {onQuickOpenLocalPdf && (
                <label className="st-btn st-btn-secondary st-btn-sm st-pdf-upload-label">
                  {t("web.drop.label")}
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={handleQuickFile}
                    className="st-sr-only-input"
                    data-testid="onboarding-pdf-file-input"
                  />
                </label>
              )}
              <span className="st-setup-sample-hint">{t("setup.sample.hint")}</span>
            </div>
          </div>
        )}
      </section>

      {errorInfo && (
        <div data-testid="error-banner" className="st-setup-error-wrapper">
          <ErrorBanner
            title={errorInfo.title}
            body={errorInfo.body}
            notice={errorInfo.notice}
            actionLabel={errorInfo.retryAction}
            onAction={onConnect}
          />
          {onBackToSetup && (
            <div className="st-setup-error-actions">
              <Button
                variant="secondary"
                size="small"
                onClick={onBackToSetup}
                disabled={isConnecting}
                data-testid="back-to-setup-btn"
              >
                {errorInfo.backAction}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Compact Optional 3-Step Zotero 7 Companion Setup */}
      <section className="st-zotero-setup-section" aria-label={t("setup.zotero.section")}>
        <div className="st-zotero-section-head">
          <h2>{t("setup.zotero.section")}</h2>
          <p>{t("setup.zotero.desc")}</p>
          <p className="st-privacy-summary" data-testid="privacy-summary">
            {t("privacy.summary")}
          </p>
        </div>
        <ol className="st-setup-steps" aria-label={t("setup.title")}>
          <li className="st-setup-step-card" data-testid="setup-step-1">
            <div className="st-step-num" aria-hidden="true">1</div>
            <div className="st-step-body">
              <h3 className="st-step-title">{t("setup.step1.title")}</h3>
              <p className="st-step-desc">{t("setup.step1.body")}</p>
              <div className="st-step-instruction">
                {t("setup.step1.action", {
                  zotero_setting: t("zotero.setting_name"),
                })}
              </div>
            </div>
          </li>

          <li
            className={`st-setup-step-card ${hasFolder ? "completed" : "active"}`}
            data-testid="setup-step-2"
          >
            <div className="st-step-num" aria-hidden="true">2</div>
            <div className="st-step-body">
              <h3 className="st-step-title">{t("setup.step2.title")}</h3>
              <p className="st-step-desc">{t("setup.step2.body")}</p>
              <div className="st-step-action-row">
                <Button
                  variant={hasFolder ? "secondary" : "primary"}
                  onClick={onChooseFolder}
                  disabled={isConnecting}
                  data-testid="choose-folder-btn"
                >
                  {t("setup.step2.action")}
                </Button>
                {folderPath && (
                  <span className="st-step-path-preview" title={folderPath}>
                    {folderPath}
                  </span>
                )}
              </div>
            </div>
          </li>

          <li
            className={`st-setup-step-card ${state.kind === "connected" ? "completed" : hasFolder ? "active" : ""}`}
            data-testid="setup-step-3"
          >
            <div className="st-step-num" aria-hidden="true">3</div>
            <div className="st-step-body">
              <h3 className="st-step-title">{t("setup.step3.title")}</h3>
              <p className="st-step-desc">{t("setup.step3.body")}</p>
              <div className="st-step-action-row">
                <Button
                  variant="primary"
                  onClick={onConnect}
                  disabled={!hasFolder || isConnecting}
                  data-testid="connect-btn"
                >
                  {t("setup.step3.action")}
                </Button>
                <span
                  className="st-connection-status"
                  data-testid="connection-status"
                  role="status"
                >
                  {statusText}
                </span>
              </div>
            </div>
          </li>
        </ol>
      </section>
    </div>
  );
}
