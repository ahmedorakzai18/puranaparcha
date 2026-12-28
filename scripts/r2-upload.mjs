import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

// Mirrored strictly from src/lib/catalog.ts, src/lib/catalog-validator.ts, and src/lib/r2-storage.ts
const REAL_PAPER_ID_MIN = 10001;
const REAL_PAPER_ID_RE = /^[1-9]\d{4,}$/;
export const STORAGE_KEY_RE =
  /^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*\/(?:19|20|21)\d{2}(?:-[a-z0-9]+)+-v[1-9]\d*\.pdf$/;
const MAX_STORAGE_KEY_LENGTH = 200;
export const MAX_REAL_PAPER_FILE_SIZE_BYTES = 5 * 1024 * 1024;
export const WARN_FILE_SIZE_BYTES = 2 * 1024 * 1024;
const MIN_YEAR = 1900;
const MAX_YEAR = 2100;
const EXPECTED_BUCKET = "puranaparcha-papers";
const PREVIEW_INSTITUTE = "IMSciences Peshawar";
const R2_ACCOUNT_ID_RE = /^[a-f0-9]{32}$/i;
const R2_BUCKET_RE = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const WHITESPACE_OR_CONTROL_RE = /[\s\u0000-\u001f\u007f]/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const HANDLE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,39}$/;
export const CANONICAL_SEMESTERS = [
  "Semester I",
  "Semester II",
  "Semester III",
  "Semester IV",
  "Semester V",
  "Semester VI",
  "Semester VII",
  "Semester VIII",
];
const CANONICAL_SEMESTER_SET = new Set(CANONICAL_SEMESTERS);
const R2_RESPONSE_CONTENT_TYPE = "application/pdf";
const R2_RESPONSE_CACHE_CONTROL = "private, max-age=300";

const VALID_EXAM_TYPES = new Set(["Midterm", "Final"]);
const VALID_COMPLETENESS = new Set(["Complete", "Partial"]);
const VALID_SOURCE_TYPES = new Set([
  "student-scan",
  "student-photo",
  "department-handout",
  "official-portal",
  "digital-original",
  "other",
]);

const EMAIL_PATTERN_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const PHONE_PATTERN_RES = [
  /(?:\+?92[\s.-]?|0)3\d{2}[\s.-]?\d{7}\b/,
  /(?:\+\d{1,3}[\s.-])?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/,
  /(?:\+\d{1,3}[\s.-])?\(?\d{3,4}\)?[\s.-]\d{7}\b/,
  /(?<![a-fA-F0-9])\d{10,15}(?![a-fA-F0-9])/,
];

export const DEPARTMENTS = [
  {
    slug: "accounting-finance",
    aliases: ["accounting", "finance", "af", "acc", "accounting and finance"],
  },
  {
    slug: "artificial-intelligence",
    aliases: ["ai", "bsai", "machine learning"],
  },
  {
    slug: "business-administration",
    aliases: ["bba", "business", "business administration"],
  },
  {
    slug: "business-analytics",
    aliases: ["ba", "analytics", "bsba"],
  },
  {
    slug: "computer-science",
    aliases: ["cs", "bscs", "computing"],
  },
  {
    slug: "cyber-security",
    aliases: ["cyber", "cybersecurity", "cys", "bscys", "infosec"],
  },
  {
    slug: "data-science",
    aliases: ["ds", "bsds"],
  },
  {
    slug: "economics",
    aliases: ["econ", "eco"],
  },
  {
    slug: "english",
    aliases: ["eng", "literature", "linguistics"],
  },
  {
    slug: "hospitality-tourism",
    aliases: ["hospitality", "tourism", "htm", "hospitality and tourism"],
  },
  {
    slug: "psychology",
    aliases: ["psych", "psy"],
  },
  {
    slug: "social-sciences",
    aliases: ["social science", "sociology", "ss"],
  },
  {
    slug: "software-engineering",
    aliases: ["se", "bsse", "software"],
  },
];

const DEPT_BY_SLUG = new Map(DEPARTMENTS.map((dept) => [dept.slug, dept]));

const REQUIRED_VALUE_FLAGS = new Set([
  "file",
  "key",
  "id",
  "pages",
  "dept",
  "course",
  "exam",
  "year",
]);

