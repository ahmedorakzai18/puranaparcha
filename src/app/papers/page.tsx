import type { Metadata } from "next";
import { Suspense } from "react";
import { SITE_NAME } from "@/lib/catalog";
import PapersBrowser from "./papers-browser";

export const metadata: Metadata = {
  title: `Browse Papers | ${SITE_NAME}`,
  description:
    "Browse Purana Parcha past paper listings by department, semester, subject, exam type, and year.",
  alternates: { canonical: "/papers" },
};

function BrowserFallback() {
  return (
    <div className="border border-rule bg-surface px-4 py-6 text-sm text-ink-muted">
      Loading papers...
    </div>
  );
}

export default function PapersPage() {
  return (
    <Suspense fallback={<BrowserFallback />}>
      <PapersBrowser showDepartmentDirectory />
    </Suspense>
  );
}
