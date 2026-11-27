import assert from "node:assert/strict";
import { test } from "node:test";

import { handleProxyRequest, validateOaPdfUrl } from "./worker.mjs";

test("validateOaPdfUrl accepts verified OA hosts and blocks SSRF or paywalled hosts", () => {
  assert.equal(validateOaPdfUrl("https://arxiv.org/pdf/1706.03762.pdf").ok, true);
  assert.equal(validateOaPdfUrl("http://arxiv.org/pdf/1706.03762.pdf").ok, false);
  assert.equal(validateOaPdfUrl("https://127.0.0.1/secret.pdf").ok, false);
  assert.equal(validateOaPdfUrl("https://169.254.169.254/latest/meta-data").ok, false);
  assert.equal(validateOaPdfUrl("https://ieeexplore.ieee.org/stamp/123").ok, false);
});

test("handleProxyRequest enforces PDF content-type and refuses redirects", async () => {
  const redirectReq = new Request("https://proxy.example/api?url=https%3A%2F%2Farxiv.org%2Fpdf%2F1706.03762.pdf");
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
});
