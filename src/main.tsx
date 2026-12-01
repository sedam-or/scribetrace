import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App.tsx";
import { tauriRpc } from "./rpc/tauri-adapter.ts";
import { createMockRpc, createSampleRpc, FIXTURE_PAPERS } from "./rpc/mock.ts";
import "./main.css";

const root = document.getElementById("root");
if (root === null) throw new Error("missing #root");

const params = new URLSearchParams(window.location.search);
const mockPreview = import.meta.env.DEV && params.get("mock") === "1";
const hasTauriRuntime = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const isWebRoute =
  typeof window !== "undefined" &&
  (window.location.pathname.startsWith("/app") || params.get("mode") === "web");
const oaProxyUrl = import.meta.env.VITE_OA_PROXY_URL as string | undefined;
const mockPapers = FIXTURE_PAPERS;

const runtimeRpc = mockPreview
  ? createMockRpc()
  : hasTauriRuntime
    ? tauriRpc
    : createSampleRpc();

createRoot(root).render(
  <StrictMode>
    <App
      rpc={runtimeRpc}
      initialTrack={isWebRoute ? "web" : "desktop"}
      oaProxyUrl={oaProxyUrl}
      initialSetupState={mockPreview
        ? { kind: "connected", workspacePath: "/mock/workspace", papers: mockPapers }
        : undefined}
    />
  </StrictMode>,
);
