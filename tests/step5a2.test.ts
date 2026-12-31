import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  REAL_PAPERS,
  REAL_PAPERS_BY_DEPARTMENT,
  getPublicRealPapers,
  getRealPapersForDepartment,
} from "../src/data/papers";
import { SOFTWARE_ENGINEERING_REAL_PAPERS } from "../src/data/papers/software-engineering";
import {
  DEPARTMENTS,
  REAL_PAPER_ID_MIN,
  SAMPLE_ID_MAX,
  SAMPLE_ID_MIN,
  SAMPLE_PAPERS,
  buildCourseSlug,
  getAttachmentState,
  getPaperFileAvailabilityText,
  getPaperStatusCounts,
  getRelatedPapers,
  getVisiblePapers,
  hasAttachedFile,
  isValidRealPaperId,
  isValidSha256,
  isValidStorageKey,
  normalizeCourseCode,
  slugify,
  toPublicPaper,
  type FieldConfidence,
  type PaperCompleteness,
  type PublicPaper,
  type RealPaperProvenance,
  type RealPaperRecord,
  type StorageKey,
} from "../src/lib/catalog";
import { parseResultsRoute, applyResultsFilterAndSort } from "../src/lib/paper-routes";
import { parseSearchFilters, runSearch } from "../src/lib/search";
import {
  buildDetailMetadataCopy,
  getIndexingDecision,
  getRobotsTxtConfig,
  getSitemapEntries,
  type SeoPolicyConfig,
} from "../src/lib/seo-policy";

const VALID_SHA256 =
  "a3f1b2c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f80";
const VALID_STORAGE_KEY: StorageKey =
  "imsciences/se/csc-406/2025-midterm-v1.pdf";

function makeRealFixture(
  overrides: Partial<RealPaperRecord> & { id?: string } = {},
): RealPaperRecord {
  const id = overrides.id ?? "10001";
  const course = overrides.course ?? "Software Quality Assurance";
  const courseCode =
    overrides.courseCode === undefined ? "CSC-406" : overrides.courseCode;
  const examType = overrides.examType ?? "Midterm";
  const year = overrides.year ?? 2025;
  const storageKey =
    "storageKey" in overrides ? (overrides.storageKey ?? null) : VALID_STORAGE_KEY;
  const defaultProvenance: RealPaperProvenance = {
    source: "Student scan (verified)",
    recordedDate: "2026-12-28",
    verification: "Metadata verified against printed header",
    sourceType: "student-scan",
    collectedDate: "2026-12-20",
    cleanedBy: "internal-reviewer-a",
    verifiedBy: "internal-verifier-b",
    verifiedDate: "2026-12-27",
    confidenceNotes: "INTERNAL NOTE: do not expose publicly",
    fieldConfidence: {
      courseCode: "Verified",
      semester: "Corroborated",
      academicTerm: "Verified",
      year: "Verified",
      examType: "Verified",
      teacher: "Unknown",
      section: "Unknown",
      completeness: "Verified",
    },
  };

  return {
    id,
    legacyId: overrides.legacyId ?? id,
    slug: overrides.slug ?? slugify(`${course}-${examType}-${year}`),
    institute: overrides.institute ?? "IMSciences Peshawar",
    title: overrides.title ?? `${course} ${examType} ${year}`,
    department: overrides.department ?? "software-engineering",
    courseCode,
    normalizedCourseCode: normalizeCourseCode(courseCode),
    course,
    courseSlug: overrides.courseSlug ?? buildCourseSlug(course, courseCode),
    courseAliases: overrides.courseAliases ?? ["sqa"],
    semester:
      overrides.semester === undefined ? "Semester VII" : overrides.semester,
    year,
    academicTerm: overrides.academicTerm ?? "Fall 2025",
    examType,
    teacher: overrides.teacher ?? null,
    section: overrides.section ?? null,
    status: overrides.status ?? "Real",
    provenance: overrides.provenance ?? defaultProvenance,
    addedOrder: overrides.addedOrder ?? 1001,
    topics: overrides.topics ?? ["testing", "quality metrics"],
    completeness: overrides.completeness ?? "Complete",
    pageCount: "pageCount" in overrides ? (overrides.pageCount ?? null) : 4,
    fileSizeBytes:
      "fileSizeBytes" in overrides ? (overrides.fileSizeBytes ?? null) : 245760,
    sha256: "sha256" in overrides ? (overrides.sha256 ?? null) : VALID_SHA256,
    storageKey,
    attachment:
      "attachment" in overrides
        ? overrides.attachment
        : {
            state: "available",
            reference: null,
            storageKey,
            storageKeyVerified: true,
          },
    fileStatus: overrides.fileStatus ?? "Private R2 key recorded",
    sourceStatus: overrides.sourceStatus ?? "Student scan",
    solutionsStatus: overrides.solutionsStatus ?? "No solutions",
    updatedStatus: overrides.updatedStatus ?? "2026-12-28",
    ...("withdrawnReason" in overrides
      ? { withdrawnReason: overrides.withdrawnReason }
      : {}),
  };
}

