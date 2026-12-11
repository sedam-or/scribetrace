import { useSyncExternalStore } from "react";

import enStrings from "./strings/en.json" with { type: "json" };
import idStrings from "./strings/id.json" with { type: "json" };

export type Locale = "en" | "id";
export type StringKey = Exclude<keyof typeof enStrings, "_meta">;

const LOCALE_STORAGE_KEY = "scribetrace.locale";

const LOCALES: Record<Locale, Record<string, unknown>> = {
  en: enStrings,
  id: idStrings,
};

const listeners = new Set<() => void>();

function detectInitialLocale(): Locale {
  if (typeof window === "undefined") return "en";
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === "en" || saved === "id") return saved;
  } catch {
    // Ignore storage restrictions.
  }
  const navLang = typeof navigator !== "undefined" ? navigator.language?.toLowerCase() ?? "" : "";
  return navLang.startsWith("id") ? "id" : "en";
}

let currentLocale: Locale = detectInitialLocale();

export function getLocale(): Locale {
  return currentLocale;
}

export function setLocale(next: Locale): void {
  if (currentLocale === next) return;
  currentLocale = next;
  if (typeof document !== "undefined") {
    document.documentElement.lang = next;
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignore storage restrictions.
    }
  }
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLocale(): [Locale, (next: Locale) => void] {
  const locale = useSyncExternalStore<Locale>(subscribeLocale, getLocale, () => "en");
  return [locale, setLocale];
}

/**
 * Returns the localized string for `key`, replacing `{param}` tokens.
 * Throws if a key does not exist or if a placeholder is missing a value.
 */
export function t(key: StringKey, params?: Record<string, string | number>): string {
  const activeTable = LOCALES[currentLocale];
  const template = activeTable[key] ?? (enStrings as Record<string, unknown>)[key];
  if (typeof template !== "string") {
    throw new Error(`Missing string key: ${key}`);
  }

  const result = template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, paramName: string) => {
    if (!params || !(paramName in params)) {
      throw new Error(`Missing required placeholder "${paramName}" for key "${key}" in template "${template}"`);
    }
    return String(params[paramName]);
  });

  if (/\{[a-zA-Z0-9_]+\}/.test(result)) {
    throw new Error(`Unresolved placeholder remains for key "${key}": "${result}"`);
  }

  return result;
}
