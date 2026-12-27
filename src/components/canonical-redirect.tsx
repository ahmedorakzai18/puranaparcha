"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

type CanonicalRedirectProps = {
  to: string;
};

/**
 * Replaces a non-canonical alias URL (e.g. /departments/se?exam=midterm) with
 * its canonical path while preserving all existing query parameters.
 */
export default function CanonicalRedirect({ to }: CanonicalRedirectProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const qs = searchParams.toString();
  const target = qs ? `${to}?${qs}` : to;

  useEffect(() => {
    router.replace(target);
  }, [router, target]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="border border-rule bg-surface px-4 py-6 text-sm text-ink-muted"
    >
      Opening canonical page...
    </div>
  );
}
