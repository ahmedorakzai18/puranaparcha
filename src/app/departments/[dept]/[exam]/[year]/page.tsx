import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import CanonicalRedirect from "@/components/canonical-redirect";
import { JsonLd, buildBreadcrumbJsonLd } from "@/components/json-ld";
import PaperRow from "@/components/paper-row";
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

export function generateStaticParams() {
  return getDepartmentExamYearStaticParams();
}

export async function generateMetadata({
  params,
}: PageProps<"/departments/[dept]/[exam]/[year]">): Promise<Metadata> {
  const { dept, exam, year } = await params;
  const department = validateDepartmentParam(dept);
  const examType = validateExamParam(exam);
  const numericYear = validateYearParam(year);
  if (!department || !examType || numericYear === null) {
    return { title: `Not found | ${SITE_NAME}` };
  }

  const path = getDepartmentExamYearPath(department.slug, examType, numericYear);

  return {
    title: `${department.name} ${examType} ${numericYear} | ${SITE_NAME}`,
    description: `${examType} ${numericYear} sample listings for ${department.name} on ${SITE_NAME}.`,
    alternates: { canonical: path },
    robots: { index: true, follow: true },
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
  if (dept !== department.slug || exam !== examType.toLowerCase()) {
    return (
      <Suspense fallback={null}>
        <CanonicalRedirect to={canonicalPath} />
      </Suspense>
    );
  }

  const yearPapers = getPapersForDepartment(department.slug)
    .filter((paper) => paper.examType === examType && paper.year === numericYear)
    .sort((a, b) => a.course.localeCompare(b.course));

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Papers", path: "/papers" },
    { name: department.name, path: getDepartmentPath(department.slug) },
    {
      name: examType,
      path: getDepartmentExamPath(department.slug, examType),
    },
    { name: String(numericYear), path: canonicalPath },
  ]);

  return (
    <>
      <JsonLd data={breadcrumbJsonLd} />
      <Suspense
        fallback={
          <div className="flex flex-col gap-4">
            <h1 className="text-2xl font-semibold text-ink">
              {department.name} — {examType} {numericYear}
            </h1>
            {yearPapers.length > 0 ? (
              <ul className="divide-y divide-rule border border-rule bg-surface">
                {yearPapers.map((paper) => (
                  <PaperRow key={paper.id} paper={paper} showExamAndYear />
                ))}
              </ul>
            ) : (
              <div className="border border-rule bg-surface px-4 py-6 text-sm text-ink-muted">
                No {examType.toLowerCase()} listings for {numericYear}.
              </div>
            )}
          </div>
        }
      >
        <PapersBrowser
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