const OPTIONAL_VALUE_FLAGS = new Set([
  "course-code",
  "semester",
  "term",
  "teacher",
  "section",
  "variant",
  "completeness",
  "source-type",
  "cleaned",
  "verified",
  "verified-date",
  "collected",
  "env-file",
]);

const BOOLEAN_FLAGS = new Set(["upload", "help"]);

function slugify(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeCourseCode(value) {
  if (!value) return null;
  const cleaned = value.replace(/[^a-z0-9]/gi, "").toUpperCase();
  return cleaned.length > 0 ? cleaned : null;
}

function buildCourseSlug(course, courseCode) {
  return courseCode ? slugify(`${courseCode}-${course}`) : slugify(course);
}

function isValidIsoDate(value) {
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

function detectPiiKind(value) {
  if (EMAIL_PATTERN_RE.test(value)) return "email-like";
  for (const re of PHONE_PATTERN_RES) {
    if (re.test(value)) return "phone-like";
  }
  return null;
}

function isValidStorageKey(value) {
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
    WHITESPACE_OR_CONTROL_RE.test(value)
  ) {
    return false;
  }
  return STORAGE_KEY_RE.test(value);
}

/**
 * Returns true only for explicit 404 / NotFound / NoSuchKey errors.
 * Fails closed for 403, 500, network, or any unknown error.
 */
export function isNotFoundError(err) {
  if (!err || typeof err !== "object") return false;
  const status = err.$metadata?.httpStatusCode;
  if (typeof status === "number" && status !== 404) return false;
  if (status === 404) return true;
  if (err.name === "NotFound" || err.name === "NoSuchKey") return true;
  return false;
}

/** Formats an SDK or runtime error using only safe name and HTTP status. */
export function formatSafeError(err) {
  if (!err || typeof err !== "object") {
    return "UnknownError";
  }
  const rawName = typeof err.name === "string" && err.name.trim() ? err.name.trim() : "UnknownError";
  const safeName = rawName.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 64) || "UnknownError";
  const status = err.$metadata?.httpStatusCode;
  if (typeof status === "number" && Number.isInteger(status)) {
    return `${safeName} (status ${status})`;
  }
  return safeName;
}

/**
 * Parses an explicitly named untracked env file without eval or variable expansion.
 * Returns a plain object of parsed key-value pairs.
 */
export function parseEnvFile(filePath) {
  const stat = fs.lstatSync(filePath);
  if (stat.isSymbolicLink()) {
    throw new Error("env-file must not be a symlink");
  }
  if (!stat.isFile()) {
    throw new Error("env-file must be a regular file");
  }

  const content = fs.readFileSync(filePath, "utf8");
  const parsed = Object.create(null);
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const withoutExport = trimmed.startsWith("export ")
      ? trimmed.slice(7).trim()
      : trimmed;
    const eqIndex = withoutExport.indexOf("=");
    if (eqIndex <= 0) {
      throw new Error(`Invalid env file entry on line ${i + 1}`);
    }

    const key = withoutExport.slice(0, eqIndex).trim();
    if (!ENV_KEY_RE.test(key)) {
      throw new Error(`Invalid env key name on line ${i + 1}`);
    }

    let value = withoutExport.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }

    parsed[key] = value;
  }

  return parsed;
}

/**
 * Builds an isolated env object combining baseEnv with an optional named env file.
 * Never mutates baseEnv or overwrites keys already defined in baseEnv.
 */
function loadScopedEnv(envFileArg, baseEnv, cwd) {
  const merged = { ...baseEnv };
  if (!envFileArg) {
    return merged;
  }
  const resolved = path.resolve(cwd, envFileArg);
  const fileValues = parseEnvFile(resolved);
  for (const [key, value] of Object.entries(fileValues)) {
    if (!Object.hasOwn(baseEnv, key) || baseEnv[key] === undefined) {
      merged[key] = value;
    }
  }
  return merged;
}

/**
 * Strictly validates server-only R2 configuration for the puranaparcha-papers bucket.
 * Never returns or formats secret values in errors.
 */
