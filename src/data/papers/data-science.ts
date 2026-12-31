import type { RealPaperRecord } from "../../lib/catalog";

/**
 * Server-only Data Science real past paper records.
 *
 * ID range: 10001+ (distinct from reserved sample IDs 1001–1999).
 * Never import this file from Client Components.
 */
export const DATA_SCIENCE_REAL_PAPERS: readonly RealPaperRecord[] = [
  {
    id: "10003",
    legacyId: "10003",
    slug: "software-engineering-midterm-2026",
    institute: "IMSciences Peshawar",
    title: "Software Engineering Midterm 2026",
    department: "data-science",
    courseCode: null,
    normalizedCourseCode: null,
    course: "Software Engineering",
    courseSlug: "software-engineering",
    courseAliases: ["se"],
    semester: "Semester IV",
    year: 2026,
    academicTerm: null,
    examType: "Midterm",
    teacher: "Fahim Muhammad Khan",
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
    addedOrder: 10003,
    topics: [],
    completeness: "Complete",
    pageCount: 2,
    fileSizeBytes: 380927,
    sha256: "0803c375eaf73d2b588854276238f97abdcebb8ccf984a17a727cdd6a23ad0f9",
    storageKey:
      "imsciences/data-science/software-engineering/2026-midterm-v1.pdf",
    attachment: {
      state: "available",
      reference: null,
      storageKey:
        "imsciences/data-science/software-engineering/2026-midterm-v1.pdf",
      storageKeyVerified: true,
    },
    fileStatus: "Private R2 key recorded",
    sourceStatus: "whatsapp-group",
    solutionsStatus: "No solutions",
    updatedStatus: "2026-12-31",
  },
];
