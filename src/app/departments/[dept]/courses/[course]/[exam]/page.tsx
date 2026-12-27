import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import CanonicalRedirect from "@/components/canonical-redirect";
import { JsonLd, buildBreadcrumbJsonLd } from "@/components/json-ld";
import PaperRow from "@/components/paper-row";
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

export function generateStaticParams() {
  return getCourseExamStaticParams();
}

export async function generateMetadata({
  params,
}: PageProps<"/departments/[dept]/courses/[course]/[exam]">): Promise<Metadata> {
  const { dept, course, exam } = await params;
  const relation = validateDeptCourseRelation(dept, course);
  const examType = validateExamParam(exam);
  if (!relation || !examType) {
    return { title: `Not found | ${SITE_NAME}` };
  }
  const found = getCourseBySlug(relation.department.slug, relation.subject.slug);
  if (!found) {
    return { title: `Not found | ${SITE_NAME}` };
  }

  const heading = formatCourseHeading(found.summary);
  const matchingCount = found.papers.filter(
    (paper) => paper.examType === examType,
  ).length;
  const canonicalPath = getDepartmentCourseExamUrl(
    relation.department.slug,
    found.summary.courseSlug,
    examType,
  );

  return {
    title: `${heading} ${examType} — ${relation.department.name} | ${SITE_NAME}`,
    description:
      matchingCount > 0
        ? `Browse ${matchingCount} ${examType.toLowerCase()} sample listings for ${heading} (${relation.department.name}).`
        : `No ${examType.toLowerCase()} listings recorded yet for ${heading} (${relation.department.name}).`,
    alternates: { canonical: canonicalPath },
    robots: { index: matchingCount > 0, follow: true },
  };
}

export default async function CourseExamPage({
  params,
}: PageProps<"/departments/[dept]/courses/[course]/[exam]">) {
  const { dept, course, exam } = await params;
  const relation = validateDeptCourseRelation(dept, course);
  const examType = validateExamParam(exam);
  if (!relation || !examType) {
    notFound();
  }
  const found = getCourseBySlug(relation.department.slug, relation.subject.slug);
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
  const examPapers = found.papers.filter((paper) => paper.examType === examType);

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Papers", path: "/papers" },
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
        fallback={
          <div className="flex flex-col gap-4">
            <h1 className="text-2xl font-semibold text-ink">
              {heading} — {examType}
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
            department: relation.department.slug,
            subject: found.summary.courseSlug,
            exam: examType,
          }}
        />
      </Suspense>
    </>
  );
}
