/**
 * Pure helpers for distinguishing hosted Web Edition URLs from Tauri Desktop runtime.
 */

export function isRunningInTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Matches `/app`, `/app/`, `/scribetrace/app`, `/scribetrace/app/`, or `?mode=web`.
 */
export function isWebEditionLocation(pathname: string, search: string): boolean {
  if (/(?:^|\/)app(?:\/|$)/i.test(pathname)) {
    return true;
  }
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  return params.get("mode") === "web";
}