describe("Step 5A.2: Real paper schema, IDs, and empty server data structure", () => {
  it("constructs and typechecks valid RealPaperRecord fixtures with all schema fields", () => {
    const completenessValues: PaperCompleteness[] = ["Complete", "Partial"];
    const confidenceValues: FieldConfidence[] = [
      "Verified",
      "Corroborated",
      "Unknown",
    ];
    assert.deepEqual(completenessValues, ["Complete", "Partial"]);
    assert.deepEqual(confidenceValues, ["Verified", "Corroborated", "Unknown"]);

    const record: RealPaperRecord = makeRealFixture();
    assert.equal(record.status, "Real");
    assert.equal(record.completeness, "Complete");
    assert.equal(record.pageCount, 4);
    assert.equal(record.fileSizeBytes, 245760);
    assert.equal(isValidSha256(record.sha256), true);
    assert.equal(isValidStorageKey(record.storageKey), true);
    assert.equal(record.provenance.sourceType, "student-scan");
    assert.equal(record.provenance.collectedDate, "2026-12-20");
    assert.equal(record.provenance.cleanedBy, "internal-reviewer-a");
    assert.equal(record.provenance.verifiedBy, "internal-verifier-b");
    assert.equal(record.provenance.verifiedDate, "2026-12-27");
    assert.equal(record.provenance.fieldConfidence.courseCode, "Verified");
    assert.equal(record.provenance.fieldConfidence.semester, "Corroborated");
    assert.equal(record.provenance.fieldConfidence.teacher, "Unknown");

    // Partial completeness and metadata-only (null file fields) also valid
    const partial = makeRealFixture({
      id: "10002",
      completeness: "Partial",
      pageCount: null,
      fileSizeBytes: null,
      sha256: null,
      storageKey: null,
      attachment: { state: "pending", reference: null, storageKey: null },
    });
    assert.equal(partial.completeness, "Partial");
    assert.equal(partial.storageKey, null);
    assert.equal(getAttachmentState(partial), "pending");
    assert.equal(hasAttachedFile(partial), false);

    // SHA-256 validator rejects uppercase, short, non-hex, and non-strings
    assert.equal(isValidSha256(VALID_SHA256.toUpperCase()), false);
    assert.equal(isValidSha256(VALID_SHA256.slice(0, 63)), false);
    assert.equal(isValidSha256("z".repeat(64)), false);
    assert.equal(isValidSha256(null), false);
    assert.equal(isValidSha256(undefined), false);
  });

  it("keeps per-department server data files registered with valid Real paper records", () => {
    assert.equal(SOFTWARE_ENGINEERING_REAL_PAPERS.length, 7);
    assert.equal(REAL_PAPERS.length, 16);
    assert.equal(getRealPapersForDepartment("software-engineering").length, 7);
    assert.equal(getRealPapersForDepartment("english").length, 2);
    assert.deepEqual(getRealPapersForDepartment("computer-science"), []);
    assert.equal(getPublicRealPapers().length, 16);
    assert.deepEqual(getPublicRealPapers([]), []);
    assert.ok("software-engineering" in REAL_PAPERS_BY_DEPARTMENT);
    assert.ok("data-science" in REAL_PAPERS_BY_DEPARTMENT);
    assert.ok("business-administration" in REAL_PAPERS_BY_DEPARTMENT);
    assert.ok("english" in REAL_PAPERS_BY_DEPARTMENT);
    assert.ok("psychology" in REAL_PAPERS_BY_DEPARTMENT);
    assert.ok("social-sciences" in REAL_PAPERS_BY_DEPARTMENT);
    assert.deepEqual(
      REAL_PAPERS.map((p) => p.id).sort(),
      [
        "10001",
        "10002",
        "10003",
        "10004",
        "10005",
        "10006",
        "10007",
        "10008",
        "10009",
        "10010",
        "10011",
        "10012",
        "10013",
        "10014",
        "10015",
        "10016",
      ],
    );
  });

  it("enforces distinct stable Real paper ID range (10001+) separate from samples (1001-1999)", () => {
    assert.equal(SAMPLE_ID_MIN, 1001);
    assert.equal(SAMPLE_ID_MAX, 1999);
    assert.equal(REAL_PAPER_ID_MIN, 10001);
    assert.ok(REAL_PAPER_ID_MIN > SAMPLE_ID_MAX);

    for (const sample of SAMPLE_PAPERS) {
      assert.equal(isValidRealPaperId(sample.id), false);
      const numeric = Number(sample.id);
      assert.ok(numeric >= SAMPLE_ID_MIN && numeric <= SAMPLE_ID_MAX);
    }

    const invalidIds: unknown[] = [
      "",
      "0",
      "1001",
      "1012",
      "1999",
      "9999",
      "10000",
      "010001",
      "10001a",
      "real-10001",
      10001,
      null,
      undefined,
    ];
    for (const badId of invalidIds) {
      assert.equal(
        isValidRealPaperId(badId),
        false,
        `Should reject real ID: ${String(badId)}`,
      );
    }

    for (const goodId of ["10001", "10002", "10500", "100000"]) {
      assert.equal(
        isValidRealPaperId(goodId),
        true,
        `Should accept real ID: ${goodId}`,
      );
    }
  });
});

