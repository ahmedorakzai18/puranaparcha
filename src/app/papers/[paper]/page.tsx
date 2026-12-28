import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Breadcrumbs from "@/components/breadcrumbs";
import { JsonLd, buildBreadcrumbJsonLd } from "@/components/json-ld";
import PaperRow from "@/components/paper-row";
import { REAL_PAPERS, getPublicRealPapers } from "@/data/papers";
import {
  SAMPLE_PAPERS,
  SITE_NAME,
  formatAcademicTerm,
  formatCourseHeading,
  formatSection,
  formatSemester,
  formatTeacher,
  getCoursePath,
  getDepartmentBySlug,
  getDepartmentExamPath,
  getDepartmentExamYearPath,
  getDepartmentPath,
  getPaperByRouteParam,
  getPaperFileAvailabilityText,
  getPaperRouteSegment,
  getRelatedPapers,
  getSemesterPath,
  getSemesterSlug,
  getValidatedPaperFileAccess,
  getVisiblePapers,
  resolvePaperDetail,
  toPublicPaper,
  type PublicPaper,
} from "@/lib/catalog";
import {
  appendQueryParams,
  getCrossDepartmentSubjectUrl,
  getDepartmentCourseExamUrl,
} from "@/lib/paper-routes";
import { isR2Configured } from "@/lib/r2-storage";
import {
  buildDetailMetadataCopy,
  buildSocialMetadata,
  getIndexingDecision,
  getRobotsMetadata,
  getServerSeoConfig,
} from "@/lib/seo-policy";
import PaperActions from "./paper-actions";

export function generateStaticParams() {
  return getVisiblePapers(SAMPLE_PAPERS).map((paper) => ({
    paper: getPaperRouteSegment(paper),
  }));
}

export async function generateMetadata({
  params,
}: PageProps<"/papers/[paper]">): Promise<Metadata> {
  const config = getServerSeoConfig();
  const { paper: rawParam } = await params;
  const paper = getPaperByRouteParam(rawParam);
  if (!paper) {
    const decision = getIndexingDecision({ routeType: "not-found" }, config);
    return {
      title: `Paper Not Found | ${SITE_NAME}`,
      robots: getRobotsMetadata(decision),
    };
  }

  const decision = getIndexingDecision(
    { routeType: "detail", rawPaperParam: rawParam },
    config,
  );
  const department = getDepartmentBySlug(paper.department);
  const copy = buildDetailMetadataCopy(paper, department?.name, {
    allPapers: getVisiblePapers(SAMPLE_PAPERS),
  });

  return {
    title: copy.title,
    description: copy.description,
    ...buildSocialMetadata({
      title: copy.title,
      description: copy.description,
      canonicalUrl: decision.canonicalUrl,
    }),
    alternates: decision.canonicalPath
      ? { canonical: decision.canonicalPath }
      : undefined,
    // Detail listings (sample, Real, and withdrawn) remain noindex under Step 4A.
    robots: getRobotsMetadata(decision),
  };
}

