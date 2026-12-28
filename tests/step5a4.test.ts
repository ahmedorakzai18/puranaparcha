import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import {
  SAMPLE_PAPERS,
  buildCourseSlug,
  isValidFileReference,
  normalizeCourseCode,
  slugify,
  type RealPaperProvenance,
  type RealPaperRecord,
  type StorageKey,
} from "../src/lib/catalog";
import {
  DEFAULT_PRESIGN_EXPIRES_SECONDS,
  MAX_DOWNLOAD_FILENAME_LENGTH,
  MAX_PRESIGN_EXPIRES_SECONDS,
  R2_RESPONSE_CACHE_CONTROL,
  R2_RESPONSE_CONTENT_TYPE,
  buildDownloadFilename,
  createPaperFileHandlers,
  getR2Client,
  isR2Configured,
  normalizePresignExpiry,
  presignPaperGetUrl,
  type R2Env,
} from "../src/lib/r2-storage";
import { getRobotsTxtConfig } from "../src/lib/seo-policy";

const VALID_ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
const VALID_BUCKET = "puranaparcha-papers";
const VALID_ENV: R2Env = {
  R2_ACCOUNT_ID: VALID_ACCOUNT_ID,
  R2_ACCESS_KEY_ID: "mock-access-key-id",
  R2_SECRET_ACCESS_KEY: "mock-secret-access-key",
  R2_BUCKET: VALID_BUCKET,
};
const VALID_STORAGE_KEY: StorageKey =
  "imsciences/se/csc-406/2025-midterm-v1.pdf";
const VALID_SHA256 =
  "a3f1b2c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f80";
const MOCK_SIGNED_URL = `https://${VALID_ACCOUNT_ID}.r2.cloudflarestorage.com/${VALID_BUCKET}/${VALID_STORAGE_KEY}?X-Amz-Signature=mock-sig`;

