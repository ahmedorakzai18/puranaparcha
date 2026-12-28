import { REAL_PAPERS } from "@/data/papers";
import { createPaperFileHandlers } from "@/lib/r2-storage";

/**
 * Dynamic Route Handler for private R2 paper PDFs.
 *
 * Note on runtime: `cacheComponents: true` is enabled in `next.config.ts`,
 * which runs on the default Node.js runtime and forbids exporting
 * `export const runtime = "nodejs"`. Do NOT add `"use cache"` here.
 */
const handlers = createPaperFileHandlers({ papers: REAL_PAPERS });

export const GET = handlers.GET;
export const HEAD = handlers.HEAD;
