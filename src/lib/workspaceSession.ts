import { useEffect, useState, useCallback, useRef } from "react";
import type { StateStorage } from "zustand/middleware";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isPlatformTauri } from "@/lib/platform/utils";

const WEB_PREFIX = "tissueai_session:";

const sessionCache = new Map<string, unknown>();
const rawCache = new Map<string, string>();
const dirtyEntries = new Map<string, string>();
const debounceTimers = new Map<string, number>();
const beforeFlushCallbacks = new Set<() => void>();

let hydrated = false;
let lifecycleInitialized = false;

export function registerBeforeSessionFlush(cb: () => void): () => void {
  beforeFlushCallbacks.add(cb);
  return () => {
    beforeFlushCallbacks.delete(cb);
  };
}

export async function hydrateWorkspaceSession(): Promise<void> {
  if (hydrated) return;
  hydrated = true;

  try {
    if (isPlatformTauri()) {
      const all = await invoke<Record<string, string>>("session_get_all");
      if (all && typeof all === "object") {
        for (const [key, raw] of Object.entries(all)) {
          try {
            sessionCache.set(key, JSON.parse(raw));
            rawCache.set(key, raw);
          } catch {
            // Skip malformed entry
          }
        }
      }
    } else if (typeof localStorage !== "undefined") {
      for (let i = 0; i < localStorage.length; i++) {
        const fullKey = localStorage.key(i);
        if (!fullKey || !fullKey.startsWith(WEB_PREFIX)) continue;
        const key = fullKey.slice(WEB_PREFIX.length);
        const raw = localStorage.getItem(fullKey);
        if (!raw) continue;
        try {
          sessionCache.set(key, JSON.parse(raw));
          rawCache.set(key, raw);
        } catch {
          // Skip malformed entry
        }
      }
    }
  } catch (err) {
    console.warn("[WorkspaceSession] Failed to hydrate session:", err);
  }
}

export function getSessionValue<T>(key: string, fallback: T): T {
  if (sessionCache.has(key)) {
    const val = sessionCache.get(key);
    if (val !== undefined) {
      return val as T;
    }
  }
  return fallback;
}

export function hasSessionKey(key: string): boolean {
  return sessionCache.has(key);
}

export function setSessionValue<T>(key: string, value: T, debounceMs = 400): void {
  sessionCache.set(key, value);

  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return;
  }

  if (rawCache.get(key) === serialized) {
    dirtyEntries.delete(key);
    return;
  }

  dirtyEntries.set(key, serialized);

  const existingTimer = debounceTimers.get(key);
  if (existingTimer !== undefined) {
    window.clearTimeout(existingTimer);
  }

  const timer = window.setTimeout(() => {
    debounceTimers.delete(key);
    const payload = dirtyEntries.get(key);
    if (payload === undefined) return;
    dirtyEntries.delete(key);
    void persistSingleEntry(key, payload);
  }, debounceMs);

  debounceTimers.set(key, timer);
}

async function persistSingleEntry(key: string, serialized: string): Promise<void> {
  try {
    if (isPlatformTauri()) {
      await invoke("session_set", { key, value: serialized });
    } else if (typeof localStorage !== "undefined") {
      localStorage.setItem(`${WEB_PREFIX}${key}`, serialized);
    }
    rawCache.set(key, serialized);
  } catch (err) {
    console.warn(`[WorkspaceSession] Failed to persist '${key}':`, err);
  }
}

export function removeSessionValue(key: string): void {
  sessionCache.delete(key);
  rawCache.delete(key);
  dirtyEntries.delete(key);
  const existingTimer = debounceTimers.get(key);
  if (existingTimer !== undefined) {
    window.clearTimeout(existingTimer);
    debounceTimers.delete(key);
  }
  if (isPlatformTauri()) {
    void invoke("session_remove", { key }).catch(() => {});
  } else if (typeof localStorage !== "undefined") {
    localStorage.removeItem(`${WEB_PREFIX}${key}`);
  }
}

export async function flushWorkspaceSession(): Promise<void> {
  for (const cb of beforeFlushCallbacks) {
    try {
      cb();
    } catch {
      // Ignore callback error during flush
    }
  }

  for (const timer of debounceTimers.values()) {
    window.clearTimeout(timer);
  }
  debounceTimers.clear();

  if (dirtyEntries.size === 0) return;

  const batch: Record<string, string> = {};
  for (const [key, val] of dirtyEntries.entries()) {
    batch[key] = val;
    rawCache.set(key, val);
  }
  dirtyEntries.clear();

  try {
    if (isPlatformTauri()) {
      await invoke("session_set_batch", { entries: batch });
    } else if (typeof localStorage !== "undefined") {
      for (const [key, val] of Object.entries(batch)) {
        localStorage.setItem(`${WEB_PREFIX}${key}`, val);
      }
    }
  } catch (err) {
    console.warn("[WorkspaceSession] Flush batch failed:", err);
  }
}

export function initWorkspaceSessionLifecycle(): void {
  if (lifecycleInitialized || typeof window === "undefined") return;
  lifecycleInitialized = true;

  window.addEventListener("beforeunload", () => {
    void flushWorkspaceSession();
  });

  window.addEventListener("pagehide", () => {
    void flushWorkspaceSession();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      void flushWorkspaceSession();
    }
  });

  if (isPlatformTauri()) {
    let isClosing = false;
    const win = getCurrentWindow();
    win
      .onCloseRequested(async (event) => {
        if (isClosing) return;
        const hasPending =
          dirtyEntries.size > 0 || debounceTimers.size > 0 || beforeFlushCallbacks.size > 0;
        if (!hasPending) return;

        event.preventDefault();
        isClosing = true;
        try {
          await Promise.race([
            flushWorkspaceSession(),
            new Promise<void>((resolve) => window.setTimeout(resolve, 700)),
          ]);
        } finally {
          await win.close().catch(() => {});
        }
      })
      .catch(() => {});
  }
}

export function useSessionState<T>(
  key: string,
  defaultValue: T | (() => T),
  debounceMs = 350
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    const fallback =
      typeof defaultValue === "function" ? (defaultValue as () => T)() : defaultValue;
    return getSessionValue<T>(key, fallback);
  });

  const isFirstRef = useRef(true);
  useEffect(() => {
    if (isFirstRef.current) {
      isFirstRef.current = false;
      return;
    }
    setSessionValue(key, value, debounceMs);
  }, [key, value, debounceMs]);

  const setPersisted = useCallback((next: React.SetStateAction<T>) => {
    setValue(next);
  }, []);

  return [value, setPersisted];
}

export const workspaceSessionStorage: StateStorage = {
  getItem: (name: string) => {
    const val = getSessionValue<string | null>(`zustand:${name}`, null);
    if (val !== null) return val;
    if (typeof localStorage !== "undefined") {
      return localStorage.getItem(name);
    }
    return null;
  },
  setItem: (name: string, value: string) => {
    setSessionValue(`zustand:${name}`, value, 350);
  },
  removeItem: (name: string) => {
    removeSessionValue(`zustand:${name}`);
  },
};