function makeRealPaper(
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
  const provenance: RealPaperProvenance = {
    source: "Student scan (verified)",
    recordedDate: "2026-12-28",
    verification: "Metadata verified against printed header",
    sourceType: "student-scan",
    collectedDate: "2026-12-20",
    cleanedBy: "internal-a",
    verifiedBy: "internal-b",
    verifiedDate: "2026-12-27",
    confidenceNotes: "SECRET-CONFIDENCE-NOTE",
    fieldConfidence: {
      courseCode: "Verified",
      semester: "Verified",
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
    provenance: overrides.provenance ?? provenance,
    addedOrder: overrides.addedOrder ?? 1001,
    topics: overrides.topics ?? ["testing"],
    completeness: overrides.completeness ?? "Complete",
    pageCount: "pageCount" in overrides ? (overrides.pageCount ?? null) : 4,
    fileSizeBytes:
      "fileSizeBytes" in overrides ? (overrides.fileSizeBytes ?? null) : 204800,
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
    ...("variant" in overrides ? { variant: overrides.variant } : {}),
    ...("withdrawnReason" in overrides
      ? { withdrawnReason: overrides.withdrawnReason }
      : {}),
  };
}

function assertSecurityHeaders(res: Response): void {
  assert.equal(res.headers.get("Cache-Control"), "private, no-store, max-age=0");
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
}

function findRepoRoot(): string {
  const candidates = [process.cwd(), __dirname];
  for (const start of candidates) {
    let dir = start;
    while (true) {
      if (
        fs.existsSync(path.join(dir, "package.json")) &&
        fs.existsSync(path.join(dir, "src", "lib", "catalog.ts"))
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

function stripCommentsPreservingStrings(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < source.length) {
        const cur = source[i];
        out += cur;
        if (cur === "\\" && i + 1 < source.length) {
          out += source[i + 1];
          i += 2;
          continue;
        }
        if (cur === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (
        i < source.length &&
        !(source[i] === "*" && source[i + 1] === "/")
      ) {
        if (source[i] === "\n") out += "\n";
        i += 1;
      }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function hasUseClientDirective(source: string): boolean {
  const withoutComments = stripCommentsPreservingStrings(source).trimStart();
  return /^["']use client["'](?:\s*;|\s*$|\s*\r?\n)/.test(withoutComments);
}

function extractModuleSpecifiers(source: string): string[] {
  const clean = stripCommentsPreservingStrings(source);
  const specifiers: string[] = [];
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const re of patterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(clean)) !== null) {
      specifiers.push(match[1]);
    }
  }
  return specifiers;
}

function isForbiddenR2OrAwsImport(
  specifier: string,
  fromFile: string,
  repoRoot: string,
): boolean {
  const normalized = specifier.replace(/\\/g, "/");
  if (normalized === "@aws-sdk" || normalized.startsWith("@aws-sdk/")) {
    return true;
  }
  const target = path.resolve(repoRoot, "src", "lib", "r2-storage");
  let candidate: string | null = null;
  if (normalized.startsWith("@/")) {
    candidate = path.resolve(repoRoot, "src", normalized.slice(2));
  } else if (normalized.startsWith("./") || normalized.startsWith("../")) {
    candidate = path.resolve(path.dirname(fromFile), normalized);
  } else if (normalized.startsWith("src/lib/r2-storage")) {
    candidate = path.resolve(repoRoot, normalized);
  }
  if (!candidate) return false;
  const cleanCandidate = candidate.replace(/\.(?:ts|tsx|js|mjs|cjs)$/, "");
  return cleanCandidate === target;
}

function findForbiddenR2OrAwsImports(
  source: string,
  fromFile: string,
  repoRoot: string,
): string[] {
  return extractModuleSpecifiers(source).filter((spec) =>
    isForbiddenR2OrAwsImport(spec, fromFile, repoRoot),
  );
}

function collectSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

describe("Step 5A.4.1: R2 config and client helpers", () => {
  it("validates isR2Configured strictly and returns false for missing or malformed env", () => {
    assert.equal(isR2Configured(VALID_ENV), true);
    assert.equal(
      isR2Configured({ ...VALID_ENV, R2_ACCOUNT_ID: VALID_ACCOUNT_ID.toUpperCase() }),
      true,
    );

    const invalidCases: Array<[string, R2Env]> = [
      ["empty env", {}],
      ["missing account id", { ...VALID_ENV, R2_ACCOUNT_ID: undefined }],
      ["empty account id", { ...VALID_ENV, R2_ACCOUNT_ID: "" }],
      ["short account id", { ...VALID_ENV, R2_ACCOUNT_ID: "abcdef1234" }],
      ["non-hex account id", { ...VALID_ENV, R2_ACCOUNT_ID: "g".repeat(32) }],
      ["padded account id", { ...VALID_ENV, R2_ACCOUNT_ID: ` ${VALID_ACCOUNT_ID}` }],
      ["missing access key", { ...VALID_ENV, R2_ACCESS_KEY_ID: "" }],
      ["whitespace access key", { ...VALID_ENV, R2_ACCESS_KEY_ID: "abc def" }],
      ["missing secret key", { ...VALID_ENV, R2_SECRET_ACCESS_KEY: "" }],
      ["newline secret key", { ...VALID_ENV, R2_SECRET_ACCESS_KEY: "abc\ndef" }],
      ["missing bucket", { ...VALID_ENV, R2_BUCKET: undefined }],
      ["empty bucket", { ...VALID_ENV, R2_BUCKET: "" }],
      ["uppercase bucket", { ...VALID_ENV, R2_BUCKET: "PuranaParcha-Papers" }],
      ["short bucket", { ...VALID_ENV, R2_BUCKET: "ab" }],
      ["dotted bucket", { ...VALID_ENV, R2_BUCKET: "purana.parcha" }],
      ["slash bucket", { ...VALID_ENV, R2_BUCKET: "purana/parcha" }],
      ["leading hyphen bucket", { ...VALID_ENV, R2_BUCKET: "-purana-parcha" }],
      ["trailing hyphen bucket", { ...VALID_ENV, R2_BUCKET: "purana-parcha-" }],
      ["padded bucket", { ...VALID_ENV, R2_BUCKET: `${VALID_BUCKET} ` }],
      ["url bucket", { ...VALID_ENV, R2_BUCKET: "https://example.com" }],
    ];

    for (const [label, env] of invalidCases) {
      assert.equal(isR2Configured(env), false, `Expected false for: ${label}`);
    }
  });

  it("configures lazy S3Client with region auto, forcePathStyle true, and R2 endpoint", async () => {
    const client = getR2Client({
      accountId: VALID_ACCOUNT_ID,
      accessKeyId: "test-key",
      secretAccessKey: "test-secret",
      bucket: VALID_BUCKET,
    });
    assert.equal(await client.config.region(), "auto");
    assert.equal(client.config.forcePathStyle, true);
    const endpoint = await client.config.endpoint?.();
    assert.equal(endpoint?.protocol, "https:");
    assert.equal(
      endpoint?.hostname,
      `${VALID_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    );
    const sameClient = getR2Client({
      accountId: VALID_ACCOUNT_ID,
      accessKeyId: "test-key",
      secretAccessKey: "test-secret",
      bucket: VALID_BUCKET,
    });
    assert.equal(sameClient, client);
  });
});

describe("Step 5A.4.1: Filename sanitization and expiry cap", () => {
  it("sanitizes to safe ASCII <= 80 chars including .pdf with purana-parcha-{id}.pdf fallback", () => {
    assert.equal(
      buildDownloadFilename({
        id: "10001",
        courseCode: "CSC-406",
        examType: "Midterm",
        year: 2025,
      }),
      "csc-406-midterm-2025.pdf",
    );

    assert.equal(
      buildDownloadFilename({
        id: "10002",
        course: 'Data Structures\r\nX-Injected: "evil"/../../file.pdf',
        examType: "Final",
        year: 2024,
        variant: "Set A",
      }),
      "data-structures-x-injected-evil-file-final-2024-set-a.pdf",
    );

    const longName = buildDownloadFilename({
      id: "10003",
      course: "A".repeat(150),
      examType: "Midterm",
      year: 2025,
    });
    assert.equal(longName.endsWith(".pdf"), true);
    assert.ok(longName.length <= MAX_DOWNLOAD_FILENAME_LENGTH);
    assert.equal(/^[a-z0-9-]+\.pdf$/.test(longName), true);

    assert.equal(
      buildDownloadFilename({
        id: "10004",
        courseCode: null,
        course: "   --- اردو 📚 ---   ",
        examType: null,
        year: null,
      }),
      "purana-parcha-10004.pdf",
    );

    assert.equal(
      buildDownloadFilename({
        id: "10005",
      }),
      "purana-parcha-10005.pdf",
    );
  });

  it("caps presign expiry at 600s with safe 300s default", async () => {
    assert.equal(normalizePresignExpiry(), DEFAULT_PRESIGN_EXPIRES_SECONDS);
    assert.equal(normalizePresignExpiry(0), DEFAULT_PRESIGN_EXPIRES_SECONDS);
    assert.equal(normalizePresignExpiry(-60), DEFAULT_PRESIGN_EXPIRES_SECONDS);
    assert.equal(normalizePresignExpiry(Number.NaN), DEFAULT_PRESIGN_EXPIRES_SECONDS);
    assert.equal(
      normalizePresignExpiry(Number.POSITIVE_INFINITY),
      DEFAULT_PRESIGN_EXPIRES_SECONDS,
    );
    assert.equal(normalizePresignExpiry(120.9), 120);
    assert.equal(normalizePresignExpiry(600), MAX_PRESIGN_EXPIRES_SECONDS);
    assert.equal(normalizePresignExpiry(99999), MAX_PRESIGN_EXPIRES_SECONDS);

    let capturedExpiresIn: number | undefined;
    let capturedCommand: GetObjectCommand | undefined;
    await presignPaperGetUrl(
      {
        paper: { id: "10001", courseCode: "CSC-406", examType: "Midterm", year: 2025 },
        storageKey: VALID_STORAGE_KEY,
        expiresInSeconds: 3600,
      },
      {
        env: VALID_ENV,
        getClient: () => ({} as S3Client),
        signUrl: async (_client, cmd, opts) => {
          capturedCommand = cmd;
          capturedExpiresIn = opts.expiresIn;
          return MOCK_SIGNED_URL;
        },
      },
    );
    assert.equal(capturedExpiresIn, MAX_PRESIGN_EXPIRES_SECONDS);
    assert.equal(capturedCommand?.input.Bucket, VALID_BUCKET);
    assert.equal(capturedCommand?.input.Key, VALID_STORAGE_KEY);
    assert.equal(capturedCommand?.input.ResponseContentType, R2_RESPONSE_CONTENT_TYPE);
    assert.equal(capturedCommand?.input.ResponseCacheControl, R2_RESPONSE_CACHE_CONTROL);
    assert.equal(
      capturedCommand?.input.ResponseContentDisposition,
      'inline; filename="csc-406-midterm-2025.pdf"',
    );
  });
});

describe("Step 5A.4.1: /api/papers/[id]/file route handler", () => {
  it("redirects valid Real paper with 302 inline by default and attachment on ?download=1", async () => {
    const validPaper = makeRealPaper({ id: "10001" });
    const captured: Array<{ command: GetObjectCommand; expiresIn: number }> = [];

    const handlers = createPaperFileHandlers({
      papers: [validPaper],
      env: VALID_ENV,
      getClient: () => ({} as S3Client),
      signUrl: async (_client, command, opts) => {
        captured.push({ command, expiresIn: opts.expiresIn });
        return MOCK_SIGNED_URL;
      },
    });

    const inlineRes = await handlers.GET(
      new Request("https://puranaparcha.vercel.app/api/papers/10001/file"),
      { params: Promise.resolve({ id: "10001" }) },
    );
    assert.equal(inlineRes.status, 302);
    assert.equal(inlineRes.headers.get("Location"), MOCK_SIGNED_URL);
    assertSecurityHeaders(inlineRes);
    assert.equal(captured.length, 1);
    assert.equal(captured[0].expiresIn, DEFAULT_PRESIGN_EXPIRES_SECONDS);
    assert.equal(
      captured[0].command.input.ResponseContentDisposition,
      'inline; filename="csc-406-midterm-2025.pdf"',
    );
    assert.equal(captured[0].command.input.ResponseContentType, "application/pdf");
    assert.equal(captured[0].command.input.ResponseCacheControl, "private, max-age=300");

    const downloadRes = await handlers.GET(
      new Request("https://puranaparcha.vercel.app/api/papers/10001/file?download=1"),
      { params: Promise.resolve({ id: "10001" }) },
    );
    assert.equal(downloadRes.status, 302);
    assert.equal(downloadRes.headers.get("Location"), MOCK_SIGNED_URL);
    assertSecurityHeaders(downloadRes);
    assert.equal(captured.length, 2);
    assert.equal(
      captured[1].command.input.ResponseContentDisposition,
      'attachment; filename="csc-406-midterm-2025.pdf"',
    );
  });

  it("ignores evil/extra/ambiguous query params and never reflects them into Location or headers", async () => {
    const validPaper = makeRealPaper({ id: "10001" });
    const dispositions: string[] = [];
    const handlers = createPaperFileHandlers({
      papers: [validPaper],
      env: VALID_ENV,
      getClient: () => ({} as S3Client),
      signUrl: async (_client, command) => {
        dispositions.push(String(command.input.ResponseContentDisposition));
        return MOCK_SIGNED_URL;
      },
    });

    const urls = [
      "https://puranaparcha.vercel.app/api/papers/10001/file?redirect=https://evil.example&next=//evil.example",
      "https://puranaparcha.vercel.app/api/papers/10001/file?download=true",
      "https://puranaparcha.vercel.app/api/papers/10001/file?download=1&download=0",
      "https://puranaparcha.vercel.app/api/papers/10001/file?filename=../../evil.pdf",
    ];

    for (const url of urls) {
      const res = await handlers.GET(new Request(url), {
        params: Promise.resolve({ id: "10001" }),
      });
      assert.equal(res.status, 302);
      assert.equal(res.headers.get("Location"), MOCK_SIGNED_URL);
      assertSecurityHeaders(res);
      for (const [, value] of res.headers.entries()) {
        assert.equal(value.includes("evil.example"), false);
        assert.equal(value.includes("evil.pdf"), false);
      }
    }
    assert.ok(dispositions.every((d) => d.startsWith("inline; ")));

    const dlWithEvil = await handlers.GET(
      new Request(
        "https://puranaparcha.vercel.app/api/papers/10001/file?download=1&evil=https://evil.example",
      ),
      { params: Promise.resolve({ id: "10001" }) },
    );
    assert.equal(dlWithEvil.status, 302);
    assert.equal(dlWithEvil.headers.get("Location"), MOCK_SIGNED_URL);
    assert.equal(
      dispositions[dispositions.length - 1],
      'attachment; filename="csc-406-midterm-2025.pdf"',
    );
  });

  it("returns identical fail-closed 404 body/headers for rejected papers and never calls signer", async () => {
    const samplePaper = {
      ...SAMPLE_PAPERS[0],
      id: "10002",
    } as unknown as RealPaperRecord;
    const withdrawnPaper = makeRealPaper({
      id: "10003",
      status: "Withdrawn",
      withdrawnReason: "SECRET-WITHDRAWN-REASON",
    });
    const unverifiedPaper = makeRealPaper({
      id: "10004",
      attachment: {
        state: "available",
        storageKey: VALID_STORAGE_KEY,
        storageKeyVerified: false,
      },
    });
    const nullKeyPaper = makeRealPaper({
      id: "10005",
      storageKey: null,
      attachment: {
        state: "available",
        storageKey: VALID_STORAGE_KEY,
        storageKeyVerified: true,
      },
    });
    const invalidKeyPaper = makeRealPaper({
      id: "10006",
      storageKey: "https://evil.example/a.pdf" as StorageKey,
      attachment: {
        state: "available",
        storageKey: "https://evil.example/a.pdf" as StorageKey,
        storageKeyVerified: true,
      },
    });
    const mismatchPaper = makeRealPaper({
      id: "10007",
      storageKey: VALID_STORAGE_KEY,
      attachment: {
        state: "available",
        storageKey: "imsciences/se/csc-406/2025-midterm-v2.pdf",
        storageKeyVerified: true,
      },
    });

    let signerCalls = 0;
    const handlers = createPaperFileHandlers({
      papers: [
        samplePaper,
        withdrawnPaper,
        unverifiedPaper,
        nullKeyPaper,
        invalidKeyPaper,
        mismatchPaper,
      ],
      env: VALID_ENV,
      getClient: () => ({} as S3Client),
      signUrl: async () => {
        signerCalls += 1;
        return MOCK_SIGNED_URL;
      },
    });

    const ids = [
      "1001", // sample ID range
      "10002", // Sample status in Real range
      "10003", // Withdrawn
      "10004", // Unverified storageKey
      "10005", // Null record storageKey
      "10006", // Invalid storageKey URL
      "10007", // Record vs attachment mismatch
      "99999", // Unknown Real ID
      "not-a-number", // Malformed
      "0010001", // Leading zero
      "../10001", // Traversal
    ];

    let baselineBody: string | null = null;
    let baselineHeaders: string | null = null;

    for (const id of ids) {
      const res = await handlers.GET(
        new Request(`https://puranaparcha.vercel.app/api/papers/${encodeURIComponent(id)}/file`),
        { params: Promise.resolve({ id }) },
      );
      assert.equal(res.status, 404, `Expected 404 for id=${id}`);
      assertSecurityHeaders(res);
      const body = await res.text();
      const headersSnapshot = JSON.stringify(
        Array.from(res.headers.entries()).sort(),
      );
      if (baselineBody === null) {
        baselineBody = body;
        baselineHeaders = headersSnapshot;
      } else {
        assert.equal(body, baselineBody, `Body differed for id=${id}`);
        assert.equal(headersSnapshot, baselineHeaders, `Headers differed for id=${id}`);
      }
      assert.equal(body.includes("SECRET-WITHDRAWN-REASON"), false);
      assert.equal(body.includes(VALID_STORAGE_KEY), false);
      assert.equal(body.includes(VALID_BUCKET), false);
    }

    assert.equal(signerCalls, 0);
  });

  it("returns generic 503 no-store without leakage when env is missing/malformed or signer throws", async () => {
    const validPaper = makeRealPaper({ id: "10001" });
    let signerCalls = 0;

    const missingEnvHandlers = createPaperFileHandlers({
      papers: [validPaper],
      env: {},
      signUrl: async () => {
        signerCalls += 1;
        return MOCK_SIGNED_URL;
      },
    });
    const missingRes = await missingEnvHandlers.GET(
      new Request("https://puranaparcha.vercel.app/api/papers/10001/file"),
      { params: Promise.resolve({ id: "10001" }) },
    );
    assert.equal(missingRes.status, 503);
    assertSecurityHeaders(missingRes);
    const missingBody = await missingRes.text();
    assert.equal(missingBody, "File service unavailable");
    assert.equal(signerCalls, 0);

    const throwingHandlers = createPaperFileHandlers({
      papers: [validPaper],
      env: VALID_ENV,
      getClient: () => ({} as S3Client),
      signUrl: async () => {
        throw new Error(`SUPER-SECRET-TOKEN ${VALID_ACCOUNT_ID} ${VALID_BUCKET}`);
      },
    });
    const throwRes = await throwingHandlers.GET(
      new Request("https://puranaparcha.vercel.app/api/papers/10001/file"),
      { params: Promise.resolve({ id: "10001" }) },
    );
    assert.equal(throwRes.status, 503);
    assertSecurityHeaders(throwRes);
    const throwBody = await throwRes.text();
    assert.equal(throwBody, "File service unavailable");
    assert.equal(throwBody.includes("SUPER-SECRET-TOKEN"), false);
    assert.equal(throwBody.includes(VALID_ACCOUNT_ID), false);
    assert.equal(throwBody.includes(VALID_BUCKET), false);
  });

  it("returns explicit 405 with Allow: GET on HEAD", () => {
    const handlers = createPaperFileHandlers({
      papers: [makeRealPaper({ id: "10001" })],
      env: VALID_ENV,
    });
    const res = handlers.HEAD();
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("Allow"), "GET");
    assertSecurityHeaders(res);
  });
});

describe("Step 5A.4.1: Security, routing, SW, robots, and import boundaries", () => {
  it("audits sw.js bypass, robots disallow, .env.example placeholders, route.ts config, and api nav segment", () => {
    const repoRoot = findRepoRoot();

    const swSource = fs.readFileSync(path.join(repoRoot, "public", "sw.js"), "utf8");
    assert.equal(swSource.includes('"/api/"'), true);
    assert.equal(swSource.includes(".r2.cloudflarestorage.com"), true);

    const robots = getRobotsTxtConfig({
      publicIndexingEnabled: "false",
      papers: SAMPLE_PAPERS,
    });
    assert.deepEqual(robots.rules, {
      userAgent: "*",
      allow: "/",
      disallow: "/api/",
    });

    const envExample = fs.readFileSync(path.join(repoRoot, ".env.example"), "utf8");
    for (const key of [
      "R2_ACCOUNT_ID=",
      "R2_ACCESS_KEY_ID=",
      "R2_SECRET_ACCESS_KEY=",
      "R2_BUCKET=",
    ]) {
      assert.equal(envExample.includes(`${key}\n`) || envExample.endsWith(key) || envExample.includes(`${key}\r\n`), true, `Expected empty placeholder ${key}`);
    }
    assert.equal(envExample.includes("NEXT_PUBLIC_R2_"), false);
    assert.equal(/warning/i.test(envExample), true);

    assert.equal(isValidFileReference("/api/papers/10001/file"), false);

    const routeSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "api", "papers", "[id]", "file", "route.ts"),
      "utf8",
    );
    const routeCode = stripCommentsPreservingStrings(routeSource);
    assert.equal(routeCode.includes("use cache"), false);
    assert.equal(/export\s+const\s+runtime\s*=/.test(routeCode), false);
    assert.equal(/export\s+const\s+GET\b/.test(routeCode), true);
    assert.equal(/export\s+const\s+HEAD\b/.test(routeCode), true);
  });

  it("ensures catalog and client files never import r2-storage or @aws-sdk and no NEXT_PUBLIC_R2_ exists", () => {
    const repoRoot = findRepoRoot();
    const catalogPath = path.join(repoRoot, "src", "lib", "catalog.ts");
    const sampleClient = path.join(repoRoot, "src", "components", "sample.tsx");

    // Detector self-tests
    assert.deepEqual(
      findForbiddenR2OrAwsImports(
        'import { isR2Configured } from "./r2-storage";',
        catalogPath,
        repoRoot,
      ),
      ["./r2-storage"],
    );
    assert.deepEqual(
      findForbiddenR2OrAwsImports(
        'import { S3Client } from "@aws-sdk/client-s3";',
        sampleClient,
        repoRoot,
      ),
      ["@aws-sdk/client-s3"],
    );
    assert.deepEqual(
      findForbiddenR2OrAwsImports(
        'export * from "@/lib/r2-storage";\nconst p = import("@aws-sdk/s3-request-presigner");\nconst r = require("../lib/r2-storage");',
        sampleClient,
        repoRoot,
      ),
      ["@/lib/r2-storage", "@aws-sdk/s3-request-presigner", "../lib/r2-storage"],
    );
    assert.deepEqual(
      findForbiddenR2OrAwsImports(
        '// import { S3Client } from "@aws-sdk/client-s3";\n/* "@/lib/r2-storage" */\nimport { SAMPLE_PAPERS } from "./catalog";',
        catalogPath,
        repoRoot,
      ),
      [],
    );

    // Real codebase checks
    const catalogSource = fs.readFileSync(catalogPath, "utf8");
    assert.deepEqual(
      findForbiddenR2OrAwsImports(catalogSource, catalogPath, repoRoot),
      [],
      "src/lib/catalog.ts must not import r2-storage or @aws-sdk",
    );

    const srcFiles = collectSourceFiles(path.join(repoRoot, "src"));
    const boundaryViolations: string[] = [];
    const publicEnvViolations: string[] = [];

    for (const file of srcFiles) {
      const source = fs.readFileSync(file, "utf8");
      if (source.includes("NEXT_PUBLIC_R2_")) {
        publicEnvViolations.push(path.relative(repoRoot, file));
      }
      if (!hasUseClientDirective(source)) continue;
      const bad = findForbiddenR2OrAwsImports(source, file, repoRoot);
      if (bad.length > 0) {
        boundaryViolations.push(
          `${path.relative(repoRoot, file)} -> ${bad.join(", ")}`,
        );
      }
    }

    assert.deepEqual(boundaryViolations, []);
    assert.deepEqual(publicEnvViolations, []);
  });
});
