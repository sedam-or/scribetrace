/**
 * ScribeTrace Web Middleware (Cloudflare Worker):
 * 1. Serverless Open-Access PDF Proxy (`GET /?url=...`, ADR 0016):
 *    Fetches verified Open-Access PDFs to bypass browser CORS while enforcing HTTPS,
 *    anti-SSRF blocks, redirect refusal, and a 50 MB cap. Never bypasses paywalls.
 * 2. Zero-PII Aggregate Engagement Counter (`POST /events`, `GET /stats`):
 *    Counts anonymous aggregate web interactions (`web_session_start`, `paper_opened`, etc.)
 *    without cookies, IP storage, user IDs, paper titles, DOIs, or highlight content.
 */

export const MAX_PDF_BYTES = 50 * 1024 * 1024;
export const MAX_EVENT_BYTES = 512;

export const ALLOWED_OA_HOSTS = new Set([
  "arxiv.org",
  "export.arxiv.org",
  "pmc.ncbi.nlm.nih.gov",
  "www.ncbi.nlm.nih.gov",
  "europepmc.org",
  "hal.science",
  "zenodo.org",
  "www.biorxiv.org",
  "www.medrxiv.org",
  "osf.io",
  "doaj.org",
  "journals.plos.org",
  "elifesciences.org",
]);

export const ALLOWED_ENGAGEMENT_EVENTS = new Set([
  "web_session_start",
  "paper_opened",
  "pdf_dropped",
  "highlight_saved",
  "ink_saved",
  "milestone_saved",
  "jsonl_exported",
  "oa_proxy_pdf_fetch",
]);

export const ALLOWED_SURFACES = new Set(["github_pages", "web", "custom"]);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

const fallbackCounters = new Map();

function utcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function isPrivateOrLoopbackHost(hostname) {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (host === "::1" || host === "[::1]") return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true;
  if (/^169\.254\./.test(host) || /^0\./.test(host)) return true;
  const m172 = host.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

/** Validates target URL against HTTPS, anti-SSRF rules, and the OA host allowlist. */
export function validateOaPdfUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, status: 400, reason: "Invalid URL" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, status: 400, reason: "Only HTTPS URLs are permitted" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, status: 400, reason: "URL credentials are not permitted" };
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return { ok: false, status: 403, reason: "Private or loopback addresses are blocked" };
  }
  if (!ALLOWED_OA_HOSTS.has(parsed.hostname.toLowerCase())) {
    return { ok: false, status: 403, reason: "Host is not on the Open-Access allowlist" };
  }
  return { ok: true, url: parsed };
}

/** Validates anonymous engagement payload and rejects any unexpected fields to enforce Zero-PII. */
export function validateEngagementPayload(rawText) {
  if (typeof rawText !== "string" || rawText.length === 0) {
    return { ok: false, status: 400, reason: "Empty body" };
  }
  if (new TextEncoder().encode(rawText).byteLength > MAX_EVENT_BYTES) {
    return { ok: false, status: 413, reason: "Payload exceeds 512 byte cap" };
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, status: 400, reason: "Invalid JSON payload" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, status: 400, reason: "Payload must be a JSON object" };
  }
  for (const key of Object.keys(parsed)) {
    if (key !== "event" && key !== "surface") {
      return { ok: false, status: 400, reason: `Unexpected field "${key}" rejected by zero-PII policy` };
    }
  }
  if (typeof parsed.event !== "string" || !ALLOWED_ENGAGEMENT_EVENTS.has(parsed.event)) {
    return { ok: false, status: 400, reason: "Unsupported engagement event" };
  }
  const surface = parsed.surface === undefined ? "web" : parsed.surface;
  if (typeof surface !== "string" || !ALLOWED_SURFACES.has(surface)) {
    return { ok: false, status: 400, reason: "Unsupported surface" };
  }
  return { ok: true, event: parsed.event, surface };
}

async function readCounter(env, key) {
  if (env?.ENGAGEMENT_KV) {
    const raw = await env.ENGAGEMENT_KV.get(key);
    return raw ? Number(raw) || 0 : 0;
  }
  return fallbackCounters.get(key) ?? 0;
}