describe("Step 5A.2: Versioned private R2 storageKey format validation", () => {
  it("accepts valid lowercase versioned private PDF keys", () => {
    const validKeys = [
      "imsciences/se/csc-406/2025-midterm-v1.pdf",
      "imsciences/se/csc-406/2025-final-v2.pdf",
      "imsciences/se/cs-201/2024-fall-midterm-v1.pdf",
      "imsciences/se/csc406/2025-midterm-section-a-v10.pdf",
      "imsciences/cs/cs-101/2026-spring-final-v3.pdf",
    ];
    for (const key of validKeys) {
      assert.equal(isValidStorageKey(key), true, `Should accept key: ${key}`);
    }
  });

  it("rejects URLs, leading slashes, uppercase, traversal, unversioned, and non-PDF keys", () => {
    const invalidKeys: unknown[] = [
      null,
      undefined,
      "",
      "   ",
      123,
      "https://r2.example.com/imsciences/se/csc-406/2025-midterm-v1.pdf",
      "http://bucket.local/imsciences/se/csc-406/2025-midterm-v1.pdf",
      "r2://private/imsciences/se/csc-406/2025-midterm-v1.pdf",
      "/imsciences/se/csc-406/2025-midterm-v1.pdf",
      "//imsciences/se/csc-406/2025-midterm-v1.pdf",
      "imsciences/se/../csc-406/2025-midterm-v1.pdf",
      "imsciences\\se\\csc-406\\2025-midterm-v1.pdf",
      "imsciences/SE/CSC-406/2025-midterm-v1.pdf",
      "imsciences/se/csc-406/2025-midterm.pdf",
      "imsciences/se/csc-406/2025-midterm-v0.pdf",
      "imsciences/se/csc-406/2025-midterm-v1.png",
      "imsciences/se/csc-406/2025-midterm-v1.pdf?sig=abc",
      "imsciences/se/csc-406/2025-midterm-v1.pdf#page=1",
      "imsciences/se/csc-406/2025-midterm%2Dv1.pdf",
      "imsciences/se/csc-406/2025 midterm-v1.pdf",
      "imsciences/se/2025-midterm-v1.pdf",
      "imsciences/se/csc-406/extra/2025-midterm-v1.pdf",
      "imsciences/se/csc-406/2025-v1.pdf",
      "imsciences/se/csc-406/midterm-v1.pdf",
      ` ${VALID_STORAGE_KEY}`,
      `${VALID_STORAGE_KEY} `,
    ];
    for (const key of invalidKeys) {
      assert.equal(
        isValidStorageKey(key),
        false,
        `Should reject key: ${String(key)}`,
      );
    }
  });
});

