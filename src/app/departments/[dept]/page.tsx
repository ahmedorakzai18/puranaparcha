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
  computeCoverageCounts,
  getDepartmentPath,
  getPapersForDepartment,
} from "@/lib/catalog";
import { validateDepartmentParam } from "@/lib/paper-routes";
import {
  getIndexingDecision,
  getRobotsMetadata,
  getServerSeoConfig,
  isPublicationEnabled,
} from "@/lib/seo-policy";

export function generateStaticParams() {
  return DEPARTMENTS.map((department) => ({ dept: department.slug }));
}

export async function generateMetadata({
  params,
  searchParams,
}: PageProps<"/departments/[dept]">): Promise<Metadata> {
  const config = getServerSeoConfig();
  const { dept } = await params;
  const department = validateDepartmentParam(dept);
  if (!department) {
    const decision = getIndexingDecision({ routeType: "not-found" }, config);
    return {
      title: `Department not found | ${SITE_NAME}`,
      robots: getRobotsMetadata(decision),
    };
  }

  const queryParams = isPublicationEnabled(config) ? await searchParams : null;
  const papers = getPapersForDepartment(department.slug);
  const coverage = computeCoverageCounts(papers);
  const decision = getIndexingDecision(
    {
      routeType: "department",
      department: department.slug,
      queryParams,
    },
    config,
  );

  return {
    title: `${department.name} Past Papers | ${SITE_NAME}`,
    description:
      coverage.total > 0
        ? `Browse ${coverage.total} sample listings across ${coverage.courses} courses for ${department.name}.`
        : `${department.name} past papers on ${SITE_NAME}. No papers recorded yet.`,
    alternates: decision.canonicalPath
      ? { canonical: decision.canonicalPath }
      : undefined,
    robots: getRobotsMetadata(decision),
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

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Papers", path: "/papers" },
    { name: department.name, path: deptPath },
  ]);

  return (
    <>
      <JsonLd data={breadcrumbJsonLd} />
      <Suspense fallback={<PapersLoadingSkeleton heading={department.name} />}>
        <PapersBrowser
          pathFilters={{ department: department.slug }}
          showSemesterLinks
        />
      </Suspense>
    </>
  );
}
