import {
  DEPARTMENTS,
  EXAM_TYPES,
  REAL_PAPER_ID_MIN,
  SAMPLE_ID_MAX,
  SAMPLE_ID_MIN,
  SAMPLE_PAPERS,
  STANDARD_SEMESTERS,
  SUBJECTS,
  buildCourseSlug,
  isValidRealPaperId,
  isValidSha256,
  isValidStorageKey,
  normalizeCourseCode,
  slugify,
  type AttachmentState,
  type Department,
  type FieldConfidence,
  type PaperCompleteness,
  type ProvenanceSourceType,
  type RealPaperFieldConfidence,
  type RealPaperRecord,
  type Subject,
} from "./catalog";

/** Maximum permitted PDF file size: 5 MiB (5,242,880 bytes). */
export const MAX_REAL_PAPER_FILE_SIZE_BYTES = 5 * 1024 * 1024;

export type ValidationRule =
  | "schema"
  | "id"
  | "slug"
  | "status"
  | "provenance"
  | "confidence"
  | "duplicate-sha256"
  | "duplicate-logical-key"
  | "file-size"
  | "page-count"
  | "completeness"
  | "sha256"
  | "storage-key"
  | "attachment"
  | "pii"
  | "catalog-offering";

export type ValidationIssue = {
  recordId: string;
  rule: ValidationRule;
  field: string;
  message: string;
};

export type ValidationResult = {
  ok: boolean;
  checkedCount: number;
  errors: ValidationIssue[];
};

export type ValidateCatalogOptions = {
  /** Override departments list (defaults to `DEPARTMENTS`). */
  departments?: readonly Department[];
  /** Override known catalog subjects/offerings (defaults to `SUBJECTS`). */
  subjects?: readonly Subject[];
  /** Override sample IDs checked for collision (defaults to `SAMPLE_PAPERS`). */
  sampleIds?: ReadonlySet<string>;
  /**
   * Optional department registry map (`REAL_PAPERS_BY_DEPARTMENT`) so bucket
   * keys are verified against `DEPARTMENTS` and each record's `department`.
   */
  recordsByDepartment?: Readonly<Record<string, readonly RealPaperRecord[]>>;
  /**
   * When true, requires every record's `courseSlug` to exist in `subjects`
   * (useful for strict/closed catalog checks). By default, matching subjects
   * must include the record's `department` in their `offerings`, while new
   * courses not yet in `SAMPLE_PAPERS` are still allowed if their slug is valid.
   */
  requireKnownCourseOffering?: boolean;
};

const VALID_SOURCE_TYPES = new Set<ProvenanceSourceType>([
  "student-scan",
  "student-photo",
  "department-handout",
  "official-portal",
  "digital-original",
  "other",
]);

const VALID_COMPLETENESS = new Set<PaperCompleteness>(["Complete", "Partial"]);

const VALID_CONFIDENCE = new Set<FieldConfidence>([
  "Verified",
  "Corroborated",
  "Unknown",
]);

const VALID_ATTACHMENT_STATES = new Set<AttachmentState>([
  "none",
  "pending",
  "available",
  "unavailable",
]);

const VALID_REAL_STATUSES = new Set(["Real", "Withdrawn"]);

const VALID_EXAM_TYPES = new Set<string>(EXAM_TYPES);

const CONFIDENCE_KEYS: readonly (keyof RealPaperFieldConfidence)[] = [
  "courseCode",
  "semester",
  "academicTerm",
  "year",
  "examType",
  "teacher",
  "section",
  "completeness",
];

const NULLABLE_CONFIDENCE_KEYS: readonly (keyof RealPaperFieldConfidence)[] = [
  "courseCode",
  "semester",
  "academicTerm",
  "teacher",
  "section",
];

const CORE_CONFIDENCE_KEYS: readonly (keyof RealPaperFieldConfidence)[] = [
  "year",
  "examType",
  "completeness",
];

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const VALID_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HANDLE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,39}$/;
const CANONICAL_SEMESTERS = new Set<string>(
  STANDARD_SEMESTERS.map((semester) => semester.label),
);
const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

/**
 * Email-like pattern for public free-text fields.
 * Intentionally never echoes matched text in error messages.
 */
const EMAIL_PATTERN_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