describe("Step 5A.2: Attachment model integration", () => {
  it("allows available ONLY for Real + verified valid storageKey", () => {
    const ok = makeRealFixture();
    assert.equal(getAttachmentState(ok), "available");
    assert.equal(hasAttachedFile(ok), true);
    assert.equal(getPaperFileAvailabilityText(ok), "File reference recorded");

    // Falls back cleanly to record.storageKey when attachment.storageKey omitted
    const fromRecordKey = makeRealFixture({
      attachment: { state: "available", storageKeyVerified: true },
    });
    assert.equal(getAttachmentState(fromRecordKey), "available");
    assert.equal(hasAttachedFile(fromRecordKey), true);

    // Reference-only WITHOUT verified storageKey MUST fail closed
    const refOnly = makeRealFixture({
      storageKey: null,
      attachment: { state: "available", reference: "/files/demo.pdf" },
      fileStatus: "PDF uploaded and ready",
    });
    assert.equal(getAttachmentState(refOnly), "unavailable");
    assert.equal(hasAttachedFile(refOnly), false);

    // Unverified storageKey MUST fail closed
    const unverified = makeRealFixture({
      attachment: {
        state: "available",
        storageKey: VALID_STORAGE_KEY,
        storageKeyVerified: false,
      },
      fileStatus: "PDF uploaded and ready",
    });
    assert.equal(getAttachmentState(unverified), "unavailable");
    assert.equal(hasAttachedFile(unverified), false);

    // Missing storageKeyVerified flag MUST fail closed
    const missingFlag = makeRealFixture({
      attachment: {
        state: "available",
        storageKey: VALID_STORAGE_KEY,
      },
    });
    assert.equal(getAttachmentState(missingFlag), "unavailable");
    assert.equal(hasAttachedFile(missingFlag), false);

    // Invalid storageKey even when verified MUST fail closed
    const badKey = makeRealFixture({
      storageKey: null,
      attachment: {
        state: "available",
        storageKey:
          "https://r2.example.com/imsciences/se/csc-406/2025-midterm-v1.pdf" as StorageKey,
        storageKeyVerified: true,
      },
    });
    assert.equal(getAttachmentState(badKey), "unavailable");
    assert.equal(hasAttachedFile(badKey), false);

    // Mismatched attachment vs record storageKey MUST fail closed
    const mismatched = makeRealFixture({
      storageKey: "imsciences/se/csc-406/2025-midterm-v1.pdf",
      attachment: {
        state: "available",
        storageKey: "imsciences/se/csc-406/2025-midterm-v2.pdf",
        storageKeyVerified: true,
      },
    });
    assert.equal(getAttachmentState(mismatched), "unavailable");
    assert.equal(hasAttachedFile(mismatched), false);

    // Legacy fileStatus never enables when state is none
    const legacyOnly = makeRealFixture({
      storageKey: VALID_STORAGE_KEY,
      attachment: { state: "none", reference: "/files/demo.pdf" },
      fileStatus: "Download PDF ready",
    });
    assert.equal(getAttachmentState(legacyOnly), "none");
    assert.equal(hasAttachedFile(legacyOnly), false);
  });

  it("preserves fail-closed behavior for Sample and Withdrawn records", () => {
    const withdrawn = makeRealFixture({
      status: "Withdrawn",
      withdrawnReason: "SECRET-TAKEDOWN-REASON-XYZ",
      attachment: {
        state: "available",
        storageKey: VALID_STORAGE_KEY,
        storageKeyVerified: true,
      },
      fileStatus: "PDF uploaded and ready",
    });
    assert.equal(getAttachmentState(withdrawn), "unavailable");
    assert.equal(hasAttachedFile(withdrawn), false);
    assert.equal(getPaperFileAvailabilityText(withdrawn), "Unavailable (withdrawn)");

    const sampleLike = {
      ...makeRealFixture(),
      status: "Sample" as const,
      fileStatus: "PDF uploaded and ready",
    };
    assert.equal(getAttachmentState(sampleLike), "none");
    assert.equal(hasAttachedFile(sampleLike), false);
    assert.equal(
      getPaperFileAvailabilityText(sampleLike),
      "No file attached yet (sample listing)",
    );
  });
});