export default async function PaperDetailPage({
  params,
  searchParams,
}: PageProps<"/papers/[paper]">) {
  const { paper: rawParam } = await params;
  const fileDeliveryEnabled = isR2Configured();
  const publicRealPapers = getPublicRealPapers(REAL_PAPERS, {
    fileDeliveryEnabled,
  });
  const lookup =
    publicRealPapers.length > 0
      ? resolvePaperDetail(rawParam, [...SAMPLE_PAPERS, ...publicRealPapers])
      : resolvePaperDetail(rawParam);
  if (lookup.status === "not-found") {
    notFound();
  }
  if (lookup.status === "redirect") {
    redirect(appendQueryParams(lookup.canonicalPath, await searchParams));
  }

  const { canonicalPath } = lookup;
  const paper: PublicPaper =
    "fileAccess" in lookup.paper && lookup.paper.fileAccess
      ? (lookup.paper as PublicPaper)
      : toPublicPaper(lookup.paper, { fileDeliveryEnabled });

  const department = getDepartmentBySlug(paper.department);
  const departmentName = department?.name ?? paper.department;
  const courseHeading = formatCourseHeading(paper);
  const coursePath = getCoursePath(paper.department, paper.courseSlug);
  const courseExamPath = getDepartmentCourseExamUrl(
    paper.department,
    paper.courseSlug,
    paper.examType,
  );
  const crossDeptSubjectUrl = getCrossDepartmentSubjectUrl(paper.courseSlug);
  const semesterLabel = formatSemester(paper.semester);
  const semesterSlug = getSemesterSlug(paper.semester);

  if (lookup.status === "withdrawn") {
    return (
      <article className="flex flex-col gap-6">
        <Breadcrumbs
          backLabel="Back to Papers"
          backHref="/papers"
          items={[
            { label: "Home", href: "/" },
            { label: "Papers", href: "/papers" },
            { label: `Withdrawn #${paper.id}` },
          ]}
        />
        <div
          role="note"
          className="flex flex-col gap-3 border border-rule-strong bg-surface px-4 py-5 sm:px-5"
        >
          <h1 className="text-xl font-semibold text-ink">
            This listing has been withdrawn
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary">
            Listing #{paper.id} is no longer included in archive listings,
            counts, search, related items, or sitemaps. No file or preview is
            available.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/papers"
              className="inline-flex min-h-10 items-center justify-center rounded-control border border-rule-strong bg-background px-4 text-sm font-medium text-ink hover:border-ink hover:bg-surface-subtle"
            >
              Browse papers
            </Link>
            <Link
              href={`/report?paper=${encodeURIComponent(paper.id)}&url=${encodeURIComponent(canonicalPath)}`}
              className="inline-flex min-h-10 items-center justify-center rounded-control border border-rule-strong bg-surface px-4 text-sm font-medium text-ink hover:border-ink hover:bg-surface-subtle"
            >
              Report issue
            </Link>
          </div>
        </div>
      </article>
    );
  }

  const isSample = paper.status === "Sample";
  const fileAccessState = paper.fileAccess?.state ?? "unavailable";
  const fileAvailable = getValidatedPaperFileAccess(paper) !== null;
  const fileAvailabilityText = getPaperFileAvailabilityText(paper);

  const visibleCatalog = getVisiblePapers(SAMPLE_PAPERS);
  const otherDepartmentCount = new Set(
    visibleCatalog
      .filter(
        (item) =>
          item.department !== paper.department &&
          item.courseSlug === paper.courseSlug,
      )
      .map((item) => item.department),
  ).size;
  const courseAllPapers = visibleCatalog.filter(
    (item) =>
      item.department === paper.department &&
      item.courseSlug === paper.courseSlug,
  );
  const hasMidterms = courseAllPapers.some((item) => item.examType === "Midterm");
  const hasFinals = courseAllPapers.some((item) => item.examType === "Final");
  const otherYears = Array.from(
    new Set(
      courseAllPapers
        .filter((item) => item.year !== paper.year)
        .map((item) => item.year),
    ),
  ).sort((a, b) => b - a);

  const relatedItems = getRelatedPapers(paper, visibleCatalog, 4);

  const breadcrumbTrail = [
    { name: "Home", path: "/" },
    { name: "Departments", path: "/papers" },
    { name: departmentName, path: getDepartmentPath(paper.department) },
    { name: courseHeading, path: coursePath },
    { name: paper.examType, path: courseExamPath },
    { name: String(paper.year), path: canonicalPath },
  ];
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(breadcrumbTrail);

  return (
    <article className="flex flex-col gap-6">
      <JsonLd data={breadcrumbJsonLd} />

      <Breadcrumbs
        backLabel={`Back to ${paper.course}`}
        backHref={coursePath}
        items={breadcrumbTrail.map((item, idx) =>
          idx === breadcrumbTrail.length - 1
            ? { label: item.name }
            : { label: item.name, href: item.path },
        )}
      />

      {/* Status-aware banner: sample warning shown ONLY for Sample listings */}
      {isSample && (
        <div
          role="note"
          className="border border-rule bg-highlight-soft px-4 py-3 text-xs leading-relaxed text-ink sm:text-sm"
        >
          <span className="font-semibold">Sample listing — no file attached:</span>{" "}
          This page previews the structure for a future past paper record. No
          real exam file, verified source, or solution is attached yet.
        </div>
      )}

      {/* Heading & actions */}
      <header className="flex flex-col gap-4 border-b border-rule pb-5">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={
                isSample
                  ? "rounded-full bg-highlight-soft px-2.5 py-0.5 font-semibold tracking-wide text-highlight-text"
                  : "rounded-full border border-rule-strong bg-surface-subtle px-2.5 py-0.5 font-semibold tracking-wide text-ink"
              }
            >
              {isSample ? "SAMPLE LISTING" : "PAST PAPER"}
            </span>
            <span className="font-mono font-medium text-ink-secondary">
              Paper ID #{paper.id}
            </span>
          </div>
          <h1 className="text-[clamp(1.625rem,3.2vw,2.25rem)] leading-tight font-semibold tracking-tight text-ink break-words">
            {courseHeading} {paper.examType} {paper.year}
          </h1>
          <p className="text-sm text-ink-secondary">
            {paper.institute} &middot; {departmentName} &middot; {semesterLabel}
          </p>
        </div>

        <PaperActions paper={paper} />
      </header>

      {/* Details list */}
      <section aria-labelledby="paper-details-heading" className="flex flex-col gap-2.5">
        <h2
          id="paper-details-heading"
          className="text-base font-semibold text-ink"
        >
          Details
        </h2>
        <dl className="grid grid-cols-1 gap-px border border-rule bg-rule text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div className="bg-surface px-4 py-3">
            <dt className="text-xs text-ink-muted">Paper ID</dt>
            <dd className="font-mono font-medium text-ink">#{paper.id}</dd>
            <p className="mt-1 text-[11px] leading-snug text-ink-muted">
              Unique archive number for reporting or sharing this exact listing.
            </p>
          </div>
          <div className="bg-surface px-4 py-3">
            <dt className="text-xs text-ink-muted">Institute</dt>
            <dd className="font-medium text-ink break-words">{paper.institute}</dd>
          </div>
          <div className="bg-surface px-4 py-3">
            <dt className="text-xs text-ink-muted">Department</dt>
            <dd className="font-medium text-ink break-words">
              <Link
                href={getDepartmentPath(paper.department)}
                className="underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
              >
                {departmentName}
              </Link>
            </dd>
          </div>
          <div className="bg-surface px-4 py-3">
            <dt className="text-xs text-ink-muted">Subject</dt>
            <dd className="font-medium text-ink break-words">
              <Link
                href={coursePath}
                className="underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
              >
                {paper.course}
              </Link>
            </dd>
          </div>
          <div className="bg-surface px-4 py-3">
            <dt className="text-xs text-ink-muted">Course code</dt>
            <dd className="font-medium text-ink-secondary">
              {paper.courseCode ? paper.courseCode : "Not recorded"}
            </dd>
            <p className="mt-1 text-[11px] leading-snug text-ink-muted">
              Official subject code shown only once verified.
            </p>
          </div>
          <div className="bg-surface px-4 py-3">
            <dt className="text-xs text-ink-muted">Semester</dt>
            <dd className="font-medium text-ink">
              {semesterSlug ? (
                <Link
                  href={getSemesterPath(paper.department, semesterSlug)}
                  className="underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
                >
                  {semesterLabel}
                </Link>
              ) : (
                semesterLabel
              )}
            </dd>
          </div>
          <div className="bg-surface px-4 py-3">
            <dt className="text-xs text-ink-muted">Exam type</dt>
            <dd className="font-medium text-ink">
              <Link
                href={courseExamPath}
                className="underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
              >
                {paper.examType}
              </Link>
            </dd>
          </div>
          <div className="bg-surface px-4 py-3">
            <dt className="text-xs text-ink-muted">Academic year / term</dt>
            <dd className="font-medium tabular-nums text-ink">
              <Link
                href={getDepartmentExamYearPath(
                  paper.department,
                  paper.examType,
                  paper.year,
                )}
                className="underline decoration-rule-strong underline-offset-2 hover:decoration-ink"
              >
                {formatAcademicTerm(paper.year, paper.academicTerm)}
              </Link>
            </dd>
          </div>
          <div className="bg-surface px-4 py-3">
            <dt className="text-xs text-ink-muted">Status</dt>
            <dd className="font-medium text-ink">
              {isSample ? "Sample listing" : "Past paper"}
            </dd>
          </div>
          <div className="bg-surface px-4 py-3">
            <dt className="text-xs text-ink-muted">File availability</dt>
            <dd className="font-medium text-ink-secondary">
              {fileAvailabilityText}
            </dd>
          </div>
          <div className="bg-surface px-4 py-3">
            <dt className="text-xs text-ink-muted">Teacher</dt>
            <dd className="font-medium text-ink-secondary">
              {formatTeacher(paper.teacher)}
            </dd>
          </div>
          {paper.section && (
            <div className="bg-surface px-4 py-3">
              <dt className="text-xs text-ink-muted">Section / group</dt>
              <dd className="font-medium text-ink">
                {formatSection(paper.section)}
              </dd>
            </div>
          )}
        </dl>

        {paper.topics.length > 0 && (
          <p className="text-xs leading-relaxed text-ink-muted break-words">
            <span className="font-medium text-ink-secondary">Topics listed:</span>{" "}
            {paper.topics.join(", ")}
          </p>
        )}
      </section>

      {/* Honest file availability box — never implies downloadable from status alone */}
      <section
        aria-labelledby="preview-heading"
        className="flex flex-col items-start gap-3 border border-dashed border-rule-strong bg-surface px-4 py-6 sm:px-5"
      >
        <h2 id="preview-heading" className="text-base font-semibold text-ink">
          {fileAvailable ? "File availability" : "File preview unavailable"}
        </h2>
        <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary">
          {fileAvailable
            ? "This verified PDF is available to open or download using the buttons above. Links are temporary and expire after a few minutes."
            : isSample
              ? "No file or scan is attached to this sample listing yet. Real files will only appear after student submission and review."
              : fileAccessState === "pending"
                ? "A file for this listing is pending review and is not available yet."
                : fileAccessState === "unavailable"
                  ? "No accessible file is available for this listing right now. You can request a copy or contribute a readable scan once uploads open."
                  : "This past paper record does not have a file attached yet. You can request a copy or contribute a readable scan once uploads open."}
        </p>
        {!fileAvailable && (
          <div className="flex flex-wrap gap-2">
            <Link
              href="/contribute"
              className="inline-flex min-h-11 items-center justify-center rounded-control bg-highlight px-4 text-sm font-semibold text-highlight-ink hover:bg-highlight-hover sm:min-h-10"
            >
              How to contribute a paper
            </Link>
            <Link
              href={`/request?dept=${encodeURIComponent(paper.department)}&course=${encodeURIComponent(paper.course)}&exam=${encodeURIComponent(paper.examType)}&year=${paper.year}${paper.semester ? `&semester=${encodeURIComponent(paper.semester)}` : ""}`}
              className="inline-flex min-h-11 items-center justify-center rounded-control border border-rule-strong bg-background px-4 text-sm font-medium text-ink hover:border-ink hover:bg-surface-subtle sm:min-h-10"
            >
              {isSample ? "Request real copy" : "Request a copy"}
            </Link>
          </div>
        )}
      </section>

      {/* Provenance box */}
      <section
        aria-labelledby="provenance-heading"
        className="flex flex-col gap-2.5 border border-rule bg-surface-subtle p-4 sm:p-5"
      >
        <h2
          id="provenance-heading"
          className="text-sm font-semibold text-ink"
        >
          Provenance &amp; verification
        </h2>
        <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
          <div>
            <dt className="text-ink-muted">Source</dt>
            <dd className="font-medium text-ink-secondary">
              {paper.provenance.source}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Date recorded</dt>
            <dd className="font-medium text-ink-secondary">
              {paper.provenance.recordedDate}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Verification status</dt>
            <dd className="font-medium text-ink-secondary">
              {paper.provenance.verification}
            </dd>
          </div>
        </dl>
        <p className="text-xs text-ink-muted">
          Solutions: {paper.solutionsStatus}. File availability:{" "}
          {fileAvailabilityText}.
        </p>
      </section>

      {/* Internal discovery links */}
      <section
        aria-labelledby="explore-more-heading"
        className="flex flex-col gap-2.5 border-t border-rule pt-5"
      >
        <h2
          id="explore-more-heading"
          className="text-sm font-semibold text-ink"
        >
          Browse more
        </h2>
        <div className="flex flex-wrap gap-2 text-xs">
          <Link
            href={coursePath}
            className="inline-flex min-h-9 items-center rounded-control border border-rule-strong bg-surface px-3 py-1.5 font-medium text-ink transition-colors hover:border-ink hover:bg-surface-subtle"
          >
            All {paper.course} ({departmentName})
          </Link>
          <Link
            href={crossDeptSubjectUrl}
            className="inline-flex min-h-9 items-center rounded-control border border-rule bg-surface px-3 py-1.5 font-medium text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink"
          >
            {otherDepartmentCount > 0
              ? `View ${paper.course} across departments`
              : `View all ${paper.course} papers`}
          </Link>
          {hasMidterms && (
            <Link
              href={getDepartmentCourseExamUrl(
                paper.department,
                paper.courseSlug,
                "Midterm",
              )}
              className="inline-flex min-h-9 items-center rounded-control border border-rule bg-surface px-3 py-1.5 font-medium text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink"
            >
              {paper.course} Midterms
            </Link>
          )}
          {hasFinals && (
            <Link
              href={getDepartmentCourseExamUrl(
                paper.department,
                paper.courseSlug,
                "Final",
              )}
              className="inline-flex min-h-9 items-center rounded-control border border-rule bg-surface px-3 py-1.5 font-medium text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink"
            >
              {paper.course} Finals
            </Link>
          )}
          <Link
            href={getDepartmentPath(paper.department)}
            className="inline-flex min-h-9 items-center rounded-control border border-rule bg-surface px-3 py-1.5 font-medium text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink"
          >
            Browse {departmentName}
          </Link>
          {otherYears.map((yr) => (
            <Link
              key={yr}
              href={`${coursePath}?year=${yr}`}
              className="inline-flex min-h-9 items-center rounded-control border border-rule bg-surface px-3 py-1.5 font-medium tabular-nums text-ink-secondary transition-colors hover:border-rule-strong hover:text-ink"
            >
              {paper.course} ({yr})
            </Link>
          ))}
        </div>
      </section>

      {/* Deterministic related papers (hidden when none) */}
      {relatedItems.length > 0 && (
        <section
          aria-labelledby="related-papers-heading"
          className="flex flex-col gap-3 border-t border-rule pt-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2
              id="related-papers-heading"
              className="text-base font-semibold text-ink"
            >
              Related papers
            </h2>
            <Link
              href={getDepartmentExamPath(paper.department, paper.examType)}
              className="text-xs font-medium text-ink-secondary underline decoration-rule-strong underline-offset-2 hover:text-ink hover:decoration-ink"
            >
              More {paper.examType} in {departmentName}
            </Link>
          </div>
          <ul className="divide-y divide-rule border border-rule bg-surface">
            {relatedItems.map((entry) => (
              <PaperRow
                key={entry.paper.id}
                paper={entry.paper}
                showDepartment={entry.reason === "other-department"}
                showExamAndYear
                broaderLabel={
                  entry.isBroader ? `Same semester (${semesterLabel})` : undefined
                }
              />
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
