import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import {
  getEngagementSnapshot,
  handleProxyRequest,
  resetMemoryEngagementCounters,
  validateEngagementPayload,
  validateOaPdfUrl,
} from "./worker.mjs";

beforeEach(() => {
  resetMemoryEngagementCounters();
});

test("validateOaPdfUrl accepts verified OA hosts and blocks SSRF or paywalled hosts", () => {
  assert.equal(validateOaPdfUrl("https://arxiv.org/pdf/1706.03762.pdf").ok, true);
  assert.equal(validateOaPdfUrl("http://arxiv.org/pdf/1706.03762.pdf").ok, false);
  assert.equal(validateOaPdfUrl("https://127.0.0.1/secret.pdf").ok, false);
  assert.equal(validateOaPdfUrl("https://169.254.169.254/latest/meta-data").ok, false);
  assert.equal(validateOaPdfUrl("https://ieeexplore.ieee.org/stamp/123").ok, false);
});

test("handleProxyRequest enforces PDF content-type, refuses redirects, and counts OA fetches", async () => {
  const redirectReq = new Request("https://proxy.example/?url=https%3A%2F%2Farxiv.org%2Fpdf%2F1706.03762.pdf");
  const redirectRes = await handleProxyRequest(redirectReq, async () => new Response(null, { status: 302 }));
  assert.equal(redirectRes.status, 502);

  const htmlRes = await handleProxyRequest(redirectReq, async () => new Response("<html></html>", {
    status: 200,
    headers: { "content-type": "text/html" },
  }));
  assert.equal(htmlRes.status, 415);

  const okRes = await handleProxyRequest(redirectReq, async () => new Response("%PDF-1.7", {
    status: 200,
    headers: { "content-type": "application/pdf" },
  }));
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get("access-control-allow-origin"), "*");

  const snapshot = await getEngagementSnapshot({});
  assert.equal(snapshot.totals.oa_proxy_pdf_fetch, 1);
});

test("validateEngagementPayload strictly enforces allowlist and rejects PII or unknown keys", () => {
  assert.deepEqual(validateEngagementPayload(JSON.stringify({ event: "paper_opened", surface: "github_pages" })), {
    ok: true,
    event: "paper_opened",
    surface: "github_pages",
  });
  assert.equal(validateEngagementPayload(JSON.stringify({ event: "paper_opened", doi: "10.1000/secret" })).ok, false);
  assert.equal(validateEngagementPayload(JSON.stringify({ event: "arbitrary_event" })).ok, false);
  assert.equal(validateEngagementPayload("x".repeat(600)).status, 413);
});

test("POST /events and GET /stats record aggregate counts in KV and reject GET on /events", async () => {
  const kvStore = new Map();
  const env = {
    ENGAGEMENT_KV: {
      get: async (k) => kvStore.get(k) ?? null,
      put: async (k, v) => {
        kvStore.set(k, v);
      },
    },
  };

  const getEvents = await handleProxyRequest(new Request("https://proxy.example/events"), fetch, env);
  assert.equal(getEvents.status, 405);

  const badPost = await handleProxyRequest(
    new Request("https://proxy.example/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "highlight_saved", title: "Secret Manuscript" }),
    }),
    fetch,
    env,
  );
  assert.equal(badPost.status, 400);

  const okPost = await handleProxyRequest(
    new Request("https://proxy.example/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "highlight_saved", surface: "github_pages" }),
    }),
    fetch,
    env,
  );
  assert.equal(okPost.status, 202);

  const statsRes = await handleProxyRequest(new Request("https://proxy.example/stats"), fetch, env);
  assert.equal(statsRes.status, 200);
  const stats = await statsRes.json();
  assert.equal(stats.storage, "cloudflare_kv");
  assert.equal(stats.totals.highlight_saved, 1);
});
