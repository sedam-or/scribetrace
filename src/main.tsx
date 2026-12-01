import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App.tsx";
import type { Rpc } from "./rpc/rpc.ts";
import { tauriRpc } from "./rpc/tauri-adapter.ts";
import type { EngagementEventName } from "./rpc/web-telemetry.ts";
import { isRunningInTauri, isWebEditionLocation } from "./utils/webRoute.ts";
import "./main.css";

async function mountApp() {
  const root = document.getElementById("root");
  if (root === null) throw new Error("missing #root");

  const params = new URLSearchParams(window.location.search);
  const mockPreview = import.meta.env.DEV && params.get("mock") === "1";
  const hasTauriRuntime = isRunningInTauri();
  const isWebRoute =
    typeof window !== "undefined" &&
    (isWebEditionLocation(window.location.pathname, window.location.search) ||
      /(?:^|\/)app\/$/i.test(import.meta.env.BASE_URL));
  const oaProxyUrl = import.meta.env.VITE_OA_PROXY_URL as string | undefined;
  const engagementUrl = import.meta.env.VITE_ENGAGEMENT_URL as string | undefined;

  let runtimeRpc: Rpc = tauriRpc;
  let initialConnectedState = undefined;
  let webStorageMode = false;
  let engagementEnabled = false;
  let onTrackEvent: ((event: EngagementEventName) => void) | undefined = undefined;

  if (mockPreview) {
    const mock = await import("./rpc/mock.ts");
    runtimeRpc = mock.createMockRpc();
    initialConnectedState = {
      kind: "connected" as const,
      workspacePath: "/mock/workspace",
      papers: mock.FIXTURE_PAPERS,
    };
  } else if (!hasTauriRuntime) {
    const [webStorage, webTelemetry] = await Promise.all([
      import("./rpc/web-storage.ts"),
      import("./rpc/web-telemetry.ts"),
    ]);
    runtimeRpc = webStorage.createWebLocalStorageRpc();
    const tracker = webTelemetry.createWebEngagementTracker({ endpointUrl: engagementUrl });
    webStorageMode = true;
    engagementEnabled = tracker.isEnabled();
    if (engagementEnabled) {
      onTrackEvent = (event) => {
        void tracker.track(event);
      };
    }
  }

  createRoot(root).render(
    <StrictMode>
      <App
        rpc={runtimeRpc}
        initialTrack={isWebRoute ? "web" : "desktop"}
        oaProxyUrl={oaProxyUrl}
        initialSetupState={initialConnectedState}
        webStorageMode={webStorageMode}
        engagementEnabled={engagementEnabled}
        onTrackEvent={onTrackEvent}
      />
    </StrictMode>,
  );
}

void mountApp();