async function incrementCounter(env, eventName) {
  const dateKey = utcDateKey();
  const keys = [`count:total:${eventName}`, `count:day:${dateKey}:${eventName}`];
  for (const key of keys) {
    if (env?.ENGAGEMENT_KV) {
      const curr = await readCounter(env, key);
      await env.ENGAGEMENT_KV.put(key, String(curr + 1));
    } else {
      fallbackCounters.set(key, (fallbackCounters.get(key) ?? 0) + 1);
    }
  }
}

export async function getEngagementSnapshot(env, dateKey = utcDateKey()) {
  const totals = {};
  const daily = {};
  for (const eventName of ALLOWED_ENGAGEMENT_EVENTS) {
    totals[eventName] = await readCounter(env, `count:total:${eventName}`);
    daily[eventName] = await readCounter(env, `count:day:${dateKey}:${eventName}`);
  }
  return {
    ok: true,
    date: dateKey,
    storage: env?.ENGAGEMENT_KV ? "cloudflare_kv" : "memory",
    totals,
    daily,
  };
}

export function resetMemoryEngagementCounters() {
  fallbackCounters.clear();
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

export async function handleProxyRequest(request, fetchImpl = fetch, env = {}) {
  const reqUrl = new URL(request.url);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (reqUrl.pathname === "/health" && request.method === "GET") {
    return jsonResponse({
      ok: true,
      service: "scribetrace-web-middleware",
      features: ["oa_proxy", "engagement_counters"],
    });
  }

  if (reqUrl.pathname === "/events") {
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405, headers: CORS_HEADERS });
    }
    const rawBody = await request.text();
    const checked = validateEngagementPayload(rawBody);
    if (!checked.ok) {
      return jsonResponse({ ok: false, error: checked.reason }, checked.status);
    }
    await incrementCounter(env, checked.event);
    return jsonResponse({ ok: true, recorded: checked.event }, 202, {
      "Cache-Control": "no-store",
    });
  }

  if (reqUrl.pathname === "/stats" && request.method === "GET") {
    const requestedDate = reqUrl.searchParams.get("date");
    const dateKey = requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : utcDateKey();
    const snapshot = await getEngagementSnapshot(env, dateKey);
    return jsonResponse(snapshot, 200, { "Cache-Control": "no-store" });
  }

  if (request.method !== "GET") {
    return new Response("Method not allowed", { status: 405, headers: CORS_HEADERS });
  }

  const target = reqUrl.searchParams.get("url");
  if (!target) {
    return new Response("Missing url query parameter", { status: 400, headers: CORS_HEADERS });
  }
  const check = validateOaPdfUrl(target);
  if (!check.ok) {
    return new Response(check.reason, { status: check.status, headers: CORS_HEADERS });
  }

  const upstream = await fetchImpl(check.url.toString(), {
    method: "GET",
    redirect: "manual",
    headers: { Accept: "application/pdf" },
  });
  if (upstream.status >= 300 && upstream.status < 400) {
    return new Response("Upstream redirects are refused", { status: 502, headers: CORS_HEADERS });
  }
  if (!upstream.ok) {
    return new Response(`Upstream error (${upstream.status})`, { status: 502, headers: CORS_HEADERS });
  }

  const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("application/pdf")) {
    return new Response("Upstream response is not a PDF", { status: 415, headers: CORS_HEADERS });
  }

  const lenHeader = upstream.headers.get("content-length");
  if (lenHeader && Number(lenHeader) > MAX_PDF_BYTES) {
    return new Response("PDF exceeds 50 MB cap", { status: 413, headers: CORS_HEADERS });
  }

  const bytes = await upstream.arrayBuffer();
  if (bytes.byteLength > MAX_PDF_BYTES) {
    return new Response("PDF exceeds 50 MB cap", { status: 413, headers: CORS_HEADERS });
  }

  await incrementCounter(env, "oa_proxy_pdf_fetch");

  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      ...CORS_HEADERS,
      "Cache-Control": "public, max-age=3600",
    },
  });
}

export default {
  fetch(request, env) {
    return handleProxyRequest(request, fetch, env);
  },
};
