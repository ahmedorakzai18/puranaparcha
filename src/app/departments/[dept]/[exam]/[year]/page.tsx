import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import CanonicalRedirect from "@/components/canonical-redirect";
import { JsonLd, buildBreadcrumbJsonLd } from "@/components/json-ld";
import PapersLoadingSkeleton from "@/components/papers-loading-skeleton";
import PapersBrowser from "@/app/papers/papers-browser";
import {
  SITE_NAME,
  getDepartmentExamPath,
  getDepartmentExamYearPath,
  getDepartmentPath,
  getPapersForDepartment,
} from "@/lib/catalog";
import {
  getDepartmentExamYearStaticParams,
  validateDepartmentParam,
  validateExamParam,
  validateYearParam,
} from "@/lib/paper-routes";
import {
  buildDeptExamYearMetadataDescription,
  buildSocialMetadata,
  getIndexingDecision,
  getRobotsMetadata,
} from "@/lib/seo-policy";
import {
  getActiveSeoConfig,
  getActiveVisiblePublicPapers,
} from "@/lib/server-catalog";

export function generateStaticParams() {
  return getDepartmentExamYearStaticParams(getActiveVisiblePublicPapers());
}

export async function generateMetadata({
  params,
  searchParams,
}: PageProps<"/departments/[dept]/[exam]/[year]">): Promise<Metadata> {
  const config = getActiveSeoConfig();
  const visiblePapers = getActiveVisiblePublicPapers();
  const { dept, exam, year } = await params;
  const department = validateDepartmentParam(dept);
  const examType = validateExamParam(exam);
  const numericYear = validateYearParam(year);
  if (!department || !examType || numericYear === null) {
    const decision = getIndexingDecision({ routeType: "not-found" }, config);
    return {
      title: `Not Found | ${SITE_NAME}`,
      robots: getRobotsMetadata(decision),
    };
  }

  const queryParams = await searchParams;
  const matchingPapers = getPapersForDepartment(department.slug, visiblePapers).filter(
    (p) => p.examType === examType && p.year === numericYear,
  );
  const decision = getIndexingDecision(
    {
      routeType: "dept-exam-year",
      department: dept,
      exam: examType,
      rawExamSegment: exam,
      year,
      queryParams,
    },
    config,
  );
  const title = `${department.name} ${examType} ${numericYear} Past Papers | ${SITE_NAME}`;
  const description = buildDeptExamYearMetadataDescription(
    department.name,
    examType,
    numericYear,
    matchingPapers,
  );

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

export default async function DepartmentExamYearPage({
  params,
}: PageProps<"/departments/[dept]/[exam]/[year]">) {
  const { dept, exam, year } = await params;
  const department = validateDepartmentParam(dept);
  const examType = validateExamParam(exam);
  const numericYear = validateYearParam(year);

  if (!department || !examType || numericYear === null) {
    notFound();
  }

  const canonicalPath = getDepartmentExamYearPath(
    department.slug,
    examType,
    numericYear,
  );
  if (
    dept !== department.slug ||
    exam !== examType.toLowerCase() ||
    year !== String(numericYear)
  ) {
    return (
      <Suspense fallback={null}>
        <CanonicalRedirect to={canonicalPath} />
      </Suspense>
    );
  }

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Departments", path: "/papers" },
    { name: department.name, path: getDepartmentPath(department.slug) },
    {
      name: examType,
      path: getDepartmentExamPath(department.slug, examType),
    },
    { name: String(numericYear), path: canonicalPath },
  ]);

  const activePapers = getActiveVisiblePublicPapers();
  return (
    <>
      <JsonLd data={breadcrumbJsonLd} />
      <Suspense
        fallback={
          <PapersLoadingSkeleton
            heading={`${department.name} — ${examType} ${numericYear}`}
          />
        }
      >
        <PapersBrowser
          papers={activePapers}
          pathFilters={{
            department: department.slug,
            exam: examType,
            year: numericYear,
          }}
        />
      </Suspense>
    </>
  );
}