export function validateR2Config(env) {
  const accountId = env.R2_ACCOUNT_ID;
  const accessKeyId = env.R2_ACCESS_KEY_ID;
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY;
  const bucket = env.R2_BUCKET;
  const invalid = [];

  if (typeof accountId !== "string" || !R2_ACCOUNT_ID_RE.test(accountId)) {
    invalid.push("R2_ACCOUNT_ID");
  }
  if (
    typeof accessKeyId !== "string" ||
    accessKeyId.length === 0 ||
    WHITESPACE_OR_CONTROL_RE.test(accessKeyId)
  ) {
    invalid.push("R2_ACCESS_KEY_ID");
  }
  if (
    typeof secretAccessKey !== "string" ||
    secretAccessKey.length === 0 ||
    WHITESPACE_OR_CONTROL_RE.test(secretAccessKey)
  ) {
    invalid.push("R2_SECRET_ACCESS_KEY");
  }
  if (
    typeof bucket !== "string" ||
    !R2_BUCKET_RE.test(bucket) ||
    bucket !== EXPECTED_BUCKET
  ) {
    invalid.push("R2_BUCKET");
  }

  if (invalid.length > 0) {
    return { ok: false, invalid };
  }

  return {
    ok: true,
    config: { accountId, accessKeyId, secretAccessKey, bucket },
  };
}

