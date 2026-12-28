import {
  toPublicPaper,
  type PublicPaper,
  type RealPaperRecord,
} from "../../lib/catalog";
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
 *
 * Intentionally empty in Step 5A.2 (zero real papers published).
 */
export const REAL_PAPERS_BY_DEPARTMENT: Readonly<
  Record<string, readonly RealPaperRecord[]>
> = {
  "software-engineering": SOFTWARE_ENGINEERING_REAL_PAPERS,
};

export const REAL_PAPERS: readonly RealPaperRecord[] = Object.values(
  REAL_PAPERS_BY_DEPARTMENT,
).flat();

export function getRealPapersForDepartment(
  departmentSlug: string,
): readonly RealPaperRecord[] {
  return REAL_PAPERS_BY_DEPARTMENT[departmentSlug.trim().toLowerCase()] ?? [];
}

/** Public-safe projection of all Real paper records (never exposes withdrawnReason or storageKey). */
export function getPublicRealPapers(): PublicPaper[] {
  return REAL_PAPERS.map(toPublicPaper);
}
