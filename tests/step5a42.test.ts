import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { S3Client } from "@aws-sdk/client-s3";
import {
  getPublicRealPapers,
  getVisiblePublicRealPapers,
} from "../src/data/papers";
import {
  SAMPLE_PAPERS,
  buildCourseSlug,
  formatFileSizeBytes,
  formatPageCount,
  formatPaperFileMeta,
  getPaperFileAvailabilityText,
  getValidatedPaperFileAccess,
  isSafePaperFileUrl,
  normalizeCourseCode,
  slugify,
  toPublicPaper,
  type PaperFileAccess,
  type PublicPaper,
  type RealPaperProvenance,
  type RealPaperRecord,
  type StorageKey,
} from "../src/lib/catalog";
import {
  createPaperFileHandlers,
  isR2Configured,
  type R2Env,
} from "../src/lib/r2-storage";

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
  const provenance: RealPaperProvenance = {
    source: "Student scan (verified)",
    recordedDate: "2026-12-28",
    verification: "Metadata verified against printed header",
    sourceType: "student-scan",
    collectedDate: "2026-12-20",
    cleanedBy: "internal-cleaner",
    verifiedBy: "internal-verifier",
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
            reference: "/files/internal-ref.pdf",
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

function isForbiddenBoundaryImport(
  specifier: string,
  fromFile: string,
  repoRoot: string,
): boolean {
  const normalized = specifier.replace(/\\/g, "/");
  if (normalized === "@aws-sdk" || normalized.startsWith("@aws-sdk/")) {
    return true;
  }
  let candidate: string | null = null;
  if (normalized.startsWith("@/")) {
    candidate = path.resolve(repoRoot, "src", normalized.slice(2));
  } else if (normalized.startsWith("./") || normalized.startsWith("../")) {
    candidate = path.resolve(path.dirname(fromFile), normalized);
  } else if (normalized.startsWith("src/")) {
    candidate = path.resolve(repoRoot, normalized);
  }
  if (!candidate) return false;
  const cleanCandidate = candidate.replace(/\.(?:ts|tsx|js|mjs|cjs)$/, "");
  const r2Target = path.resolve(repoRoot, "src", "lib", "r2-storage");
  if (cleanCandidate === r2Target) return true;
  const dataPapersDir = path.resolve(repoRoot, "src", "data", "papers");
  const rel = path.relative(dataPapersDir, candidate).replace(/\\/g, "/");
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

describe("Step 5A.4.2: PaperFileAccess union and toPublicPaper matrix", () => {
  it("enforces discriminated union contract for PaperFileAccess", () => {
    const available: PaperFileAccess = {
      state: "available",
      viewUrl: "/api/papers/10001/file",
      downloadUrl: "/api/papers/10001/file?download=1",
    };
    const unavailable: PaperFileAccess = {
      state: "unavailable",
      viewUrl: null,
      downloadUrl: null,
    };
    const pending: PaperFileAccess = {
      state: "pending",
      viewUrl: null,
      downloadUrl: null,
    };
    const none: PaperFileAccess = {
      state: "none",
      viewUrl: null,
      downloadUrl: null,
    };
    // @ts-expect-error available state requires non-null viewUrl and downloadUrl
    const _badAvailable: PaperFileAccess = { state: "available", viewUrl: null, downloadUrl: null };
    // @ts-expect-error unavailable state requires null URLs
    const _badUnavailable: PaperFileAccess = {
      state: "unavailable",
      viewUrl: "/api/papers/10001/file",
      downloadUrl: null,
    };
    assert.ok(available && unavailable && pending && none && _badAvailable && _badUnavailable);
  });

  it("defaults fileDeliveryEnabled to false and fails closed across the full state matrix", () => {
    const verifiedReal = makeRealFixture({ id: "10001" });

    // Omitted option defaults strictly to false
    const omitted = toPublicPaper(verifiedReal);
    assert.deepEqual(omitted.fileAccess, {
      state: "unavailable",
      viewUrl: null,
      downloadUrl: null,
    });
    assert.deepEqual(omitted.attachment, {
      state: "unavailable",
      reference: null,
    });

    // Verified Real + explicitly disabled -> unavailable / null
    const disabled = toPublicPaper(verifiedReal, { fileDeliveryEnabled: false });
    assert.deepEqual(disabled.fileAccess, {
      state: "unavailable",
      viewUrl: null,
      downloadUrl: null,
    });
    assert.deepEqual(disabled.attachment, {
      state: "unavailable",
      reference: null,
    });

    // Verified Real + enabled -> available with exact same-origin /api URLs
    const enabled = toPublicPaper(verifiedReal, { fileDeliveryEnabled: true });
    assert.deepEqual(enabled.fileAccess, {
      state: "available",
      viewUrl: "/api/papers/10001/file",
      downloadUrl: "/api/papers/10001/file?download=1",
    });
    assert.deepEqual(enabled.attachment, {
      state: "available",
      reference: null,
    });

    // Non-boolean truthy option cast must still fail closed
    const truthyNonBoolean = toPublicPaper(verifiedReal, {
      fileDeliveryEnabled: "true" as unknown as boolean,
    });
    assert.deepEqual(truthyNonBoolean.fileAccess, {
      state: "unavailable",
      viewUrl: null,
      downloadUrl: null,
    });

    // Sample even when enabled -> none / null
    const sample = toPublicPaper(SAMPLE_PAPERS[0], { fileDeliveryEnabled: true });
    assert.deepEqual(sample.fileAccess, {
      state: "none",
      viewUrl: null,
      downloadUrl: null,
    });

    // Withdrawn Real even with verified storageKey + enabled -> unavailable / null
    const withdrawn = toPublicPaper(
      makeRealFixture({
        id: "10002",
        status: "Withdrawn",
        withdrawnReason: "SECRET-REASON",
      }),
      { fileDeliveryEnabled: true },
    );
    assert.deepEqual(withdrawn.fileAccess, {
      state: "unavailable",
      viewUrl: null,
      downloadUrl: null,
    });

    // Pending Real + enabled -> pending / null
    const pending = toPublicPaper(
      makeRealFixture({
        id: "10003",
        attachment: { state: "pending", storageKeyVerified: false },
      }),
      { fileDeliveryEnabled: true },
    );
    assert.deepEqual(pending.fileAccess, {
      state: "pending",
      viewUrl: null,
      downloadUrl: null,
    });

    // None Real + enabled -> none / null
    const none = toPublicPaper(
      makeRealFixture({
        id: "10004",
        storageKey: null,
        attachment: { state: "none" },
      }),
      { fileDeliveryEnabled: true },
    );
    assert.deepEqual(none.fileAccess, {
      state: "none",
      viewUrl: null,
      downloadUrl: null,
    });

    // Unverified storageKey + enabled -> unavailable / null
    const unverified = toPublicPaper(
      makeRealFixture({
        id: "10005",
        attachment: {
          state: "available",
          storageKey: VALID_STORAGE_KEY,
          storageKeyVerified: false,
        },
      }),
      { fileDeliveryEnabled: true },
    );
    assert.deepEqual(unverified.fileAccess, {
      state: "unavailable",
      viewUrl: null,
      downloadUrl: null,
    });

    // Malformed / sample-range IDs + enabled -> unavailable / null
    for (const badId of [
      "1001",
      "9999",
      "10000",
      "010001",
      "10001a",
      "abc",
      "../10001",
      "",
    ]) {
      const bad = toPublicPaper(makeRealFixture({ id: badId }), {
        fileDeliveryEnabled: true,
      });
      assert.deepEqual(
        bad.fileAccess,
        { state: "unavailable", viewUrl: null, downloadUrl: null },
        `Expected unavailable for malformed ID: ${badId}`,
      );
    }
  });

  it("forwards options in getPublicRealPapers and getVisiblePublicRealPapers", () => {
    const live = makeRealFixture({ id: "10001", status: "Real" });
    const withdrawn = makeRealFixture({ id: "10002", status: "Withdrawn" });

    const defaultAll = getPublicRealPapers([live, withdrawn]);
    assert.equal(defaultAll[0].fileAccess?.state, "unavailable");
    assert.equal(defaultAll[1].fileAccess?.state, "unavailable");

    const enabledAll = getPublicRealPapers([live, withdrawn], {
      fileDeliveryEnabled: true,
    });
    assert.equal(enabledAll.length, 2);
    assert.equal(enabledAll[0].fileAccess?.state, "available");
    assert.equal(enabledAll[0].fileAccess?.viewUrl, "/api/papers/10001/file");
    assert.equal(enabledAll[1].fileAccess?.state, "unavailable");

    const enabledVisible = getVisiblePublicRealPapers([live, withdrawn], {
      fileDeliveryEnabled: true,
    });
    assert.equal(enabledVisible.length, 1);
    assert.equal(enabledVisible[0].id, "10001");
    assert.equal(enabledVisible[0].fileAccess?.state, "available");
  });

  it("never leaks private fields in serialized PublicPaper even when fileDeliveryEnabled is true", () => {
    const raw = makeRealFixture({
      id: "10009",
      withdrawnReason: "SECRET-WITHDRAW-999",
    });
    const pub = toPublicPaper(raw, { fileDeliveryEnabled: true });
    const json = JSON.stringify(pub);

    for (const secret of [
      "withdrawnReason",
      "SECRET-WITHDRAW-999",
      "storageKey",
      "storageKeyVerified",
      VALID_STORAGE_KEY,
      "/files/internal-ref.pdf",
      "confidenceNotes",
      "SECRET-CONFIDENCE-NOTE",
      "cleanedBy",
      "internal-cleaner",
      "verifiedBy",
      "internal-verifier",
    ]) {
      assert.equal(json.includes(secret), false, `Serialized output leaked: ${secret}`);
    }
  });
});

describe("Step 5A.4.2: Availability parity and URL regex validation", () => {
  it("validates PDF href regex strictly and matches paper.id", () => {
    assert.equal(isSafePaperFileUrl("/api/papers/10001/file", "view"), true);
    assert.equal(
      isSafePaperFileUrl("/api/papers/10001/file?download=1", "download"),
      true,
    );

    const badView = [
      "/api/papers/10001/file?download=1",
      "/api/papers/1001/file",
      "/api/papers/010001/file",
      "https://evil.example/api/papers/10001/file",
      "//evil.example/api/papers/10001/file",
      "javascript:alert(1)",
      "/api/papers/10001/file?next=//evil.example",
      "/api/papers/10001/file#x",
      "",
      null,
    ];
    for (const u of badView) {
      assert.equal(isSafePaperFileUrl(u, "view"), false, `Expected view reject: ${String(u)}`);
    }

    const badDownload = [
      "/api/papers/10001/file",
      "/api/papers/10001/file?download=true",
      "/api/papers/10001/file?download=1&extra=2",
      "/api/papers/1001/file?download=1",
      "https://evil.example/api/papers/10001/file?download=1",
      null,
    ];
    for (const u of badDownload) {
      assert.equal(
        isSafePaperFileUrl(u, "download"),
        false,
        `Expected download reject: ${String(u)}`,
      );
    }

    // Mismatched paper ID in fileAccess must fail closed
    const mismatched: PublicPaper = {
      ...toPublicPaper(makeRealFixture({ id: "10001" })),
      fileAccess: {
        state: "available",
        viewUrl: "/api/papers/10002/file",
        downloadUrl: "/api/papers/10002/file?download=1",
      },
    };
    assert.equal(getValidatedPaperFileAccess(mismatched), null);
    assert.equal(getPaperFileAvailabilityText(mismatched), "File unavailable");
  });

  it("keeps availability text in strict parity with fileAccess", () => {
    const raw = makeRealFixture({ id: "10001" });

    // Live PublicPaper never says "File unavailable"
    const livePub = toPublicPaper(raw, { fileDeliveryEnabled: true });
    assert.notEqual(getValidatedPaperFileAccess(livePub), null);
    assert.equal(getPaperFileAvailabilityText(livePub), "PDF available");
    assert.notEqual(getPaperFileAvailabilityText(livePub), "File unavailable");

    // Disabled PublicPaper says "File unavailable"
    const disabledPub = toPublicPaper(raw, { fileDeliveryEnabled: false });
    assert.equal(getValidatedPaperFileAccess(disabledPub), null);
    assert.equal(getPaperFileAvailabilityText(disabledPub), "File unavailable");

    // Pending / none / sample / withdrawn
    assert.equal(
      getPaperFileAvailabilityText(
        toPublicPaper(
          makeRealFixture({ attachment: { state: "pending" } }),
          { fileDeliveryEnabled: true },
        ),
      ),
      "File pending review",
    );
    assert.equal(
      getPaperFileAvailabilityText(
        toPublicPaper(
          makeRealFixture({ storageKey: null, attachment: { state: "none" } }),
          { fileDeliveryEnabled: true },
        ),
      ),
      "No file attached yet",
    );
    assert.equal(
      getPaperFileAvailabilityText(
        toPublicPaper(SAMPLE_PAPERS[0], { fileDeliveryEnabled: true }),
      ),
      "No file attached yet (sample listing)",
    );
    assert.equal(
      getPaperFileAvailabilityText(
        toPublicPaper(makeRealFixture({ status: "Withdrawn" }), {
          fileDeliveryEnabled: true,
        }),
      ),
      "Unavailable (withdrawn)",
    );

    // Raw server record without fileAccess retains fallback wording
    assert.equal(getPaperFileAvailabilityText(raw), "File reference recorded");
  });
});

describe("Step 5A.4.2: Formatters for file size, page count, and metadata line", () => {
  it("formats sizes and pages honestly and omits nulls/invalid values", () => {
    assert.equal(formatFileSizeBytes(null), null);
    assert.equal(formatFileSizeBytes(undefined), null);
    assert.equal(formatFileSizeBytes(0), null);
    assert.equal(formatFileSizeBytes(-512), null);
    assert.equal(formatFileSizeBytes(Number.NaN), null);
    assert.equal(formatFileSizeBytes(Number.POSITIVE_INFINITY), null);
    assert.equal(formatFileSizeBytes(512), "512 B");
    assert.equal(formatFileSizeBytes(1024), "1 KB");
    assert.equal(formatFileSizeBytes(204800), "200 KB");
    assert.equal(formatFileSizeBytes(1024 * 1024 - 1), "1.0 MB");
    assert.equal(formatFileSizeBytes(1.4 * 1024 * 1024), "1.4 MB");

    assert.equal(formatPageCount(null), null);
    assert.equal(formatPageCount(undefined), null);
    assert.equal(formatPageCount(0), null);
    assert.equal(formatPageCount(-3), null);
    assert.equal(formatPageCount(2.5), null);
    assert.equal(formatPageCount(1), "1 page");
    assert.equal(formatPageCount(4), "4 pages");

    assert.equal(
      formatPaperFileMeta({
        pageCount: 4,
        fileSizeBytes: 204800,
        completeness: "Complete",
      }),
      "PDF · 4 pages · 200 KB · Complete",
    );
    assert.equal(
      formatPaperFileMeta({
        pageCount: null,
        fileSizeBytes: 1.5 * 1024 * 1024,
        completeness: "Partial",
      }),
      "PDF · 1.5 MB · Partial",
    );
    assert.equal(
      formatPaperFileMeta({
        pageCount: null,
        fileSizeBytes: null,
        completeness: undefined,
      }),
      "PDF",
    );
  });
});

describe("Step 5A.4.2: Markup, link safety, SW, saved-papers, and boundary checks", () => {
  it("verifies paper-actions.tsx and detail page wiring and link safety", () => {
    const repoRoot = findRepoRoot();
    const actionsSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "paper-actions.tsx"),
      "utf8",
    );
    const pageSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "page.tsx"),
      "utf8",
    );

    // PublicPaper-only prop contract via server-catalog selector
    const serverCatalogSource = fs.readFileSync(
      path.join(repoRoot, "src", "lib", "server-catalog.ts"),
      "utf8",
    );
    assert.match(actionsSource, /type PaperActionsProps\s*=\s*\{\s*paper:\s*PublicPaper;\s*\}/);
    assert.match(pageSource, /<PaperActions\s+paper=\{paper\}\s*\/>/);
    assert.match(pageSource, /getActivePublicPapers\(\)/);
    assert.match(serverCatalogSource, /isR2Configured\(\)/);
    assert.match(serverCatalogSource, /getPublicRealPapers\(realRecords,\s*\{\s*fileDeliveryEnabled,?\s*\}\)/);

    // Link safety: regex gate + plain <a> + exact rel/target + no download attr
    assert.equal(actionsSource.includes("getValidatedPaperFileAccess(paper)"), true);
    assert.match(actionsSource, /<a\s+href=\{validatedAccess\.downloadUrl\}\s+rel="noreferrer"/);
    assert.match(
      actionsSource,
      /<a\s+href=\{validatedAccess\.viewUrl\}\s+target="_blank"\s+rel="noopener noreferrer"/,
    );
    assert.equal(/<a[\s\S]*?href=\{validatedAccess\.downloadUrl\}[\s\S]*?\bdownload\b/.test(actionsSource), false);
    assert.equal(/<Link[\s\S]*?validatedAccess/.test(actionsSource), false);
    assert.equal(actionsSource.includes("prefetch"), false);

    // A11y + UX contract
    assert.equal(actionsSource.includes("min-h-11"), true);
    assert.equal(actionsSource.includes("flex-col gap-2 sm:flex-row"), true);
    assert.equal(actionsSource.includes('aria-describedby={describedByIds}'), true);
    assert.equal(actionsSource.includes('role="note"'), true);
    assert.equal(actionsSource.includes("(opens in a new tab)"), true);
    assert.equal(actionsSource.includes('aria-hidden="true"'), true);
    assert.equal(actionsSource.includes("WhatsApp"), true);
    assert.equal(actionsSource.includes("Temporary links expire"), true);
    assert.equal(actionsSource.includes("bg-highlight"), true);
    assert.equal(actionsSource.includes("text-highlight-ink"), true);
  });

  it("verifies sw.js, saved-papers, no contentUrl/speculation to /api, and import boundaries", () => {
    const repoRoot = findRepoRoot();

    // Service worker: network-first navigations, only /saved cached, /api bypassed
    const swSource = fs.readFileSync(path.join(repoRoot, "public", "sw.js"), "utf8");
    assert.equal(swSource.includes('url.pathname.startsWith("/api/")'), true);
    assert.equal(swSource.includes('request.mode === "navigate"'), true);
    assert.equal(swSource.includes('url.pathname === "/saved"'), true);
    assert.equal(swSource.includes('caches.match("/offline")'), true);
    assert.equal(swSource.includes("/papers/"), false);

    // saved-papers stores IDs only, no fileAccess
    const savedSource = fs.readFileSync(
      path.join(repoRoot, "src", "lib", "saved-papers.ts"),
      "utf8",
    );
    assert.equal(savedSource.includes("fileAccess"), false);
    assert.match(savedSource, /ids:\s*string\[\]/);

    // No contentUrl or speculation/router.prefetch targeting /api anywhere in src/
    const srcFiles = collectSourceFiles(path.join(repoRoot, "src"));
    const catalogPath = path.join(repoRoot, "src", "lib", "catalog.ts");
    const catalogSource = fs.readFileSync(catalogPath, "utf8");
    const catalogBad = extractModuleSpecifiers(catalogSource).filter((spec) =>
      isForbiddenBoundaryImport(spec, catalogPath, repoRoot),
    );
    assert.deepEqual(catalogBad, []);

    const clientViolations: string[] = [];
    const dataEnvViolations: string[] = [];
    const contentUrlViolations: string[] = [];
    const apiPrefetchViolations: string[] = [];

    for (const file of srcFiles) {
      const source = fs.readFileSync(file, "utf8");
      const rel = path.relative(repoRoot, file).replace(/\\/g, "/");

      if (source.includes("contentUrl")) {
        contentUrlViolations.push(rel);
      }
      if (/router\.prefetch|speculationrules/i.test(source)) {
        apiPrefetchViolations.push(rel);
      }
      if (rel.startsWith("src/data/papers/")) {
        if (source.includes("process.env")) {
          dataEnvViolations.push(rel);
        }
        const bad = extractModuleSpecifiers(source).filter((spec) => {
          const norm = spec.replace(/\\/g, "/");
          return (
            norm === "@aws-sdk" ||
            norm.startsWith("@aws-sdk/") ||
            norm.includes("r2-storage")
          );
        });
        if (bad.length > 0) {
          dataEnvViolations.push(`${rel} -> ${bad.join(", ")}`);
        }
      }
      if (hasUseClientDirective(source)) {
        const bad = extractModuleSpecifiers(source).filter((spec) =>
          isForbiddenBoundaryImport(spec, file, repoRoot),
        );
        if (bad.length > 0) {
          clientViolations.push(`${rel} -> ${bad.join(", ")}`);
        }
      }
    }

    assert.deepEqual(clientViolations, []);
    assert.deepEqual(dataEnvViolations, []);
    assert.deepEqual(contentUrlViolations, []);
    assert.deepEqual(apiPrefetchViolations, []);
  });

  it("checks isR2Configured parity with route validation and X-Content-Type-Options: nosniff", async () => {
    const validPaper = makeRealFixture({ id: "10001" });
    const envCases: R2Env[] = [
      VALID_ENV,
      {},
      { ...VALID_ENV, R2_ACCOUNT_ID: "short" },
      { ...VALID_ENV, R2_ACCESS_KEY_ID: "bad key" },
      { ...VALID_ENV, R2_SECRET_ACCESS_KEY: "" },
      { ...VALID_ENV, R2_BUCKET: "UPPERCASE" },
    ];

    for (const env of envCases) {
      const configured = isR2Configured(env);
      const handlers = createPaperFileHandlers({
        papers: [validPaper],
        env,
        getClient: () => ({}) as S3Client,
        signUrl: async () => MOCK_SIGNED_URL,
      });

      const res = await handlers.GET(
        new Request("https://puranaparcha.vercel.app/api/papers/10001/file"),
        { params: Promise.resolve({ id: "10001" }) },
      );

      assert.equal(
        res.headers.get("X-Content-Type-Options"),
        "nosniff",
        "Expected nosniff header on file route response",
      );
      if (configured) {
        assert.equal(res.status, 302);
      } else {
        assert.equal(res.status, 503);
      }
    }

    // 404 and 405 also emit nosniff
    const handlers = createPaperFileHandlers({
      papers: [validPaper],
      env: VALID_ENV,
    });
    const res404 = await handlers.GET(
      new Request("https://puranaparcha.vercel.app/api/papers/99999/file"),
      { params: Promise.resolve({ id: "99999" }) },
    );
    assert.equal(res404.status, 404);
    assert.equal(res404.headers.get("X-Content-Type-Options"), "nosniff");

    const res405 = handlers.HEAD();
    assert.equal(res405.status, 405);
    assert.equal(res405.headers.get("X-Content-Type-Options"), "nosniff");
  });
});
