# ScribeTrace Linux End-to-End Test Harness

**Purpose:** Real-window end-to-end integration test harness for ScribeTrace running under Xvfb with `tauri-driver` (WebKitWebDriver).

---

## 1. Architecture & Design Principles

1. **Real Window Testing:**
   Unlike headless unit and IPC contract tests, this harness drives the compiled release desktop application using the standard W3C WebDriver protocol over `tauri-driver`.
2. **Zero-Dependency Budget Compliance:**
   The frontend application bundle maintains a strict budget ($\le 6$ direct JS packages). To respect this invariant, the `e2e/` test harness is isolated in its own folder with its own `package.json`. The custom WebDriver client (`e2e/lib/webdriver.mjs`) is implemented using native Node.js `fetch` with **0 external npm dependencies**.
3. **Stand-in Zotero Server:**
   The harness automatically spawns `test-support/zotero-standin` on `127.0.0.1:23119` serving recorded fixtures from `tests/fixtures/zotero/`. No live Zotero installation is required in CI.
4. **Lightness & Timing Assertions:**
   Asserts cold start latency ($\le 2.0\text{ s}$), timeline opening latency ($\le 1.0\text{ s}$), and measures whole-process-tree idle memory consumption across the main process and WebKitGTK helpers (`WebKitWebProcess`, `WebKitNetworkProcess`) according to the standardized 10 s settle + 5 s median protocol in `docs/TECH-OPTIMIZATION.md` §3.

---

## 2. Directory Layout

```
e2e/
├── package.json               # Isolated e2e configuration (type: module, 0 deps)
├── run-linux.sh               # Portable runner script with xvfb-run wrapping
├── test_walking_skeleton.mjs  # Slice 1 Walking Skeleton real-window test
├── lib/
│   ├── webdriver.mjs          # Zero-dependency W3C WebDriver client
│   ├── harness.mjs            # Stand-in server & tauri-driver process supervisor
│   └── process_tree.mjs       # Whole-process-tree PSS/RSS memory measurement
└── README.md                  # This documentation
```

---

## 3. How to Run Locally

### Prerequisites (Checked by `e2e/run-linux.sh` and `e2e/test_walking_skeleton.mjs`)
- **Node.js `>= 22`** and **pnpm** (to build UI assets in `dist/` and execute `node e2e/test_walking_skeleton.mjs`)
- **Rust toolchain** (to build `scribetrace-shell` and run `test-support/zotero-standin`)
- **Virtual display:** either an active `DISPLAY` or `xvfb-run` (`xvfb`)
- **WebDriver & GTK window check:** `tauri-driver` (`cargo install tauri-driver --locked`), `WebKitWebDriver` (`webkitgtk-webdriver` on Ubuntu), `libwebkit2gtk-4.1-dev`, and `xdotool`

```bash
# Ubuntu system packages matching .github/workflows/e2e.yml
sudo apt-get update && sudo apt-get install -y --no-install-recommends \
  libwebkit2gtk-4.1-dev webkitgtk-webdriver xvfb xdotool \
  build-essential curl libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
cargo install tauri-driver --locked
```

### Build and Run
```bash
pnpm install --frozen-lockfile && pnpm build && cargo build --release -p scribetrace-shell --features custom-protocol && ./e2e/run-linux.sh --release
```

Note: `e2e/run-linux.sh` accepts `--release` (default) or `--debug`, sets headless WebKitGTK/Mesa env flags per `ADR 0014`, and automatically wraps `node e2e/test_walking_skeleton.mjs` with `xvfb-run` when `DISPLAY` is unset. If the binary is not yet built, it exits `0` in harness dry-run mode.

### Expected Passing Output (`main` at `d3f4c72`, `ubuntu-latest` Run `51539515059`)
```text
[PERF PASS] Cold start 927ms <= 2000ms target.
[PERF PASS] Normalized idle memory 158.31 MB <= 200 MB ADR 0014 budget (raw software-GL tree 214.43 MB <= 250 MB cap).
[E2E PASS] Real window, cold start, idle memory, setup-view, and non-freezing dialog proof verified successfully!
   WALKING SKELETON E2E TEST: ALL ASSERTIONS PASSED!
```

---

## 4. GitHub Actions CI Integration

The live workflow lives in [`.github/workflows/e2e.yml`](../.github/workflows/e2e.yml) and runs on `ubuntu-latest` for every push and pull request targeting `main`. It caches `tauri-driver`, runs `pnpm build`, builds `cargo build --release -p scribetrace-shell --features custom-protocol`, checks the release binary for forbidden `SEC-37` test flags, and executes `./e2e/run-linux.sh --release`.
