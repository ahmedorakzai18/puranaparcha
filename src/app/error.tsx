"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { track } from "@/lib/analytics";

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export default function ErrorBoundary({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const reference = error.digest ?? "LOCAL-ERR";
  const isOffline = useSyncExternalStore(
    subscribeOnline,
    () => !navigator.onLine,
    () => false,
  );

  useEffect(() => {
    if (!isOffline) {
      track("error_view", { code: 500, has_digest: Boolean(error.digest) });
    }
  }, [error.digest, isOffline]);

  if (isOffline) {
    return (
      <div className="flex flex-col gap-5 py-4">
        <section className="flex flex-col gap-2 border-b border-rule pb-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-highlight-text">
            Offline
          </p>
          <h1 className="text-[clamp(1.625rem,3.2vw,2.25rem)] leading-tight font-semibold tracking-tight text-ink">
            You&apos;re currently offline
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary">
            This page couldn&apos;t load without an internet connection. Any
            listing bookmarks you saved remain available on this device; paper
            detail pages and PDF files are not cached offline.
          </p>
        </section>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => retry()}
            className="inline-flex min-h-11 items-center justify-center rounded-control bg-highlight px-5 text-sm font-semibold text-highlight-ink hover:bg-highlight-hover sm:min-h-10"
          >
            Try again
          </button>
          <a
            href="/saved"
            className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium text-ink hover:border-ink hover:bg-surface-subtle sm:min-h-10"
          >
            Open Saved on this device
          </a>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium text-ink hover:border-ink hover:bg-surface-subtle sm:min-h-10"
          >
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 py-4">
      <section className="flex flex-col gap-2 border-b border-rule pb-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-highlight-text">
          Something went wrong
        </p>
        <h1 className="text-[clamp(1.625rem,3.2vw,2.25rem)] leading-tight font-semibold tracking-tight text-ink">
          We couldn&apos;t load this page
        </h1>
        <p className="max-w-2xl text-sm text-ink-secondary">
          An unexpected error occurred while rendering this section. Your saved
          listings on this device are unaffected.
        </p>
      </section>

      <div className="border border-rule bg-surface px-4 py-3 text-xs text-ink-secondary">
        Reference code:{" "}
        <span className="font-mono font-semibold text-ink">{reference}</span>
      </div>

      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() => retry()}
          className="inline-flex min-h-11 items-center justify-center rounded-control bg-highlight px-5 text-sm font-semibold text-highlight-ink hover:bg-highlight-hover sm:min-h-10"
        >
          Try again
        </button>
        <Link
          href="/saved"
          className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium text-ink hover:border-ink hover:bg-surface-subtle sm:min-h-10"
        >
          Open Saved on this device
        </Link>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium text-ink hover:border-ink hover:bg-surface-subtle sm:min-h-10"
        >
          Back to Home
        </Link>
        <Link
          href="/report"
          onClick={() => track("report_click", { source: "500" })}
          className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium text-ink hover:border-ink hover:bg-surface-subtle sm:min-h-10"
        >
          Report problem
        </Link>
      </div>
    </div>
  );
}
