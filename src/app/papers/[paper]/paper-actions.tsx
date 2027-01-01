"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import SaveButton from "@/components/save-button";
import { track } from "@/lib/analytics";
import { recordRecentlyViewedPaper } from "@/lib/recently-viewed";
import {
  formatFileSizeBytes,
  formatPaperFileMeta,
  getPaperFileAvailabilityText,
  getPaperPath,
  getValidatedPaperFileAccess,
  type PublicPaper,
} from "@/lib/catalog";
import { SITE_ORIGIN } from "@/lib/seo-policy";

type PaperActionsProps = {
  paper: PublicPaper;
};

function buildCanonicalShareUrl(canonicalPath: string): string {
  const cleanPath = canonicalPath.split(/[?#]/)[0] || "/";
  const normalizedPath = cleanPath.startsWith("/") ? cleanPath : `/${cleanPath}`;
  const url = new URL(normalizedPath, SITE_ORIGIN);
  url.search = "";
  url.hash = "";
  return url.toString();
}

function copyViaLegacyTextarea(text: string): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand("copy");
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export default function PaperActions({ paper }: PaperActionsProps) {
  const [shareState, setShareState] = useState<
    "idle" | "copied" | "fallback"
  >("idle");
  const timerRef = useRef<number | null>(null);
  const fallbackInputRef = useRef<HTMLInputElement | null>(null);

  const metaId = "paper-file-meta";
  const partialWarningId = "paper-partial-warning";

  const paperId = paper.id;
  const paperTitle = paper.title;
  const paperStatus = paper.status;
  const departmentSlug = paper.department;
  const course = paper.course;
  const examType = paper.examType;
  const year = paper.year;
  const semester = paper.semester;
  const isSample = paperStatus === "Sample";
  const canonicalPath = getPaperPath(paper);
  const shareUrl = buildCanonicalShareUrl(canonicalPath);

  const validatedAccess = getValidatedPaperFileAccess(paper);
  const fileAccessState = paper.fileAccess?.state ?? "unavailable";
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
    recordRecentlyViewedPaper(paperId);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [departmentSlug, examType, paperId, paperStatus, year]);

  useEffect(() => {
    if (shareState === "fallback") {
      fallbackInputRef.current?.select();
    }
  }, [shareState]);

  async function handleShare() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    track("share_click", { paper_id: paperId });

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: paperTitle, url: shareUrl });
        return;
      } catch (err) {
        const isAbortError =
          typeof err === "object" &&
          err !== null &&
          "name" in err &&
          (err as { name?: unknown }).name === "AbortError";
        if (isAbortError) {
          return;
        }
        // Non-abort error: fall through to clipboard copy.
      }
    }

    let copied = false;
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      try {
        await navigator.clipboard.writeText(shareUrl);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      copied = copyViaLegacyTextarea(shareUrl);
    }

    if (copied) {
      setShareState("copied");
      timerRef.current = window.setTimeout(() => {
        setShareState("idle");
        timerRef.current = null;
      }, 2500);
    } else {
      setShareState("fallback");
    }
  }

  const requestHref = `/request?dept=${encodeURIComponent(departmentSlug)}&course=${encodeURIComponent(course)}&exam=${encodeURIComponent(examType)}&year=${year}${semester ? `&semester=${encodeURIComponent(semester)}` : ""}`;
  const reportHref = `/report?paper=${encodeURIComponent(paperId)}&url=${encodeURIComponent(canonicalPath)}`;

  const unavailableHeading = isSample
    ? "No file attached yet"
    : fileAccessState === "pending"
      ? "File pending review"
      : fileAccessState === "none"
        ? "No file attached yet"
        : "File unavailable";

  const unavailableMessage = isSample
    ? "No file or scan is attached to this sample listing yet. Real files will only appear after student submission and review."
    : fileAccessState === "pending"
      ? "A file for this listing is pending review and is not available yet."
      : fileAccessState === "none"
        ? "This past paper record does not have a file attached yet. You can request a copy or contribute a readable scan once uploads open."
        : "No accessible file is available for this listing right now. You can request a copy or contribute a readable scan once uploads open.";

  return (
    <div className="flex flex-col gap-4">
      {/* Primary file card */}
      <section
        aria-labelledby="paper-file-heading"
        className="flex min-h-[7.5rem] flex-col gap-3 border border-rule bg-surface p-4 sm:p-5"
      >
        <h2 id="paper-file-heading" className="sr-only">
          File access
        </h2>

        {validatedAccess ? (
          <>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <a
                href={validatedAccess.downloadUrl}
                rel="noreferrer"
                aria-describedby={describedByIds}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-highlight px-4 text-sm font-semibold whitespace-nowrap text-highlight-ink motion-safe:transition-colors hover:bg-highlight-hover"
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
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium whitespace-nowrap text-ink motion-safe:transition-colors hover:border-ink hover:bg-surface-subtle"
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

            <p id={metaId} className="text-xs font-medium text-ink-secondary">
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
              or open this page in Chrome or Safari. Temporary links expire
              after a few minutes &mdash; refresh this page if a link stops
              working.
            </p>
          </>
        ) : (
          <div className="flex flex-col items-start gap-3">
            <div className="flex flex-col gap-1">
              <p className="text-sm font-semibold text-ink">
                {unavailableHeading}
              </p>
              <p className="text-xs font-medium text-ink-secondary">
                {getPaperFileAvailabilityText(paper)}
              </p>
              <p className="max-w-2xl text-xs leading-relaxed text-ink-muted sm:text-sm">
                {unavailableMessage}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/contribute"
                className="inline-flex min-h-11 items-center justify-center rounded-control bg-highlight px-4 text-sm font-semibold whitespace-nowrap text-highlight-ink motion-safe:transition-colors hover:bg-highlight-hover"
              >
                How to contribute a paper
              </Link>
              <Link
                href={requestHref}
                onClick={() =>
                  track("request_click", {
                    source: "paper_detail",
                    paper_id: paperId,
                  })
                }
                className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-background px-4 text-sm font-medium whitespace-nowrap text-ink motion-safe:transition-colors hover:border-ink hover:bg-surface-subtle"
              >
                {isSample ? "Request real copy" : "Request a copy"}
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* Secondary actions row */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SaveButton
            paperId={paperId}
            paperTitle={paperTitle}
            variant="default"
          />

          <button
            type="button"
            onClick={handleShare}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium whitespace-nowrap text-ink motion-safe:transition-colors hover:border-ink hover:bg-surface-subtle"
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
              <path d="M13 6.5 16.5 10 13 13.5" />
              <path d="M16.5 10H8a3.5 3.5 0 0 0-3.5 3.5V15" />
            </svg>
            <span>
              {shareState === "copied" ? "Link copied" : "Share link"}
            </span>
          </button>

          <Link
            href={reportHref}
            onClick={() =>
              track("report_click", {
                source: "paper_detail",
                paper_id: paperId,
              })
            }
            className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium whitespace-nowrap text-ink motion-safe:transition-colors hover:border-ink hover:bg-surface-subtle"
          >
            Report issue
          </Link>

          <span role="status" aria-live="polite" className="sr-only">
            {shareState === "copied"
              ? "Link copied. Ready to paste into WhatsApp."
              : shareState === "fallback"
                ? "Could not copy automatically. Select and copy the link below."
                : ""}
          </span>
        </div>

        <p className="text-xs text-ink-muted">
          Saved papers stay in this browser only &mdash; no account needed.
        </p>

        {shareState === "fallback" && (
          <div className="flex flex-col gap-1 border border-rule bg-surface p-3">
            <label
              htmlFor="paper-share-fallback"
              className="text-xs font-medium text-ink-secondary"
            >
              Copy this link manually (ready for WhatsApp):
            </label>
            <input
              ref={fallbackInputRef}
              id="paper-share-fallback"
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(event) => event.currentTarget.select()}
              className="min-h-11 w-full rounded-control border border-rule-strong bg-background px-3 py-2 font-mono text-xs text-ink"
            />
          </div>
        )}
      </div>
    </div>
  );
}
