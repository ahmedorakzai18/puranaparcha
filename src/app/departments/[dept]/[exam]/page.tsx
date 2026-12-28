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
  getIndexingDecision,
  getRobotsMetadata,
  getServerSeoConfig,
} from "@/lib/seo-policy";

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
  const config = getServerSeoConfig();
  const { dept, exam } = await params;
  const department = validateDepartmentParam(dept);
  const examType = validateExamParam(exam);
  if (!department || !examType) {
    const decision = getIndexingDecision({ routeType: "not-found" }, config);
    return {
      title: `Not found | ${SITE_NAME}`,
      robots: getRobotsMetadata(decision),
    };
  }

  const path = getDepartmentExamPath(department.slug, examType);
  const count = getPapersForDepartment(department.slug).filter(
    (p) => p.examType === examType,
  ).length;
  const decision = getIndexingDecision(
    { routeType: "dept-exam", path },
    config,
  );

  return {
    title: `${department.name} ${examType} Papers | ${SITE_NAME}`,
    description:
      count > 0
        ? `Browse ${count} ${examType.toLowerCase()} sample listings in ${department.name}.`
        : `No ${examType.toLowerCase()} papers listed yet for ${department.name}.`,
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
    { name: "Papers", path: "/papers" },
    { name: department.name, path: getDepartmentPath(department.slug) },
    { name: examType, path: canonicalPath },
  ]);

  return (
    <>
      <JsonLd data={breadcrumbJsonLd} />
      <Suspense
        fallback={
          <PapersLoadingSkeleton heading={`${department.name} — ${examType}`} />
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
