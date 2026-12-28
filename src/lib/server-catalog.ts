import { REAL_PAPERS, getPublicRealPapers } from "../data/papers";
import {
  SAMPLE_PAPERS,
  toPublicPaper,
  type PublicPaper,
  type RealPaperRecord,
} from "./catalog";
import { isR2Configured } from "./r2-storage";
import { PUBLIC_INDEXING_ENV_VAR, type SeoPolicyConfig } from "./seo-policy";

/**
 * Server-only active catalog selector.
 *
 * Cutover rules:
 * - When `REAL_PAPERS` has 1+ records (including withdrawn tombstones), the
 *   active catalog contains ONLY projected Real records (`toPublicPaper` with
 *   `fileDeliveryEnabled: isR2Configured()`) and ZERO sample listings.
 * - When `REAL_PAPERS` is empty, the active catalog falls back to the 12
 *   projected `SAMPLE_PAPERS` so the preview stays navigable.
 *
 * Security boundaries:
 * - Never import this module from `src/lib/catalog.ts` or any `"use client"` file.
 * - Never expose `storageKey`, `storageKeyVerified`, `withdrawnReason`, or
 *   internal provenance fields — always project via `toPublicPaper()`.
 */

export type ActiveCatalogOptions = {
  realRecords?: readonly RealPaperRecord[];
  fileDeliveryEnabled?: boolean;
};

/** Returns true when Real paper records are active (zero samples shown). */
export function hasActiveRealCatalog(
  realRecords: readonly RealPaperRecord[] = REAL_PAPERS,
): boolean {
  return realRecords.length > 0;
}

/**
 * Returns the active public-safe catalog, INCLUDING withdrawn Real tombstones
 * so detail routes can render safe removal notices instead of 404/sample fallback.
 */
export function getActivePublicPapers(
  options?: ActiveCatalogOptions,
): PublicPaper[] {
  const realRecords = options?.realRecords ?? REAL_PAPERS;
  const fileDeliveryEnabled = options?.fileDeliveryEnabled ?? isR2Configured();

  if (realRecords.length > 0) {
    return getPublicRealPapers(realRecords, { fileDeliveryEnabled });
  }

  return SAMPLE_PAPERS.map((paper) =>
    toPublicPaper(paper, { fileDeliveryEnabled: false }),
  );
}

/**
 * Returns only visible active public-safe papers:
 * - When Real records exist: only `status === "Real"` (withdrawn excluded, zero samples).
 * - When Real records are empty: the 12 visible `Sample` fallback listings.
 */
export function getActiveVisiblePublicPapers(
  options?: ActiveCatalogOptions,
): PublicPaper[] {
  const active = getActivePublicPapers(options);
  return active.filter(
    (paper) => paper.status === "Real" || paper.status === "Sample",
  );
}

/**
 * Finds a paper by flat ID inside the active catalog.
 * Returns `undefined` for sample IDs once Real records exist.
 */
export function getActivePaperById(
  id: string,
  options?: ActiveCatalogOptions,
): PublicPaper | undefined {
  return getActivePublicPapers(options).find((paper) => paper.id === id);
}

/**
 * Builds server-side SEO policy config backed by the active catalog selector
 * and the strict server-only `PUBLIC_INDEXING_ENABLED` env flag.
 */
export function getActiveSeoConfig(
  options?: ActiveCatalogOptions & {
    publicIndexingEnabled?: string | boolean | null | undefined;
  },
): SeoPolicyConfig {
  const publicIndexingEnabled =
    options && "publicIndexingEnabled" in options
      ? options.publicIndexingEnabled
      : process.env[PUBLIC_INDEXING_ENV_VAR];

  return {
    publicIndexingEnabled,
    papers: getActivePublicPapers(options),
  };
}
