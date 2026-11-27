/**
 * Serverless Open-Access PDF Proxy (ADR 0016).
 * Strictly fetches legal Open-Access PDFs from an explicit domain allowlist to avoid browser CORS
 * blocks while enforcing anti-SSRF protections and a 50 MB payload cap. Never bypasses paywalls.
 */

export const MAX_PDF_BYTES = 50 * 1024 * 1024;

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

export async function handleProxyRequest(request, fetchImpl = fetch) {
  const reqUrl = new URL(request.url);
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
      },
    });
  }
  if (request.method !== "GET") {
    return new Response("Method not allowed", { status: 405 });
  }

  const target = reqUrl.searchParams.get("url");
  if (!target) {
    return new Response("Missing url query parameter", { status: 400 });
  }
  const check = validateOaPdfUrl(target);
  if (!check.ok) {
    return new Response(check.reason, { status: check.status });
  }

  const upstream = await fetchImpl(check.url.toString(), {
    method: "GET",
    redirect: "manual",
    headers: { Accept: "application/pdf" },
  });
  if (upstream.status >= 300 && upstream.status < 400) {
    return new Response("Upstream redirects are refused", { status: 502 });
  }
  if (!upstream.ok) {
    return new Response(`Upstream error (${upstream.status})`, { status: 502 });
  }

  const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("application/pdf")) {
    return new Response("Upstream response is not a PDF", { status: 415 });
  }

  const lenHeader = upstream.headers.get("content-length");
  if (lenHeader && Number(lenHeader) > MAX_PDF_BYTES) {
    return new Response("PDF exceeds 50 MB cap", { status: 413 });
  }

  const bytes = await upstream.arrayBuffer();
  if (bytes.byteLength > MAX_PDF_BYTES) {
    return new Response("PDF exceeds 50 MB cap", { status: 413 });
  }

  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=3600",
    },
  });
}

export default { fetch: handleProxyRequest };
