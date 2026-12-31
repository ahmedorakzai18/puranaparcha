import {
  toPublicPaper,
  type PublicPaper,
  type RealPaperRecord,
  type ToPublicPaperOptions,
} from "../../lib/catalog";
import { BUSINESS_ADMINISTRATION_REAL_PAPERS } from "./business-administration";
import { DATA_SCIENCE_REAL_PAPERS } from "./data-science";
import { ENGLISH_REAL_PAPERS } from "./english";
import { PSYCHOLOGY_REAL_PAPERS } from "./psychology";
import { SOCIAL_SCIENCES_REAL_PAPERS } from "./social-sciences";
import { SOFTWARE_ENGINEERING_REAL_PAPERS } from "./software-engineering";

/**
 * Server-only registry for per-department Real past paper data files.
 *
 * Design notes:
 * - Add new department modules alongside `software-engineering.ts` (e.g.
 *   `computer-science.ts`) and register them here.
 * - Do NOT import this module from `src/lib/catalog.ts` or any `"use client"`
 *   component; that keeps client bundles lightweight and prevents leaking
 *   internal-only fields (`withdrawnReason`, private R2 `storageKey`, and
 *   internal provenance notes).
 * - Use `toPublicPaper()` / `getPublicRealPapers()` before passing records to
 *   public views or serialization boundaries.
 */
export const REAL_PAPERS_BY_DEPARTMENT: Readonly<
  Record<string, readonly RealPaperRecord[]>
> = {
  "business-administration": BUSINESS_ADMINISTRATION_REAL_PAPERS,
  "data-science": DATA_SCIENCE_REAL_PAPERS,
  english: ENGLISH_REAL_PAPERS,
  psychology: PSYCHOLOGY_REAL_PAPERS,
  "social-sciences": SOCIAL_SCIENCES_REAL_PAPERS,
  "software-engineering": SOFTWARE_ENGINEERING_REAL_PAPERS,
};

export const REAL_PAPERS: readonly RealPaperRecord[] = Object.values(
  REAL_PAPERS_BY_DEPARTMENT,
).flat();

export function getRealPapersForDepartment(
  departmentSlug: string,
): readonly RealPaperRecord[] {
  const key = departmentSlug.trim().toLowerCase();
  if (!Object.hasOwn(REAL_PAPERS_BY_DEPARTMENT, key)) {
    return [];
  }
  return REAL_PAPERS_BY_DEPARTMENT[key];
}

/**
 * Public-safe projection of all Real paper records, INCLUDING withdrawn
 * records so paper detail routes can render safe withdrawn tombstones.
 * Never exposes `withdrawnReason`, private R2 `storageKey`, or internal
 * provenance fields.
 */
export function getPublicRealPapers(
  records: readonly RealPaperRecord[] = REAL_PAPERS,
  options?: ToPublicPaperOptions,
): PublicPaper[] {
  return records.map((record) => toPublicPaper(record, options));
}

/**
 * Public-safe projection of visible Real paper records only.
 * Excludes withdrawn records (tombstones) and any unrecognized statuses.
 */
export function getVisiblePublicRealPapers(
  records: readonly RealPaperRecord[] = REAL_PAPERS,
  options?: ToPublicPaperOptions,
): PublicPaper[] {
  return getPublicRealPapers(records, options).filter(
    (paper) => paper.status === "Real",
  );
}
