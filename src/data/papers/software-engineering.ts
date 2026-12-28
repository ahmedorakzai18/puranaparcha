import type { RealPaperRecord } from "../../lib/catalog";

/**
 * Server-only Software Engineering real past paper records.
 * Intentionally empty in Step 5A.2 (schema only — zero real papers published).
 *
 * ID range: 10001+ (distinct from reserved sample IDs 1001–1999).
 * Never import this file from Client Components.
 */
export const SOFTWARE_ENGINEERING_REAL_PAPERS: readonly RealPaperRecord[] = [];
