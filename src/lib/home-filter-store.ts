import type { FilterSelection } from "./filters";

export const HOME_FILTER_STORAGE_KEY = "purana-parcha-home-filters";

export const EMPTY_HOME_FILTER_SELECTION: FilterSelection = {
  department: null,
  semester: null,
  subject: null,
  exam: null,
  year: null,
  teacher: null,
};

export type StorageLike = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

export function hasAnyHomeFilter(selection: FilterSelection): boolean {
  return (
    Boolean(selection.department) ||
    Boolean(selection.semester) ||
    Boolean(selection.subject) ||
    Boolean(selection.exam) ||
    (selection.year !== null && selection.year !== undefined) ||
    Boolean(selection.teacher)
  );
}

export function normalizeHomeFilterSelection(
  raw: unknown,
): FilterSelection {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return EMPTY_HOME_FILTER_SELECTION;
  }
  const parsed = raw as Record<string, unknown>;
  const exam =
    parsed.exam === "Midterm" || parsed.exam === "Final" ? parsed.exam : null;
  const year =
    typeof parsed.year === "number" &&
    Number.isInteger(parsed.year) &&
    parsed.year >= MIN_YEAR &&
    parsed.year <= MAX_YEAR
      ? parsed.year
      : null;

  return {
    department:
      typeof parsed.department === "string" && parsed.department.trim()
        ? parsed.department.trim()
        : null,
    semester:
      typeof parsed.semester === "string" && parsed.semester.trim()
        ? parsed.semester.trim()
        : null,
    subject:
      typeof parsed.subject === "string" && parsed.subject.trim()
        ? parsed.subject.trim()
        : null,
    exam,
    year,
    teacher:
      typeof parsed.teacher === "string" && parsed.teacher.trim()
        ? parsed.teacher.trim()
        : null,
  };
}

export function parseHomeFilterSelection(raw: string): FilterSelection {
  if (!raw) return EMPTY_HOME_FILTER_SELECTION;
  try {
    const parsed: unknown = JSON.parse(raw);
    return normalizeHomeFilterSelection(parsed);
  } catch {
    return EMPTY_HOME_FILTER_SELECTION;
  }
}

export function serializeHomeFilterSelection(
  selection: FilterSelection,
): string {
  const normalized = normalizeHomeFilterSelection(selection);
  return hasAnyHomeFilter(normalized) ? JSON.stringify(normalized) : "";
}

/**
 * Creates an in-memory homepage filter store with optional sessionStorage
 * persistence. All storage access is wrapped so blocked, unavailable,
 * corrupted, or throwing storage never breaks filtering, reset, or navigation.
 */
export function createHomeFilterStore(
  getStorage: () => StorageLike | null | undefined,
  storageKey = HOME_FILTER_STORAGE_KEY,
) {
  let memoryRaw = "";
  let hydratedFromStorage = false;
  const listeners = new Set<() => void>();

  function notify() {
    for (const listener of listeners) {
      listener();
    }
  }

  function safeGetStorage(): StorageLike | null {
    try {
      return getStorage() ?? null;
    } catch {
      return null;
    }
  }

  function loadInitialFromStorage(): string {
    const storage = safeGetStorage();
    if (!storage) return "";

    try {
      const raw = storage.getItem(storageKey);
      if (!raw) return "";
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        try {
          storage.removeItem(storageKey);
        } catch {
          // Ignore cleanup errors.
        }
        return "";
      }
      return serializeHomeFilterSelection(
        normalizeHomeFilterSelection(parsed),
      );
    } catch {
      try {
        storage.removeItem(storageKey);
      } catch {
        // Ignore cleanup errors.
      }
      return "";
    }
  }

  function getSnapshot(): string {
    if (!hydratedFromStorage) {
      hydratedFromStorage = true;
      memoryRaw = loadInitialFromStorage();
    }
    return memoryRaw;
  }

  function getServerSnapshot(): string {
    return "";
  }

  function subscribe(callback: () => void): () => void {
    listeners.add(callback);
    return () => {
      listeners.delete(callback);
    };
  }

  function write(selection: FilterSelection) {
    const nextRaw = serializeHomeFilterSelection(selection);
    memoryRaw = nextRaw;
    hydratedFromStorage = true;

    const storage = safeGetStorage();
    if (storage) {
      try {
        if (!nextRaw) {
          storage.removeItem(storageKey);
        } else {
          storage.setItem(storageKey, nextRaw);
        }
      } catch {
        // Ignore persistence errors; in-memory state remains authoritative.
      }
    }

    notify();
  }

  function clear() {
    memoryRaw = "";
    hydratedFromStorage = true;

    const storage = safeGetStorage();
    if (storage) {
      try {
        storage.removeItem(storageKey);
      } catch {
        // Ignore persistence errors; in-memory state is already cleared.
      }
    }

    notify();
  }

  return {
    getSnapshot,
    getServerSnapshot,
    subscribe,
    write,
    clear,
  };
}

export const homeFilterStore = createHomeFilterStore(() =>
  typeof window === "undefined" ? null : window.sessionStorage,
);
