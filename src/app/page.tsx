import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import HomeFilterCard from "@/components/home-filter-card";
import {
  DEPARTMENTS,
  INDEPENDENCE_NOTICE,
  PREVIEW_COURSE_COUNT,
  PREVIEW_DEPARTMENT_SLUG,
  PREVIEW_SEMESTER,
  PREVIEW_YEAR_RANGE,
  SAMPLE_PAPERS,
  SITE_NAME,
  formatAvailabilitySummary,
  formatShortCountLabel,
  getDepartmentBySlug,
  getDepartmentPath,
  getPaperStatusCounts,
  getPapersForDepartment,
  getVisiblePapers,
} from "@/lib/catalog";
import {
  buildHomeMetadataDescription,
  buildHomePageTitle,
  buildSocialMetadata,
  getIndexingDecision,
  getRobotsMetadata,
  getServerSeoConfig,
  isPublicationEnabled,
} from "@/lib/seo-policy";

export async function generateMetadata({
  searchParams,
}: PageProps<"/">): Promise<Metadata> {
  const config = getServerSeoConfig();
  const queryParams = isPublicationEnabled(config) ? await searchParams : null;
  const decision = getIndexingDecision(
    { routeType: "home", queryParams },
    config,
  );
  const title = buildHomePageTitle();
  const description = buildHomeMetadataDescription(config.papers);

  return {
    title,
    description,
    ...buildSocialMetadata({
      title,
      description,
      canonicalUrl: decision.canonicalUrl,
    }),
    alternates: decision.canonicalPath
      ? { canonical: decision.canonicalPath }
      : undefined,
    robots: getRobotsMetadata(decision),
  };
}

async function DynamicMetadataMarker() {
  await connection();
  return null;
}

