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
  getDepartmentPath,
  getPapersForDepartment,
} from "@/lib/catalog";
import { validateDepartmentParam } from "@/lib/paper-routes";
import {
  buildDepartmentMetadataDescription,
  buildDepartmentPageTitle,
  buildSocialMetadata,
  getIndexingDecision,
  getRobotsMetadata,
} from "@/lib/seo-policy";
import {
  getActiveSeoConfig,
  getActiveVisiblePublicPapers,
} from "@/lib/server-catalog";

export function generateStaticParams() {
  return DEPARTMENTS.map((department) => ({ dept: department.slug }));
}

export async function generateMetadata({
  params,
  searchParams,
}: PageProps<"/departments/[dept]">): Promise<Metadata> {
  const config = getActiveSeoConfig();
  const visiblePapers = getActiveVisiblePublicPapers();
  const { dept } = await params;
  const department = validateDepartmentParam(dept);
  if (!department) {
    const decision = getIndexingDecision({ routeType: "not-found" }, config);
    return {
      title: `Department Not Found | ${SITE_NAME}`,
      robots: getRobotsMetadata(decision),
    };
  }

  const queryParams = await searchParams;
  const papers = getPapersForDepartment(department.slug, visiblePapers);
  const decision = getIndexingDecision(
    {
      routeType: "department",
      department: dept,
      queryParams,
    },
    config,
  );
  const title = buildDepartmentPageTitle(department.name);
  const description = buildDepartmentMetadataDescription(department.name, papers);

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
    { name: "Departments", path: "/papers" },
    { name: department.name, path: deptPath },
  ]);

  const activePapers = getActiveVisiblePublicPapers();
  return (
    <>
      <JsonLd data={breadcrumbJsonLd} />
      <Suspense
        fallback={<PapersLoadingSkeleton heading={`${department.name} Past Papers`} />}
      >
        <PapersBrowser
          papers={activePapers}
          pathFilters={{ department: department.slug }}
          showSemesterLinks
        />
      </Suspense>
    </>
  );
}
