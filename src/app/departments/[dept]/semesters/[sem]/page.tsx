import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import CanonicalRedirect from "@/components/canonical-redirect";
import { JsonLd, buildBreadcrumbJsonLd } from "@/components/json-ld";
import PaperRow from "@/components/paper-row";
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
  const { dept, sem } = await params;
  const department = validateDepartmentParam(dept);
  const semester = validateSemesterSlugParam(sem);
  if (!department || !semester) {
    return { title: `Semester not found | ${SITE_NAME}` };
  }

  const papers = getPapersForDepartmentAndSemester(
    department.slug,
    semester.label,
  );
  const path = getSemesterPath(department.slug, semester.slug);

  return {
    title: `${department.name} — ${semester.label} | ${SITE_NAME}`,
    description:
      papers.length > 0
        ? `Browse ${papers.length} sample listings for ${department.name}, ${semester.label}.`
        : `No past papers listed yet for ${department.name}, ${semester.label}. Request a paper on ${SITE_NAME}.`,
    alternates: { canonical: path },
    robots: { index: papers.length > 0, follow: true },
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

  const papers = getPapersForDepartmentAndSemester(
    department.slug,
    semester.label,
  );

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
          <div className="flex flex-col gap-4">
            <h1 className="text-2xl font-semibold text-ink">
              {department.name} — {semester.label}
            </h1>
            {papers.length > 0 ? (
              <ul className="divide-y divide-rule border border-rule bg-surface">
                {papers.map((paper) => (
                  <PaperRow key={paper.id} paper={paper} showExamAndYear />
                ))}
              </ul>
            ) : (
              <div className="border border-rule bg-surface px-4 py-6 text-sm text-ink-muted">
                No papers recorded yet.
              </div>
            )}
          </div>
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