/**
 * Phone-like patterns for public free-text fields:
 * - Pakistani mobile/international (03xx-xxxxxxx, +92 3xx xxxxxxx)
 * - Separated phone formats (+cc xxx-xxx-xxxx, 091-1234567, (555) 123-4567)
 * - Raw 10-15 digit phone runs not embedded in hex digests
 * Does NOT match ISO dates (YYYY-MM-DD), years (2025), IDs (10001), or codes (CSC-406).
 */
const PHONE_PATTERN_RES: readonly RegExp[] = [
  /(?:\+?92[\s.-]?|0)3\d{2}[\s.-]?\d{7}\b/,
  /(?:\+\d{1,3}[\s.-])?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/,
  /(?:\+\d{1,3}[\s.-])?\(?\d{3,4}\)?[\s.-]\d{7}\b/,
  /(?<![a-fA-F0-9])\d{10,15}(?![a-fA-F0-9])/,
];

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function detectPiiKind(value: string): "email-like" | "phone-like" | null {
  if (EMAIL_PATTERN_RE.test(value)) {
    return "email-like";
  }
  for (const re of PHONE_PATTERN_RES) {
    if (re.test(value)) {
      return "phone-like";
    }
  }
  return null;
}

function normalizeKeyPart(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function buildLogicalKey(record: RealPaperRecord): string {
  const courseKey =
    normalizeCourseCode(record.courseCode) ??
    normalizeCourseCode(record.normalizedCourseCode) ??
    normalizeKeyPart(record.courseSlug);

  return [
    normalizeKeyPart(record.institute),
    normalizeKeyPart(record.department),
    courseKey,
    normalizeKeyPart(record.examType),
    String(record.year),
    normalizeKeyPart(record.academicTerm),
    normalizeKeyPart(record.section),
    normalizeKeyPart(record.teacher),
    normalizeKeyPart(record.variant),
  ].join("|");
}

function getAllowedDepartmentTokens(dept: Department): Set<string> {
  const tokens = new Set<string>();
  tokens.add(dept.slug.toLowerCase());
  for (const alias of dept.aliases) {
    const slug = slugify(alias);
    if (slug) tokens.add(slug);
  }
  return tokens;
}

function getAllowedCourseTokens(record: RealPaperRecord): Set<string> {
  const tokens = new Set<string>();
  if (record.courseCode) {
    const codeSlug = slugify(record.courseCode);
    if (codeSlug) tokens.add(codeSlug);
    const compact = normalizeCourseCode(record.courseCode)?.toLowerCase();
    if (compact) tokens.add(compact);
  }
  if (record.normalizedCourseCode) {
    tokens.add(record.normalizedCourseCode.toLowerCase());
  }
  if (record.courseSlug) {
    const slug = slugify(record.courseSlug);
    if (slug) tokens.add(slug);
  }
  if (record.course) {
    const titleSlug = slugify(record.course);
    if (titleSlug) tokens.add(titleSlug);
  }
  if (Array.isArray(record.courseAliases)) {
    for (const alias of record.courseAliases) {
      const slug = slugify(alias);
      if (slug) tokens.add(slug);
    }
  }
  return tokens;
}

function validateStorageKeyTokens(
  recordId: string,
  record: RealPaperRecord,
  deptBySlug: ReadonlyMap<string, Department>,
  errors: ValidationIssue[],
): void {
  const key = record.storageKey;
  if (key === null) return;

  if (!isValidStorageKey(key)) {
    errors.push({
      recordId,
      rule: "storage-key",
      field: "storageKey",
      message:
        "storageKey is malformed (expected {institute}/{dept}/{course}/{year}-{exam}-v{n}.pdf, lowercase hyphenated, v1+).",
    });
    return;
  }

  const parts = key.split("/");
  const [, deptToken, courseToken, fileName] = parts;

  const dept = deptBySlug.get(record.department);
  if (dept) {
    const allowedDeptTokens = getAllowedDepartmentTokens(dept);
    if (!allowedDeptTokens.has(deptToken)) {
      errors.push({
        recordId,
        rule: "storage-key",
        field: "storageKey",
        message: `storageKey department token "${deptToken}" does not match record department "${record.department}".`,
      });
    }
  }

  const allowedCourseTokens = getAllowedCourseTokens(record);
  if (allowedCourseTokens.size > 0 && !allowedCourseTokens.has(courseToken)) {
    errors.push({
      recordId,
      rule: "storage-key",
      field: "storageKey",
      message: `storageKey course token "${courseToken}" does not match record course "${record.courseCode ?? record.courseSlug}".`,
    });
  }

  const fileMatch = /^(\d{4})-([a-z0-9-]+)-v[1-9]\d*\.pdf$/.exec(fileName);
  if (!fileMatch) {
    errors.push({
      recordId,
      rule: "storage-key",
      field: "storageKey",
      message: "storageKey filename does not match {year}-{exam}-v{n}.pdf.",
    });
    return;
  }

  const keyYear = Number(fileMatch[1]);
  if (keyYear !== record.year) {
    errors.push({
      recordId,
      rule: "storage-key",
      field: "storageKey",
      message: `storageKey year token "${keyYear}" does not match record year "${record.year}".`,
    });
  }

  if (VALID_EXAM_TYPES.has(record.examType)) {
    const examTokens = new Set(fileMatch[2].split("-").filter(Boolean));
    const expectedExam = record.examType.toLowerCase();
    const oppositeExam = expectedExam === "midterm" ? "final" : "midterm";

    if (!examTokens.has(expectedExam) || examTokens.has(oppositeExam)) {
      errors.push({
        recordId,
        rule: "storage-key",
        field: "storageKey",
        message: `storageKey exam token "${fileMatch[2]}" does not match record examType "${record.examType}".`,
      });
    }
  }
}

function validateProvenanceAndConfidence(
  recordId: string,
  record: RealPaperRecord,
  isRealAvailable: boolean,
  errors: ValidationIssue[],
): void {
  const prov = record.provenance;
  if (!prov || typeof prov !== "object") {
    errors.push({
      recordId,
      rule: "provenance",
      field: "provenance",
      message: "provenance object is required.",
    });
    return;
  }

  if (!isNonEmptyString(prov.source)) {
    errors.push({
      recordId,
      rule: "provenance",
      field: "provenance.source",
      message: "provenance.source must be a non-empty string.",
    });
  }

  if (!isValidIsoDate(prov.recordedDate)) {
    errors.push({
      recordId,
      rule: "provenance",
      field: "provenance.recordedDate",
      message: "provenance.recordedDate must be a valid ISO date (YYYY-MM-DD).",
    });
  }

  if (!isNonEmptyString(prov.verification)) {
    errors.push({
      recordId,
      rule: "provenance",
      field: "provenance.verification",
      message: "provenance.verification must be a non-empty string.",
    });
  }

  if (
    typeof prov.sourceType !== "string" ||
    !VALID_SOURCE_TYPES.has(prov.sourceType)
  ) {
    errors.push({
      recordId,
      rule: "provenance",
      field: "provenance.sourceType",
      message: `provenance.sourceType "${String(prov.sourceType)}" is invalid.`,
    });
  }

  if (!isValidIsoDate(prov.collectedDate)) {
    errors.push({
      recordId,
      rule: "provenance",
      field: "provenance.collectedDate",
      message:
        "provenance.collectedDate must be a valid ISO date (YYYY-MM-DD).",
    });
  }

  if (prov.cleanedBy !== null && !isNonEmptyString(prov.cleanedBy)) {
    errors.push({
      recordId,
      rule: "provenance",
      field: "provenance.cleanedBy",
      message: "provenance.cleanedBy must be null or a non-empty string.",
    });
  } else if (isNonEmptyString(prov.cleanedBy)) {
    const cleanedHandle = prov.cleanedBy.trim();
    const cleanedPii = detectPiiKind(cleanedHandle);
    if (cleanedPii !== null) {
      errors.push({
        recordId,
        rule: "pii",
        field: "provenance.cleanedBy",
        message: `provenance.cleanedBy contains ${cleanedPii} personal data pattern (value redacted).`,
      });
    } else if (!HANDLE_RE.test(cleanedHandle)) {
      errors.push({
        recordId,
        rule: "provenance",
        field: "provenance.cleanedBy",
        message:
          "provenance.cleanedBy must be a non-PII handle (1-40 chars: letters, digits, ., _, -).",
      });
    }
  }

  if (prov.verifiedBy !== null && !isNonEmptyString(prov.verifiedBy)) {
    errors.push({
      recordId,
      rule: "provenance",
      field: "provenance.verifiedBy",
      message: "provenance.verifiedBy must be null or a non-empty string.",
    });
  } else if (isNonEmptyString(prov.verifiedBy)) {
    const verifiedHandle = prov.verifiedBy.trim();
    const verifiedPii = detectPiiKind(verifiedHandle);
    if (verifiedPii !== null) {
      errors.push({
        recordId,
        rule: "pii",
        field: "provenance.verifiedBy",
        message: `provenance.verifiedBy contains ${verifiedPii} personal data pattern (value redacted).`,
      });
    } else if (!HANDLE_RE.test(verifiedHandle)) {
      errors.push({
        recordId,
        rule: "provenance",
        field: "provenance.verifiedBy",
        message:
          "provenance.verifiedBy must be a non-PII handle (1-40 chars: letters, digits, ., _, -).",
      });
    }
  }

  if (
    isNonEmptyString(prov.cleanedBy) &&
    isNonEmptyString(prov.verifiedBy) &&
    prov.cleanedBy.trim().toLowerCase() === prov.verifiedBy.trim().toLowerCase()
  ) {
    errors.push({
      recordId,
      rule: "provenance",
      field: "provenance.verifiedBy",
      message:
        "provenance.verifiedBy must be a different person than provenance.cleanedBy (two-eye review).",
    });
  }

  if (prov.verifiedDate !== null && !isValidIsoDate(prov.verifiedDate)) {
    errors.push({
      recordId,
      rule: "provenance",
      field: "provenance.verifiedDate",
      message:
        "provenance.verifiedDate must be null or a valid ISO date (YYYY-MM-DD).",
    });
  }

  if (
    (prov.verifiedBy === null) !== (prov.verifiedDate === null) &&
    !(prov.verifiedBy === undefined && prov.verifiedDate === undefined)
  ) {
    errors.push({
      recordId,
      rule: "provenance",
      field: "provenance.verifiedBy",
      message:
        "provenance.verifiedBy and provenance.verifiedDate must both be set or both be null.",
    });
  }

  if (
    isValidIsoDate(prov.collectedDate) &&
    isValidIsoDate(prov.verifiedDate) &&
    prov.verifiedDate < prov.collectedDate
  ) {
    errors.push({
      recordId,
      rule: "provenance",
      field: "provenance.verifiedDate",
      message: "provenance.verifiedDate cannot be earlier than collectedDate.",
    });
  }

  if (isRealAvailable) {
    if (!isNonEmptyString(prov.cleanedBy)) {
      errors.push({
        recordId,
        rule: "provenance",
        field: "provenance.cleanedBy",
        message:
          "provenance.cleanedBy is required for Real records with an available attachment.",
      });
    }
    if (!isNonEmptyString(prov.verifiedBy)) {
      errors.push({
        recordId,
        rule: "provenance",
        field: "provenance.verifiedBy",
        message:
          "provenance.verifiedBy is required for Real records with an available attachment.",
      });
    }
    if (!isValidIsoDate(prov.verifiedDate)) {
      errors.push({
        recordId,
        rule: "provenance",
        field: "provenance.verifiedDate",
        message:
          "provenance.verifiedDate (YYYY-MM-DD) is required for Real records with an available attachment.",
      });
    }
  }

  const confidence = prov.fieldConfidence;
  if (!confidence || typeof confidence !== "object") {
    errors.push({
      recordId,
      rule: "confidence",
      field: "provenance.fieldConfidence",
      message: "provenance.fieldConfidence object is required.",
    });
    return;
  }

  for (const key of CONFIDENCE_KEYS) {
    const val = confidence[key];
    if (typeof val !== "string" || !VALID_CONFIDENCE.has(val)) {
      errors.push({
        recordId,
        rule: "confidence",
        field: `provenance.fieldConfidence.${key}`,
        message: `fieldConfidence.${key} "${String(val)}" must be Verified, Corroborated, or Unknown.`,
      });
    }
  }

  for (const key of NULLABLE_CONFIDENCE_KEYS) {
    const fieldValue = record[key];
    const conf = confidence[key];
    const isMissing =
      fieldValue === null ||
      fieldValue === undefined ||
      (typeof fieldValue === "string" && fieldValue.trim().length === 0);
    if (isMissing && (conf === "Verified" || conf === "Corroborated")) {
      errors.push({
        recordId,
        rule: "confidence",
        field: `provenance.fieldConfidence.${key}`,
        message: `fieldConfidence.${key} cannot be "${conf}" when record.${key} is missing/null.`,
      });
    }
  }

  if (isRealAvailable) {
    for (const key of CORE_CONFIDENCE_KEYS) {
      if (confidence[key] === "Unknown") {
        errors.push({
          recordId,
          rule: "confidence",
          field: `provenance.fieldConfidence.${key}`,
          message: `fieldConfidence.${key} cannot be "Unknown" for Real records with an available attachment.`,
        });
      }
    }
  }
}

function validatePublicTextForPii(
  recordId: string,
  record: RealPaperRecord,
  errors: ValidationIssue[],
): void {
  const fields: Array<{ field: string; value: unknown }> = [
    { field: "provenance.source", value: record.provenance?.source },
    {
      field: "provenance.verification",
      value: record.provenance?.verification,
    },
    { field: "fileStatus", value: record.fileStatus },
    { field: "sourceStatus", value: record.sourceStatus },
    { field: "updatedStatus", value: record.updatedStatus },
    { field: "title", value: record.title },
    { field: "course", value: record.course },
    { field: "teacher", value: record.teacher },
    { field: "section", value: record.section },
    { field: "academicTerm", value: record.academicTerm },
    { field: "variant", value: record.variant },
  ];

  if (Array.isArray(record.courseAliases)) {
    record.courseAliases.forEach((alias, idx) => {
      fields.push({ field: `courseAliases[${idx}]`, value: alias });
    });
  }

  if (Array.isArray(record.topics)) {
    record.topics.forEach((topic, idx) => {
      fields.push({ field: `topics[${idx}]`, value: topic });
    });
  }

  for (const { field, value } of fields) {
    if (typeof value !== "string") continue;
    const piiKind = detectPiiKind(value);
    if (piiKind) {
      errors.push({
        recordId,
        rule: "pii",
        field,
        message: `Public field "${field}" contains ${piiKind} personal data pattern (value redacted).`,
      });
    }
  }
}

/**
 * Validates an array of `RealPaperRecord` entries against schema, provenance,
 * attachment, storageKey, duplicate, PII, and catalog-offering invariants.
 * Returns `{ ok: true, checkedCount: 0, errors: [] }` for an empty catalog.
 */
export function validateCatalog(
  records: readonly RealPaperRecord[],
  options: ValidateCatalogOptions = {},
): ValidationResult {
  const departments = options.departments ?? DEPARTMENTS;
  const subjects = options.subjects ?? SUBJECTS;
  const sampleIds =
    options.sampleIds ?? new Set(SAMPLE_PAPERS.map((paper) => paper.id));
  const requireKnownCourseOffering = options.requireKnownCourseOffering ?? false;

  const deptBySlug = new Map<string, Department>(
    departments.map((dept) => [dept.slug, dept]),
  );

  const subjectBySlug = new Map<string, Subject>();
  const subjectByCode = new Map<string, Subject>();
  for (const subject of subjects) {
    subjectBySlug.set(subject.slug.toLowerCase(), subject);
    if (subject.normalizedCourseCode) {
      subjectByCode.set(subject.normalizedCourseCode, subject);
    }
  }

  const errors: ValidationIssue[] = [];
  const seenIds = new Map<string, number>();
  const seenSlugs = new Map<string, string>();
  const seenSha256 = new Map<string, string>();
  const seenStorageKeys = new Map<string, string>();
  const seenLogicalKeys = new Map<string, string>();

  if (options.recordsByDepartment) {
    for (const [bucketSlug, bucketRecords] of Object.entries(
      options.recordsByDepartment,
    )) {
      if (!deptBySlug.has(bucketSlug)) {
        errors.push({
          recordId: "(registry)",
          rule: "catalog-offering",
          field: `REAL_PAPERS_BY_DEPARTMENT.${bucketSlug}`,
          message: `Registry department key "${bucketSlug}" is not in DEPARTMENTS.`,
        });
      }
      for (const rec of bucketRecords) {
        if (rec && rec.department !== bucketSlug) {
          errors.push({
            recordId: isNonEmptyString(rec.id) ? rec.id : "(unknown)",
            rule: "catalog-offering",
            field: "department",
            message: `Record department "${rec.department}" does not match registry bucket "${bucketSlug}".`,
          });
        }
      }
    }
  }

  records.forEach((record, index) => {
    const recordId = isNonEmptyString(record?.id)
      ? record.id
      : `(index:${index})`;

    if (!record || typeof record !== "object") {
      errors.push({
        recordId,
        rule: "schema",
        field: "record",
        message: "Record entry must be an object.",
      });
      return;
    }

    // ID range & uniqueness
    if (!isValidRealPaperId(record.id)) {
      errors.push({
        recordId,
        rule: "id",
        field: "id",
        message: `ID "${String(record.id)}" must be a numeric string >= ${REAL_PAPER_ID_MIN} (reserved sample range is ${SAMPLE_ID_MIN}-${SAMPLE_ID_MAX}).`,
      });
    } else if (sampleIds.has(record.id)) {
      errors.push({
        recordId,
        rule: "id",
        field: "id",
        message: `ID "${record.id}" collides with a reserved Sample paper ID.`,
      });
    } else if (seenIds.has(record.id)) {
      errors.push({
        recordId,
        rule: "id",
        field: "id",
        message: `Duplicate Real paper ID "${record.id}" (already used at index ${seenIds.get(record.id)}).`,
      });
    } else {
      seenIds.set(record.id, index);
    }

    // Slug format & uniqueness
    if (!isNonEmptyString(record.slug) || !VALID_SLUG_RE.test(record.slug)) {
      errors.push({
        recordId,
        rule: "slug",
        field: "slug",
        message: `slug "${String(record.slug)}" must be a non-empty lowercase hyphenated slug.`,
      });
    } else {
      const normalizedSlug = record.slug.toLowerCase();
      const firstId = seenSlugs.get(normalizedSlug);
      if (firstId !== undefined) {
        errors.push({
          recordId,
          rule: "slug",
          field: "slug",
          message: `Duplicate slug "${record.slug}" (already used by record "${firstId}").`,
        });
      } else {
        seenSlugs.set(normalizedSlug, recordId);
      }
    }

    // Status
    if (!VALID_REAL_STATUSES.has(record.status)) {
      errors.push({
        recordId,
        rule: "status",
        field: "status",
        message: `status "${String(record.status)}" must be "Real" or "Withdrawn".`,
      });
    }

    // Core year / exam / normalizedCourseCode consistency
    if (
      typeof record.year !== "number" ||
      !Number.isInteger(record.year) ||
      record.year < MIN_YEAR ||
      record.year > MAX_YEAR
    ) {
      errors.push({
        recordId,
        rule: "schema",
        field: "year",
        message: `year "${String(record.year)}" must be an integer between ${MIN_YEAR} and ${MAX_YEAR}.`,
      });
    }

    if (!VALID_EXAM_TYPES.has(record.examType)) {
      errors.push({
        recordId,
        rule: "schema",
        field: "examType",
        message: `examType "${String(record.examType)}" must be one of: ${EXAM_TYPES.join(", ")}.`,
      });
    }

    if (
      record.semester !== null &&
      record.semester !== undefined &&
      (typeof record.semester !== "string" ||
        !CANONICAL_SEMESTERS.has(record.semester))
    ) {
      errors.push({
        recordId,
        rule: "schema",
        field: "semester",
        message: `semester "${String(record.semester)}" must be null or canonical ("Semester I" through "Semester VIII").`,
      });
    }

    const expectedNormalizedCode = normalizeCourseCode(record.courseCode);
    if (record.normalizedCourseCode !== expectedNormalizedCode) {
      errors.push({
        recordId,
        rule: "schema",
        field: "normalizedCourseCode",
        message: `normalizedCourseCode "${String(record.normalizedCourseCode)}" does not match courseCode "${String(record.courseCode)}" (expected "${String(expectedNormalizedCode)}").`,
      });
    }

    // Department & courseSlug offerings
    const knownDept = deptBySlug.get(record.department);
    if (!knownDept) {
      errors.push({
        recordId,
        rule: "catalog-offering",
        field: "department",
        message: `department "${String(record.department)}" is not a known department slug in DEPARTMENTS.`,
      });
    }

    if (
      !isNonEmptyString(record.courseSlug) ||
      !VALID_SLUG_RE.test(record.courseSlug)
    ) {
      errors.push({
        recordId,
        rule: "catalog-offering",
        field: "courseSlug",
        message: `courseSlug "${String(record.courseSlug)}" must be a non-empty lowercase hyphenated slug.`,
      });
    } else {
      if (isNonEmptyString(record.course)) {
        const expectedCourseSlug = buildCourseSlug(
          record.course,
          record.courseCode,
        );
        if (record.courseSlug !== expectedCourseSlug) {
          const redactExpected =
            detectPiiKind(expectedCourseSlug) !== null ||
            detectPiiKind(record.course) !== null;
          errors.push({
            recordId,
            rule: "catalog-offering",
            field: "courseSlug",
            message: redactExpected
              ? `courseSlug "${record.courseSlug}" does not match canonical slug (expected value redacted).`
              : `courseSlug "${record.courseSlug}" does not match canonical slug "${expectedCourseSlug}".`,
          });
        }
      }

      if (subjects.length > 0) {
        const matchedSubject =
          subjectBySlug.get(record.courseSlug.toLowerCase()) ??
          (expectedNormalizedCode
            ? subjectByCode.get(expectedNormalizedCode)
            : undefined);

        if (matchedSubject) {
          if (
            knownDept &&
            !matchedSubject.offerings.some(
              (offering) => offering.department === record.department,
            )
          ) {
            errors.push({
              recordId,
              rule: "catalog-offering",
              field: "courseSlug",
              message: `courseSlug "${record.courseSlug}" is in catalog offerings, but not under department "${record.department}".`,
            });
          }
        } else if (requireKnownCourseOffering) {
          errors.push({
            recordId,
            rule: "catalog-offering",
            field: "courseSlug",
            message: `courseSlug "${record.courseSlug}" is not in catalog offerings.`,
          });
        }
      }
    }

    // Completeness
    if (
      typeof record.completeness !== "string" ||
      !VALID_COMPLETENESS.has(record.completeness)
    ) {
      errors.push({
        recordId,
        rule: "completeness",
        field: "completeness",
        message: `completeness "${String(record.completeness)}" must be "Complete" or "Partial".`,
      });
    }

    // Attachment rules
    const attachment = record.attachment;
    const attachmentState = attachment?.state;
    const isRealAvailable =
      record.status === "Real" && attachmentState === "available";

    if (!attachment || typeof attachment !== "object") {
      errors.push({
        recordId,
        rule: "attachment",
        field: "attachment",
        message: "attachment object is required.",
      });
    } else if (
      typeof attachment.state !== "string" ||
      !VALID_ATTACHMENT_STATES.has(attachment.state)
    ) {
      errors.push({
        recordId,
        rule: "attachment",
        field: "attachment.state",
        message: `attachment.state "${String(attachment.state)}" is invalid.`,
      });
    } else {
      if (record.status === "Withdrawn" && attachment.state === "available") {
        errors.push({
          recordId,
          rule: "attachment",
          field: "attachment.state",
          message:
            'Withdrawn records must never have attachment.state set to "available".',
        });
      }

      if (attachment.state === "available" && record.status === "Real") {
        if (attachment.storageKeyVerified !== true) {
          errors.push({
            recordId,
            rule: "attachment",
            field: "attachment.storageKeyVerified",
            message:
              'attachment.state "available" requires attachment.storageKeyVerified === true.',
          });
        }
        if (record.storageKey === null || !isValidStorageKey(record.storageKey)) {
          errors.push({
            recordId,
            rule: "attachment",
            field: "storageKey",
            message:
              'attachment.state "available" requires a valid non-null record-level storageKey.',
          });
        }
        if (
          "storageKey" in attachment &&
          attachment.storageKey !== undefined &&
          attachment.storageKey !== record.storageKey
        ) {
          errors.push({
            recordId,
            rule: "attachment",
            field: "attachment.storageKey",
            message:
              "attachment.storageKey must match record-level storageKey exactly when provided.",
          });
        }
      } else if (
        attachment.storageKey !== undefined &&
        attachment.storageKey !== null
      ) {
        if (!isValidStorageKey(attachment.storageKey)) {
          errors.push({
            recordId,
            rule: "storage-key",
            field: "attachment.storageKey",
            message: "attachment.storageKey is malformed.",
          });
        } else if (
          record.storageKey !== null &&
          attachment.storageKey !== record.storageKey
        ) {
          errors.push({
            recordId,
            rule: "attachment",
            field: "attachment.storageKey",
            message:
              "attachment.storageKey does not match record-level storageKey.",
          });
        }
      }
    }

    // fileSizeBytes
    if (record.fileSizeBytes === null) {
      if (isRealAvailable) {
        errors.push({
          recordId,
          rule: "file-size",
          field: "fileSizeBytes",
          message:
            "fileSizeBytes is required for Real records with an available attachment.",
        });
      }
    } else if (
      typeof record.fileSizeBytes !== "number" ||
      !Number.isInteger(record.fileSizeBytes) ||
      record.fileSizeBytes <= 0
    ) {
      errors.push({
        recordId,
        rule: "file-size",
        field: "fileSizeBytes",
        message: `fileSizeBytes "${String(record.fileSizeBytes)}" must be a positive integer.`,
      });
    } else if (record.fileSizeBytes > MAX_REAL_PAPER_FILE_SIZE_BYTES) {
      errors.push({
        recordId,
        rule: "file-size",
        field: "fileSizeBytes",
        message: `fileSizeBytes (${record.fileSizeBytes}) exceeds the 5 MB limit (${MAX_REAL_PAPER_FILE_SIZE_BYTES} bytes).`,
      });
    }

    // pageCount
    if (record.pageCount === null) {
      if (isRealAvailable) {
        errors.push({
          recordId,
          rule: "page-count",
          field: "pageCount",
          message:
            "pageCount is required for Real records with an available attachment.",
        });
      }
    } else if (
      typeof record.pageCount !== "number" ||
      !Number.isInteger(record.pageCount) ||
      record.pageCount < 1
    ) {
      errors.push({
        recordId,
        rule: "page-count",
        field: "pageCount",
        message: `pageCount "${String(record.pageCount)}" must be a positive integer (>= 1).`,
      });
    }

    // sha256 format & duplicates
    if (record.sha256 === null) {
      if (isRealAvailable) {
        errors.push({
          recordId,
          rule: "sha256",
          field: "sha256",
          message:
            "sha256 is required for Real records with an available attachment.",
        });
      }
    } else if (!isValidSha256(record.sha256)) {
      errors.push({
        recordId,
        rule: "sha256",
        field: "sha256",
        message:
          "sha256 must be a 64-character lowercase hexadecimal digest.",
      });
    } else {
      const existingShaOwner = seenSha256.get(record.sha256);
      if (existingShaOwner !== undefined) {
        errors.push({
          recordId,
          rule: "duplicate-sha256",
          field: "sha256",
          message: `Duplicate sha256 checksum (already used by record "${existingShaOwner}").`,
        });
      } else {
        seenSha256.set(record.sha256, recordId);
      }
    }

    // storageKey format, uniqueness & token consistency
    if (record.storageKey !== null && record.storageKey !== undefined) {
      validateStorageKeyTokens(recordId, record, deptBySlug, errors);
      if (typeof record.storageKey === "string") {
        const normalizedKey = record.storageKey.toLowerCase();
        const existingKeyOwner = seenStorageKeys.get(normalizedKey);
        if (existingKeyOwner !== undefined) {
          errors.push({
            recordId,
            rule: "storage-key",
            field: "storageKey",
            message: `Duplicate storageKey "${record.storageKey}" (already used by record "${existingKeyOwner}").`,
          });
        } else {
          seenStorageKeys.set(normalizedKey, recordId);
        }
      }
    }

    // Duplicate logical key detection (without explicit variant distinction)
    const logicalKey = buildLogicalKey(record);
    const existingLogicalOwner = seenLogicalKeys.get(logicalKey);
    if (existingLogicalOwner !== undefined) {
      errors.push({
        recordId,
        rule: "duplicate-logical-key",
        field: "variant",
        message: `Duplicate logical key with record "${existingLogicalOwner}" (set a distinct "variant" such as "Makeup" or "Set A" if this is a different sitting).`,
      });
    } else {
      seenLogicalKeys.set(logicalKey, recordId);
    }

    // Provenance & fieldConfidence
    validateProvenanceAndConfidence(recordId, record, isRealAvailable, errors);

    // Public free-text PII pattern checks
    validatePublicTextForPii(recordId, record, errors);
  });

  return {
    ok: errors.length === 0,
    checkedCount: records.length,
    errors,
  };
}