describe("Step 5A.2: withdrawnReason and private fields never exposed publicly", () => {
  it("strips withdrawnReason, private storageKey, and internal provenance in toPublicPaper and JSON", () => {
    const secretReason = "INTERNAL-DMCA-TICKET-9988";
    const secretNotes = "INTERNAL-REVIEWER-NOTES-7766";
    const withdrawn = makeRealFixture({
      status: "Withdrawn",
      withdrawnReason: secretReason,
      provenance: {
        ...makeRealFixture().provenance,
        confidenceNotes: secretNotes,
      },
    });

    const pub: PublicPaper = toPublicPaper(withdrawn);
    assert.equal("withdrawnReason" in pub, false);
    assert.equal("storageKey" in pub, false);
    assert.equal("storageKey" in (pub.attachment ?? {}), false);
    assert.equal("storageKeyVerified" in (pub.attachment ?? {}), false);
    assert.equal("confidenceNotes" in pub.provenance, false);
    assert.equal("cleanedBy" in pub.provenance, false);
    assert.equal("verifiedBy" in pub.provenance, false);

    const json = JSON.stringify(pub);
    assert.equal(json.includes(secretReason), false);
    assert.equal(json.includes(secretNotes), false);
    assert.equal(json.includes(VALID_STORAGE_KEY), false);
    assert.equal(json.includes("withdrawnReason"), false);
    assert.equal(json.includes("storageKey"), false);

    // Public metadata, availability, visible catalog, related, and sitemap never expose it
    const meta = buildDetailMetadataCopy(withdrawn, "Software Engineering");
    assert.equal(meta.title.includes(secretReason), false);
    assert.equal(meta.description.includes(secretReason), false);
    assert.equal(getPaperFileAvailabilityText(withdrawn).includes(secretReason), false);
    assert.equal(getVisiblePapers([withdrawn]).length, 0);
    assert.equal(getRelatedPapers(SAMPLE_PAPERS[0], [withdrawn, ...SAMPLE_PAPERS]).length, 4);
    assert.equal(
      getSitemapEntries({
        publicIndexingEnabled: "true",
        papers: [withdrawn],
      }).length,
      0,
    );

    // Real (non-withdrawn) public projection also omits private storageKey and fails closed
    const realPub = toPublicPaper(makeRealFixture());
    assert.equal("storageKey" in realPub, false);
    assert.equal("withdrawnReason" in realPub, false);
    assert.equal(JSON.stringify(realPub).includes(VALID_STORAGE_KEY), false);
    assert.equal(hasAttachedFile(realPub), false);
    assert.equal(getAttachmentState(realPub), "unavailable");
  });
});

describe("Step 5A.2: Samples unchanged and publication gate spot-check", () => {
  it("preserves all 12 sample papers, search/filter behavior, and closed gate", () => {
    const counts = getPaperStatusCounts(SAMPLE_PAPERS);
    assert.equal(counts.real, 0);
    assert.equal(counts.sample, 12);
    assert.equal(counts.withdrawn, 0);
    assert.equal(DEPARTMENTS.length, 13);

    for (const paper of SAMPLE_PAPERS) {
      assert.equal(paper.status, "Sample");
      assert.deepEqual(paper.attachment, { state: "none", reference: null });
      assert.equal(hasAttachedFile(paper), false);
      assert.equal("withdrawnReason" in paper, false);
      assert.equal("storageKey" in paper, false);
    }

    const searchRes = runSearch(
      parseSearchFilters(new URLSearchParams("subject=data-structures")),
      SAMPLE_PAPERS,
    );
    assert.equal(searchRes.total, 2);

    const papersRes = parseResultsRoute(
      {},
      new URLSearchParams("exam=midterm"),
      SAMPLE_PAPERS,
    );
    assert.equal(
      applyResultsFilterAndSort(
        papersRes.state,
        SAMPLE_PAPERS,
        papersRes.invalidQueryFilters,
      ).sorted.length,
      6,
    );

    const disabled: SeoPolicyConfig = {
      publicIndexingEnabled: "false",
      papers: SAMPLE_PAPERS,
    };
    assert.equal(getIndexingDecision({ routeType: "home" }, disabled).indexable, false);
    assert.equal(getSitemapEntries(disabled).length, 0);
    assert.equal(getRobotsTxtConfig(disabled).sitemap, undefined);

    const enabled: SeoPolicyConfig = {
      publicIndexingEnabled: "true",
      papers: SAMPLE_PAPERS,
    };
    assert.equal(getIndexingDecision({ routeType: "home" }, enabled).indexable, false);
    assert.equal(getSitemapEntries(enabled).length, 0);
    assert.equal(getRobotsTxtConfig(enabled).sitemap, undefined);
  });
});
