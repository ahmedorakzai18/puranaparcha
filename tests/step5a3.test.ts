import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { REAL_PAPERS, REAL_PAPERS_BY_DEPARTMENT } from "../src/data/papers";
import {
  buildCourseSlug,
  normalizeCourseCode,
  slugify,
  type RealPaperProvenance,
  type RealPaperRecord,
  type StorageKey,
} from "../src/lib/catalog";
import {
  MAX_REAL_PAPER_FILE_SIZE_BYTES,
  validateCatalog,
  type ValidationRule,
} from "../src/lib/catalog-validator";

const VALID_SHA256_A =
  "a3f1b2c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f80";
const VALID_SHA256_B =
  "b4e2c3d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8100";
const VALID_KEY_A: StorageKey = "imsciences/se/csc-406/2025-midterm-v1.pdf";
const VALID_KEY_B: StorageKey = "imsciences/se/csc-406/2025-midterm-v2.pdf";

function makeValidRealRecord(
  overrides: Partial<RealPaperRecord> & {
    id?: string;
    provenanceOverrides?: Partial<RealPaperProvenance>;
    fieldConfidenceOverrides?: Partial<RealPaperProvenance["fieldConfidence"]>;
  } = {},
): RealPaperRecord {
  const id = overrides.id ?? "10001";
  const course = overrides.course ?? "Software Quality Assurance";
  const courseCode =
    overrides.courseCode === undefined ? "CSC-406" : overrides.courseCode;
  const examType = overrides.examType ?? "Midterm";
  const year = overrides.year ?? 2025;
  const storageKey =
    "storageKey" in overrides ? (overrides.storageKey ?? null) : VALID_KEY_A;

  const baseConfidence: RealPaperProvenance["fieldConfidence"] = {
    courseCode: courseCode ? "Verified" : "Unknown",
    semester:
      overrides.semester === null ? "Unknown" : "Corroborated",
    academicTerm:
      overrides.academicTerm === null ? "Unknown" : "Verified",
    year: "Verified",
    examType: "Verified",
    teacher: overrides.teacher ? "Verified" : "Unknown",
    section: overrides.section ? "Verified" : "Unknown",
    completeness: "Verified",
    ...overrides.fieldConfidenceOverrides,
  };

  const provenance: RealPaperProvenance = overrides.provenance ?? {
    source: "Verified student scan",
    recordedDate: "2026-12-28",
    verification: "Checked against printed exam header",
    sourceType: "student-scan",
    collectedDate: "2026-12-20",
    cleanedBy: "curator-a",
    verifiedBy: "reviewer-b",
    verifiedDate: "2026-12-27",
    confidenceNotes: "Internal note only",
    fieldConfidence: baseConfidence,
    ...overrides.provenanceOverrides,
  };

  return {
    id,
    legacyId: overrides.legacyId ?? id,
    slug: overrides.slug ?? slugify(`${course}-${examType}-${year}`),
    institute: overrides.institute ?? "IMSciences Peshawar",
    title: overrides.title ?? `${course} ${examType} ${year}`,
    department: overrides.department ?? "software-engineering",
    courseCode,
    normalizedCourseCode:
      "normalizedCourseCode" in overrides
        ? (overrides.normalizedCourseCode ?? null)
        : normalizeCourseCode(courseCode),
    course,
    courseSlug:
      "courseSlug" in overrides
        ? (overrides.courseSlug ?? "")
        : buildCourseSlug(course, courseCode),
    courseAliases: overrides.courseAliases ?? ["sqa"],
    semester:
      overrides.semester === undefined ? "Semester VII" : overrides.semester,
    year,
    academicTerm:
      overrides.academicTerm === undefined ? "Fall 2025" : overrides.academicTerm,
    examType,
    teacher: overrides.teacher ?? null,
    section: overrides.section ?? null,
    status: overrides.status ?? "Real",
    provenance,
    addedOrder: overrides.addedOrder ?? 1001,
    topics: overrides.topics ?? ["testing", "quality metrics"],
    completeness: overrides.completeness ?? "Complete",
    pageCount: "pageCount" in overrides ? (overrides.pageCount ?? null) : 4,
    fileSizeBytes:
      "fileSizeBytes" in overrides ? (overrides.fileSizeBytes ?? null) : 245760,
    sha256: "sha256" in overrides ? (overrides.sha256 ?? null) : VALID_SHA256_A,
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
    ...("variant" in overrides ? { variant: overrides.variant } : {}),
    ...("withdrawnReason" in overrides
      ? { withdrawnReason: overrides.withdrawnReason }
      : {}),
  };
}

