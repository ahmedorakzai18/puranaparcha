import type { RealPaperRecord } from "../../lib/catalog";

/**
 * Server-only Business Administration (BBA) real past paper records.
 *
 * ID range: 10001+ (distinct from reserved sample IDs 1001–1999).
 * Never import this file from Client Components.
 */
export const BUSINESS_ADMINISTRATION_REAL_PAPERS: readonly RealPaperRecord[] = [
  {
    id: "10004",
    legacyId: "10004",
    slug: "marketing-management-midterm-2026",
    institute: "IMSciences Peshawar",
    title: "Marketing Management Midterm 2026",
    department: "business-administration",
    courseCode: null,
    normalizedCourseCode: null,
    course: "Marketing Management",
    courseSlug: "marketing-management",
    courseAliases: ["mm", "marketing"],
    semester: "Semester II",
    year: 2026,
    academicTerm: null,
    examType: "Midterm",
    teacher: "Muhammad Imran Wazir",
    section: null,
    status: "Real",
    provenance: {
      source: "whatsapp-group",
      recordedDate: "2026-12-31",
      verification: "Verified",
      sourceType: "other",
      collectedDate: "2026-12-31",
      cleanedBy: "owner-cleanup",
      verifiedBy: "second-review",
      verifiedDate: "2026-12-31",
      confidenceNotes: null,
      fieldConfidence: {
        courseCode: "Unknown",
        semester: "Verified",
        academicTerm: "Unknown",
        year: "Verified",
        examType: "Verified",
        teacher: "Verified",
        section: "Unknown",
        completeness: "Verified",
      },
    },
    addedOrder: 10004,
    topics: [],
    completeness: "Complete",
    pageCount: 5,
    fileSizeBytes: 530079,
    sha256: "eb13d81673bb4a4b8a34a0d61d8dcec7ff188d31c4ef0b8dfe1d25fec5db6360",
    storageKey:
      "imsciences/business-administration/marketing-management/2026-midterm-v1.pdf",
    attachment: {
      state: "available",
      reference: null,
      storageKey:
        "imsciences/business-administration/marketing-management/2026-midterm-v1.pdf",
      storageKeyVerified: true,
    },
    fileStatus: "Private R2 key recorded",
    sourceStatus: "whatsapp-group",
    solutionsStatus: "No solutions",
    updatedStatus: "2026-12-31",
  },
];
