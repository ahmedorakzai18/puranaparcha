import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import CanonicalRedirect from "@/components/canonical-redirect";
import { JsonLd, buildBreadcrumbJsonLd } from "@/components/json-ld";
import PapersLoadingSkeleton from "@/components/papers-loading-skeleton";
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
import {
  buildDeptExamMetadataDescription,
  buildSocialMetadata,
  getIndexingDecision,
  getRobotsMetadata,
} from "@/lib/seo-policy";
import {
  getActiveSeoConfig,
  getActiveVisiblePublicPapers,
} from "@/lib/server-catalog";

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
  searchParams,
}: PageProps<"/departments/[dept]/[exam]">): Promise<Metadata> {
  const config = getActiveSeoConfig();
  const visiblePapers = getActiveVisiblePublicPapers();
  const { dept, exam } = await params;
  const department = validateDepartmentParam(dept);
  const examType = validateExamParam(exam);
  if (!department || !examType) {
    const decision = getIndexingDecision({ routeType: "not-found" }, config);
    return {
      title: `Not Found | ${SITE_NAME}`,
      robots: getRobotsMetadata(decision),
    };
  }

  const queryParams = await searchParams;
  const examPapers = getPapersForDepartment(department.slug, visiblePapers).filter(
    (p) => p.examType === examType,
  );
  const decision = getIndexingDecision(
    {
      routeType: "dept-exam",
      department: dept,
      exam: examType,
      rawExamSegment: exam,
      queryParams,
    },
    config,
  );
  const title = `${department.name} ${examType} Past Papers | ${SITE_NAME}`;
  const description = buildDeptExamMetadataDescription(
    department.name,
    examType,
    examPapers,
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

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Departments", path: "/papers" },
    { name: department.name, path: getDepartmentPath(department.slug) },
    { name: examType, path: canonicalPath },
  ]);

  const activePapers = getActiveVisiblePublicPapers();
  return (
    <>
      <JsonLd data={breadcrumbJsonLd} />
      <Suspense
        fallback={
          <PapersLoadingSkeleton heading={`${department.name} — ${examType}`} />
        }
      >
        <PapersBrowser
          papers={activePapers}
          pathFilters={{
            department: department.slug,
            exam: examType,
          }}
        />
      </Suspense>
    </>
  );
}
