import type { RealPaperRecord } from "../../lib/catalog";

/**
 * Server-only Psychology real past paper records.
 *
 * ID range: 10001+ (distinct from reserved sample IDs 1001–1999).
 * Never import this file from Client Components.
 */
export const PSYCHOLOGY_REAL_PAPERS: readonly RealPaperRecord[] = [
  {
    id: "10005",
    legacyId: "10005",
    slug: "neurological-basis-of-behavior-midterm-2025",
    institute: "IMSciences Peshawar",
    title: "Neurological Basis of Behavior Midterm 2025",
    department: "psychology",
    courseCode: null,
    normalizedCourseCode: null,
    course: "Neurological Basis of Behavior",
    courseSlug: "neurological-basis-of-behavior",
    courseAliases: ["nbb"],
    semester: "Semester II",
    year: 2025,
    academicTerm: null,
    examType: "Midterm",
    teacher: "Nida Syed",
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
    addedOrder: 10005,
    topics: [],
    completeness: "Complete",
    pageCount: 6,
    fileSizeBytes: 572785,
    sha256: "5a8004e25b5695736b13cc33f5d36178b986163f3e1b335824b6e6f25b600189",
    storageKey:
      "imsciences/psychology/neurological-basis-of-behavior/2025-midterm-v1.pdf",
    attachment: {
      state: "available",
      reference: null,
      storageKey:
        "imsciences/psychology/neurological-basis-of-behavior/2025-midterm-v1.pdf",
      storageKeyVerified: true,
    },
    fileStatus: "Private R2 key recorded",
    sourceStatus: "whatsapp-group",
    solutionsStatus: "No solutions",
    updatedStatus: "2026-12-31",
  },
];