function createR2Client(config) {
  return new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

function parseCliArgs(argv) {
  const flags = Object.create(null);
  let upload = false;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "-h" || token === "--help") {
      help = true;
      continue;
    }
    if (!token.startsWith("--")) {
      throw new Error(`Unexpected positional argument: ${token}`);
    }

    const eqIndex = token.indexOf("=");
    const name = eqIndex === -1 ? token.slice(2) : token.slice(2, eqIndex);
    const hasInlineValue = eqIndex !== -1;

    if (BOOLEAN_FLAGS.has(name)) {
      if (hasInlineValue) {
        throw new Error(`Flag --${name} does not accept a value`);
      }
      if (name === "upload") upload = true;
      if (name === "help") help = true;
      continue;
    }

    if (!REQUIRED_VALUE_FLAGS.has(name) && !OPTIONAL_VALUE_FLAGS.has(name)) {
      throw new Error(`Unknown flag: --${name}`);
    }

    if (Object.hasOwn(flags, name)) {
      throw new Error(`Duplicate flag: --${name}`);
    }

    let value;
    if (hasInlineValue) {
      value = token.slice(eqIndex + 1);
    } else {
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for --${name}`);
      }
      value = argv[i + 1];
      i += 1;
      if (value.startsWith("--")) {
        throw new Error(`Missing value for --${name}`);
      }
    }

    if (value.trim().length === 0) {
      throw new Error(`Value for --${name} must not be empty`);
    }

    flags[name] = value;
  }

  return { upload, help, flags };
}

function usageText() {
  return [
    "Usage: node scripts/r2-upload.mjs [options]",
    "",
    "Defaults to --dry-run (no HeadObject or PutObject calls).",
    "Pass --upload explicitly to upload to private R2 (never overwrites).",
    "",
    "Required:",
    "  --file <path>          Local PDF file (regular file, <= 5 MiB, warns > 2 MiB)",
    "  --key <storageKey>     {institute}/{dept}/{course}/{year}-{exam}-v{n}.pdf",
    "  --id <id>              Real paper ID (>= 10001)",
    "  --pages <n>            Positive integer page count",
    "  --dept <slug>          Department slug matching DEPARTMENTS",
    "  --course <title>       Course title",
    "  --exam <Midterm|Final> Exam type",
    "  --year <YYYY>          Year (1900-2100)",
    "",
    "Optional:",
    "  --course-code <code>   Official course code (if printed)",
    "  --semester <label>     Semester label (if printed)",
    "  --term <label>         Academic term (e.g. Fall 2025)",
    "  --teacher <name>       Instructor name (if printed)",
    "  --section <label>      Section (if printed)",
    "  --variant <label>      Variant label (e.g. Makeup, Set A)",
    "  --completeness <val>   Complete | Partial (default: Complete)",
    "  --source-type <val>    student-scan | student-photo | department-handout |",
    "                         official-portal | digital-original | other",
    "  --cleaned <handle>     Non-PII handle",
    "  --verified <handle>    Non-PII handle (must differ from --cleaned)",
    "  --verified-date <date> ISO date YYYY-MM-DD (>= --collected; defaults to today)",
    "  --collected <date>     ISO date YYYY-MM-DD",
    "  --env-file <path>      Named untracked env file (no fallback to .env.local)",
    "  --upload               Explicitly perform HeadObject + PutObject upload",
  ].join("\n");
}

function readAndValidatePdf(rawPath, cwd) {
  const resolved = path.resolve(cwd, rawPath);
  let stat;
  try {
    stat = fs.lstatSync(resolved);
  } catch {
    throw new Error("Input PDF file does not exist or cannot be accessed");
  }

  if (stat.isSymbolicLink()) {
    throw new Error("Input file must not be a symlink");
  }
  if (stat.isDirectory()) {
    throw new Error("Input file must not be a directory");
  }
  if (!stat.isFile()) {
    throw new Error("Input file must be a regular file");
  }
  if (path.extname(resolved).toLowerCase() !== ".pdf") {
    throw new Error("Input file must have a .pdf extension");
  }

  const openFlags =
    fs.constants.O_RDONLY |
    (typeof fs.constants.O_NOFOLLOW === "number" ? fs.constants.O_NOFOLLOW : 0);
  const fd = fs.openSync(resolved, openFlags);
  let buffer;
  try {
    const fdStat = fs.fstatSync(fd);
    if (!fdStat.isFile()) {
      throw new Error("Input file must be a regular file");
    }
    if (fdStat.size === 0) {
      throw new Error("Input PDF file is empty (0 bytes)");
    }
    if (fdStat.size > MAX_REAL_PAPER_FILE_SIZE_BYTES) {
      throw new Error(
        `Input PDF file (${fdStat.size} bytes) exceeds 5 MiB limit (${MAX_REAL_PAPER_FILE_SIZE_BYTES} bytes)`,
      );
    }
    buffer = fs.readFileSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  if (buffer.length === 0) {
    throw new Error("Input PDF file is empty (0 bytes)");
  }
  if (buffer.length > MAX_REAL_PAPER_FILE_SIZE_BYTES) {
    throw new Error(
      `Input PDF file (${buffer.length} bytes) exceeds 5 MiB limit (${MAX_REAL_PAPER_FILE_SIZE_BYTES} bytes)`,
    );
  }
  if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("Input file is missing valid %PDF- header");
  }
  const tailStart = Math.max(0, buffer.length - 1024);
  if (!buffer.subarray(tailStart).toString("latin1").includes("%%EOF")) {
    throw new Error("Input file is missing %%EOF marker in last 1024 bytes");
  }

  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const sizeWarning =
    buffer.length > WARN_FILE_SIZE_BYTES
      ? `Warning: PDF size (${buffer.length} bytes) exceeds 2 MiB (${WARN_FILE_SIZE_BYTES} bytes).`
      : null;

  return { buffer, sizeBytes: buffer.length, sha256, sizeWarning };
}

function validateMetadata(flags, nowDate) {
  const missing = [];
  for (const req of REQUIRED_VALUE_FLAGS) {
    if (!Object.hasOwn(flags, req)) {
      missing.push(`--${req}`);
    }
  }
  if (missing.length > 0) {
    throw new Error(`Missing required flag(s): ${missing.join(", ")}`);
  }

  const id = flags.id.trim();
  if (!REAL_PAPER_ID_RE.test(id) || Number(id) < REAL_PAPER_ID_MIN) {
    throw new Error(`Invalid --id: must be numeric string >= ${REAL_PAPER_ID_MIN}`);
  }

  const pagesRaw = flags.pages.trim();
  if (!/^[1-9]\d*$/.test(pagesRaw) || !Number.isSafeInteger(Number(pagesRaw))) {
    throw new Error("Invalid --pages: must be a positive integer");
  }
  const pageCount = Number(pagesRaw);

  const yearRaw = flags.year.trim();
  if (!/^\d{4}$/.test(yearRaw)) {
    throw new Error(`Invalid --year: must be an integer between ${MIN_YEAR} and ${MAX_YEAR}`);
  }
  const year = Number(yearRaw);
  if (year < MIN_YEAR || year > MAX_YEAR) {
    throw new Error(`Invalid --year: must be between ${MIN_YEAR} and ${MAX_YEAR}`);
  }

  const examLower = flags.exam.trim().toLowerCase();
  const examType =
    examLower === "midterm" ? "Midterm" : examLower === "final" ? "Final" : "";
  if (!VALID_EXAM_TYPES.has(examType)) {
    throw new Error("Invalid --exam: must be Midterm or Final");
  }

  const deptSlug = flags.dept.trim();
  const dept = DEPT_BY_SLUG.get(deptSlug);
  if (!dept) {
    throw new Error(`Invalid --dept: "${deptSlug}" is not a known department slug`);
  }

  const course = flags.course.trim();
  const courseCode = flags["course-code"] ? flags["course-code"].trim() : null;
  const semester = flags.semester ? flags.semester.trim() : null;
  const academicTerm = flags.term ? flags.term.trim() : null;
  const teacher = flags.teacher ? flags.teacher.trim() : null;
  const section = flags.section ? flags.section.trim() : null;
  const variant = flags.variant ? flags.variant.trim() : null;

  const completenessRaw = flags.completeness ? flags.completeness.trim() : "Complete";
  if (!VALID_COMPLETENESS.has(completenessRaw)) {
    throw new Error("Invalid --completeness: must be Complete or Partial");
  }

  const sourceType = flags["source-type"] ? flags["source-type"].trim() : "student-scan";
  if (!VALID_SOURCE_TYPES.has(sourceType)) {
    throw new Error(`Invalid --source-type: "${sourceType}"`);
  }

  const defaultDate = nowDate.toISOString().slice(0, 10);
  const collectedDate = flags.collected ? flags.collected.trim() : defaultDate;
  if (!isValidIsoDate(collectedDate)) {
    throw new Error("Invalid --collected: must be a valid ISO date (YYYY-MM-DD)");
  }

  const cleanedBy = flags.cleaned ? flags.cleaned.trim() : null;
  const verifiedBy = flags.verified ? flags.verified.trim() : null;
  const verifiedDateArg = flags["verified-date"] ? flags["verified-date"].trim() : null;

  for (const [label, value] of [
    ["--cleaned", cleanedBy],
    ["--verified", verifiedBy],
  ]) {
    if (value === null) continue;
    if (!HANDLE_RE.test(value) || detectPiiKind(value) !== null) {
      throw new Error(`Invalid ${label}: must be a non-PII handle (letters, digits, ., _, -)`);
    }
  }

  if (
    cleanedBy !== null &&
    verifiedBy !== null &&
    cleanedBy.toLowerCase() === verifiedBy.toLowerCase()
  ) {
    throw new Error("--verified must be a different person than --cleaned (two-eye review)");
  }

  if (verifiedDateArg !== null) {
    if (!isValidIsoDate(verifiedDateArg)) {
      throw new Error("Invalid --verified-date: must be a valid ISO date (YYYY-MM-DD)");
    }
    if (verifiedBy === null) {
      throw new Error("--verified-date requires --verified");
    }
  }

  const verifiedDate = verifiedBy !== null ? (verifiedDateArg ?? defaultDate) : null;
  if (verifiedDate !== null && verifiedDate < collectedDate) {
    throw new Error("Invalid --verified-date: cannot be earlier than --collected");
  }

  if (semester !== null && !CANONICAL_SEMESTER_SET.has(semester)) {
    throw new Error(
      'Invalid --semester: must be canonical ("Semester I" through "Semester VIII")',
    );
  }

  for (const [label, value] of [
    ["--course", course],
    ["--course-code", courseCode],
    ["--semester", semester],
    ["--term", academicTerm],
    ["--teacher", teacher],
    ["--section", section],
    ["--variant", variant],
  ]) {
    if (value === null) continue;
    const pii = detectPiiKind(value);
    if (pii !== null) {
      throw new Error(`${label} contains ${pii} personal data pattern (value redacted)`);
    }
  }

  const storageKey = flags.key;
  if (!isValidStorageKey(storageKey)) {
    throw new Error(
      "Invalid --key: expected {institute}/{dept}/{course}/{year}-{exam}-v{n}.pdf (lowercase hyphenated, max 200 chars, v1+)",
    );
  }

  const [instituteToken, deptToken, courseToken, fileName] = storageKey.split("/");
  if (instituteToken !== "imsciences") {
    throw new Error(
      `storageKey institute token "${instituteToken}" must be "imsciences"`,
    );
  }

  const allowedDeptTokens = new Set([dept.slug.toLowerCase()]);
  for (const alias of dept.aliases) {
    const s = slugify(alias);
    if (s) allowedDeptTokens.add(s);
  }
  if (!allowedDeptTokens.has(deptToken)) {
    throw new Error(
      `storageKey department token "${deptToken}" does not match --dept "${deptSlug}"`,
    );
  }

  const normalizedCourseCode = normalizeCourseCode(courseCode);
  const courseSlug = buildCourseSlug(course, courseCode);
  const allowedCourseTokens = new Set();
  if (courseCode) {
    const codeSlug = slugify(courseCode);
    if (codeSlug) allowedCourseTokens.add(codeSlug);
    if (normalizedCourseCode) allowedCourseTokens.add(normalizedCourseCode.toLowerCase());
  }
  if (courseSlug) allowedCourseTokens.add(courseSlug);
  const titleSlug = slugify(course);
  if (titleSlug) allowedCourseTokens.add(titleSlug);
  if (allowedCourseTokens.size > 0 && !allowedCourseTokens.has(courseToken)) {
    throw new Error(
      `storageKey course token "${courseToken}" does not match course "${courseCode ?? courseSlug}"`,
    );
  }

  const fileMatch = /^(\d{4})-([a-z0-9-]+)-v([1-9]\d*)\.pdf$/.exec(fileName);
  if (!fileMatch) {
    throw new Error("storageKey filename must match {year}-{exam}-v{n}.pdf");
  }
  const keyYear = Number(fileMatch[1]);
  if (keyYear !== year) {
    throw new Error(`storageKey year "${keyYear}" does not match --year "${year}"`);
  }
  const examTokens = new Set(fileMatch[2].split("-").filter(Boolean));
  const expectedExam = examType.toLowerCase();
  const oppositeExam = expectedExam === "midterm" ? "final" : "midterm";
  if (!examTokens.has(expectedExam) || examTokens.has(oppositeExam)) {
    throw new Error(
      `storageKey exam token "${fileMatch[2]}" does not match --exam "${examType}"`,
    );
  }

  return {
    id,
    pageCount,
    year,
    examType,
    department: deptSlug,
    course,
    courseCode,
    normalizedCourseCode,
    courseSlug,
    semester,
    academicTerm,
    teacher,
    section,
    variant,
    completeness: completenessRaw,
    sourceType,
    collectedDate,
    cleanedBy,
    verifiedBy,
    verifiedDate,
    storageKey,
    recordedDate: defaultDate,
  };
}

function buildRecordSkeleton(meta, pdf) {
  const titleParts = [meta.course, meta.examType, String(meta.year)];
  if (meta.variant) titleParts.push(`(${meta.variant})`);
  const title = titleParts.join(" ");
  const slugParts = [meta.course, meta.examType, String(meta.year)];
  if (meta.academicTerm) slugParts.push(meta.academicTerm);
  if (meta.section) slugParts.push(meta.section);
  if (meta.variant) slugParts.push(meta.variant);

  const skeleton = {
    id: meta.id,
    legacyId: meta.id,
    slug: slugify(slugParts.join("-")),
    institute: PREVIEW_INSTITUTE,
    title,
    department: meta.department,
    courseCode: meta.courseCode,
    normalizedCourseCode: meta.normalizedCourseCode,
    course: meta.course,
    courseSlug: meta.courseSlug,
    courseAliases: [],
    semester: meta.semester,
    year: meta.year,
    academicTerm: meta.academicTerm,
    examType: meta.examType,
    teacher: meta.teacher,
    section: meta.section,
    status: "Real",
    provenance: {
      source: "Student-contributed past paper (pending verification)",
      recordedDate: meta.recordedDate,
      verification: "Pending manual verification",
      sourceType: meta.sourceType,
      collectedDate: meta.collectedDate,
      cleanedBy: meta.cleanedBy,
      verifiedBy: meta.verifiedBy,
      verifiedDate: meta.verifiedDate,
      confidenceNotes: null,
      fieldConfidence: {
        courseCode: "Unknown",
        semester: "Unknown",
        academicTerm: "Unknown",
        year: "Unknown",
        examType: "Unknown",
        teacher: "Unknown",
        section: "Unknown",
        completeness: "Unknown",
      },
    },
    addedOrder: Number(meta.id),
    topics: [],
    completeness: meta.completeness,
    pageCount: meta.pageCount,
    fileSizeBytes: pdf.sizeBytes,
    sha256: pdf.sha256,
    storageKey: meta.storageKey,
    attachment: {
      state: "pending",
      reference: null,
      storageKey: meta.storageKey,
      storageKeyVerified: false,
    },
    fileStatus: "Pending verification",
    sourceStatus: meta.sourceType,
    solutionsStatus: "No solutions",
    updatedStatus: meta.recordedDate,
  };

  if (meta.variant !== null) {
    skeleton.variant = meta.variant;
  }

  return skeleton;
}

/**
 * Runs the local R2 upload CLI (dry-run by default; --upload explicit).
 * Returns exit code (0 on success, 1 on failure).
 */
export async function runUpload(argv = process.argv.slice(2), deps = {}) {
  const stdout = deps.stdout ?? ((line) => process.stdout.write(`${line}\n`));
  const stderr = deps.stderr ?? ((line) => process.stderr.write(`${line}\n`));
  const cwd = deps.cwd ?? process.cwd();
  const baseEnv = deps.env ?? process.env;
  const nowDate = (deps.now ?? (() => new Date()))();
  const createClient = deps.createClient ?? createR2Client;

  let parsed;
  try {
    parsed = parseCliArgs(argv);
  } catch (err) {
    stderr(`Error: ${err instanceof Error ? err.message : "Invalid arguments"}`);
    return 1;
  }

  if (parsed.help) {
    stdout(usageText());
    return 0;
  }

  let meta;
  let pdf;
  try {
    meta = validateMetadata(parsed.flags, nowDate);
    pdf = readAndValidatePdf(parsed.flags.file, cwd);
  } catch (err) {
    stderr(`Error: ${err instanceof Error ? err.message : "Validation failed"}`);
    return 1;
  }

  if (pdf.sizeWarning) {
    stderr(pdf.sizeWarning);
  }

  const skeleton = buildRecordSkeleton(meta, pdf);

  if (!parsed.upload) {
    stdout("DRY RUN: validation passed; no R2 HeadObject/PutObject calls made.");
    stdout(JSON.stringify(skeleton, null, 2));
    return 0;
  }

  let scopedEnv;
  try {
    scopedEnv = loadScopedEnv(parsed.flags["env-file"], baseEnv, cwd);
  } catch (err) {
    stderr(`Error: ${err instanceof Error ? err.message : "Failed to read env file"}`);
    return 1;
  }

  const r2Check = validateR2Config(scopedEnv);
  if (!r2Check.ok) {
    stderr(
      `Error: Missing or invalid R2 configuration (${r2Check.invalid.join(", ")}). Expected bucket "${EXPECTED_BUCKET}".`,
    );
    return 1;
  }

  const client = createClient(r2Check.config);

  try {
    await client.send(
      new HeadObjectCommand({
        Bucket: r2Check.config.bucket,
        Key: meta.storageKey,
      }),
    );
    stderr(
      `Error: Refusing to overwrite existing R2 object at "${meta.storageKey}". Upload a new version (e.g. -v2.pdf).`,
    );
    return 1;
  } catch (err) {
    if (!isNotFoundError(err)) {
      stderr(`Error: HeadObject check failed closed: ${formatSafeError(err)}`);
      return 1;
    }
  }

  // Checksum note: sha256 is computed locally and emitted in the catalog skeleton
  // for post-download integrity verification. It is intentionally not sent as R2
  // object metadata or ChecksumSHA256 here, because R2 ETag is not guaranteed to
  // equal a file's SHA-256 across upload modes and r2-verify checks size/content-type.
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: r2Check.config.bucket,
        Key: meta.storageKey,
        Body: pdf.buffer,
        ContentLength: pdf.buffer.length,
        ContentType: R2_RESPONSE_CONTENT_TYPE,
        CacheControl: R2_RESPONSE_CACHE_CONTROL,
      }),
    );
  } catch (err) {
    stderr(`Error: PutObject upload failed: ${formatSafeError(err)}`);
    return 1;
  }

  stdout(
    `Uploaded "${meta.storageKey}" (${pdf.sizeBytes} bytes, sha256=${pdf.sha256}).`,
  );
  stdout(JSON.stringify(skeleton, null, 2));
  return 0;
}

function isExecutedDirectly() {
  if (!process.argv[1]) return false;
  const entryPath = path.resolve(process.argv[1]);
  const selfPath = path.resolve(fileURLToPath(import.meta.url));
  if (process.platform === "win32") {
    return entryPath.toLowerCase() === selfPath.toLowerCase();
  }
  return entryPath === selfPath;
}

if (isExecutedDirectly()) {
  const exitCode = await runUpload(process.argv.slice(2));
  process.exitCode = exitCode;
}
