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
  computeCoverageCounts,
  getDepartmentPath,
  getPapersForDepartment,
} from "@/lib/catalog";
import { validateDepartmentParam } from "@/lib/paper-routes";

export function generateStaticParams() {
  return DEPARTMENTS.map((department) => ({ dept: department.slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/departments/[dept]">): Promise<Metadata> {
  const { dept } = await params;
  const department = validateDepartmentParam(dept);
  if (!department) {
    return { title: `Department not found | ${SITE_NAME}` };
  }

  const papers = getPapersForDepartment(department.slug);
  const coverage = computeCoverageCounts(papers);
  const path = getDepartmentPath(department.slug);

  return {
    title: `${department.name} Past Papers | ${SITE_NAME}`,
    description:
      coverage.total > 0
        ? `Browse ${coverage.total} sample listings across ${coverage.courses} courses for ${department.name}.`
        : `${department.name} past papers on ${SITE_NAME}. No papers recorded yet.`,
    alternates: { canonical: path },
    robots: { index: true, follow: true },
  };
}

export default async function DepartmentPage({
  params,
}: PageProps<"/departments/[dept]">) {
  const { dept } = await params;
  const department = validateDepartmentParam(dept);
  if (!department) {
    notFound();
  }

  const deptPath = getDepartmentPath(department.slug);
  if (dept !== department.slug) {
    return (
      <Suspense fallback={null}>
        <CanonicalRedirect to={deptPath} />
      </Suspense>
    );
  }

  const papers = getPapersForDepartment(department.slug);

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Papers", path: "/papers" },
    { name: department.name, path: deptPath },
  ]);

  return (
    <>
      <JsonLd data={breadcrumbJsonLd} />
      <Suspense
        fallback={
          <div className="flex flex-col gap-4">
            <h1 className="text-2xl font-semibold text-ink">
              {department.name}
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
          pathFilters={{ department: department.slug }}
          showSemesterLinks
        />
      </Suspense>
    </>
  );
}
