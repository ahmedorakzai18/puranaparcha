import { useMemo, useSyncExternalStore } from "react";
import { getSemesterByValue, validateDepartmentValue } from "./catalog";
import type { StorageLike } from "./home-filter-store";

export const STUDY_PREFERENCES_STORAGE_KEY = "purana-parcha-preferences";
export const STUDY_PREFERENCES_STORAGE_VERSION = 1;

export type StudyPreferences = {
  department: string | null;
  semester: string | null;
};

type StoredStudyPreferencesV1 = {
  version: typeof STUDY_PREFERENCES_STORAGE_VERSION;
  department: string | null;
  semester: string | null;
};

export const EMPTY_STUDY_PREFERENCES: StudyPreferences = {
  department: null,
  semester: null,
};

export function hasStudyPreferences(prefs: StudyPreferences): boolean {
  return Boolean(prefs.department) || Boolean(prefs.semester);
}

/**
 * Validates department slug and semester value against known catalog options.
 * Invalid, retired, or malformed values fall back safely to null.
 */
export function normalizeStudyPreferences(raw: unknown): StudyPreferences {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return EMPTY_STUDY_PREFERENCES;
  }
  const obj = raw as Record<string, unknown>;
  const rawDept =
    Object.prototype.hasOwnProperty.call(obj, "department") &&
    typeof obj.department === "string"
      ? obj.department.trim()
      : "";
  const rawSem =
    Object.prototype.hasOwnProperty.call(obj, "semester") &&
    typeof obj.semester === "string"
      ? obj.semester.trim()
      : "";

  const department = rawDept
    ? (validateDepartmentValue(rawDept)?.slug ?? null)
    : null;
  const semester = rawSem ? (getSemesterByValue(rawSem)?.label ?? null) : null;

  return { department, semester };
}

export function parseStudyPreferences(raw: string | null): StudyPreferences {
  if (!raw) return EMPTY_STUDY_PREFERENCES;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      Object.prototype.hasOwnProperty.call(parsed, "version") &&
      (parsed as StoredStudyPreferencesV1).version ===
        STUDY_PREFERENCES_STORAGE_VERSION
    ) {
      return normalizeStudyPreferences(parsed);
    }
    return EMPTY_STUDY_PREFERENCES;
  } catch {
    return EMPTY_STUDY_PREFERENCES;
  }
}

export function serializeStudyPreferences(prefs: StudyPreferences): string {
  const normalized = normalizeStudyPreferences(prefs);
  if (!hasStudyPreferences(normalized)) {
    return "";
  }
  const payload: StoredStudyPreferencesV1 = {
    version: STUDY_PREFERENCES_STORAGE_VERSION,
    department: normalized.department,
    semester: normalized.semester,
  };
  return JSON.stringify(payload);
}

/**
 * Local-only remembered department/semester preference store.
 * Never throws when localStorage is blocked, corrupted, or full.
 */
export function createStudyPreferencesStore(
  getStorage: () => StorageLike | null | undefined,
  storageKey = STUDY_PREFERENCES_STORAGE_KEY,
) {
  const listeners = new Set<() => void>();
  let memoryRaw = "";
  let hydrated = false;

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

  function loadInitial(): string {
    const storage = safeGetStorage();
    if (!storage) return "";
    try {
      const raw = storage.getItem(storageKey);
      if (!raw) return "";
      const serialized = serializeStudyPreferences(parseStudyPreferences(raw));
      if (!serialized) {
        try {
          storage.removeItem(storageKey);
        } catch {
          // Ignore cleanup errors.
        }
      } else if (serialized !== raw) {
        try {
          storage.setItem(storageKey, serialized);
        } catch {
          // Ignore cleanup errors.
        }
      }
      return serialized;
    } catch {
      return "";
    }
  }

  function getSnapshot(): string {
    if (!hydrated) {
      hydrated = true;
      memoryRaw = loadInitial();
    }
    return memoryRaw;
  }

  function getServerSnapshot(): string {
    return "";
  }

  function subscribe(callback: () => void): () => void {
    listeners.add(callback);

    function handleStorage(event: StorageEvent) {
      if (event.key === null || event.key === storageKey) {
        hydrated = false;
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

  function save(patch: Partial<StudyPreferences>) {
    const current = parseStudyPreferences(getSnapshot());
    const next = normalizeStudyPreferences({
      department:
        patch.department !== undefined ? patch.department : current.department,
      semester: patch.semester !== undefined ? patch.semester : current.semester,
    });
    const nextRaw = serializeStudyPreferences(next);
    if (nextRaw === memoryRaw && hydrated) return;

    memoryRaw = nextRaw;
    hydrated = true;

    const storage = safeGetStorage();
    if (storage) {
      try {
        if (!nextRaw) {
          storage.removeItem(storageKey);
        } else {
          storage.setItem(storageKey, nextRaw);
        }
      } catch {
        // Ignore storage errors; keep in-memory state consistent.
      }
    }

    notify();
  }

  function clear() {
    if (memoryRaw === "" && hydrated) return;
    memoryRaw = "";
    hydrated = true;

    const storage = safeGetStorage();
    if (storage) {
      try {
        storage.removeItem(storageKey);
      } catch {
        // Ignore storage errors.
      }
    }

    notify();
  }

  return {
    getSnapshot,
    getServerSnapshot,
    subscribe,
    save,
    clear,
  };
}

export const studyPreferencesStore = createStudyPreferencesStore(() =>
  typeof window === "undefined" ? null : window.localStorage,
);

function getHydratedSnapshot(): boolean {
  return true;
}

function getHydratedServerSnapshot(): boolean {
  return false;
}

export function useStudyPreferences() {
  const raw = useSyncExternalStore(
    studyPreferencesStore.subscribe,
    studyPreferencesStore.getSnapshot,
    studyPreferencesStore.getServerSnapshot,
  );
  const isHydrated = useSyncExternalStore(
    studyPreferencesStore.subscribe,
    getHydratedSnapshot,
    getHydratedServerSnapshot,
  );

  const preferences = useMemo(() => parseStudyPreferences(raw), [raw]);

  return {
    preferences,
    isHydrated,
    hasPreferences: hasStudyPreferences(preferences),
    savePreferences: studyPreferencesStore.save,
    clearPreferences: studyPreferencesStore.clear,
  };
}
