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
  getAllCourses,
  getCourseBySlug,
  getCoursePath,
  getDepartmentPath,
} from "@/lib/catalog";
import { validateDeptCourseRelation } from "@/lib/paper-routes";

export function generateStaticParams() {
  return getAllCourses().map((course) => ({
    dept: course.department,
    course: course.courseSlug,
  }));
}

export async function generateMetadata({
  params,
}: PageProps<"/departments/[dept]/courses/[course]">): Promise<Metadata> {
  const { dept, course } = await params;
  const relation = validateDeptCourseRelation(dept, course);
  if (!relation) {
    return { title: `Not found | ${SITE_NAME}` };
  }
  const found = getCourseBySlug(relation.department.slug, relation.subject.slug);
  if (!found) {
    return { title: `Not found | ${SITE_NAME}` };
  }

  const heading = formatCourseHeading(found.summary);
  const path = getCoursePath(relation.department.slug, found.summary.courseSlug);

  return {
    title: `${heading} — ${relation.department.name} | ${SITE_NAME}`,
    description: `${found.summary.count} sample past paper listings for ${heading} (${relation.department.name}): ${found.summary.midtermCount} Midterm, ${found.summary.finalCount} Final.`,
    alternates: { canonical: path },
    robots: { index: true, follow: true },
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
    { name: "Papers", path: "/papers" },
    {
      name: relation.department.name,
      path: getDepartmentPath(relation.department.slug),
    },
    { name: heading, path: canonicalPath },
  ]);

  return (
    <>
      <JsonLd data={breadcrumbJsonLd} />
      <Suspense
        fallback={
          <div className="flex flex-col gap-4">
            <h1 className="text-2xl font-semibold text-ink">{heading}</h1>
            <ul className="divide-y divide-rule border border-rule bg-surface">
              {found.papers.map((paper) => (
                <PaperRow key={paper.id} paper={paper} showExamAndYear />
              ))}
            </ul>
          </div>
        }
      >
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
