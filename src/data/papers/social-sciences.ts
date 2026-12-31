import type { RealPaperRecord } from "../../lib/catalog";

/**
 * Server-only Social Sciences real past paper records.
 *
 * ID range: 10001+ (distinct from reserved sample IDs 1001–1999).
 * Never import this file from Client Components.
 */
export const SOCIAL_SCIENCES_REAL_PAPERS: readonly RealPaperRecord[] = [
  {
    id: "10007",
    legacyId: "10007",
    slug: "statistics-final-2026",
    institute: "IMSciences Peshawar",
    title: "Statistics Final 2026",
    department: "social-sciences",
    courseCode: null,
    normalizedCourseCode: null,
    course: "Statistics",
    courseSlug: "statistics",
    courseAliases: ["stats"],
    semester: null,
    year: 2026,
    academicTerm: null,
    examType: "Final",
    teacher: "Danish Wasim",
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
        semester: "Unknown",
        academicTerm: "Unknown",
        year: "Verified",
        examType: "Verified",
        teacher: "Verified",
        section: "Unknown",
        completeness: "Verified",
      },
    },
    addedOrder: 10007,
    topics: [],
    completeness: "Complete",
    pageCount: 2,
    fileSizeBytes: 152749,
    sha256: "f9215b3e7e9da77a5e692aefb0d929aadb4cb513eacc474426d29f66def11c1c",
    storageKey: "imsciences/social-sciences/statistics/2026-final-v1.pdf",
    attachment: {
      state: "available",
      reference: null,
      storageKey: "imsciences/social-sciences/statistics/2026-final-v1.pdf",
      storageKeyVerified: true,
    },
    fileStatus: "Private R2 key recorded",
    sourceStatus: "whatsapp-group",
    solutionsStatus: "No solutions",
    updatedStatus: "2026-12-31",
  },
];
