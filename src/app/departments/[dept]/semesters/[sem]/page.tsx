import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import CanonicalRedirect from "@/components/canonical-redirect";
import { JsonLd, buildBreadcrumbJsonLd } from "@/components/json-ld";
import PapersLoadingSkeleton from "@/components/papers-loading-skeleton";
import PapersBrowser from "@/app/papers/papers-browser";
import {
  DEPARTMENTS,
  SITE_NAME,
  STANDARD_SEMESTERS,
  getDepartmentPath,
  getPapersForDepartmentAndSemester,
  getSemesterPath,
} from "@/lib/catalog";
import {
  validateDepartmentParam,
  validateSemesterSlugParam,
} from "@/lib/paper-routes";
import {
  buildSemesterMetadataDescription,
  buildSocialMetadata,
  getIndexingDecision,
  getRobotsMetadata,
} from "@/lib/seo-policy";
import {
  getActiveSeoConfig,
  getActiveVisiblePublicPapers,
} from "@/lib/server-catalog";

export function generateStaticParams() {
  const params: Array<{ dept: string; sem: string }> = [];
  for (const dept of DEPARTMENTS) {
    for (const sem of STANDARD_SEMESTERS) {
      params.push({ dept: dept.slug, sem: sem.slug });
    }
  }
  return params;
}

export async function generateMetadata({
  params,
  searchParams,
}: PageProps<"/departments/[dept]/semesters/[sem]">): Promise<Metadata> {
  const config = getActiveSeoConfig();
  const visiblePapers = getActiveVisiblePublicPapers();
  const { dept, sem } = await params;
  const department = validateDepartmentParam(dept);
  const semester = validateSemesterSlugParam(sem);
  if (!department || !semester) {
    const decision = getIndexingDecision({ routeType: "not-found" }, config);
    return {
      title: `Semester Not Found | ${SITE_NAME}`,
      robots: getRobotsMetadata(decision),
    };
  }

  const queryParams = await searchParams;
  const papers = getPapersForDepartmentAndSemester(
    department.slug,
    semester.label,
    visiblePapers,
  );
  const decision = getIndexingDecision(
    {
      routeType: "semester",
      department: dept,
      semester: sem,
      queryParams,
    },
    config,
  );
  const title = `${department.name} ${semester.label} Past Papers | ${SITE_NAME}`;
  const description = buildSemesterMetadataDescription(
    department.name,
    semester.label,
    papers,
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

export default async function DepartmentSemesterPage({
  params,
}: PageProps<"/departments/[dept]/semesters/[sem]">) {
  const { dept, sem } = await params;
  const department = validateDepartmentParam(dept);
  const semester = validateSemesterSlugParam(sem);
  if (!department || !semester) {
    notFound();
  }

  const canonicalPath = getSemesterPath(department.slug, semester.slug);
  if (dept !== department.slug || sem !== semester.slug) {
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
    { name: semester.label, path: canonicalPath },
  ]);

  const activePapers = getActiveVisiblePublicPapers();
  return (
    <>
      <JsonLd data={breadcrumbJsonLd} />
      <Suspense
        fallback={
          <PapersLoadingSkeleton
            heading={`${department.name} — ${semester.label}`}
          />
        }
      >
        <PapersBrowser
          papers={activePapers}
          pathFilters={{
            department: department.slug,
            semester: semester.label,
          }}
          showSubjectLinks
        />
      </Suspense>
    </>
  );
}
