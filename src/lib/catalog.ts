export type ExamType = "Midterm" | "Final";
export type PaperStatus = "Sample" | "Real" | "Withdrawn";

export const PAPER_STATUSES: PaperStatus[] = ["Sample", "Real", "Withdrawn"];

export function isWithdrawnPaper(
  paper: SamplePaper | RealPaperRecord,
): boolean {
  return paper.status === "Withdrawn";
}

/**
 * Returns only visible papers with explicit status "Real" or "Sample".
 * Withdrawn and unrecognized statuses are always excluded.
 */
export function getVisiblePapers(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): SamplePaper[] {
  return papers.filter(
    (paper) => paper.status === "Real" || paper.status === "Sample",
  );
}

export type PaperStatusCounts = {
  real: number;
  sample: number;
  visible: number;
  withdrawn: number;
};

/**
 * Counts papers strictly by explicit status. Withdrawn and unrecognized
 * statuses are never included in `real`, `sample`, or `visible`.
 */
export function getPaperStatusCounts(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): PaperStatusCounts {
  let real = 0;
  let sample = 0;
  let withdrawn = 0;
  for (const paper of papers) {
    if (paper.status === "Real") {
      real += 1;
    } else if (paper.status === "Sample") {
      sample += 1;
    } else if (paper.status === "Withdrawn") {
      withdrawn += 1;
    }
  }
  return { real, sample, visible: real + sample, withdrawn };
}

