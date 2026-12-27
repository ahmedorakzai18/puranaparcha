import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import CanonicalRedirect from "@/components/canonical-redirect";
import { JsonLd, buildBreadcrumbJsonLd } from "@/components/json-ld";
import PaperRow from "@/components/paper-row";
import PapersBrowser from "@/app/papers/papers-browser";
import {
  DEPARTMENTS,
  EXAM_TYPES,
  SITE_NAME,
  getDepartmentExamPath,
  getDepartmentPath,
  getPapersForDepartment,
} from "@/lib/catalog";
import {
  validateDepartmentParam,
  validateExamParam,
} from "@/lib/paper-routes";

export function generateStaticParams() {
  const params: Array<{ dept: string; exam: string }> = [];
  for (const dept of DEPARTMENTS) {
    for (const exam of EXAM_TYPES) {
      params.push({ dept: dept.slug, exam: exam.toLowerCase() });
    }
  }
  return params;
}

export async function generateMetadata({
  params,
}: PageProps<"/departments/[dept]/[exam]">): Promise<Metadata> {
  const { dept, exam } = await params;
  const department = validateDepartmentParam(dept);
  const examType = validateExamParam(exam);
  if (!department || !examType) {
    return { title: `Not found | ${SITE_NAME}` };
  }

  const path = getDepartmentExamPath(department.slug, examType);
  const count = getPapersForDepartment(department.slug).filter(
    (p) => p.examType === examType,
  ).length;

  return {
    title: `${department.name} ${examType} Papers | ${SITE_NAME}`,
    description:
      count > 0
        ? `Browse ${count} ${examType.toLowerCase()} sample listings in ${department.name}.`
        : `No ${examType.toLowerCase()} papers listed yet for ${department.name}.`,
    alternates: { canonical: path },
    robots: { index: true, follow: true },
  };
}

export default async function DepartmentExamPage({
  params,
}: PageProps<"/departments/[dept]/[exam]">) {
  const { dept, exam } = await params;
  const department = validateDepartmentParam(dept);
  const examType = validateExamParam(exam);

  if (!department || !examType) {
    notFound();
  }

  const canonicalPath = getDepartmentExamPath(department.slug, examType);
  if (dept !== department.slug || exam !== examType.toLowerCase()) {
    return (
      <Suspense fallback={null}>
        <CanonicalRedirect to={canonicalPath} />
      </Suspense>
    );
  }

  const examPapers = getPapersForDepartment(department.slug).filter(
    (paper) => paper.examType === examType,
  );

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Papers", path: "/papers" },
    { name: department.name, path: getDepartmentPath(department.slug) },
    { name: examType, path: canonicalPath },
  ]);

  return (
    <>
      <JsonLd data={breadcrumbJsonLd} />
      <Suspense
        fallback={
          <div className="flex flex-col gap-4">
            <h1 className="text-2xl font-semibold text-ink">
              {department.name} — {examType}
            </h1>
            {examPapers.length > 0 ? (
              <ul className="divide-y divide-rule border border-rule bg-surface">
                {examPapers.map((paper) => (
                  <PaperRow key={paper.id} paper={paper} showExamAndYear />
                ))}
              </ul>
            ) : (
              <div className="border border-rule bg-surface px-4 py-6 text-sm text-ink-muted">
                No {examType.toLowerCase()} listings recorded yet.
              </div>
            )}
          </div>
        }
      >
        <PapersBrowser
          pathFilters={{
            department: department.slug,
            exam: examType,
          }}
        />
      </Suspense>
    </>
  );
}
