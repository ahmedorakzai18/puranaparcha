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
  getCourseBySlug,
  getCoursePath,
  getDepartmentPath,
} from "@/lib/catalog";
import {
  getCourseExamStaticParams,
  getDepartmentCourseExamUrl,
  validateDeptCourseRelation,
  validateExamParam,
} from "@/lib/paper-routes";
import {
  buildCourseExamMetadataDescription,
  buildCourseExamPageTitle,
  buildSocialMetadata,
  getIndexingDecision,
  getRobotsMetadata,
} from "@/lib/seo-policy";
import {
  getActiveSeoConfig,
  getActiveVisiblePublicPapers,
} from "@/lib/server-catalog";

export function generateStaticParams() {
  return getCourseExamStaticParams(getActiveVisiblePublicPapers());
}

export async function generateMetadata({
  params,
  searchParams,
}: PageProps<"/departments/[dept]/courses/[course]/[exam]">): Promise<Metadata> {
  const config = getActiveSeoConfig();
  const visiblePapers = getActiveVisiblePublicPapers();
  const { dept, course, exam } = await params;
  const relation = validateDeptCourseRelation(dept, course, visiblePapers);
  const examType = validateExamParam(exam);
  if (!relation || !examType) {
    const decision = getIndexingDecision({ routeType: "not-found" }, config);
    return {
      title: `Not Found | ${SITE_NAME}`,
      robots: getRobotsMetadata(decision),
    };
  }
  const found = getCourseBySlug(
    relation.department.slug,
    relation.subject.slug,
    visiblePapers,
  );
  if (!found) {
    const decision = getIndexingDecision({ routeType: "not-found" }, config);
    return {
      title: `Not Found | ${SITE_NAME}`,
      robots: getRobotsMetadata(decision),
    };
  }

  const queryParams = await searchParams;
  const heading = formatCourseHeading(found.summary);
  const matchingPapers = found.papers.filter(
    (paper) => paper.examType === examType,
  );
  const decision = getIndexingDecision(
    {
      routeType: "course-exam",
      department: dept,
      course,
      exam: examType,
      rawExamSegment: exam,
      queryParams,
    },
    config,
  );
  const title = buildCourseExamPageTitle(
    heading,
    examType,
    relation.department.name,
  );
  const description = buildCourseExamMetadataDescription(
    heading,
    relation.department.name,
    examType,
    matchingPapers,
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

export default async function CourseExamPage({
  params,
}: PageProps<"/departments/[dept]/courses/[course]/[exam]">) {
  const activePapers = getActiveVisiblePublicPapers();
  const { dept, course, exam } = await params;
  const relation = validateDeptCourseRelation(dept, course, activePapers);
  const examType = validateExamParam(exam);
  if (!relation || !examType) {
    notFound();
  }
  const found = getCourseBySlug(
    relation.department.slug,
    relation.subject.slug,
    activePapers,
  );
  if (!found) {
    notFound();
  }

  const canonicalPath = getDepartmentCourseExamUrl(
    relation.department.slug,
    found.summary.courseSlug,
    examType,
  );
  if (
    dept !== relation.department.slug ||
    course !== found.summary.courseSlug ||
    exam !== examType.toLowerCase()
  ) {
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
    {
      name: heading,
      path: getCoursePath(relation.department.slug, found.summary.courseSlug),
    },
    { name: examType, path: canonicalPath },
  ]);

  return (
    <>
      <JsonLd data={breadcrumbJsonLd} />
      <Suspense
        fallback={<PapersLoadingSkeleton heading={`${heading} ${examType} Past Papers`} />}
      >
        <PapersBrowser
          papers={activePapers}
          pathFilters={{
            department: relation.department.slug,
            subject: found.summary.courseSlug,
            exam: examType,
          }}
        />
      </Suspense>
    </>
  );
}
