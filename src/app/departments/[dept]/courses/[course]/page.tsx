import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import CanonicalRedirect from "@/components/canonical-redirect";
import { JsonLd, buildBreadcrumbJsonLd } from "@/components/json-ld";
import PapersLoadingSkeleton from "@/components/papers-loading-skeleton";
import PapersBrowser from "@/app/papers/papers-browser";
import {
  SITE_NAME,
  formatCourseHeading,
  getAllCourses,
  getCourseBySlug,
  getCoursePath,
  getDepartmentPath,
} from "@/lib/catalog";
import { validateDeptCourseRelation } from "@/lib/paper-routes";
import {
  buildCourseMetadataDescription,
  buildCoursePageTitle,
  buildSocialMetadata,
  getIndexingDecision,
  getRobotsMetadata,
  getServerSeoConfig,
} from "@/lib/seo-policy";

export function generateStaticParams() {
  return getAllCourses().map((course) => ({
    dept: course.department,
    course: course.courseSlug,
  }));
}

export async function generateMetadata({
  params,
  searchParams,
}: PageProps<"/departments/[dept]/courses/[course]">): Promise<Metadata> {
  const config = getServerSeoConfig();
  const { dept, course } = await params;
  const relation = validateDeptCourseRelation(dept, course);
  if (!relation) {
    const decision = getIndexingDecision({ routeType: "not-found" }, config);
    return {
      title: `Not Found | ${SITE_NAME}`,
      robots: getRobotsMetadata(decision),
    };
  }
  const found = getCourseBySlug(relation.department.slug, relation.subject.slug);
  if (!found) {
    const decision = getIndexingDecision({ routeType: "not-found" }, config);
    return {
      title: `Not Found | ${SITE_NAME}`,
      robots: getRobotsMetadata(decision),
    };
  }

  const queryParams = await searchParams;
  const heading = formatCourseHeading(found.summary);
  const decision = getIndexingDecision(
    {
      routeType: "course",
      department: dept,
      course,
      queryParams,
    },
    config,
  );
  const title = buildCoursePageTitle(heading, relation.department.name);
  const description = buildCourseMetadataDescription(
    heading,
    relation.department.name,
    found.papers,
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

export default async function CoursePage({
  params,
}: PageProps<"/departments/[dept]/courses/[course]">) {
  const { dept, course } = await params;
  const relation = validateDeptCourseRelation(dept, course);
  if (!relation) {
    notFound();
  }
  const found = getCourseBySlug(relation.department.slug, relation.subject.slug);
  if (!found) {
    notFound();
  }

  const canonicalPath = getCoursePath(
    relation.department.slug,
    found.summary.courseSlug,
  );
  if (dept !== relation.department.slug || course !== found.summary.courseSlug) {
    return (
      <Suspense fallback={null}>
        <CanonicalRedirect to={canonicalPath} />
      </Suspense>
    );
  }

  const heading = formatCourseHeading(found.summary);

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Departments", path: "/papers" },
    {
      name: relation.department.name,
      path: getDepartmentPath(relation.department.slug),
    },
    { name: heading, path: canonicalPath },
  ]);

  return (
    <>
      <JsonLd data={breadcrumbJsonLd} />
      <Suspense fallback={<PapersLoadingSkeleton heading={`${heading} Past Papers`} />}>
        <PapersBrowser
          pathFilters={{
            department: relation.department.slug,
            subject: found.summary.courseSlug,
          }}
        />
      </Suspense>
    </>
  );
}
