import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App.tsx";
import { tauriRpc } from "./rpc/tauri-adapter.ts";
import "./main.css";

async function mountApp() {
  const root = document.getElementById("root");
  if (root === null) throw new Error("missing #root");

  const params = new URLSearchParams(window.location.search);
  const mockPreview = import.meta.env.DEV && params.get("mock") === "1";
  const hasTauriRuntime = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  const isWebRoute =
    typeof window !== "undefined" &&
    (window.location.pathname.startsWith("/app") || params.get("mode") === "web");
  const oaProxyUrl = import.meta.env.VITE_OA_PROXY_URL as string | undefined;

  let runtimeRpc = tauriRpc;
  let initialConnectedState = undefined;

  if (mockPreview || !hasTauriRuntime) {
    const mock = await import("./rpc/mock.ts");
    runtimeRpc = mockPreview ? mock.createMockRpc() : mock.createSampleRpc();
    if (mockPreview) {
      initialConnectedState = {
        kind: "connected" as const,
        workspacePath: "/mock/workspace",
        papers: mock.FIXTURE_PAPERS,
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
      />
    </StrictMode>,
  );
}

void mountApp();