function hasRule(
  records: readonly RealPaperRecord[],
  rule: ValidationRule,
  options?: Parameters<typeof validateCatalog>[1],
): boolean {
  const result = validateCatalog(records, options);
  return !result.ok && result.errors.some((e) => e.rule === rule);
}

function findRepoRoot(): string {
  const candidates = [process.cwd(), __dirname];
  for (const start of candidates) {
    let dir = start;
    while (true) {
      if (
        fs.existsSync(path.join(dir, "package.json")) &&
        fs.existsSync(path.join(dir, "scripts", "validate-catalog.mjs"))
      ) {
        return dir;
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  throw new Error("Could not locate repository root");
}

describe("Step 5A.3: Catalog validation script and core invariants", () => {
  it("passes on empty catalog, current REAL_PAPERS, and valid Real fixtures", () => {
    const empty = validateCatalog([]);
    assert.deepEqual(empty, { ok: true, checkedCount: 0, errors: [] });

    const current = validateCatalog(REAL_PAPERS, {
      recordsByDepartment: REAL_PAPERS_BY_DEPARTMENT,
    });
    assert.equal(current.ok, true);
    assert.equal(current.checkedCount, 16);
    assert.equal(current.errors.length, 0);

    const clean = makeValidRealRecord();
    const cleanResult = validateCatalog([clean], {
      recordsByDepartment: { "software-engineering": [clean] },
    });
    assert.equal(
      cleanResult.ok,
      true,
      `Expected clean fixture to pass, got: ${JSON.stringify(cleanResult.errors)}`,
    );

    const metadataOnly = makeValidRealRecord({
      id: "10002",
      slug: "software-quality-assurance-final-2025",
      examType: "Final",
      completeness: "Partial",
      pageCount: null,
      fileSizeBytes: null,
      sha256: null,
      storageKey: null,
      attachment: { state: "pending", reference: null, storageKey: null },
      provenanceOverrides: {
        cleanedBy: null,
        verifiedBy: null,
        verifiedDate: null,
      },
    });
    assert.equal(validateCatalog([metadataOnly]).ok, true);

    const withdrawnClean = makeValidRealRecord({
      id: "10003",
      slug: "software-quality-assurance-midterm-2024",
      year: 2024,
      storageKey: "imsciences/se/csc-406/2024-midterm-v1.pdf",
      status: "Withdrawn",
      withdrawnReason: "Removed at department request",
      attachment: { state: "unavailable", reference: null },
    });
    assert.equal(validateCatalog([withdrawnClean]).ok, true);
  });

  it("exits 0 when running scripts/validate-catalog.mjs against current empty catalog", () => {
    const repoRoot = findRepoRoot();
    const run = spawnSync(
      process.execPath,
      [path.join(repoRoot, "scripts", "validate-catalog.mjs")],
      { cwd: repoRoot, encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr || run.stdout);
    assert.match(run.stdout, /Catalog validation passed/);
  });

  it("rejects missing required provenance, verification dates, and invalid confidence rules", () => {
    const badSourceType = makeValidRealRecord({
      provenanceOverrides: {
        sourceType: "random-website" as RealPaperProvenance["sourceType"],
      },
    });
    assert.equal(hasRule([badSourceType], "provenance"), true);

    const badCollectedDate = makeValidRealRecord({
      provenanceOverrides: { collectedDate: "2026-02-30" },
    });
    assert.equal(hasRule([badCollectedDate], "provenance"), true);

    const missingCleanedBy = makeValidRealRecord({
      provenanceOverrides: { cleanedBy: null },
    });
    assert.equal(hasRule([missingCleanedBy], "provenance"), true);

    const missingVerifiedBy = makeValidRealRecord({
      provenanceOverrides: { verifiedBy: null, verifiedDate: null },
    });
    assert.equal(hasRule([missingVerifiedBy], "provenance"), true);

    const verifiedBeforeCollected = makeValidRealRecord({
      provenanceOverrides: {
        collectedDate: "2026-12-27",
        verifiedDate: "2026-12-20",
      },
    });
    assert.equal(hasRule([verifiedBeforeCollected], "provenance"), true);

    const halfVerified = makeValidRealRecord({
      status: "Withdrawn",
      attachment: { state: "unavailable", reference: null },
      provenanceOverrides: { verifiedBy: "reviewer-b", verifiedDate: null },
    });
    assert.equal(hasRule([halfVerified], "provenance"), true);

    const confidentMissingField = makeValidRealRecord({
      teacher: null,
      fieldConfidenceOverrides: { teacher: "Verified" },
    });
    assert.equal(hasRule([confidentMissingField], "confidence"), true);

    const unknownCoreFieldOnAvailable = makeValidRealRecord({
      fieldConfidenceOverrides: { examType: "Unknown" },
    });
    assert.equal(hasRule([unknownCoreFieldOnAvailable], "confidence"), true);

    const invalidConfidenceEnum = makeValidRealRecord({
      fieldConfidenceOverrides: {
        year: "Guessed" as RealPaperProvenance["fieldConfidence"]["year"],
      },
    });
    assert.equal(hasRule([invalidConfidenceEnum], "confidence"), true);
  });

  it("detects duplicate sha256 and duplicate logical keys unless variant distinguishes them", () => {
    const first = makeValidRealRecord({
      id: "10001",
      slug: "sqa-midterm-2025-a",
      sha256: VALID_SHA256_A,
      storageKey: VALID_KEY_A,
    });
    const dupSha = makeValidRealRecord({
      id: "10002",
      slug: "sqa-midterm-2025-b",
      variant: "Set B",
      sha256: VALID_SHA256_A,
      storageKey: VALID_KEY_B,
    });
    assert.equal(hasRule([first, dupSha], "duplicate-sha256"), true);

    const dupLogical = makeValidRealRecord({
      id: "10002",
      slug: "sqa-midterm-2025-duplicate",
      sha256: VALID_SHA256_B,
      storageKey: VALID_KEY_B,
    });
    assert.equal(hasRule([first, dupLogical], "duplicate-logical-key"), true);

    const distinctVariant = makeValidRealRecord({
      id: "10002",
      slug: "sqa-midterm-2025-makeup",
      variant: "Makeup",
      sha256: VALID_SHA256_B,
      storageKey: VALID_KEY_B,
    });
    assert.equal(validateCatalog([first, distinctVariant]).ok, true);
  });

  it("rejects oversized files (>5MB), invalid pageCount, and invalid completeness", () => {
    const exactLimit = makeValidRealRecord({
      fileSizeBytes: MAX_REAL_PAPER_FILE_SIZE_BYTES,
    });
    assert.equal(validateCatalog([exactLimit]).ok, true);

    const tooLarge = makeValidRealRecord({
      fileSizeBytes: MAX_REAL_PAPER_FILE_SIZE_BYTES + 1,
    });
    assert.equal(hasRule([tooLarge], "file-size"), true);

    const zeroBytes = makeValidRealRecord({ fileSizeBytes: 0 });
    assert.equal(hasRule([zeroBytes], "file-size"), true);

    const zeroPages = makeValidRealRecord({ pageCount: 0 });
    assert.equal(hasRule([zeroPages], "page-count"), true);

    const floatPages = makeValidRealRecord({ pageCount: 2.5 });
    assert.equal(hasRule([floatPages], "page-count"), true);

    const missingMetaOnAvailable = makeValidRealRecord({
      fileSizeBytes: null,
      pageCount: null,
      sha256: null,
    });
    const metaResult = validateCatalog([missingMetaOnAvailable]);
    assert.equal(metaResult.ok, false);
    assert.ok(metaResult.errors.some((e) => e.rule === "file-size"));
    assert.ok(metaResult.errors.some((e) => e.rule === "page-count"));
    assert.ok(metaResult.errors.some((e) => e.rule === "sha256"));

    const badCompleteness = makeValidRealRecord({
      completeness: "Mostly" as RealPaperRecord["completeness"],
    });
    assert.equal(hasRule([badCompleteness], "completeness"), true);
  });

  it("rejects malformed/mismatched storageKey, malformed sha256, bad IDs, and duplicate IDs/slugs", () => {
    const malformedKey = makeValidRealRecord({
      storageKey: "https://example.com/imsciences/se/csc-406/2025-midterm-v1.pdf" as StorageKey,
    });
    assert.equal(hasRule([malformedKey], "storage-key"), true);

    const wrongYearKey = makeValidRealRecord({
      year: 2025,
      storageKey: "imsciences/se/csc-406/2024-midterm-v1.pdf",
    });
    assert.equal(hasRule([wrongYearKey], "storage-key"), true);

    const wrongDeptKey = makeValidRealRecord({
      department: "software-engineering",
      storageKey: "imsciences/cs/csc-406/2025-midterm-v1.pdf",
    });
    assert.equal(hasRule([wrongDeptKey], "storage-key"), true);

    const wrongCourseKey = makeValidRealRecord({
      courseCode: "CSC-406",
      storageKey: "imsciences/se/cs-101/2025-midterm-v1.pdf",
    });
    assert.equal(hasRule([wrongCourseKey], "storage-key"), true);

    const wrongExamKey = makeValidRealRecord({
      examType: "Midterm",
      storageKey: "imsciences/se/csc-406/2025-final-v1.pdf",
    });
    assert.equal(hasRule([wrongExamKey], "storage-key"), true);

    const badSha = makeValidRealRecord({
      sha256: "ABC123",
    });
    assert.equal(hasRule([badSha], "sha256"), true);

    const sampleRangeId = makeValidRealRecord({ id: "1001" });
    assert.equal(hasRule([sampleRangeId], "id"), true);

    const belowRealMinId = makeValidRealRecord({ id: "10000" });
    assert.equal(hasRule([belowRealMinId], "id"), true);

    const a = makeValidRealRecord({
      id: "10001",
      slug: "shared-slug",
      sha256: VALID_SHA256_A,
      storageKey: VALID_KEY_A,
    });
    const dupId = makeValidRealRecord({
      id: "10001",
      slug: "other-slug",
      variant: "Set B",
      sha256: VALID_SHA256_B,
      storageKey: VALID_KEY_B,
    });
    assert.equal(hasRule([a, dupId], "id"), true);

    const dupSlug = makeValidRealRecord({
      id: "10002",
      slug: "shared-slug",
      variant: "Set B",
      sha256: VALID_SHA256_B,
      storageKey: VALID_KEY_B,
    });
    assert.equal(hasRule([a, dupSlug], "slug"), true);
  });

  it("rejects available attachment without verified matching key and withdrawn with available attachment", () => {
    const unverified = makeValidRealRecord({
      attachment: {
        state: "available",
        storageKey: VALID_KEY_A,
        storageKeyVerified: false,
      },
    });
    assert.equal(hasRule([unverified], "attachment"), true);

    const nullRecordKey = makeValidRealRecord({
      storageKey: null,
      attachment: {
        state: "available",
        storageKey: VALID_KEY_A,
        storageKeyVerified: true,
      },
    });
    assert.equal(hasRule([nullRecordKey], "attachment"), true);

    const mismatchedKey = makeValidRealRecord({
      storageKey: VALID_KEY_A,
      attachment: {
        state: "available",
        storageKey: VALID_KEY_B,
        storageKeyVerified: true,
      },
    });
    assert.equal(hasRule([mismatchedKey], "attachment"), true);

    const withdrawnAvailable = makeValidRealRecord({
      status: "Withdrawn",
      withdrawnReason: "Taken down",
      attachment: {
        state: "available",
        storageKey: VALID_KEY_A,
        storageKeyVerified: true,
      },
    });
    assert.equal(hasRule([withdrawnAvailable], "attachment"), true);
  });

  it("flags email-like and phone-like PII patterns in public free-text fields without echoing values", () => {
    const emailLeak = "student.uploader@imsciences.edu.pk";
    const phoneLeak = "+92 300 1234567";
    const cases: Array<Partial<RealPaperRecord> & { provenanceOverrides?: Partial<RealPaperProvenance> }> = [
      { provenanceOverrides: { source: `Sent by ${emailLeak}` } },
      { provenanceOverrides: { verification: `Called ${phoneLeak}` } },
      { fileStatus: `Contact ${emailLeak}` },
      { sourceStatus: `WhatsApp 0300-1234567` },
      { updatedStatus: `Updated via 03001234567` },
      { title: `SQA Midterm ${emailLeak}` },
      { topics: ["testing", "call 091-1234567"] },
    ];

    for (const override of cases) {
      const record = makeValidRealRecord(override);
      const res = validateCatalog([record]);
      assert.equal(res.ok, false, `Expected PII failure for ${JSON.stringify(override)}`);
      const piiErrors = res.errors.filter((e) => e.rule === "pii");
      assert.ok(piiErrors.length >= 1);
      for (const err of piiErrors) {
        assert.equal(err.message.includes(emailLeak), false);
        assert.equal(err.message.includes(phoneLeak), false);
        assert.equal(err.message.includes("0300-1234567"), false);
        assert.equal(err.message.includes("03001234567"), false);
        assert.equal(err.message.includes("091-1234567"), false);
      }
    }

    // Normal dates, course codes, IDs, and byte labels must NOT trigger false positives
    const cleanText = makeValidRealRecord({
      title: "CSC-406 Software Quality Assurance Midterm 2025",
      updatedStatus: "2026-12-28 (record 10001)",
      fileStatus: "Private R2 key recorded (245760 bytes)",
      topics: ["iso-9001", "2025-syllabus", "week-12"],
    });
    assert.equal(validateCatalog([cleanText]).ok, true);
  });

  it("checks department slugs, registry buckets, and catalog course offerings", () => {
    const unknownDept = makeValidRealRecord({
      department: "astronomy",
      storageKey: "imsciences/se/csc-406/2025-midterm-v1.pdf",
    });
    assert.equal(hasRule([unknownDept], "catalog-offering"), true);

    const wrongBucket = makeValidRealRecord({
      department: "software-engineering",
    });
    assert.equal(
      hasRule([wrongBucket], "catalog-offering", {
        recordsByDepartment: { "computer-science": [wrongBucket] },
      }),
      true,
    );

    // Existing catalog subject "data-structures" is offered under software-engineering, not economics
    const wrongDeptForSampleSubject = makeValidRealRecord({
      department: "economics",
      course: "Data Structures",
      courseCode: null,
      courseSlug: "data-structures",
      storageKey: "imsciences/econ/data-structures/2025-midterm-v1.pdf",
    });
    assert.equal(hasRule([wrongDeptForSampleSubject], "catalog-offering"), true);

    // Strict offering mode rejects courses absent from SUBJECTS
    const unknownInStrictMode = makeValidRealRecord();
    assert.equal(
      hasRule([unknownInStrictMode], "catalog-offering", {
        requireKnownCourseOffering: true,
      }),
      true,
    );
  });
});