export default function Home() {
  const publicationEnabled = isPublicationEnabled(getServerSeoConfig());
  const visiblePapers = getVisiblePapers(SAMPLE_PAPERS);
  const counts = getPaperStatusCounts(visiblePapers);
  const availabilitySummary = formatAvailabilitySummary(counts);
  const previewDepartmentName =
    getDepartmentBySlug(PREVIEW_DEPARTMENT_SLUG)?.name ??
    "Software Engineering";
  const populatedDepartments = DEPARTMENTS.filter(
    (department) => getPapersForDepartment(department.slug).length > 0,
  ).length;
  const emptyDepartments = DEPARTMENTS.length - populatedDepartments;
  const deptStatusSummary =
    counts.real > 0 && counts.sample === 0
      ? `${populatedDepartments} with past papers`
      : counts.sample > 0 && counts.real === 0
        ? `${populatedDepartments} with sample listings`
        : `${populatedDepartments} with listings`;

  const realPapersFaqAnswer =
    counts.real === 0
      ? `Not yet. Right now the archive holds ${availabilitySummary} under ${previewDepartmentName} (${PREVIEW_SEMESTER}) to show how navigation and filters work. No real exam files, verified sources, or solutions have been published yet.`
      : counts.sample > 0
        ? `Yes, partially. Currently the archive includes ${availabilitySummary}. Sample entries are clearly labelled so you can always tell them apart from past paper records.`
        : `Yes. The archive currently lists ${availabilitySummary}. Check each listing page for its exact source details and file availability status.`;

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <section
        aria-labelledby="purana-parcha-title"
        className="flex flex-col items-center gap-2.5 border-b border-rule pt-2 pb-4 text-center sm:gap-3 sm:pt-3 sm:pb-5"
      >
        <h1
          id="purana-parcha-title"
          className="text-[clamp(2rem,4.8vw,3.25rem)] leading-none font-semibold tracking-tight text-ink"
        >
          {SITE_NAME}
        </h1>

        <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary sm:text-[15px]">
          Find IMSciences past papers by department, semester, subject, and exam
          type.
        </p>

        <p className="max-w-2xl text-xs text-ink-muted">
          Currently showing: {availabilitySummary}
          {counts.real === 0 && counts.sample > 0
            ? " (preview only — no files attached yet)"
            : ""}
          . Independent student archive.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-0.5">
          <Link
            href="/papers"
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-control bg-highlight px-5 py-2 text-sm font-semibold text-highlight-ink transition-colors hover:bg-highlight-hover sm:min-h-10"
          >
            Browse archive
          </Link>
          <a
            href="#departments-heading"
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-10"
          >
            Browse departments
          </a>
        </div>
      </section>

      <HomeFilterCard />

      <section
        aria-labelledby="guided-browse-heading"
        className="flex flex-col gap-4 border-t border-rule pt-5 sm:gap-5 sm:pt-6"
      >
        <div className="flex flex-col gap-1">
          <h2
            id="guided-browse-heading"
            className="text-base font-semibold tracking-tight text-ink sm:text-lg"
          >
            Not sure? Browse step by step
          </h2>
          <p className="text-xs leading-relaxed text-ink-muted sm:text-sm">
            Pick a department below to move through semester, subject, exam
            type, and year.
          </p>
        </div>

        <section
          aria-label="Current archive coverage"
          className="border border-rule bg-surface px-4 py-3 sm:px-5"
        >
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-col gap-0.5">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-highlight-text">
                  {counts.real === 0 && counts.sample > 0
                    ? "Current preview"
                    : "Current coverage"}
                </span>
                <span className="text-sm font-semibold text-ink break-words sm:text-base">
                  {previewDepartmentName} &mdash; {PREVIEW_SEMESTER}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-ink-secondary sm:text-sm">
                {counts.visible > 0 ? (
                  <>
                    {availabilitySummary} across {PREVIEW_COURSE_COUNT}{" "}
                    {PREVIEW_COURSE_COUNT === 1 ? "course" : "courses"} (
                    {PREVIEW_YEAR_RANGE}, Midterm and Final).
                    {counts.real === 0
                      ? " No PDF files, verified sources, or solutions are attached yet."
                      : " Check individual listings for file availability."}
                  </>
                ) : (
                  "No papers available yet. Request a paper or contribute one to help start the archive."
                )}
              </p>
            </div>
            <Link
              href={getDepartmentPath(PREVIEW_DEPARTMENT_SLUG)}
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-control border border-rule-strong bg-surface px-3.5 py-2 text-sm font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle sm:min-h-9 sm:py-1.5"
            >
              {counts.real === 0 && counts.sample > 0
                ? "Open preview →"
                : "Open department →"}
            </Link>
          </div>
        </section>

        <section
          aria-labelledby="departments-heading"
          className="flex flex-col gap-2.5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3
              id="departments-heading"
              className="text-sm font-semibold tracking-tight text-ink sm:text-base"
            >
              Departments
            </h3>
            <p className="text-xs tabular-nums text-ink-muted">
              {DEPARTMENTS.length} listed &middot; {deptStatusSummary} &middot;{" "}
              {emptyDepartments} empty
            </p>
          </div>

          <ul className="divide-y divide-rule border border-rule bg-surface">
            {DEPARTMENTS.map((department) => {
              const deptPapers = getPapersForDepartment(department.slug);
              const deptCounts = getPaperStatusCounts(deptPapers);
              const hasListings = deptCounts.visible > 0;
              const statusNote =
                deptCounts.real > 0 && deptCounts.sample === 0
                  ? `${deptCounts.real === 1 ? "Past paper" : "Past papers"} available`
                  : deptCounts.sample > 0 && deptCounts.real === 0
                    ? `${PREVIEW_SEMESTER} preview`
                    : deptCounts.visible > 0
                      ? "Past papers & samples"
                      : "No papers yet";

              return (
                <li key={department.slug} className="min-w-0">
                  <Link
                    href={getDepartmentPath(department.slug)}
                    className="flex min-h-14 w-full min-w-0 flex-col justify-center gap-1 px-4 py-3 text-left transition-colors hover:bg-surface-subtle sm:min-h-12 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:py-2.5"
                  >
                    <span className="min-w-0 text-sm leading-snug font-medium text-ink break-words">
                      {department.name}
                    </span>

                    <span className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs sm:justify-end">
                      <span
                        className={
                          hasListings
                            ? "font-medium text-highlight-text"
                            : "text-ink-muted"
                        }
                      >
                        {statusNote}
                      </span>
                      <span className="font-medium tabular-nums text-ink-secondary">
                        {formatShortCountLabel(deptCounts)}
                      </span>
                      <span
                        aria-hidden="true"
                        className="hidden text-ink-muted sm:inline"
                      >
                        &rarr;
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </section>

      <section
        aria-labelledby="home-faq-heading"
        className="flex flex-col gap-3 border-t border-rule pt-5 pb-2 sm:pt-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="home-faq-heading"
            className="text-base font-semibold tracking-tight text-ink sm:text-lg"
          >
            Frequently asked questions
          </h2>
          <Link
            href="/help"
            className="text-xs font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink"
          >
            More help &rarr;
          </Link>
        </div>

        <div className="divide-y divide-rule border border-rule bg-surface">
          <details className="group px-4 py-3 sm:px-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
              <span>What is {SITE_NAME}?</span>
              <span
                aria-hidden="true"
                className="shrink-0 text-ink-muted transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="pt-2 pb-1 text-sm leading-relaxed text-ink-secondary">
              {SITE_NAME} is a student-built archive organized to help
              IMSciences Peshawar students browse past exam papers by
              department, semester, subject, exam type, and year in one clean
              place.
            </p>
          </details>

          <details className="group px-4 py-3 sm:px-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
              <span>Is {SITE_NAME} officially affiliated with IMSciences?</span>
              <span
                aria-hidden="true"
                className="shrink-0 text-ink-muted transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="pt-2 pb-1 text-sm leading-relaxed text-ink-secondary">
              No. {INDEPENDENCE_NOTICE} It is not endorsed by, operated by, or
              linked to any official university portal.
            </p>
          </details>

          <details className="group px-4 py-3 sm:px-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
              <span>How do I find papers for a specific subject?</span>
              <span
                aria-hidden="true"
                className="shrink-0 text-ink-muted transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="pt-2 pb-1 text-sm leading-relaxed text-ink-secondary">
              Use the <strong className="font-medium text-ink">Find a paper</strong>{" "}
              filters above to type a subject name or code directly, open{" "}
              <Link
                href="/papers"
                className="font-medium text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
              >
                Browse papers
              </Link>
              , or use{" "}
              <Link
                href="/search"
                className="font-medium text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
              >
                Search
              </Link>{" "}
              for keyword and topic matching.
            </p>
          </details>

          <details className="group px-4 py-3 sm:px-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
              <span>Are real past papers available yet?</span>
              <span
                aria-hidden="true"
                className="shrink-0 text-ink-muted transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="pt-2 pb-1 text-sm leading-relaxed text-ink-secondary">
              {realPapersFaqAnswer}
            </p>
          </details>

          <details className="group px-4 py-3 sm:px-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
              <span>Are Midterm and Final papers organized separately?</span>
              <span
                aria-hidden="true"
                className="shrink-0 text-ink-muted transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="pt-2 pb-1 text-sm leading-relaxed text-ink-secondary">
              Yes. You can filter by Midterm or Final inside the filter card, on{" "}
              <Link
                href="/papers"
                className="font-medium text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
              >
                the archive page
              </Link>
              , or open dedicated exam collections from any department or
              subject page where listings exist.
            </p>
          </details>

          <details className="group px-4 py-3 sm:px-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
              <span>How can I request a missing paper?</span>
              <span
                aria-hidden="true"
                className="shrink-0 text-ink-muted transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="pt-2 pb-1 text-sm leading-relaxed text-ink-secondary">
              Use the{" "}
              <Link
                href="/request"
                className="font-medium text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
              >
                Request a paper
              </Link>{" "}
              page to prepare the department, subject, semester, exam type, and
              year details. Availability is not guaranteed and depends on what
              gets shared and verified.
            </p>
          </details>

          <details className="group px-4 py-3 sm:px-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
              <span>How can I contribute past papers?</span>
              <span
                aria-hidden="true"
                className="shrink-0 text-ink-muted transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="pt-2 pb-1 text-sm leading-relaxed text-ink-secondary">
              Public uploads are not open yet. Read the submission guidelines on{" "}
              <Link
                href="/contribute"
                className="font-medium text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
              >
                Contribute
              </Link>{" "}
              to learn how to prepare details and reach out by email. Only share
              material you have permission to share and remove personal student
              information first.
            </p>
          </details>

          <details className="group px-4 py-3 sm:px-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
              <span>Why is a listing unavailable or withdrawn?</span>
              <span
                aria-hidden="true"
                className="shrink-0 text-ink-muted transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="pt-2 pb-1 text-sm leading-relaxed text-ink-secondary">
              A listing may be withdrawn if its details need correction, if it
              was added by mistake, or following a{" "}
              <Link
                href="/copyright"
                className="font-medium text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
              >
                Copyright / Takedown
              </Link>{" "}
              request. Withdrawn records are removed from counts, search, and
              listings.
            </p>
          </details>
        </div>
      </section>

      {publicationEnabled ? (
        <Suspense fallback={null}>
          <DynamicMetadataMarker />
        </Suspense>
      ) : null}
    </div>
  );
}
