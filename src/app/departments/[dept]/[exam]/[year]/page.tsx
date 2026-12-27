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
          <PapersLoadingSkeleton
            heading={`${department.name} — ${examType} ${numericYear}`}
          />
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
