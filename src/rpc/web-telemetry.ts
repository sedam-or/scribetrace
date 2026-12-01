import { isRunningInTauri } from "../utils/webRoute.ts";
import { postWebEngagementPayload } from "./web-oa-adapter.ts";

export const ALLOWED_ENGAGEMENT_EVENTS = [
  "web_session_start",
  "paper_opened",
  "pdf_dropped",
  "highlight_saved",
  "ink_saved",
  "milestone_saved",
  "jsonl_exported",
] as const;

export type EngagementEventName = (typeof ALLOWED_ENGAGEMENT_EVENTS)[number];
export type EngagementSurface = "github_pages" | "web" | "custom";

const SESSION_COUNTED_KEY = "scribetrace.web.session_counted";
const EVENT_COOLDOWN_MS = 3000;

export interface WebEngagementTracker {
  isEnabled(): boolean;
  track(event: EngagementEventName): Promise<boolean>;
}

export interface WebTelemetryOptions {
  endpointUrl?: string;
  sessionStorage?: Pick<Storage, "getItem" | "setItem"> | null;
  transport?: (endpointUrl: string, payloadJson: string) => Promise<boolean>;
  now?: () => number;
  hostname?: string;
}

const ALLOWED_EVENT_SET = new Set<string>(ALLOWED_ENGAGEMENT_EVENTS);

export function detectWebSurface(hostname?: string): EngagementSurface {
  const host = (hostname ?? (typeof window !== "undefined" ? window.location?.hostname : "") ?? "").toLowerCase();
  if (host.endsWith(".github.io")) return "github_pages";
  return host ? "web" : "custom";
}

/**
 * Normalizes an engagement endpoint base URL (`https://worker.example` or `.../events`)
 * to the `POST /events` target URL.
 */
export function resolveEngagementEventsUrl(rawUrl?: string): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === "https:";
    const isLocalHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (!isHttps && !isLocalHttp) return null;
    if (!parsed.pathname || parsed.pathname === "/") {
      parsed.pathname = "/events";
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function buildAnonymousEngagementPayload(
  event: EngagementEventName,
  surface: EngagementSurface,
): string | null {
  if (!ALLOWED_EVENT_SET.has(event)) return null;
  return JSON.stringify({ event, surface });
}

function safeSessionStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Privacy-preserving Web Edition engagement tracker:
 * - Completely disabled in Tauri Desktop builds.
 * - Sends only `{ event, surface }` without cookies, user IDs, IPs, DOIs, or text.
 * - Fails silently offline or when middleware is not configured.
 */
export function createWebEngagementTracker(options: WebTelemetryOptions = {}): WebEngagementTracker {
  const endpoint = isRunningInTauri() ? null : resolveEngagementEventsUrl(options.endpointUrl);
  const storage = options.sessionStorage === undefined ? safeSessionStorage() : options.sessionStorage;
  const transport = options.transport ?? ((url, body) => postWebEngagementPayload(url, body));
  const now = options.now ?? (() => Date.now());
  const surface = detectWebSurface(options.hostname);
  const lastSentAt = new Map<EngagementEventName, number>();

  return {
    isEnabled: () => endpoint !== null,

    track: async (event: EngagementEventName) => {
      if (!endpoint || isRunningInTauri()) return false;

      if (event === "web_session_start") {
        try {
          if (storage?.getItem(SESSION_COUNTED_KEY) === "1") {
            return false;
          }
          storage?.setItem(SESSION_COUNTED_KEY, "1");
        } catch {
          // Ignore storage restrictions; allow single in-memory attempt below.
        }
      }

      const currentMs = now();
      const prevMs = lastSentAt.get(event);
      if (prevMs !== undefined && currentMs - prevMs < EVENT_COOLDOWN_MS) {
        return false;
      }

      const body = buildAnonymousEngagementPayload(event, surface);
      if (!body) return false;
      lastSentAt.set(event, currentMs);
      return transport(endpoint, body);
    },
  };
}
