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
  getIndexingDecision,
  getRobotsMetadata,
  getServerSeoConfig,
} from "@/lib/seo-policy";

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
}: PageProps<"/departments/[dept]/semesters/[sem]">): Promise<Metadata> {
  const config = getServerSeoConfig();
  const { dept, sem } = await params;
  const department = validateDepartmentParam(dept);
  const semester = validateSemesterSlugParam(sem);
  if (!department || !semester) {
    const decision = getIndexingDecision({ routeType: "not-found" }, config);
    return {
      title: `Semester not found | ${SITE_NAME}`,
      robots: getRobotsMetadata(decision),
    };
  }

  const papers = getPapersForDepartmentAndSemester(
    department.slug,
    semester.label,
  );
  const path = getSemesterPath(department.slug, semester.slug);
  const decision = getIndexingDecision({ routeType: "semester", path }, config);

  return {
    title: `${department.name} — ${semester.label} | ${SITE_NAME}`,
    description:
      papers.length > 0
        ? `Browse ${papers.length} sample listings for ${department.name}, ${semester.label}.`
        : `No past papers listed yet for ${department.name}, ${semester.label}. Request a paper on ${SITE_NAME}.`,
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
    { name: "Papers", path: "/papers" },
    { name: department.name, path: getDepartmentPath(department.slug) },
    { name: semester.label, path: canonicalPath },
  ]);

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