function pluralizeCount(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Formats an honest status-aware availability phrase for visible UI copy.
 * Examples:
 * - sample only: "12 sample listings" / "1 sample listing"
 * - real only: "12 past papers" / "1 past paper"
 * - mixed: "8 past papers and 4 sample listings"
 * - empty: "No papers available yet"
 */
export function formatAvailabilitySummary(
  papersOrCounts: readonly SamplePaper[] | PaperStatusCounts,
  options?: { qualifier?: string; emptyText?: string; listingNoun?: boolean },
): string {
  const counts = Array.isArray(papersOrCounts)
    ? getPaperStatusCounts(papersOrCounts)
    : (papersOrCounts as PaperStatusCounts);
  const q = options?.qualifier ? `${options.qualifier} ` : "";
  const realSingular = options?.listingNoun
    ? `${q}past paper listing`
    : `${q}past paper`;
  const realPlural = options?.listingNoun
    ? `${q}past paper listings`
    : `${q}past papers`;
  const sampleSingular = `${q}sample listing`;
  const samplePlural = `${q}sample listings`;

  const parts: string[] = [];
  if (counts.real > 0) {
    parts.push(pluralizeCount(counts.real, realSingular, realPlural));
  }
  if (counts.sample > 0) {
    parts.push(pluralizeCount(counts.sample, sampleSingular, samplePlural));
  }
  if (parts.length === 0) {
    return options?.emptyText ?? "No papers available yet";
  }
  return parts.join(" and ");
}

/** Compact count badge label for department cards, rows, and autocomplete. */
export function formatShortCountLabel(
  papersOrCounts: readonly SamplePaper[] | PaperStatusCounts,
): string {
  const counts = Array.isArray(papersOrCounts)
    ? getPaperStatusCounts(papersOrCounts)
    : (papersOrCounts as PaperStatusCounts);
  if (counts.visible === 0) {
    return "0 papers";
  }
  if (counts.real > 0 && counts.sample === 0) {
    return pluralizeCount(counts.real, "paper", "papers");
  }
  if (counts.sample > 0 && counts.real === 0) {
    return `${counts.sample} sample`;
  }
  return `${counts.real} ${counts.real === 1 ? "paper" : "papers"}, ${counts.sample} sample`;
}

/**
 * Formats an honest status-aware match count with correct singular/plural grammar.
 * Examples:
 * - 1 sample -> "1 sample listing matches"
 * - 3 real   -> "3 past papers match"
 * - 1 real + 1 sample -> "1 past paper and 1 sample listing match"
 * - 0 visible -> "0 matching listings"
 */
export function formatMatchCountLabel(
  papersOrCounts: readonly SamplePaper[] | PaperStatusCounts,
): string {
  const counts = Array.isArray(papersOrCounts)
    ? getPaperStatusCounts(papersOrCounts)
    : (papersOrCounts as PaperStatusCounts);
  if (counts.visible === 0) {
    return "0 matching listings";
  }
  const summary = formatAvailabilitySummary(counts);
  return `${summary} ${counts.visible === 1 ? "matches" : "match"}`;
}

/**
 * Explicit typed attachment availability state.
 * Never inferred from free-text `fileStatus`.
 */
export type AttachmentState = "none" | "pending" | "available" | "unavailable";

/**
 * Versioned private R2 object key format:
 * `{institute}/{dept}/{course}/{year}-{exam}-v{version}.pdf`
 * Example: `"imsciences/se/csc-406/2025-midterm-v1.pdf"`
 * Never a public URL or leading-slash path.
 */
export type StorageKey =
  `${string}/${string}/${string}/${string}-v${number}.pdf`;

/** 64-character lowercase hexadecimal SHA-256 digest string. */
export type Sha256Hex = string;

export type PaperCompleteness = "Complete" | "Partial";

export type FieldConfidence = "Verified" | "Corroborated" | "Unknown";

export type ProvenanceSourceType =
  | "student-scan"
  | "student-photo"
  | "department-handout"
  | "official-portal"
  | "digital-original"
  | "other";

export type RealPaperFieldConfidence = {
  courseCode: FieldConfidence;
  semester: FieldConfidence;
  academicTerm: FieldConfidence;
  year: FieldConfidence;
  examType: FieldConfidence;
  teacher: FieldConfidence;
  section: FieldConfidence;
  completeness: FieldConfidence;
};

/**
 * Reserved numeric ID strategy (distinct, stable, never reused):
 * - Sample listings: 1001–1999 (currently 1001–1012 used).
 * - Real papers: 10001 and upward (5+ digits, strictly monotonic, never reused
 *   even after withdrawal so legacy links always resolve safely).
 */
export const SAMPLE_ID_MIN = 1001;
export const SAMPLE_ID_MAX = 1999;
export const REAL_PAPER_ID_MIN = 10001;

const REAL_PAPER_ID_RE = /^[1-9]\d{4,}$/;

/** Validates that an ID belongs to the stable Real paper range (>= 10001). */
export function isValidRealPaperId(id: unknown): id is string {
  if (typeof id !== "string" || !REAL_PAPER_ID_RE.test(id)) {
    return false;
  }
  return Number(id) >= REAL_PAPER_ID_MIN;
}

const STORAGE_KEY_RE =
  /^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*\/(?:19|20|21)\d{2}(?:-[a-z0-9]+)+-v[1-9]\d*\.pdf$/;
const MAX_STORAGE_KEY_LENGTH = 200;

/**
 * Validates that a string is a versioned private R2 object key:
 * - Lowercase alphanumeric hyphenated segments only
 * - Exactly 4 path segments: `{institute}/{dept}/{course}/{year}-{exam}-v{n}.pdf`
 * - Version starts at v1; `.pdf` extension required
 * - Rejects URLs, schemes, leading slashes, query/hash, traversal, encoding, and whitespace
 */
export function isValidStorageKey(value: unknown): value is StorageKey {
  if (typeof value !== "string") return false;
  if (!value || value !== value.trim()) return false;
  if (value.length > MAX_STORAGE_KEY_LENGTH) return false;
  if (
    value.startsWith("/") ||
    value.includes("://") ||
    value.includes("..") ||
    value.includes("//") ||
    value.includes("\\") ||
    value.includes("?") ||
    value.includes("#") ||
    value.includes("%") ||
    /[\s\u0000-\u001f\u007f]/.test(value)
  ) {
    return false;
  }
  return STORAGE_KEY_RE.test(value);
}

const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

/** Validates a 64-character lowercase hexadecimal SHA-256 digest. */
export function isValidSha256(value: unknown): value is Sha256Hex {
  return typeof value === "string" && SHA256_HEX_RE.test(value);
}

export type PaperAttachment = {
  state: AttachmentState;
  /** Legacy/non-R2 metadata reference; never sufficient by itself for "available". */
  reference?: string | null;
  /**
   * Optional versioned private R2 object key. For `RealPaperRecord`, the
   * record-level `storageKey` is authoritative; if present here as well, it
   * must match the record-level key exactly (null or mismatch fails closed).
   */
  storageKey?: StorageKey | null;
  /** True only after the private R2 object key has been verified for availability. */
  storageKeyVerified?: boolean;
};

const VALID_ATTACHMENT_STATES = new Set<AttachmentState>([
  "none",
  "pending",
  "available",
  "unavailable",
]);

/**
 * Known app navigation and metadata routes that must never be treated as
 * attached document references.
 */
const APP_NAVIGATION_SEGMENTS = new Set([
  "about",
  "accessibility",
  "api",
  "apple-icon.png",
  "changelog",
  "contact",
  "contribute",
  "copyright",
  "departments",
  "favicon.ico",
  "feedback",
  "help",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "icon.svg",
  "manifest.webmanifest",
  "offline",
  "opengraph-image",
  "papers",
  "privacy",
  "report",
  "request",
  "robots.txt",
  "saved",
  "search",
  "sitemap.xml",
  "terms",
  "_next",
]);

function isKnownAppNavigationPath(rawPath: string): boolean {
  const withoutQueryOrHash = rawPath.split(/[?#]/)[0] ?? "";
  const collapsed = withoutQueryOrHash.replace(/\/{2,}/g, "/");
  const clean =
    collapsed.length > 1 && collapsed.endsWith("/")
      ? collapsed.slice(0, -1)
      : collapsed;
  if (!clean || clean === "/") return true;
  const firstSegment = clean.slice(1).split("/")[0]?.toLowerCase() ?? "";
  return APP_NAVIGATION_SEGMENTS.has(firstSegment);
}

function isValidInternalFilePath(rawPath: string): boolean {
  if (!rawPath.startsWith("/") || rawPath.startsWith("//")) return false;
  if (rawPath.length < 2) return false;
  if (rawPath.includes("..")) return false;
  const pathWithoutQueryOrHash = rawPath.split(/[?#]/)[0] ?? "";
  if (pathWithoutQueryOrHash.length < 2) return false;
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathWithoutQueryOrHash);
  } catch {
    return false;
  }
  if (decodedPath.includes("..")) return false;
  const decodedPathOnly = decodedPath.split(/[?#]/)[0] ?? "";
  if (decodedPathOnly.length < 2) return false;
  if (isKnownAppNavigationPath(decodedPathOnly)) return false;
  return true;
}

/**
 * Validates that a file reference is a safe non-navigation internal relative path
 * (not "//", no traversal, no whitespace/control chars) or a strict https:// URL
 * with a non-root path. Same-origin absolute URLs are normalized to their pathname
 * and validated with the exact same internal path rules. Syntactic validity does
 * NOT imply a verified or publicly accessible document.
 */
export function isValidFileReference(reference: unknown): reference is string {
  if (typeof reference !== "string") return false;
  const trimmed = reference.trim();
  if (!trimmed) return false;
  if (trimmed === "#" || /^(\s*|none|n\/a|na|null|undefined|todo|pending|tbd)$/i.test(trimmed)) {
    return false;
  }
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return false;

  if (trimmed.startsWith("/")) {
    return isValidInternalFilePath(trimmed);
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || !parsed.hostname) return false;
    const siteOrigin = new URL(LIVE_URL).origin;
    if (parsed.origin === siteOrigin) {
      return isValidInternalFilePath(parsed.pathname);
    }
    const cleanPath = parsed.pathname.replace(/\/+$/g, "");
    return cleanPath.length > 0;
  } catch {
    return false;
  }
}

/**
 * Derives the authoritative typed attachment state for a paper.
 * Fails closed:
 * - Withdrawn papers are always "unavailable".
 * - Sample papers and unrecognized statuses can never expose files ("none").
 * - Missing, malformed, or unknown attachment metadata defaults to "unavailable".
 * - "available" requires Real status + storageKeyVerified === true + a valid
 *   private R2 storageKey. For `RealPaperRecord` (when `"storageKey" in paper`),
 *   the record-level `storageKey` is authoritative: null/invalid fails closed
 *   even if `attachment.storageKey` is valid and verified, and a null or
 *   mismatched `attachment.storageKey` also fails closed. Backward-compatible
 *   fixtures without a record-level `storageKey` property may still supply a
 *   verified valid `attachment.storageKey`.
 *   Legacy `reference` paths and free-text `fileStatus` never enable availability.
 */
export function getAttachmentState(
  paper: SamplePaper | RealPaperRecord,
): AttachmentState {
  if (isWithdrawnPaper(paper)) {
    return "unavailable";
  }
  if (paper.status !== "Real") {
    return "none";
  }
  const attachment = paper.attachment;
  if (!attachment || typeof attachment !== "object") {
    return "unavailable";
  }
  if (
    typeof attachment.state !== "string" ||
    !VALID_ATTACHMENT_STATES.has(attachment.state as AttachmentState)
  ) {
    return "unavailable";
  }
  if (attachment.state === "available") {
    if (attachment.storageKeyVerified !== true) {
      return "unavailable";
    }
    const hasRecordStorageKey = "storageKey" in paper;
    const recordStorageKey = hasRecordStorageKey ? paper.storageKey : undefined;
    const hasAttachmentStorageKey = "storageKey" in attachment;
    const attachmentStorageKey = attachment.storageKey;

    if (hasRecordStorageKey) {
      if (recordStorageKey === null || !isValidStorageKey(recordStorageKey)) {
        return "unavailable";
      }
      if (hasAttachmentStorageKey && attachmentStorageKey !== undefined) {
        if (
          attachmentStorageKey === null ||
          attachmentStorageKey !== recordStorageKey
        ) {
          return "unavailable";
        }
      }
      return "available";
    }

    if (
      attachmentStorageKey === null ||
      !isValidStorageKey(attachmentStorageKey)
    ) {
      return "unavailable";
    }
    return "available";
  }
  return attachment.state;
}

/**
 * Reports file availability strictly from the explicit typed attachment state
 * and verified private R2 storageKey. Never infers availability from free-text
 * `fileStatus`, legacy `reference`, or `status === "Real"`.
 */
export function hasAttachedFile(paper: SamplePaper | RealPaperRecord): boolean {
  return getAttachmentState(paper) === "available";
}

/**
 * Public-safe projection of a Real paper's availability check that reads
 * `fileAccess` first when present so UI text never contradicts live buttons.
 * Falls back to `getAttachmentState()` for raw server-only records.
 */
export function getPaperFileAvailabilityText(
  paper: SamplePaper | RealPaperRecord | PublicPaper,
): string {
  if (isWithdrawnPaper(paper)) {
    return "Unavailable (withdrawn)";
  }
  if (paper.status !== "Real") {
    return "No file attached yet (sample listing)";
  }
  if ("fileAccess" in paper && paper.fileAccess) {
    const access = paper.fileAccess;
    if (access.state === "available") {
      return getValidatedPaperFileAccess(paper) !== null
        ? "PDF available"
        : "File unavailable";
    }
    if (access.state === "pending") {
      return "File pending review";
    }
    if (access.state === "none") {
      return "No file attached yet";
    }
    return "File unavailable";
  }
  const state = getAttachmentState(paper as SamplePaper | RealPaperRecord);
  if (state === "available") {
    return "File reference recorded";
  }
  if (state === "pending") {
    return "File pending review";
  }
  if (state === "none") {
    return "No file attached yet";
  }
  return "File unavailable";
}

/**
 * Formats a PDF byte size for compact UI display (e.g. "240 KB", "1.4 MB").
 * Returns null for missing, non-finite, or non-positive values.
 */
export function formatFileSizeBytes(
  bytes: number | null | undefined,
): string | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    const kb = Math.round(bytes / 1024);
    if (kb >= 1024) {
      return "1.0 MB";
    }
    return `${kb} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Formats a verified page count (e.g. "1 page", "4 pages").
 * Returns null for missing, non-integer, or non-positive values.
 */
export function formatPageCount(
  pageCount: number | null | undefined,
): string | null {
  if (
    typeof pageCount !== "number" ||
    !Number.isInteger(pageCount) ||
    pageCount <= 0
  ) {
    return null;
  }
  return `${pageCount} ${pageCount === 1 ? "page" : "pages"}`;
}

/**
 * Builds the compact PDF metadata line (e.g. "PDF · 4 pages · 240 KB · Complete"),
 * omitting null or invalid optional fields.
 */
export function formatPaperFileMeta(paper: {
  pageCount?: number | null;
  fileSizeBytes?: number | null;
  completeness?: PaperCompleteness | null;
}): string {
  const parts: string[] = ["PDF"];
  const pages = formatPageCount(paper.pageCount);
  if (pages) parts.push(pages);
  const size = formatFileSizeBytes(paper.fileSizeBytes);
  if (size) parts.push(size);
  if (paper.completeness === "Complete" || paper.completeness === "Partial") {
    parts.push(paper.completeness);
  }
  return parts.join(" · ");
}

export type RelatedPaperGroup =
  | "same-subject-exam"
  | "same-subject"
  | "other-department"
  | "same-semester"
  | "same-department";

export type RelatedPaperItem = {
  paper: SamplePaper;
  reason: RelatedPaperGroup;
  isBroader: boolean;
};

/**
 * Deterministic related-paper ranking for paper detail pages:
 * 1. Same dept + subject + exam (different year, or same-year variant/section/term)
 * 2. Same dept + subject, different exam
 * 3. Same subject in another department (matched by courseCode, courseSlug, or name; same exam first)
 * 4. Same dept + semester, different subject (marked isBroader: true; same exam first)
 * 5. Same dept, different subject and semester (marked isBroader: true; same exam & closer semester first)
 *
 * Excludes current paper, withdrawn papers, and duplicates. Within each tier,
 * prefers Real over Sample, then relevant tier tie-breakers, newest year, and deterministic ID order.
 */
export function getRelatedPapers(
  currentPaper: SamplePaper,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
  limit = 4,
): RelatedPaperItem[] {
  if (limit <= 0) return [];
  const visible = getVisiblePapers(papers);
  const seenIds = new Set<string>([currentPaper.id]);

  const currentCourseLower = currentPaper.course.trim().toLowerCase();
  const sameSubject = (candidate: SamplePaper): boolean => {
    if (
      currentPaper.normalizedCourseCode &&
      candidate.normalizedCourseCode &&
      currentPaper.normalizedCourseCode === candidate.normalizedCourseCode
    ) {
      return true;
    }
    if (candidate.courseSlug === currentPaper.courseSlug) {
      return true;
    }
    return (
      currentCourseLower.length > 0 &&
      candidate.course.trim().toLowerCase() === currentCourseLower
    );
  };

  const currentSemNumber = getSemesterByValue(currentPaper.semester ?? "")?.number ?? null;
  const semesterDistance = (candidate: SamplePaper): number => {
    if (currentSemNumber === null) return 99;
    const candNum = getSemesterByValue(candidate.semester ?? "")?.number ?? null;
    if (candNum === null) return 99;
    return Math.abs(candNum - currentSemNumber);
  };

  const sortTier = (
    items: SamplePaper[],
    options?: { preferSameExam?: boolean; preferCloserSemester?: boolean },
  ): SamplePaper[] => {
    return [...items].sort((a, b) => {
      const aReal = a.status === "Real" ? 0 : 1;
      const bReal = b.status === "Real" ? 0 : 1;
      if (aReal !== bReal) return aReal - bReal;
      if (options?.preferSameExam) {
        const aSameExam = a.examType === currentPaper.examType ? 0 : 1;
        const bSameExam = b.examType === currentPaper.examType ? 0 : 1;
        if (aSameExam !== bSameExam) return aSameExam - bSameExam;
      }
      if (options?.preferCloserSemester) {
        const distDiff = semesterDistance(a) - semesterDistance(b);
        if (distDiff !== 0) return distDiff;
      }
      if (b.year !== a.year) return b.year - a.year;
      const byCourse = a.course.localeCompare(b.course);
      if (byCourse !== 0) return byCourse;
      if (a.examType !== b.examType) return a.examType.localeCompare(b.examType);
      return a.id.localeCompare(b.id);
    });
  };

  const tier1: SamplePaper[] = [];
  const tier2: SamplePaper[] = [];
  const tier3: SamplePaper[] = [];
  const tier4: SamplePaper[] = [];
  const tier5: SamplePaper[] = [];

  const currentSemester = formatSemester(currentPaper.semester);
  const hasRecordedSemester = Boolean(
    currentPaper.semester && currentPaper.semester.trim(),
  );

  for (const candidate of visible) {
    if (seenIds.has(candidate.id)) continue;
    const isSameDept = candidate.department === currentPaper.department;
    const isSameSubj = sameSubject(candidate);

    if (isSameDept && isSameSubj && candidate.examType === currentPaper.examType) {
      tier1.push(candidate);
    } else if (isSameDept && isSameSubj && candidate.examType !== currentPaper.examType) {
      tier2.push(candidate);
    } else if (!isSameDept && isSameSubj) {
      tier3.push(candidate);
    } else if (
      isSameDept &&
      !isSameSubj &&
      hasRecordedSemester &&
      formatSemester(candidate.semester) === currentSemester
    ) {
      tier4.push(candidate);
    } else if (isSameDept && !isSameSubj) {
      tier5.push(candidate);
    }
  }

  const orderedTiers: Array<{
    reason: RelatedPaperGroup;
    isBroader: boolean;
    items: SamplePaper[];
  }> = [
    { reason: "same-subject-exam", isBroader: false, items: sortTier(tier1) },
    { reason: "same-subject", isBroader: false, items: sortTier(tier2) },
    {
      reason: "other-department",
      isBroader: false,
      items: sortTier(tier3, { preferSameExam: true }),
    },
    {
      reason: "same-semester",
      isBroader: true,
      items: sortTier(tier4, { preferSameExam: true }),
    },
    {
      reason: "same-department",
      isBroader: true,
      items: sortTier(tier5, { preferSameExam: true, preferCloserSemester: true }),
    },
  ];

  const results: RelatedPaperItem[] = [];
  for (const tier of orderedTiers) {
    for (const item of tier.items) {
      if (results.length >= limit) {
        return results;
      }
      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      results.push({ paper: item, reason: tier.reason, isBroader: tier.isBroader });
    }
  }

  return results;
}

export const UNIDENTIFIED_TEACHER = "Unidentified";

/**
 * Verified teacher alias mappings (normalized alias -> canonical name).
 * Intentionally empty until verified instructor names are recorded.
 */
export const TEACHER_ALIASES: Record<string, string> = {};

export type SubjectOffering = {
  department: string;
  semester: string;
};

export type Subject = {
  slug: string;
  name: string;
  courseCode: string | null;
  normalizedCourseCode: string | null;
  aliases: string[];
  offerings: SubjectOffering[];
};

export type Department = {
  slug: string;
  name: string;
  aliases: string[];
};

export type SemesterDefinition = {
  slug: string;
  label: string;
  shortLabel: string;
  number: number;
  aliases: string[];
};

export type PaperProvenance = {
  source: string;
  recordedDate: string;
  verification: string;
};

/**
 * Extended provenance metadata for internal server-only Real paper records.
 * Keeps `source`, `recordedDate`, and `verification` compatible with public views.
 */
export type RealPaperProvenance = PaperProvenance & {
  sourceType: ProvenanceSourceType;
  /** ISO date (YYYY-MM-DD) when the raw paper was collected. */
  collectedDate: string;
  cleanedBy: string | null;
  verifiedBy: string | null;
  /** ISO date (YYYY-MM-DD) when metadata and file were verified; null if unverified. */
  verifiedDate: string | null;
  confidenceNotes: string | null;
  fieldConfidence: RealPaperFieldConfidence;
};

export type SamplePaper = {
  /** Stable flat ID (numeric string) used in URLs and local storage. */
  id: string;
  /** Former descriptive ID kept for seamless legacy migration/redirects. */
  legacyId: string;
  /** Human-readable URL slug paired after the flat ID: /papers/{id}-{slug}. */
  slug: string;
  institute: string;
  title: string;
  /** Department slug matching DEPARTMENTS[].slug. */
  department: string;
  /** Official course code if recorded; null when unknown (never guessed). */
  courseCode: string | null;
  /** Normalized alphanumeric uppercase course code for matching (CS-201 == CS201). */
  normalizedCourseCode: string | null;
  /** Course title. */
  course: string;
  /** Stable URL slug for course route (/departments/{dept}/courses/{courseSlug}). */
  courseSlug: string;
  /** Known short names or abbreviations for search matching. */
  courseAliases: string[];
  /** Semester label (e.g. "Semester III"); null when unknown ("Not recorded"). */
  semester: string | null;
  year: number;
  /** Academic term/session label only if recorded (e.g. "Fall 2025"); null otherwise. */
  academicTerm: string | null;
  examType: ExamType;
  /** Teacher/instructor name only if printed/recorded; null otherwise (per-paper record). */
  teacher: string | null;
  /** Section or group only if printed/recorded (e.g. "Section A"); null otherwise. */
  section: string | null;
  status: PaperStatus;
  provenance: PaperProvenance;
  /** Deterministic insertion index for honest "Recently added" sorting. */
  addedOrder: number;
  topics: string[];
  /** Optional completeness indicator for Real paper records. */
  completeness?: PaperCompleteness;
  /** Optional variant label distinguishing duplicate exam slots (e.g. "Makeup", "Set A"). */
  variant?: string | null;
  /** Optional verified page count for Real paper records. */
  pageCount?: number | null;
  /** Optional PDF byte size for Real paper records. */
  fileSizeBytes?: number | null;
  /** Optional lowercase 64-char hex SHA-256 checksum for Real paper records. */
  sha256?: Sha256Hex | null;
  /** Explicit typed attachment availability state (authoritative; never inferred from fileStatus). */
  attachment?: PaperAttachment;
  /** Descriptive copy only; never used to enable file access or downloads. */
  fileStatus: string;
  sourceStatus: string;
  solutionsStatus: string;
  updatedStatus: string;
};

/**
 * Full server-only schema for Real (and withdrawn Real) past paper records.
 * `withdrawnReason`, `storageKey`, and extended provenance stay server-side
 * and must be stripped via `toPublicPaper()` before reaching client code.
 */
export type RealPaperRecord = Omit<SamplePaper, "status" | "provenance"> & {
  status: "Real" | "Withdrawn";
  completeness: PaperCompleteness;
  pageCount: number | null;
  fileSizeBytes: number | null;
  sha256: Sha256Hex | null;
  /** Versioned private R2 object key; null if metadata-only (no file yet). */
  storageKey: StorageKey | null;
  /**
   * Optional distinguishing label for duplicate exam slots in the same
   * course/year/exam (e.g. "Makeup", "Set A", "Set B"). Null or omitted for
   * standard single-sitting papers.
   */
  variant?: string | null;
  provenance: RealPaperProvenance;
  /** Internal-only moderation/withdrawal reason. Never expose publicly. */
  withdrawnReason?: string | null;
};

/** Public-safe attachment metadata: never carries `storageKey`, `storageKeyVerified`, or raw references. */
export type PublicAttachment = {
  state: AttachmentState;
  reference: null;
};

/**
 * Public file-access discriminated union for Step 5A.4 proxied R2 routes.
 * - `available` requires both `viewUrl` and `downloadUrl` strings.
 * - All other states (`none`, `pending`, `unavailable`) force both URLs to `null`.
 */
export type PaperFileAccess =
  | {
      state: "available";
      viewUrl: string;
      downloadUrl: string;
    }
  | {
      state: "none" | "pending" | "unavailable";
      viewUrl: null;
      downloadUrl: null;
    };

/** Backward-compatible alias for `PaperFileAccess`. */
export type PublicFileAccess = PaperFileAccess;

export type ToPublicPaperOptions = {
  /**
   * Server-side flag (typically `isR2Configured()`). Defaults to `false` so
   * public projections fail closed when omitted.
   */
  fileDeliveryEnabled?: boolean;
};

const PAPER_FILE_VIEW_URL_RE = /^\/api\/papers\/([1-9]\d{4,})\/file$/;
const PAPER_FILE_DOWNLOAD_URL_RE =
  /^\/api\/papers\/([1-9]\d{4,})\/file\?download=1$/;

/**
 * Validates that a rendered PDF link matches the exact same-origin file route
 * format and references a valid Real paper ID (>= 10001).
 */
export function isSafePaperFileUrl(
  url: unknown,
  kind: "view" | "download",
): url is string {
  if (typeof url !== "string") return false;
  const match = (
    kind === "download" ? PAPER_FILE_DOWNLOAD_URL_RE : PAPER_FILE_VIEW_URL_RE
  ).exec(url);
  return match !== null && isValidRealPaperId(match[1]);
}

/**
 * Returns validated `{ viewUrl, downloadUrl }` only when a Real paper has
 * `fileAccess.state === "available"` and both URLs pass strict regex checks
 * matching `paper.id`. Fails closed (`null`) for every other case.
 */
export function getValidatedPaperFileAccess(paper: {
  id: string;
  status: PaperStatus;
  fileAccess?: PaperFileAccess;
}): { viewUrl: string; downloadUrl: string } | null {
  if (paper.status !== "Real") return null;
  if (!isValidRealPaperId(paper.id)) return null;
  const access = paper.fileAccess;
  if (!access || access.state !== "available") return null;
  if (
    !isSafePaperFileUrl(access.viewUrl, "view") ||
    !isSafePaperFileUrl(access.downloadUrl, "download")
  ) {
    return null;
  }
  const viewId = PAPER_FILE_VIEW_URL_RE.exec(access.viewUrl)?.[1];
  const downloadId = PAPER_FILE_DOWNLOAD_URL_RE.exec(access.downloadUrl)?.[1];
  if (!viewId || !downloadId || viewId !== paper.id || downloadId !== paper.id) {
    return null;
  }
  return { viewUrl: access.viewUrl, downloadUrl: access.downloadUrl };
}

/**
 * Public-safe projection guaranteed to omit `withdrawnReason` and private R2
 * `storageKey`. Narrowing `attachment` prevents an un-projected
 * `RealPaperRecord` from cleanly satisfying `PublicPaper`.
 */
export type PublicPaper = Omit<SamplePaper, "attachment"> & {
  attachment?: PublicAttachment;
  fileAccess?: PaperFileAccess;
};

/**
 * Projects a SamplePaper or internal RealPaperRecord into a public-safe object:
 * - Never includes `withdrawnReason`
 * - Never includes private R2 `storageKey` or `storageKeyVerified`
 * - Never leaks internal provenance fields (`confidenceNotes`, `cleanedBy`, `verifiedBy`, etc.)
 * - `fileDeliveryEnabled` defaults strictly to `false`
 * - Builds `/api/papers/{id}/file` URLs ONLY when `status === "Real"`,
 *   `isValidRealPaperId(paper.id)`, `getAttachmentState(paper) === "available"`,
 *   and `fileDeliveryEnabled === true`
 * - Verified Real papers with `fileDeliveryEnabled !== true` fail closed to
 *   `unavailable` with `null` URLs
 */
export function toPublicPaper(
  paper: SamplePaper | RealPaperRecord,
  options?: ToPublicPaperOptions,
): PublicPaper {
  const fileDeliveryEnabled = options?.fileDeliveryEnabled === true;
  const derivedState = getAttachmentState(paper);
  const canExposeFile =
    fileDeliveryEnabled &&
    paper.status === "Real" &&
    isValidRealPaperId(paper.id) &&
    derivedState === "available";

  const publicFileAccess: PaperFileAccess = canExposeFile
    ? {
        state: "available",
        viewUrl: `/api/papers/${paper.id}/file`,
        downloadUrl: `/api/papers/${paper.id}/file?download=1`,
      }
    : {
        state: derivedState === "available" ? "unavailable" : derivedState,
        viewUrl: null,
        downloadUrl: null,
      };

  const publicAttachment: PublicAttachment = {
    state: publicFileAccess.state,
    reference: null,
  };
  const base: PublicPaper = {
    id: paper.id,
    legacyId: paper.legacyId,
    slug: paper.slug,
    // Keep public UI university-independent while preserving raw catalog keys.
    institute: "",
    title: paper.title,
    department: paper.department,
    courseCode: paper.courseCode,
    normalizedCourseCode: paper.normalizedCourseCode,
    course: paper.course,
    courseSlug: paper.courseSlug,
    courseAliases: [...paper.courseAliases],
    semester: paper.semester,
    year: paper.year,
    academicTerm: paper.academicTerm,
    examType: paper.examType,
    teacher: paper.teacher,
    section: paper.section,
    status: paper.status,
    provenance: {
      source: paper.provenance.source,
      recordedDate: paper.provenance.recordedDate,
      verification: paper.provenance.verification,
    },
    addedOrder: paper.addedOrder,
    topics: [...paper.topics],
    attachment: publicAttachment,
    fileAccess: publicFileAccess,
    fileStatus: paper.fileStatus,
    sourceStatus: paper.sourceStatus,
    solutionsStatus: paper.solutionsStatus,
    updatedStatus: paper.updatedStatus,
  };
  if (paper.completeness !== undefined) {
    base.completeness = paper.completeness;
  }
  if (paper.pageCount !== undefined) {
    base.pageCount = paper.pageCount;
  }
  if (paper.fileSizeBytes !== undefined) {
    base.fileSizeBytes = paper.fileSizeBytes;
  }
  if (paper.sha256 !== undefined) {
    base.sha256 = paper.sha256;
  }
  if (paper.variant !== undefined) {
    base.variant = paper.variant;
  }
  return base;
}

export type CourseSummary = {
  courseSlug: string;
  course: string;
  courseCode: string | null;
  normalizedCourseCode: string | null;
  courseAliases: string[];
  department: string;
  count: number;
  midtermCount: number;
  finalCount: number;
  years: number[];
  semesters: string[];
};

export type CoverageCounts = {
  total: number;
  midterm: number;
  final: number;
  courses: number;
  years: number[];
};

export const SITE_NAME = "Purana Parcha";
export const SITE_TAGLINE = "University past papers, department by department.";
export const INDEPENDENCE_NOTICE =
  "Purana Parcha is a student-built archive. Not officially affiliated with any institute.";
export const CONTACT_EMAIL = "puranaparcha@gmail.com";
export const LIVE_URL = "https://puranaparcha.vercel.app";
export const GITHUB_REPO_URL = "https://github.com/ahmedorakzai18/puranaparcha";
export const LAST_UPDATED_DATE = "23 December 2026";
export const LAST_UPDATED_ISO = "2026-12-23";

export const PREVIEW_INSTITUTE = "IMSciences Peshawar";
export const PREVIEW_DEPARTMENT_SLUG = "software-engineering";
export const PREVIEW_SEMESTER = "Semester III";
export const PREVIEW_SEMESTER_SLUG = "semester-3";
export const UNKNOWN_SEMESTER_LABEL = "Not recorded";

export const EXAM_TYPES: ExamType[] = ["Midterm", "Final"];

/** Standard 8-semester structure for future department/semester coverage. */
export const STANDARD_SEMESTERS: SemesterDefinition[] = [
  {
    slug: "semester-1",
    label: "Semester I",
    shortLabel: "Sem I",
    number: 1,
    aliases: ["sem 1", "sem i", "1st semester", "first semester", "semester 1", "s1"],
  },
  {
    slug: "semester-2",
    label: "Semester II",
    shortLabel: "Sem II",
    number: 2,
    aliases: ["sem 2", "sem ii", "2nd semester", "second semester", "semester 2", "s2"],
  },
  {
    slug: "semester-3",
    label: "Semester III",
    shortLabel: "Sem III",
    number: 3,
    aliases: ["sem 3", "sem iii", "3rd semester", "third semester", "semester 3", "s3"],
  },
  {
    slug: "semester-4",
    label: "Semester IV",
    shortLabel: "Sem IV",
    number: 4,
    aliases: ["sem 4", "sem iv", "4th semester", "fourth semester", "semester 4", "s4"],
  },
  {
    slug: "semester-5",
    label: "Semester V",
    shortLabel: "Sem V",
    number: 5,
    aliases: ["sem 5", "sem v", "5th semester", "fifth semester", "semester 5", "s5"],
  },
  {
    slug: "semester-6",
    label: "Semester VI",
    shortLabel: "Sem VI",
    number: 6,
    aliases: ["sem 6", "sem vi", "6th semester", "sixth semester", "semester 6", "s6"],
  },
  {
    slug: "semester-7",
    label: "Semester VII",
    shortLabel: "Sem VII",
    number: 7,
    aliases: ["sem 7", "sem vii", "7th semester", "seventh semester", "semester 7", "s7"],
  },
  {
    slug: "semester-8",
    label: "Semester VIII",
    shortLabel: "Sem VIII",
    number: 8,
    aliases: ["sem 8", "sem viii", "8th semester", "eighth semester", "semester 8", "s8"],
  },
];

export function mailtoHref(subject: string, body?: string): string {
  const query = [
    `subject=${encodeURIComponent(subject)}`,
    body ? `body=${encodeURIComponent(body)}` : "",
  ]
    .filter(Boolean)
    .join("&");
  return `mailto:${CONTACT_EMAIL}?${query}`;
}

export function gmailComposeHref(subject: string, body?: string): string {
  const query = [
    "view=cm",
    "fs=1",
    `to=${encodeURIComponent(CONTACT_EMAIL)}`,
    `su=${encodeURIComponent(subject)}`,
    body ? `body=${encodeURIComponent(body)}` : "",
  ]
    .filter(Boolean)
    .join("&");
  return `https://mail.google.com/mail/?${query}`;
}

export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Normalizes a course code so formats like "CS-201", "cs 201", and "CS201"
 * compare equal. Returns null for empty strings.
 */
export function normalizeCourseCode(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const cleaned = value.replace(/[^a-z0-9]/gi, "").toUpperCase();
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Builds the canonical course slug. Uses code + title when a code is recorded;
 * otherwise uses the title slug so unknown codes are never invented.
 */
export function buildCourseSlug(course: string, courseCode: string | null): string {
  return courseCode ? slugify(`${courseCode}-${course}`) : slugify(course);
}

/** 13 departments listed strictly alphabetically. */
export const DEPARTMENTS: Department[] = [
  {
    slug: "accounting-finance",
    name: "Accounting & Finance",
    aliases: ["accounting", "finance", "af", "acc", "accounting and finance"],
  },
  {
    slug: "artificial-intelligence",
    name: "Artificial Intelligence",
    aliases: ["ai", "bsai", "machine learning"],
  },
  {
    slug: "business-administration",
    name: "Business Administration (BBA)",
    aliases: ["bba", "business", "business administration"],
  },
  {
    slug: "business-analytics",
    name: "Business Analytics",
    aliases: ["ba", "analytics", "bsba"],
  },
  {
    slug: "computer-science",
    name: "Computer Science",
    aliases: ["cs", "bscs", "computing"],
  },
  {
    slug: "cyber-security",
    name: "Cyber Security",
    aliases: ["cyber", "cybersecurity", "cys", "bscys", "infosec"],
  },
  {
    slug: "data-science",
    name: "Data Science",
    aliases: ["ds", "bsds"],
  },
  {
    slug: "economics",
    name: "Economics",
    aliases: ["econ", "eco"],
  },
  {
    slug: "english",
    name: "English",
    aliases: ["eng", "literature", "linguistics"],
  },
  {
    slug: "hospitality-tourism",
    name: "Hospitality & Tourism",
    aliases: ["hospitality", "tourism", "htm", "hospitality and tourism"],
  },
  {
    slug: "psychology",
    name: "Psychology",
    aliases: ["psych", "psy"],
  },
  {
    slug: "social-sciences",
    name: "Social Sciences",
    aliases: ["social science", "sociology", "ss"],
  },
  {
    slug: "software-engineering",
    name: "Software Engineering",
    aliases: ["se", "bsse", "software"],
  },
];

const LEGACY_DEPARTMENT_SLUGS: Record<string, string> = {
  accounting: "accounting-finance",
  "accounting-and-finance": "accounting-finance",
  bba: "business-administration",
  "hospitality-and-tourism": "hospitality-tourism",
};

const NO_FILE = "No file attached yet";
const NO_SOURCE = "No source recorded (sample entry)";
const NO_SOLUTIONS = "No solutions";
const NO_DATE = "Not recorded (preview sample)";

const BASE_PROVENANCE: PaperProvenance = {
  source: NO_SOURCE,
  recordedDate: NO_DATE,
  verification: "Unverified sample placeholder",
};

function makeSamplePaper(input: {
  id: string;
  legacyId: string;
  title: string;
  course: string;
  courseAliases: string[];
  year: number;
  examType: ExamType;
  addedOrder: number;
  topics: string[];
  courseCode?: string | null;
  teacher?: string | null;
  section?: string | null;
  academicTerm?: string | null;
  department?: string;
  semester?: string | null;
  institute?: string;
}): SamplePaper {
  const courseCode = input.courseCode ?? null;
  return {
    id: input.id,
    legacyId: input.legacyId,
    slug: slugify(`${input.course}-${input.examType}-${input.year}`),
    institute: input.institute ?? PREVIEW_INSTITUTE,
    title: input.title,
    department: input.department ?? PREVIEW_DEPARTMENT_SLUG,
    courseCode,
    normalizedCourseCode: normalizeCourseCode(courseCode),
    course: input.course,
    courseSlug: buildCourseSlug(input.course, courseCode),
    courseAliases: input.courseAliases,
    semester: input.semester === undefined ? PREVIEW_SEMESTER : input.semester,
    year: input.year,
    academicTerm: input.academicTerm ?? null,
    examType: input.examType,
    teacher: input.teacher ?? null,
    section: input.section ?? null,
    status: "Sample",
    provenance: BASE_PROVENANCE,
    addedOrder: input.addedOrder,
    topics: input.topics,
    attachment: { state: "none", reference: null },
    fileStatus: NO_FILE,
    sourceStatus: NO_SOURCE,
    solutionsStatus: NO_SOLUTIONS,
    updatedStatus: NO_DATE,
  };
}

/**
 * 12 clearly labelled sample listings.
 * Course codes and teachers are intentionally null ("Not recorded") because no
 * verified course codes or instructor names exist in the repository yet.
 */
export const SAMPLE_PAPERS: SamplePaper[] = [
  makeSamplePaper({
    id: "1001",
    legacyId: "discrete-midterm-2025",
    title: "Discrete Structures Midterm Sample",
    course: "Discrete Structures",
    courseAliases: ["discrete", "discrete math", "dm"],
    year: 2025,
    examType: "Midterm",
    addedOrder: 1,
    topics: ["logic", "propositions", "proofs", "sets", "relations"],
  }),
  makeSamplePaper({
    id: "1002",
    legacyId: "discrete-final-2025",
    title: "Discrete Structures Final Sample",
    course: "Discrete Structures",
    courseAliases: ["discrete", "discrete math", "dm"],
    year: 2025,
    examType: "Final",
    addedOrder: 2,
    topics: ["induction", "combinatorics", "graphs", "trees", "counting"],
  }),
  makeSamplePaper({
    id: "1003",
    legacyId: "ds-midterm-2025",
    title: "Data Structures Midterm Sample",
    course: "Data Structures",
    courseAliases: ["dsa", "ds", "data structures and algorithms"],
    year: 2025,
    examType: "Midterm",
    addedOrder: 3,
    topics: ["arrays", "linked lists", "stacks", "queues", "complexity"],
  }),
  makeSamplePaper({
    id: "1004",
    legacyId: "ds-final-2024",
    title: "Data Structures Final Sample",
    course: "Data Structures",
    courseAliases: ["dsa", "ds", "data structures and algorithms"],
    year: 2024,
    examType: "Final",
    addedOrder: 4,
    topics: ["trees", "bst", "heaps", "hashing", "sorting", "graphs"],
  }),
  makeSamplePaper({
    id: "1005",
    legacyId: "os-midterm-2025",
    title: "Operating Systems Midterm Sample",
    course: "Operating Systems",
    courseAliases: ["os"],
    year: 2025,
    examType: "Midterm",
    addedOrder: 5,
    topics: ["processes", "threads", "cpu scheduling", "synchronization"],
  }),
  makeSamplePaper({
    id: "1006",
    legacyId: "os-final-2025",
    title: "Operating Systems Final Sample",
    course: "Operating Systems",
    courseAliases: ["os"],
    year: 2025,
    examType: "Final",
    addedOrder: 6,
    topics: ["deadlocks", "memory", "paging", "virtual memory", "files"],
  }),
  makeSamplePaper({
    id: "1007",
    legacyId: "dld-midterm-2025",
    title: "Digital Logic Design Midterm Sample",
    course: "Digital Logic Design",
    courseAliases: ["dld", "logic design"],
    year: 2025,
    examType: "Midterm",
    addedOrder: 7,
    topics: ["boolean algebra", "logic gates", "k-map", "number systems"],
  }),
  makeSamplePaper({
    id: "1008",
    legacyId: "dld-final-2024",
    title: "Digital Logic Design Final Sample",
    course: "Digital Logic Design",
    courseAliases: ["dld", "logic design"],
    year: 2024,
    examType: "Final",
    addedOrder: 8,
    topics: ["flip-flops", "counters", "registers", "multiplexers"],
  }),
  makeSamplePaper({
    id: "1009",
    legacyId: "mvc-midterm-2025",
    title: "Multivariable Calculus Midterm Sample",
    course: "Multivariable Calculus",
    courseAliases: ["mvc", "calculus", "calc 3", "cal 3"],
    year: 2025,
    examType: "Midterm",
    addedOrder: 9,
    topics: ["vectors", "partial derivatives", "gradients", "limits"],
  }),
  makeSamplePaper({
    id: "1010",
    legacyId: "mvc-final-2025",
    title: "Multivariable Calculus Final Sample",
    course: "Multivariable Calculus",
    courseAliases: ["mvc", "calculus", "calc 3", "cal 3"],
    year: 2025,
    examType: "Final",
    addedOrder: 10,
    topics: ["multiple integrals", "jacobian", "vector fields", "divergence"],
  }),
  makeSamplePaper({
    id: "1011",
    legacyId: "civics-midterm-2025",
    title: "Civics and Community Engagement Midterm Sample",
    course: "Civics and Community Engagement",
    courseAliases: ["civics", "cce", "community engagement"],
    year: 2025,
    examType: "Midterm",
    addedOrder: 11,
    topics: ["citizenship", "ethics", "constitution", "rights", "community"],
  }),
  makeSamplePaper({
    id: "1012",
    legacyId: "civics-final-2025",
    title: "Civics and Community Engagement Final Sample",
    course: "Civics and Community Engagement",
    courseAliases: ["civics", "cce", "community engagement"],
    year: 2025,
    examType: "Final",
    addedOrder: 12,
    topics: ["civic duty", "governance", "sustainability", "responsibility"],
  }),
];

const LEGACY_PAPER_ID_MAP = new Map<string, string>(
  SAMPLE_PAPERS.map((paper) => [paper.legacyId, paper.id]),
);

const PAPER_BY_ID_MAP = new Map<string, SamplePaper>(
  SAMPLE_PAPERS.map((paper) => [paper.id, paper]),
);

export function resolvePaperId(rawId: string): string | null {
  if (PAPER_BY_ID_MAP.has(rawId)) {
    return rawId;
  }
  return LEGACY_PAPER_ID_MAP.get(rawId) ?? null;
}

export function getPaperById(id: string): SamplePaper | undefined {
  return PAPER_BY_ID_MAP.get(id);
}

export function getPaperByRouteParam(
  param: string,
  papers?: readonly SamplePaper[],
): SamplePaper | undefined {
  const trimmed = param.trim().toLowerCase();
  const idMatch = trimmed.match(/^(\d+)(?:-(.*))?$/);
  if (!papers || papers === SAMPLE_PAPERS) {
    if (idMatch) {
      return PAPER_BY_ID_MAP.get(idMatch[1]);
    }
    const legacyResolved = LEGACY_PAPER_ID_MAP.get(trimmed);
    if (legacyResolved) {
      return PAPER_BY_ID_MAP.get(legacyResolved);
    }
    return undefined;
  }
  if (idMatch) {
    return papers.find((paper) => paper.id === idMatch[1]);
  }
  return papers.find((paper) => paper.legacyId.toLowerCase() === trimmed);
}

export type PaperDetailLookup =
  | { status: "not-found" }
  | { status: "withdrawn"; paper: SamplePaper; canonicalPath: string }
  | { status: "redirect"; paper: SamplePaper; canonicalPath: string }
  | { status: "available"; paper: SamplePaper; canonicalPath: string };

/**
 * Resolves a paper detail route param into its availability state.
 * Withdrawn records return "withdrawn" directly without redirecting to a slug URL.
 */
export function resolvePaperDetail(
  rawParam: string,
  papers?: readonly SamplePaper[],
): PaperDetailLookup {
  const paper = getPaperByRouteParam(rawParam, papers);
  if (!paper) {
    return { status: "not-found" };
  }
  const canonicalSegment = getPaperRouteSegment(paper);
  const canonicalPath = getPaperPath(paper);
  if (isWithdrawnPaper(paper)) {
    return { status: "withdrawn", paper, canonicalPath };
  }
  if (rawParam !== canonicalSegment) {
    return { status: "redirect", paper, canonicalPath };
  }
  return { status: "available", paper, canonicalPath };
}

export function getPaperRouteSegment(paper: SamplePaper): string {
  return `${paper.id}-${paper.slug}`;
}

export function getPaperPath(paper: SamplePaper): string {
  return `/papers/${getPaperRouteSegment(paper)}`;
}

export function getDepartmentPath(departmentSlug: string): string {
  return `/departments/${departmentSlug}`;
}

export function getDepartmentExamPath(
  departmentSlug: string,
  examType: ExamType,
): string {
  return `/departments/${departmentSlug}/${examType.toLowerCase()}`;
}

export function getDepartmentExamYearPath(
  departmentSlug: string,
  examType: ExamType,
  year: number,
): string {
  return `/departments/${departmentSlug}/${examType.toLowerCase()}/${year}`;
}

export function getCoursePath(departmentSlug: string, courseSlug: string): string {
  return `/departments/${departmentSlug}/courses/${courseSlug}`;
}

export function getSemesterPath(departmentSlug: string, semesterSlug: string): string {
  return `/departments/${departmentSlug}/semesters/${semesterSlug}`;
}

export function formatSemester(semester: string | null | undefined): string {
  return semester && semester.trim() ? semester.trim() : UNKNOWN_SEMESTER_LABEL;
}

export function getSemesterBySlug(slug: string): SemesterDefinition | undefined {
  const normalized = slug.trim().toLowerCase();
  return STANDARD_SEMESTERS.find((sem) => sem.slug === normalized);
}

export function getSemesterByValue(raw: string): SemesterDefinition | undefined {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return undefined;
  return STANDARD_SEMESTERS.find(
    (sem) =>
      sem.slug === normalized ||
      sem.label.toLowerCase() === normalized ||
      sem.shortLabel.toLowerCase() === normalized ||
      String(sem.number) === normalized ||
      sem.aliases.includes(normalized),
  );
}

export function getSemesterSlug(semester: string | null | undefined): string | null {
  if (!semester || !semester.trim()) return null;
  return getSemesterByValue(semester)?.slug ?? null;
}

export function formatCourseHeading(paperOrCourse: {
  courseCode: string | null;
  course: string;
}): string {
  return paperOrCourse.courseCode
    ? `${paperOrCourse.courseCode} — ${paperOrCourse.course}`
    : paperOrCourse.course;
}

export function formatTeacher(teacher: string | null): string {
  return teacher && teacher.trim() ? teacher.trim() : "Not recorded";
}

/**
 * Normalizes a teacher string for alias lookup so formatting differences
 * like "Dr. M. Ali", "dr m ali", and "DR. M.  ALI" map to the same key.
 */
export function normalizeTeacherKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Returns the canonical teacher name when recorded, or "Unidentified" when
 * missing/unknown. Never guesses a teacher name.
 */
export function resolveCanonicalTeacher(
  teacher: string | null | undefined,
  aliases: Record<string, string> = TEACHER_ALIASES,
): string {
  const trimmed = teacher?.trim() ?? "";
  if (!trimmed) {
    return UNIDENTIFIED_TEACHER;
  }
  const key = normalizeTeacherKey(trimmed);
  if (!key || key === "unidentified" || key === "not recorded") {
    return UNIDENTIFIED_TEACHER;
  }
  const normalizedAliases = new Map<string, string>();
  for (const [alias, canonical] of Object.entries(aliases)) {
    normalizedAliases.set(normalizeTeacherKey(alias), canonical.trim());
  }
  return normalizedAliases.get(key) ?? trimmed;
}

/**
 * Derives subjects with unique {department, semester} offerings from papers.
 * Shared courses across departments/semesters merge under one Subject entry
 * (keyed by normalized course code when recorded, otherwise courseSlug).
 */
export function deriveSubjects(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): Subject[] {
  const byKey = new Map<
    string,
    {
      slug: string;
      name: string;
      courseCode: string | null;
      normalizedCourseCode: string | null;
      aliases: Set<string>;
      offerings: Map<string, SubjectOffering>;
    }
  >();

  for (const paper of getVisiblePapers(papers)) {
    const key = paper.normalizedCourseCode
      ? `code:${paper.normalizedCourseCode}`
      : `slug:${paper.courseSlug}`;
    const semesterLabel = formatSemester(paper.semester);
    const offeringKey = `${paper.department}::${semesterLabel}`;

    const existing = byKey.get(key);
    if (existing) {
      for (const alias of paper.courseAliases) {
        existing.aliases.add(alias);
      }
      if (!existing.courseCode && paper.courseCode) {
        existing.courseCode = paper.courseCode;
        existing.normalizedCourseCode = paper.normalizedCourseCode;
      }
      if (!existing.offerings.has(offeringKey)) {
        existing.offerings.set(offeringKey, {
          department: paper.department,
          semester: semesterLabel,
        });
      }
    } else {
      byKey.set(key, {
        slug: paper.courseSlug,
        name: paper.course,
        courseCode: paper.courseCode,
        normalizedCourseCode: paper.normalizedCourseCode,
        aliases: new Set(paper.courseAliases),
        offerings: new Map([
          [offeringKey, { department: paper.department, semester: semesterLabel }],
        ]),
      });
    }
  }

  return Array.from(byKey.values())
    .map((entry) => ({
      slug: entry.slug,
      name: entry.name,
      courseCode: entry.courseCode,
      normalizedCourseCode: entry.normalizedCourseCode,
      aliases: Array.from(entry.aliases),
      offerings: Array.from(entry.offerings.values()).sort((a, b) => {
        const byDept = a.department.localeCompare(b.department);
        if (byDept !== 0) return byDept;
        const semA = getSemesterByValue(a.semester)?.number ?? 99;
        const semB = getSemesterByValue(b.semester)?.number ?? 99;
        return semA !== semB ? semA - semB : a.semester.localeCompare(b.semester);
      }),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const SUBJECTS: Subject[] = deriveSubjects(SAMPLE_PAPERS);

export function formatSection(section: string | null): string {
  return section && section.trim() ? section.trim() : "Not recorded";
}

export function formatAcademicTerm(
  year: number,
  academicTerm: string | null,
): string {
  return academicTerm && academicTerm.trim()
    ? `${academicTerm.trim()} (${year})`
    : String(year);
}

export function parseExamSegment(segment: string): ExamType | null {
  const normalized = segment.trim().toLowerCase();
  if (normalized === "midterm" || normalized === "mid") {
    return "Midterm";
  }
  if (normalized === "final") {
    return "Final";
  }
  return null;
}

export function getPapersForDepartment(
  departmentSlug: string,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): SamplePaper[] {
  return getVisiblePapers(papers).filter(
    (paper) => paper.department === departmentSlug,
  );
}

export function countPapersForDepartment(
  departmentSlug: string,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): number {
  return getPapersForDepartment(departmentSlug, papers).length;
}

export type DepartmentAvailabilityEntry = {
  department: Department;
  papers: SamplePaper[];
  counts: PaperStatusCounts;
};

/**
 * Splits departments into populated (count desc, then name asc) and empty
 * (name asc) lists using visible non-withdrawn papers only.
 */
export function splitDepartmentsByAvailability(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
  departments: readonly Department[] = DEPARTMENTS,
): {
  populated: DepartmentAvailabilityEntry[];
  empty: DepartmentAvailabilityEntry[];
} {
  const visible = getVisiblePapers(papers);
  const populated: DepartmentAvailabilityEntry[] = [];
  const empty: DepartmentAvailabilityEntry[] = [];

  for (const department of departments) {
    const deptPapers = visible.filter((p) => p.department === department.slug);
    const counts = getPaperStatusCounts(deptPapers);
    const entry: DepartmentAvailabilityEntry = {
      department,
      papers: deptPapers,
      counts,
    };
    if (counts.visible > 0) {
      populated.push(entry);
    } else {
      empty.push(entry);
    }
  }

  populated.sort((a, b) => {
    if (b.counts.visible !== a.counts.visible) {
      return b.counts.visible - a.counts.visible;
    }
    return a.department.name.localeCompare(b.department.name);
  });
  empty.sort((a, b) => a.department.name.localeCompare(b.department.name));

  return { populated, empty };
}

const VALID_YEAR_RE = /^\d{4}$/;
const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

/** Shared visible status validator: accepts only Real/Sample (case-insensitive). */
export function validateVisibleStatus(
  raw: string | null | undefined,
): PaperStatus | null {
  if (!raw || !raw.trim()) return null;
  const lower = raw.trim().toLowerCase();
  if (lower === "real") return "Real";
  if (lower === "sample") return "Sample";
  return null;
}

/**
 * Shared subject validator: resolves by slug, exact name, normalized course
 * code, or unique exact alias against non-withdrawn catalog papers.
 */
export function validateSubjectValue(
  raw: string | null | undefined,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): Subject | undefined {
  if (!raw || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  const normalizedCode = normalizeCourseCode(trimmed);
  const subjects = deriveSubjects(papers);

  const exact = subjects.find(
    (s) =>
      s.slug.toLowerCase() === lower ||
      s.name.toLowerCase() === lower ||
      (normalizedCode !== null &&
        s.normalizedCourseCode !== null &&
        s.normalizedCourseCode === normalizedCode),
  );
  if (exact) return exact;

  const aliasMatches = subjects.filter((s) =>
    s.aliases.some((alias) => alias.trim().toLowerCase() === lower),
  );
  return aliasMatches.length === 1 ? aliasMatches[0] : undefined;
}

/** Shared department validator: slug, legacy slug, or unique exact alias. */
export function validateDepartmentValue(
  raw: string | null | undefined,
): Department | undefined {
  if (!raw || !raw.trim()) return undefined;
  const direct = getDepartmentBySlug(raw);
  if (direct) return direct;
  const lower = raw.trim().toLowerCase();
  const aliasMatches = DEPARTMENTS.filter((dept) =>
    dept.aliases.some((alias) => alias.trim().toLowerCase() === lower),
  );
  return aliasMatches.length === 1 ? aliasMatches[0] : undefined;
}

/** Shared 4-digit academic year validator (1900-2100). */
export function validateYearValue(
  raw: string | null | undefined,
): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!VALID_YEAR_RE.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < MIN_YEAR || num > MAX_YEAR) return null;
  return num;
}

export function getDepartmentBySlug(slug: string): Department | undefined {
  const normalized = slug.trim().toLowerCase();
  const resolvedSlug = LEGACY_DEPARTMENT_SLUGS[normalized] ?? normalized;
  return DEPARTMENTS.find((department) => department.slug === resolvedSlug);
}

export function computeCoverageCounts(papers: SamplePaper[]): CoverageCounts {
  let midterm = 0;
  let final = 0;
  const courseSet = new Set<string>();
  const yearSet = new Set<number>();

  for (const paper of papers) {
    if (paper.examType === "Midterm") {
      midterm += 1;
    } else {
      final += 1;
    }
    courseSet.add(paper.courseSlug);
    yearSet.add(paper.year);
  }

  return {
    total: papers.length,
    midterm,
    final,
    courses: courseSet.size,
    years: Array.from(yearSet).sort((a, b) => b - a),
  };
}

export function getPapersForDepartmentAndSemester(
  departmentSlug: string,
  semesterLabel: string,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): SamplePaper[] {
  return getPapersForDepartment(departmentSlug, papers).filter(
    (paper) => formatSemester(paper.semester) === semesterLabel,
  );
}

export function countPapersForDepartmentAndSemester(
  departmentSlug: string,
  semesterLabel: string,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): number {
  return getPapersForDepartmentAndSemester(
    departmentSlug,
    semesterLabel,
    papers,
  ).length;
}

export function getCoursesForDepartment(
  departmentSlug: string,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): CourseSummary[] {
  const deptPapers = getPapersForDepartment(departmentSlug, papers);
  const byCourse = new Map<string, SamplePaper[]>();

  for (const paper of deptPapers) {
    const existing = byCourse.get(paper.courseSlug);
    if (existing) {
      existing.push(paper);
    } else {
      byCourse.set(paper.courseSlug, [paper]);
    }
  }

  return Array.from(byCourse.values())
    .map((items) => {
      const first = items[0];
      const midtermCount = items.filter((p) => p.examType === "Midterm").length;
      const finalCount = items.filter((p) => p.examType === "Final").length;
      const years = Array.from(new Set(items.map((p) => p.year))).sort((a, b) => b - a);
      const semesters = Array.from(
        new Set(items.map((p) => formatSemester(p.semester))),
      ).sort();
      return {
        courseSlug: first.courseSlug,
        course: first.course,
        courseCode: first.courseCode,
        normalizedCourseCode: first.normalizedCourseCode,
        courseAliases: first.courseAliases,
        department: first.department,
        count: items.length,
        midtermCount,
        finalCount,
        years,
        semesters,
      };
    })
    .sort((a, b) => a.course.localeCompare(b.course));
}

export function getCoursesForDepartmentAndSemester(
  departmentSlug: string,
  semesterLabel: string,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): CourseSummary[] {
  const deptSemPapers = getPapersForDepartmentAndSemester(
    departmentSlug,
    semesterLabel,
    papers,
  );
  const byCourse = new Map<string, SamplePaper[]>();
  for (const paper of deptSemPapers) {
    const existing = byCourse.get(paper.courseSlug);
    if (existing) existing.push(paper);
    else byCourse.set(paper.courseSlug, [paper]);
  }
  return Array.from(byCourse.values())
    .map((items) => {
      const first = items[0];
      return {
        courseSlug: first.courseSlug,
        course: first.course,
        courseCode: first.courseCode,
        normalizedCourseCode: first.normalizedCourseCode,
        courseAliases: first.courseAliases,
        department: first.department,
        count: items.length,
        midtermCount: items.filter((p) => p.examType === "Midterm").length,
        finalCount: items.filter((p) => p.examType === "Final").length,
        years: Array.from(new Set(items.map((p) => p.year))).sort((a, b) => b - a),
        semesters: [semesterLabel],
      };
    })
    .sort((a, b) => a.course.localeCompare(b.course));
}

export function groupCoursesBySemester(
  courses: CourseSummary[],
): Array<{ semester: string; semesterSlug: string | null; courses: CourseSummary[] }> {
  const groups = new Map<string, CourseSummary[]>();
  for (const course of courses) {
    const labels =
      course.semesters.length > 0 ? course.semesters : [UNKNOWN_SEMESTER_LABEL];
    for (const label of labels) {
      const existing = groups.get(label);
      if (existing) existing.push(course);
      else groups.set(label, [course]);
    }
  }

  return Array.from(groups.entries())
    .sort(([a], [b]) => {
      if (a === UNKNOWN_SEMESTER_LABEL) return 1;
      if (b === UNKNOWN_SEMESTER_LABEL) return -1;
      const semA = getSemesterByValue(a)?.number ?? 99;
      const semB = getSemesterByValue(b)?.number ?? 99;
      return semA !== semB ? semA - semB : a.localeCompare(b);
    })
    .map(([semester, list]) => ({
      semester,
      semesterSlug: getSemesterSlug(semester),
      courses: list.sort((a, b) => a.course.localeCompare(b.course)),
    }));
}

export function getAllCourses(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): CourseSummary[] {
  const visible = getVisiblePapers(papers);
  const byDeptCourse = new Map<string, SamplePaper[]>();

  for (const paper of visible) {
    const key = `${paper.department}::${paper.courseSlug}`;
    const existing = byDeptCourse.get(key);
    if (existing) {
      existing.push(paper);
    } else {
      byDeptCourse.set(key, [paper]);
    }
  }

  return Array.from(byDeptCourse.values())
    .map((items) => {
      const first = items[0];
      return {
        courseSlug: first.courseSlug,
        course: first.course,
        courseCode: first.courseCode,
        normalizedCourseCode: first.normalizedCourseCode,
        courseAliases: first.courseAliases,
        department: first.department,
        count: items.length,
        midtermCount: items.filter((p) => p.examType === "Midterm").length,
        finalCount: items.filter((p) => p.examType === "Final").length,
        years: Array.from(new Set(items.map((p) => p.year))).sort((a, b) => b - a),
        semesters: Array.from(
          new Set(items.map((p) => formatSemester(p.semester))),
        ).sort(),
      };
    })
    .sort((a, b) => a.course.localeCompare(b.course));
}

export function getCourseBySlug(
  departmentSlug: string,
  courseSlug: string,
  papersSource: readonly SamplePaper[] = SAMPLE_PAPERS,
): { summary: CourseSummary; papers: SamplePaper[] } | undefined {
  const normalized = courseSlug.trim().toLowerCase();
  const courses = getCoursesForDepartment(departmentSlug, papersSource);
  const summary = courses.find((c) => c.courseSlug === normalized);
  if (!summary) {
    return undefined;
  }
  const papers = getVisiblePapers(papersSource)
    .filter(
      (p) => p.department === departmentSlug && p.courseSlug === summary.courseSlug,
    )
    .sort((a, b) => {
      if (b.year !== a.year) {
        return b.year - a.year;
      }
      return a.examType.localeCompare(b.examType);
    });
  return { summary, papers };
}

export function groupPapersByCourse(
  papers: SamplePaper[],
): Array<{ course: string; courseSlug: string; department: string; items: SamplePaper[] }> {
  const groups = new Map<
    string,
    { course: string; courseSlug: string; department: string; items: SamplePaper[] }
  >();

  for (const paper of papers) {
    const key = `${paper.department}:${paper.courseSlug}`;
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(paper);
    } else {
      groups.set(key, {
        course: paper.course,
        courseSlug: paper.courseSlug,
        department: paper.department,
        items: [paper],
      });
    }
  }

  return Array.from(groups.values());
}

export function groupPapersByYear(
  papers: SamplePaper[],
): Array<{ year: number; items: SamplePaper[] }> {
  const byYear = new Map<number, SamplePaper[]>();
  for (const paper of papers) {
    const existing = byYear.get(paper.year);
    if (existing) {
      existing.push(paper);
    } else {
      byYear.set(paper.year, [paper]);
    }
  }
  return Array.from(byYear.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, items]) => ({
      year,
      items: [...items].sort((a, b) => a.examType.localeCompare(b.examType)),
    }));
}

export function getRelatedCoursesInDepartment(
  departmentSlug: string,
  excludeCourseSlug: string,
  limit = 5,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): CourseSummary[] {
  return getCoursesForDepartment(departmentSlug, papers)
    .filter((course) => course.courseSlug !== excludeCourseSlug)
    .slice(0, limit);
}

export function getAllSemesters(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string[] {
  return Array.from(
    new Set(getVisiblePapers(papers).map((paper) => formatSemester(paper.semester))),
  ).sort((a, b) => {
    if (a === UNKNOWN_SEMESTER_LABEL) return 1;
    if (b === UNKNOWN_SEMESTER_LABEL) return -1;
    const semA = getSemesterByValue(a)?.number ?? 99;
    const semB = getSemesterByValue(b)?.number ?? 99;
    return semA !== semB ? semA - semB : a.localeCompare(b);
  });
}

export function getAllRecordedTeachers(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string[] {
  const teachers = new Set<string>();
  for (const paper of getVisiblePapers(papers)) {
    if (paper.teacher && paper.teacher.trim()) {
      teachers.add(paper.teacher.trim());
    }
  }
  return Array.from(teachers).sort((a, b) => a.localeCompare(b));
}

export function getAllRecordedSections(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string[] {
  const sections = new Set<string>();
  for (const paper of getVisiblePapers(papers)) {
    if (paper.section && paper.section.trim()) {
      sections.add(paper.section.trim());
    }
  }
  return Array.from(sections).sort((a, b) => a.localeCompare(b));
}

export type TeacherSectionOption = {
  /** Stable selection key used in query params ("all", "none", or normalized value). */
  key: string;
  label: string;
  teacher: string | null;
  section: string | null;
  count: number;
};

export type TeacherSectionOptionsResult = {
  hasOptions: boolean;
  hasTeachers: boolean;
  hasSections: boolean;
  question: string;
  allLabel: string;
  options: TeacherSectionOption[];
};

export function hasAnyTeacherOrSection(papers: SamplePaper[]): boolean {
  return papers.some(
    (paper) =>
      Boolean(paper.teacher && paper.teacher.trim()) ||
      Boolean(paper.section && paper.section.trim()),
  );
}

/**
 * Computes recorded teacher/section choices for a list of papers.
 * Returns hasOptions: false when no paper has a recorded teacher or section,
 * so the guided flow can skip the teacher step automatically.
 */
export function getTeacherSectionOptions(
  papers: SamplePaper[],
): TeacherSectionOptionsResult {
  const hasTeachers = papers.some((p) => Boolean(p.teacher && p.teacher.trim()));
  const hasSections = papers.some((p) => Boolean(p.section && p.section.trim()));

  if (!hasTeachers && !hasSections) {
    return {
      hasOptions: false,
      hasTeachers: false,
      hasSections: false,
      question: "Which teacher?",
      allLabel: "All teachers",
      options: [],
    };
  }

  const byKey = new Map<string, TeacherSectionOption>();
  let unrecordedCount = 0;

  for (const paper of papers) {
    const teacher = paper.teacher && paper.teacher.trim() ? paper.teacher.trim() : null;
    const section = paper.section && paper.section.trim() ? paper.section.trim() : null;

    if (!teacher && !section) {
      unrecordedCount += 1;
      continue;
    }

    const key = `${teacher ?? ""}::${section ?? ""}`;
    const label =
      teacher && section
        ? `${teacher} (${section})`
        : teacher
          ? teacher
          : section!;

    const existing = byKey.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      byKey.set(key, { key, label, teacher, section, count: 1 });
    }
  }

  const options = Array.from(byKey.values()).sort((a, b) =>
    a.label.localeCompare(b.label),
  );

  if (unrecordedCount > 0) {
    options.push({
      key: "none",
      label: hasTeachers ? "Teacher not recorded" : "Section not recorded",
      teacher: null,
      section: null,
      count: unrecordedCount,
    });
  }

  const question =
    hasTeachers && hasSections
      ? "Which teacher or section?"
      : hasTeachers
        ? "Which teacher?"
        : "Which section?";

  const allLabel =
    hasTeachers && hasSections
      ? "All teachers & sections"
      : hasTeachers
        ? "All teachers"
        : "All sections";

  return {
    hasOptions: true,
    hasTeachers,
    hasSections,
    question,
    allLabel,
    options,
  };
}

export function getAllYears(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): number[] {
  return Array.from(
    new Set(getVisiblePapers(papers).map((paper) => paper.year)),
  ).sort((a, b) => b - a);
}

export function getAllStatuses(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): PaperStatus[] {
  return Array.from(
    new Set(getVisiblePapers(papers).map((paper) => paper.status)),
  );
}

/** Unique course names derived strictly from non-withdrawn papers. */
export function getCourseNames(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string[] {
  return Array.from(
    new Set(getVisiblePapers(papers).map((paper) => paper.course)),
  ).sort((a, b) => a.localeCompare(b));
}

/** Year span label derived strictly from non-withdrawn papers (handles empty archives). */
export function getYearRangeLabel(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string {
  const previewYears = getVisiblePapers(papers).map((paper) => paper.year);
  if (previewYears.length === 0) {
    return "No listings yet";
  }
  const minYear = Math.min(...previewYears);
  const maxYear = Math.max(...previewYears);
  return minYear === maxYear ? String(minYear) : `${minYear}–${maxYear}`;
}

export type DepartmentCoverageSummary = {
  slug: string;
  name: string;
  counts: PaperStatusCounts;
  semesters: string[];
  recordedSemesters: string[];
  subjectCount: number;
  exams: ExamType[];
  yearRange: string | null;
};

export type ArchiveCoverage = {
  total: number;
  real: number;
  sample: number;
  withdrawn: number;
  departmentCount: number;
  populatedDepartmentCount: number;
  emptyDepartmentCount: number;
  populatedDepartments: DepartmentCoverageSummary[];
  subjectCount: number;
  semesters: string[];
  recordedSemesters: string[];
  exams: ExamType[];
  earliestYear: number | null;
  latestYear: number | null;
  yearRange: string | null;
  attachedFileCount: number;
};

function sortSemesters(semesters: Iterable<string>): string[] {
  return Array.from(semesters).sort((a, b) => {
    if (a === UNKNOWN_SEMESTER_LABEL) return 1;
    if (b === UNKNOWN_SEMESTER_LABEL) return -1;
    const semA = getSemesterByValue(a)?.number ?? 99;
    const semB = getSemesterByValue(b)?.number ?? 99;
    return semA !== semB ? semA - semB : a.localeCompare(b);
  });
}

function formatExamList(exams: readonly ExamType[]): string {
  if (exams.length === 0) return "";
  if (exams.length === 1) return exams[0];
  return exams.join(" and ");
}

function getDistinctSubjectKeys(papers: readonly SamplePaper[]): Set<string> {
  const keys = new Set<string>();
  for (const paper of papers) {
    keys.add(
      paper.normalizedCourseCode
        ? `code:${paper.normalizedCourseCode}`
        : `slug:${paper.courseSlug}`,
    );
  }
  return keys;
}

/**
 * Computes complete archive coverage strictly from non-withdrawn records.
 * Never depends on preview constants.
 */
export function computeArchiveCoverage(
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
  departments: readonly Department[] = DEPARTMENTS,
): ArchiveCoverage {
  const allCounts = getPaperStatusCounts(papers);
  const visible = getVisiblePapers(papers);

  const byDept = new Map<string, SamplePaper[]>();
  const allSemesters = new Set<string>();
  const allExams = new Set<ExamType>();
  const allYears: number[] = [];
  let attachedFileCount = 0;

  for (const paper of visible) {
    const bucket = byDept.get(paper.department);
    if (bucket) bucket.push(paper);
    else byDept.set(paper.department, [paper]);

    allSemesters.add(formatSemester(paper.semester));
    allExams.add(paper.examType);
    allYears.push(paper.year);
    const hasDownloadableFile =
      "fileAccess" in paper && paper.fileAccess !== undefined
        ? getValidatedPaperFileAccess(paper as PublicPaper) !== null
        : hasAttachedFile(paper);
    if (hasDownloadableFile) attachedFileCount += 1;
  }

  const populatedDepartments: DepartmentCoverageSummary[] = [];
  for (const dept of departments) {
    const deptPapers = byDept.get(dept.slug);
    if (!deptPapers || deptPapers.length === 0) continue;
    const deptCounts = getPaperStatusCounts(deptPapers);
    const deptSemesters = sortSemesters(
      new Set(deptPapers.map((p) => formatSemester(p.semester))),
    );
    const deptRecordedSemesters = deptSemesters.filter(
      (s) => s !== UNKNOWN_SEMESTER_LABEL,
    );
    const deptExams = EXAM_TYPES.filter((e) =>
      deptPapers.some((p) => p.examType === e),
    );
    const deptYears = deptPapers.map((p) => p.year);
    const minY = Math.min(...deptYears);
    const maxY = Math.max(...deptYears);
    populatedDepartments.push({
      slug: dept.slug,
      name: dept.name,
      counts: deptCounts,
      semesters: deptSemesters,
      recordedSemesters: deptRecordedSemesters,
      subjectCount: getDistinctSubjectKeys(deptPapers).size,
      exams: deptExams,
      yearRange: minY === maxY ? String(minY) : `${minY}–${maxY}`,
    });
  }

  const sortedSemesters = sortSemesters(allSemesters);
  const recordedSemesters = sortedSemesters.filter(
    (s) => s !== UNKNOWN_SEMESTER_LABEL,
  );
  const exams = EXAM_TYPES.filter((e) => allExams.has(e));
  const earliestYear = allYears.length > 0 ? Math.min(...allYears) : null;
  const latestYear = allYears.length > 0 ? Math.max(...allYears) : null;
  const yearRange =
    earliestYear === null || latestYear === null
      ? null
      : earliestYear === latestYear
        ? String(earliestYear)
        : `${earliestYear}–${latestYear}`;

  return {
    total: allCounts.visible,
    real: allCounts.real,
    sample: allCounts.sample,
    withdrawn: allCounts.withdrawn,
    departmentCount: departments.length,
    populatedDepartmentCount: populatedDepartments.length,
    emptyDepartmentCount: Math.max(
      0,
      departments.length - populatedDepartments.length,
    ),
    populatedDepartments,
    subjectCount: getDistinctSubjectKeys(visible).size,
    semesters: sortedSemesters,
    recordedSemesters,
    exams,
    earliestYear,
    latestYear,
    yearRange,
    attachedFileCount,
  };
}

export type ArchiveCoverageCopy = {
  eyebrow: string;
  headline: string;
  body: string;
  ctaLabel: string;
  ctaHref: string;
  deptStatusSummary: string;
  faqRealAnswer: string;
  aboutStatusParagraph: string;
  helpSampleAnswer: string;
};

/**
 * Generates truthful, data-driven coverage copy for Home, FAQ, About, and Help.
 * Handles empty, withdrawn-only, sample-only, real-only, mixed, single-dept,
 * multi-dept, multi-semester, midterm-only, final-only, and unknown-semester states.
 */
export function describeArchiveCoverage(
  coverage: ArchiveCoverage,
): ArchiveCoverageCopy {
  const counts: PaperStatusCounts = {
    real: coverage.real,
    sample: coverage.sample,
    visible: coverage.total,
    withdrawn: coverage.withdrawn,
  };
  const availabilitySummary = formatAvailabilitySummary(counts);
  const listingSummary = formatAvailabilitySummary(counts, {
    listingNoun: true,
  });

  if (coverage.total === 0) {
    return {
      eyebrow: "Archive status",
      headline: "No listings published yet",
      body: "No past papers or sample listings are available yet. Request a paper or contribute one to help start the archive.",
      ctaLabel: "Request a paper",
      ctaHref: "/request",
      deptStatusSummary: "0 with listings",
      faqRealAnswer:
        "Not yet. No past paper or sample listings are published yet. You can request a missing paper or read how to contribute.",
      aboutStatusParagraph:
        "No past paper or sample listings are published yet. Departments are listed so the structure is ready as contributions grow.",
      helpSampleAnswer:
        "No past paper or sample listings are currently published in the archive yet.",
    };
  }

  const isSampleOnly = coverage.real === 0 && coverage.sample > 0;
  const isRealOnly = coverage.real > 0 && coverage.sample === 0;
  const isSingleDept = coverage.populatedDepartmentCount === 1;
  const singleDept = isSingleDept ? coverage.populatedDepartments[0] : null;
  const deptStatusSummary = isRealOnly
    ? `${coverage.populatedDepartmentCount} with past papers`
    : isSampleOnly
      ? `${coverage.populatedDepartmentCount} with sample listings`
      : `${coverage.populatedDepartmentCount} with listings`;

  const subjectLabel = pluralizeCount(coverage.subjectCount, "subject", "subjects");
  const deptLabel = pluralizeCount(
    coverage.populatedDepartmentCount,
    "department",
    "departments",
  );
  const examLabel = formatExamList(coverage.exams);

  const metaParts: string[] = [];
  if (coverage.yearRange) metaParts.push(coverage.yearRange);
  if (examLabel) metaParts.push(examLabel);
  const metaSuffix = metaParts.length > 0 ? ` (${metaParts.join(", ")})` : "";

  const fileNote = isSampleOnly
    ? " No PDF files, verified sources, or solutions are attached yet."
    : coverage.attachedFileCount === 0
      ? " No downloadable files are attached yet."
      : ` ${pluralizeCount(coverage.attachedFileCount, "listing has", "listings have")} a downloadable PDF.`;

  let headline: string;
  let body: string;
  let ctaLabel: string;
  let ctaHref: string;

  if (singleDept) {
    const semText =
      singleDept.recordedSemesters.length === 1
        ? singleDept.recordedSemesters[0]
        : singleDept.recordedSemesters.length > 1
          ? `${singleDept.recordedSemesters.length} semesters`
          : "Semester not recorded";
    headline = `${singleDept.name} — ${semText}`;
    body = `${isRealOnly || isSampleOnly ? availabilitySummary : listingSummary} across ${subjectLabel}${metaSuffix}.${fileNote}`;
    ctaLabel = isSampleOnly ? "Open preview →" : "Open department →";
    ctaHref = getDepartmentPath(singleDept.slug);
  } else {
    headline = `${deptLabel} with listings`;
    body = `${isRealOnly || isSampleOnly ? availabilitySummary : listingSummary} across ${deptLabel} and ${subjectLabel}${metaSuffix}.${fileNote}`;
    ctaLabel = "Browse archive →";
    ctaHref = "/papers";
  }

  const scopePhrase = singleDept
    ? `under ${singleDept.name}${
        singleDept.recordedSemesters.length === 1
          ? ` (${singleDept.recordedSemesters[0]})`
          : singleDept.recordedSemesters.length > 1
            ? ` (${singleDept.recordedSemesters.length} semesters)`
            : ""
      }`
    : `across ${deptLabel}`;

  const faqRealAnswer = isSampleOnly
    ? `Not yet. Right now the archive holds ${availabilitySummary} ${scopePhrase} to show how navigation and filters work. No real exam files, verified sources, or solutions have been published yet.`
    : isRealOnly
      ? `Yes. The archive currently lists ${availabilitySummary} ${scopePhrase}.${
          coverage.attachedFileCount === 0
            ? " Files are not attached to these listings yet — check each listing page for exact status."
            : " Check each listing page for exact source details and file availability status."
        }`
      : `Yes, partially. Currently the archive includes ${listingSummary} ${scopePhrase}. Sample entries are clearly labelled so you can always tell them apart from past paper records.`;

  const remainingDeptsNote =
    coverage.emptyDepartmentCount > 0
      ? ` The other ${pluralizeCount(coverage.emptyDepartmentCount, "department is", "departments are")} listed so the full structure is ready as contributions grow.`
      : "";

  const aboutStatusParagraph = `The archive currently contains ${
    isRealOnly || isSampleOnly ? availabilitySummary : listingSummary
  } across ${deptLabel} and ${subjectLabel}${metaSuffix}.${fileNote}${remainingDeptsNote}`;

  const helpSampleAnswer = isSampleOnly
    ? `This version currently holds ${availabilitySummary} ${scopePhrase} to show how the department archive works before real uploads open. Sample entries have no files, verified sources, or solutions attached yet.`
    : isRealOnly
      ? `The archive currently holds ${availabilitySummary} ${scopePhrase}. Check individual listings for exact source details and file availability.`
      : `Currently the archive includes ${listingSummary} ${scopePhrase}. Any listing marked SAMPLE is a placeholder preview without an attached exam file.`;

  return {
    eyebrow: isSampleOnly ? "Current preview" : "Current coverage",
    headline,
    body,
    ctaLabel,
    ctaHref,
    deptStatusSummary,
    faqRealAnswer,
    aboutStatusParagraph,
    helpSampleAnswer,
  };
}

export function getDepartmentRowStatusNote(
  deptPapers: readonly SamplePaper[],
): string {
  const counts = getPaperStatusCounts(deptPapers);
  if (counts.visible === 0) {
    return "No papers yet";
  }
  if (counts.real > 0 && counts.sample === 0) {
    return counts.real === 1 ? "Past paper available" : "Past papers available";
  }
  if (counts.real > 0 && counts.sample > 0) {
    return "Past papers & samples";
  }
  const recordedSemesters = sortSemesters(
    new Set(
      deptPapers
        .map((p) => formatSemester(p.semester))
        .filter((s) => s !== UNKNOWN_SEMESTER_LABEL),
    ),
  );
  if (recordedSemesters.length === 1) {
    return `${recordedSemesters[0]} preview`;
  }
  if (recordedSemesters.length > 1) {
    return `${recordedSemesters.length} semesters preview`;
  }
  return "Sample preview";
}

export const SAMPLE_COURSES: string[] = getCourseNames(SAMPLE_PAPERS);

export const PREVIEW_COURSE_COUNT = SAMPLE_COURSES.length;

export const PREVIEW_YEAR_RANGE = getYearRangeLabel(SAMPLE_PAPERS);

/** Simple deterministic edit distance for "did you mean" and 404 suggestions. */
export function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) {
      prev[j] = curr[j];
    }
  }
  return prev[n];
}

export type ClosestMatch = {
  kind: "department" | "course" | "paper";
  label: string;
  meta: string;
  href: string;
  score: number;
};

export function findClosestMatches(
  rawQuery: string,
  limit = 5,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): ClosestMatch[] {
  const query = rawQuery.trim().toLowerCase().replace(/[-_/]+/g, " ");
  if (!query) {
    return [];
  }
  const visiblePapers = getVisiblePapers(papers);
  const tokens = query.split(/\s+/).filter(Boolean);
  const normalizedCodeQuery = normalizeCourseCode(rawQuery);
  const candidates: ClosestMatch[] = [];

  for (const dept of DEPARTMENTS) {
    const terms = [dept.name.toLowerCase(), dept.slug.replace(/-/g, " "), ...dept.aliases];
    let best = Infinity;
    for (const term of terms) {
      if (term === query) best = Math.min(best, 0);
      else if (term.includes(query) || query.includes(term)) best = Math.min(best, 1);
      else {
        best = Math.min(best, editDistance(query, term));
        for (const token of tokens) {
          if (token.length >= 3) {
            for (const word of term.split(/\s+/)) {
              if (word.length >= 3) {
                best = Math.min(best, editDistance(token, word) + 0.5);
              }
            }
          }
        }
      }
    }
    const maxAllowed = Math.max(3, Math.floor(query.length * 0.45));
    if (best <= maxAllowed) {
      const deptPapers = visiblePapers.filter((p) => p.department === dept.slug);
      candidates.push({
        kind: "department",
        label: dept.name,
        meta: formatShortCountLabel(deptPapers),
        href: getDepartmentPath(dept.slug),
        score: best,
      });
    }
  }

  for (const course of getAllCourses(visiblePapers)) {
    const terms = [
      course.course.toLowerCase(),
      course.courseSlug.replace(/-/g, " "),
      ...course.courseAliases,
    ];
    let best = Infinity;
    if (
      normalizedCodeQuery &&
      course.normalizedCourseCode &&
      normalizedCodeQuery === course.normalizedCourseCode
    ) {
      best = 0;
    }
    for (const term of terms) {
      if (term === query) best = Math.min(best, 0);
      else if (term.includes(query) || query.includes(term)) best = Math.min(best, 1);
      else {
        best = Math.min(best, editDistance(query, term));
        for (const token of tokens) {
          if (token.length >= 3) {
            for (const word of term.split(/\s+/)) {
              if (word.length >= 3) {
                best = Math.min(best, editDistance(token, word) + 0.5);
              }
            }
          }
        }
      }
    }
    const maxAllowed = Math.max(3, Math.floor(query.length * 0.45));
    if (best <= maxAllowed) {
      const coursePapers = visiblePapers.filter(
        (p) =>
          p.department === course.department &&
          p.courseSlug === course.courseSlug,
      );
      candidates.push({
        kind: "course",
        label: course.course,
        meta: formatShortCountLabel(coursePapers),
        href: getCoursePath(course.department, course.courseSlug),
        score: best,
      });
    }
  }

  for (const paper of visiblePapers) {
    const title = paper.title.toLowerCase();
    const matchedTopic = paper.topics.some(
      (topic) => topic.includes(query) || editDistance(query, topic) <= 2,
    );
    const score =
      paper.id === rawQuery.trim()
        ? 0
        : title.includes(query)
          ? 1.5
          : matchedTopic
            ? 2
            : Infinity;
    if (score < Infinity) {
      candidates.push({
        kind: "paper",
        label: paper.title,
        meta: `${paper.examType} · ${paper.year}`,
        href: getPaperPath(paper),
        score,
      });
    }
  }

  const seen = new Set<string>();
  return candidates
    .sort((a, b) => a.score - b.score || a.label.localeCompare(b.label))
    .filter((item) => {
      if (seen.has(item.href)) return false;
      seen.add(item.href);
      return true;
    })
    .slice(0, limit);
}

/** Suggests spelling corrections for zero-result search queries using visible papers only. */
export function getDidYouMeanSuggestions(
  rawQuery: string,
  limit = 4,
  papers: readonly SamplePaper[] = SAMPLE_PAPERS,
): string[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query || query.length < 2) {
    return [];
  }

  const visiblePapers = getVisiblePapers(papers);
  const vocabulary = new Set<string>();
  for (const dept of DEPARTMENTS) {
    vocabulary.add(dept.name);
  }
  for (const exam of EXAM_TYPES) {
    vocabulary.add(exam);
  }
  for (const course of getCourseNames(visiblePapers)) {
    vocabulary.add(course);
  }
  for (const paper of visiblePapers) {
    for (const alias of paper.courseAliases) {
      if (alias.trim().length >= 2) {
        vocabulary.add(alias);
      }
    }
    for (const topic of paper.topics) {
      vocabulary.add(topic);
    }
  }

  const scored: Array<{ term: string; dist: number }> = [];
  for (const term of vocabulary) {
    const lower = term.toLowerCase();
    if (lower === query) continue;
    const words = lower.split(/\s+/);
    let best = editDistance(query, lower);
    for (const word of words) {
      if (word.length >= 3) {
        best = Math.min(best, editDistance(query, word));
      }
    }
    const threshold = Math.max(2, Math.floor(Math.min(query.length, 8) * 0.45));
    if (best <= threshold) {
      scored.push({ term, dist: best });
    }
  }

  return scored
    .sort((a, b) => a.dist - b.dist || a.term.localeCompare(b.term))
    .slice(0, limit)
    .map((entry) => entry.term);
}
