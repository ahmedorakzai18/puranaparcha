"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import SaveButton from "@/components/save-button";
import { track } from "@/lib/analytics";
import {
  LIVE_URL,
  formatFileSizeBytes,
  formatPaperFileMeta,
  getPaperFileAvailabilityText,
  getPaperPath,
  getValidatedPaperFileAccess,
  type PublicPaper,
} from "@/lib/catalog";

type PaperActionsProps = {
  paper: PublicPaper;
};

export default function PaperActions({ paper }: PaperActionsProps) {
  const [shareState, setShareState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const timerRef = useRef<number | null>(null);
  const baseId = useId();
  const metaId = `${baseId}-file-meta`;
  const partialWarningId = `${baseId}-partial-warning`;

  const paperId = paper.id;
  const paperTitle = paper.title;
  const paperStatus = paper.status;
  const departmentSlug = paper.department;
  const course = paper.course;
  const examType = paper.examType;
  const year = paper.year;
  const canonicalPath = getPaperPath(paper);

  const validatedAccess = getValidatedPaperFileAccess(paper);
  const fileMetaLine = formatPaperFileMeta(paper);
  const formattedSize = formatFileSizeBytes(paper.fileSizeBytes);
  const downloadLabel = formattedSize
    ? `Download PDF (${formattedSize})`
    : "Download PDF";
  const isPartial = paper.completeness === "Partial";
  const describedByIds = [metaId, isPartial ? partialWarningId : null]
    .filter(Boolean)
    .join(" ");

  useEffect(() => {
    track("paper_view", {
      paper_id: paperId,
      dept: departmentSlug,
      exam: examType,
      year,
      status: paperStatus,
    });
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [departmentSlug, examType, paperId, paperStatus, year]);

  async function handleShare() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    const shareUrl = new URL(canonicalPath, LIVE_URL).toString();
    track("share_click", { paper_id: paperId });

    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: paperTitle, url: shareUrl });
        return;
      }
    } catch {
      // Fall through to clipboard copy if share sheet dismissed or unsupported.
    }

    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
        setShareState("failed");
      } else {
        await navigator.clipboard.writeText(shareUrl);
        setShareState("copied");
      }
    } catch {
      setShareState("failed");
    }

    timerRef.current = window.setTimeout(() => {
      setShareState("idle");
      timerRef.current = null;
    }, 2500);
  }

  const requestHref = `/request?dept=${encodeURIComponent(departmentSlug)}&course=${encodeURIComponent(course)}&exam=${encodeURIComponent(examType)}&year=${year}`;
  const reportHref = `/report?paper=${encodeURIComponent(paperId)}&url=${encodeURIComponent(canonicalPath)}`;

  return (
    <div className="flex flex-col gap-3">
      {validatedAccess ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <a
              href={validatedAccess.downloadUrl}
              rel="noreferrer"
              aria-describedby={describedByIds}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-highlight px-4 text-sm font-semibold whitespace-nowrap text-highlight-ink transition-colors hover:bg-highlight-hover"
            >
              <svg
                aria-hidden="true"
                focusable="false"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4 shrink-0"
              >
                <path d="M10 3.5v9" />
                <path d="m6.5 9.5 3.5 3.5 3.5-3.5" />
                <path d="M4 15.5h12" />
              </svg>
              <span>{downloadLabel}</span>
            </a>

            <a
              href={validatedAccess.viewUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-describedby={describedByIds}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium whitespace-nowrap text-ink transition-colors hover:border-ink hover:bg-surface-subtle"
            >
              <svg
                aria-hidden="true"
                focusable="false"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4 shrink-0"
              >
                <path d="M11.5 3.5h5v5" />
                <path d="M9.5 10.5 16.5 3.5" />
                <path d="M15 11.5v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h4" />
              </svg>
              <span>
                Open PDF
                <span className="sr-only"> (opens in a new tab)</span>
              </span>
            </a>
          </div>

          <p id={metaId} className="text-xs text-ink-secondary">
            {fileMetaLine}
          </p>

          {isPartial && (
            <p
              id={partialWarningId}
              role="note"
              className="max-w-2xl border border-rule bg-highlight-soft px-3 py-2 text-xs leading-relaxed text-ink"
            >
              <span className="font-semibold">Partial paper:</span> Some pages
              or questions may be missing from this copy.
            </p>
          )}

          <p className="max-w-2xl text-xs leading-relaxed text-ink-muted">
            Using WhatsApp&apos;s in-app browser? If the PDF preview looks
            blank, tap{" "}
            <span className="font-medium text-ink-secondary">Download PDF</span>{" "}
            or open this page in Chrome or Safari. Temporary links expire after
            a few minutes &mdash; refresh this page if a link stops working.
          </p>
        </div>
      ) : (
        <p className="text-xs text-ink-secondary">
          {getPaperFileAvailabilityText(paper)}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <SaveButton paperId={paperId} paperTitle={paperTitle} variant="default" />

        <button
          type="button"
          onClick={handleShare}
          className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium whitespace-nowrap text-ink transition-colors hover:border-ink hover:bg-surface-subtle"
        >
          {shareState === "copied"
            ? "Link copied"
            : shareState === "failed"
              ? "Copy failed"
              : "Share link"}
        </button>

        {!validatedAccess && (
          <Link
            href={requestHref}
            onClick={() =>
              track("request_click", { source: "paper_detail", paper_id: paperId })
            }
            className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium whitespace-nowrap text-ink transition-colors hover:border-ink hover:bg-surface-subtle"
          >
            {paperStatus === "Sample" ? "Request real copy" : "Request a copy"}
          </Link>
        )}

        <Link
          href={reportHref}
          onClick={() =>
            track("report_click", { source: "paper_detail", paper_id: paperId })
          }
          className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium whitespace-nowrap text-ink transition-colors hover:border-ink hover:bg-surface-subtle"
        >
          Report issue
        </Link>

        <span role="status" aria-live="polite" className="sr-only">
          {shareState === "copied"
            ? "Paper link copied to clipboard."
            : shareState === "failed"
              ? "Could not copy link. Copy from address bar."
              : ""}
        </span>
      </div>
    </div>
  );
}
