import { useSyncExternalStore } from "react";
import { isValidRealPaperId, resolvePaperId } from "./catalog";
import type { StorageLike } from "./home-filter-store";

export const RECENTLY_VIEWED_STORAGE_KEY = "purana-parcha-recently-viewed";
export const RECENTLY_VIEWED_STORAGE_VERSION = 1;
export const MAX_RECENTLY_VIEWED = 8;

type StoredRecentlyViewedV1 = {
  version: typeof RECENTLY_VIEWED_STORAGE_VERSION;
  ids: string[];
};

const EMPTY_IDS: string[] = [];

/**
 * Resolves a recently viewed paper ID (supports Real IDs >= 10001 and legacy
 * sample ID migration). Invalid or corrupted strings are discarded.
 */
function resolveRecentCandidateId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const legacyResolved = resolvePaperId(trimmed);
  if (legacyResolved) return legacyResolved;
  if (isValidRealPaperId(trimmed)) return trimmed;
  return null;
}

export function normalizeRecentlyViewedIds(
  rawList: unknown[],
  maxItems = MAX_RECENTLY_VIEWED,
): string[] {
  const safeMax = Number.isFinite(maxItems) ? Math.floor(maxItems) : 0;
  const limit = Math.max(0, safeMax);
  if (limit === 0) return EMPTY_IDS;

  const valid: string[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    if (typeof item !== "string") continue;
    const resolved = resolveRecentCandidateId(item);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      valid.push(resolved);
      if (valid.length >= limit) break;
    }
  }
  return valid.length > 0 ? valid : EMPTY_IDS;
}

export function parseRecentlyViewedStorage(
  raw: string | null,
  maxItems = MAX_RECENTLY_VIEWED,
): { ids: string[]; needsRewrite: boolean } {
  if (!raw) {
    return { ids: EMPTY_IDS, needsRewrite: false };
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      Object.prototype.hasOwnProperty.call(parsed, "version") &&
      Object.prototype.hasOwnProperty.call(parsed, "ids") &&
      (parsed as StoredRecentlyViewedV1).version === RECENTLY_VIEWED_STORAGE_VERSION &&
      Array.isArray((parsed as StoredRecentlyViewedV1).ids)
    ) {
      const rawIds = (parsed as StoredRecentlyViewedV1).ids;
      const ids = normalizeRecentlyViewedIds(rawIds, maxItems);
      const hasDrift =
        ids.length !== rawIds.length ||
        rawIds.some((item, index) => item !== ids[index]);
      const extraKeys = Object.keys(parsed as Record<string, unknown>).some(
        (key) => key !== "version" && key !== "ids",
      );
      return { ids, needsRewrite: hasDrift || extraKeys };
    }
    return { ids: EMPTY_IDS, needsRewrite: true };
  } catch {
    return { ids: EMPTY_IDS, needsRewrite: true };
  }
}

export function serializeRecentlyViewedIds(ids: string[]): string | null {
  if (ids.length === 0) return null;
  const payload: StoredRecentlyViewedV1 = {
    version: RECENTLY_VIEWED_STORAGE_VERSION,
    ids,
  };
  return JSON.stringify(payload);
}

/**
 * Local-only recently viewed paper store with safe storage handling.
 * Never throws when localStorage is blocked, corrupted, or full.
 */
export function createRecentlyViewedStore(
  getStorage: () => StorageLike | null | undefined,
  storageKey = RECENTLY_VIEWED_STORAGE_KEY,
  maxItems = MAX_RECENTLY_VIEWED,
) {
  const listeners = new Set<() => void>();
  let cachedRaw: string | null | undefined = undefined;
  let cachedIds: string[] = EMPTY_IDS;

  function safeGetStorage(): StorageLike | null {
    try {
      return getStorage() ?? null;
    } catch {
      return null;
    }
  }

  function notify() {
    for (const listener of listeners) {
      listener();
    }
  }

  function getSnapshot(): string[] {
    const storage = safeGetStorage();
    if (!storage) {
      return cachedIds;
    }

    let raw: string | null = null;
    try {
      raw = storage.getItem(storageKey);
    } catch {
      return cachedIds;
    }

    if (raw !== cachedRaw) {
      const { ids, needsRewrite } = parseRecentlyViewedStorage(raw, maxItems);
      if (needsRewrite) {
        const cleanedRaw = serializeRecentlyViewedIds(ids);
        try {
          if (cleanedRaw === null) {
            storage.removeItem(storageKey);
          } else {
            storage.setItem(storageKey, cleanedRaw);
          }
          cachedRaw = cleanedRaw;
        } catch {
          cachedRaw = raw;
        }
      } else {
        cachedRaw = raw;
      }
      cachedIds = ids;
    }

    return cachedIds;
  }

  function getServerSnapshot(): string[] {
    return EMPTY_IDS;
  }

  function subscribe(callback: () => void): () => void {
    listeners.add(callback);

    function handleStorage(event: StorageEvent) {
      if (event.key === null || event.key === storageKey) {
        cachedRaw = undefined;
        callback();
      }
    }

    if (typeof window !== "undefined") {
      window.addEventListener("storage", handleStorage);
    }
    return () => {
      listeners.delete(callback);
      if (typeof window !== "undefined") {
        window.removeEventListener("storage", handleStorage);
      }
    };
  }

  function writeIds(nextIds: string[]) {
    const normalized = normalizeRecentlyViewedIds(nextIds, maxItems);
    const raw = serializeRecentlyViewedIds(normalized);
    const storage = safeGetStorage();
    if (storage) {
      try {
        if (raw === null) {
          storage.removeItem(storageKey);
        } else {
          storage.setItem(storageKey, raw);
        }
      } catch {
        // Ignore storage errors; keep in-memory state consistent.
      }
    }
    cachedRaw = raw;
    cachedIds = normalized;
    notify();
  }

  function record(paperId: string) {
    const resolved = resolveRecentCandidateId(paperId);
    if (!resolved) return;
    const current = getSnapshot();
    if (current[0] === resolved) return;
    writeIds([resolved, ...current.filter((id) => id !== resolved)]);
  }

  function remove(paperId: string) {
    const resolved = resolveRecentCandidateId(paperId);
    if (!resolved) return;
    const current = getSnapshot();
    if (!current.includes(resolved)) return;
    writeIds(current.filter((id) => id !== resolved));
  }

  function clear() {
    writeIds([]);
  }

  return {
    getSnapshot,
    getServerSnapshot,
    subscribe,
    record,
    remove,
    clear,
  };
}

export const recentlyViewedStore = createRecentlyViewedStore(() =>
  typeof window === "undefined" ? null : window.localStorage,
);

export function recordRecentlyViewedPaper(paperId: string) {
  recentlyViewedStore.record(paperId);
}

export function clearRecentlyViewedPapers() {
  recentlyViewedStore.clear();
}

function getHydratedSnapshot(): boolean {
  return true;
}

function getHydratedServerSnapshot(): boolean {
  return false;
}

export function useRecentlyViewedPaperIds() {
  const recentIds = useSyncExternalStore(
    recentlyViewedStore.subscribe,
    recentlyViewedStore.getSnapshot,
    recentlyViewedStore.getServerSnapshot,
  );
  const isHydrated = useSyncExternalStore(
    recentlyViewedStore.subscribe,
    getHydratedSnapshot,
    getHydratedServerSnapshot,
  );

  return {
    recentIds,
    isHydrated,
    recordRecent: recentlyViewedStore.record,
    removeRecent: recentlyViewedStore.remove,
    clearRecent: recentlyViewedStore.clear,
  };
}
