import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { S3Client } from "@aws-sdk/client-s3";
import {
  DEPARTMENTS,
  SAMPLE_PAPERS,
  buildCourseSlug,
  computeArchiveCoverage,
  describeArchiveCoverage,
  findClosestMatches,
  getCoursesForDepartmentAndSemester,
  getRelatedCoursesInDepartment,
  normalizeCourseCode,
  slugify,
  toPublicPaper,
  type RealPaperProvenance,
  type RealPaperRecord,
  type StorageKey,
} from "../src/lib/catalog";
import {
  DEFAULT_PRESIGN_EXPIRES_SECONDS,
  R2_RESPONSE_CACHE_CONTROL,
  createPaperFileHandlers,
  presignPaperGetUrl,
  type R2Env,
} from "../src/lib/r2-storage";
import {
  buildDetailMetadataCopy,
  getIndexingDecision,
  getRobotsTxtConfig,
  getSitemapEntries,
} from "../src/lib/seo-policy";
import {
  getActivePaperById,
  getActivePublicPapers,
  getActiveSeoConfig,
  getActiveVisiblePublicPapers,
  hasActiveRealCatalog,
} from "../src/lib/server-catalog";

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
    confidenceNotes: "INTERNAL-CONFIDENCE-NOTE",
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

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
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
  const clean = stripCommentsPreservingStrings(source).trimStart();
  return /^["']use client["'](?:\s*;|\s*$|\s*\r?\n)/.test(clean);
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

function isForbiddenServerImport(
  specifier: string,
  fromFile: string,
  repoRoot: string,
): boolean {
  const normalized = specifier.replace(/\\/g, "/");
  if (normalized === "@aws-sdk" || normalized.startsWith("@aws-sdk/")) {
    return true;
  }
  const forbiddenTargets = [
    path.resolve(repoRoot, "src", "lib", "server-catalog"),
    path.resolve(repoRoot, "src", "lib", "r2-storage"),
    path.resolve(repoRoot, "src", "data", "papers"),
  ];
  let candidate: string | null = null;
  if (normalized.startsWith("@/")) {
    candidate = path.resolve(repoRoot, "src", normalized.slice(2));
  } else if (normalized.startsWith("./") || normalized.startsWith("../")) {
    candidate = path.resolve(path.dirname(fromFile), normalized);
  } else if (normalized.startsWith("src/")) {
    candidate = path.resolve(repoRoot, normalized);
  }
  if (!candidate) return false;
  const cleanCandidate = candidate
    .replace(/\.(?:ts|tsx|js|mjs|cjs)$/, "")
    .replace(/\/index$/, "");
  return forbiddenTargets.some(
    (target) =>
      cleanCandidate === target || cleanCandidate.startsWith(`${target}/`),
  );
}

describe("Step 5B.0: Active catalog selector cutover", () => {
  it("keeps SAMPLE_PAPERS intact and falls back to 12 samples when REAL is empty", () => {
    assert.equal(SAMPLE_PAPERS.length, 12);
    assert.equal(
      SAMPLE_PAPERS.every((paper) => paper.status === "Sample"),
      true,
    );
    assert.equal(hasActiveRealCatalog([]), false);

    const all = getActivePublicPapers({ realRecords: [], fileDeliveryEnabled: true });
    const visible = getActiveVisiblePublicPapers({
      realRecords: [],
      fileDeliveryEnabled: true,
    });
    assert.equal(all.length, 12);
    assert.equal(visible.length, 12);
    assert.equal(all.every((p) => p.status === "Sample"), true);
    assert.equal(all.every((p) => p.fileAccess?.state === "none"), true);
    assert.equal(getActivePaperById("1001", { realRecords: [] })?.id, "1001");
    assert.equal(getActivePaperById("10001", { realRecords: [] }), undefined);
  });

  it("cuts over strictly to projected Real papers (zero samples) and excludes withdrawn from visible", () => {
    const live = makeRealFixture({ id: "10001", status: "Real" });
    const withdrawn = makeRealFixture({
      id: "10002",
      status: "Withdrawn",
      slug: "sqa-midterm-2025-withdrawn",
      withdrawnReason: "PRIVATE-MOD-REASON",
      attachment: { state: "unavailable", reference: null },
      storageKey: null,
    });

    assert.equal(hasActiveRealCatalog([live, withdrawn]), true);

    const allDisabled = getActivePublicPapers({
      realRecords: [live, withdrawn],
      fileDeliveryEnabled: false,
    });
    assert.equal(allDisabled.length, 2);
    assert.equal(allDisabled.some((p) => p.status === "Sample"), false);
    assert.equal(allDisabled[0].fileAccess?.state, "unavailable");
    assert.equal(allDisabled[0].fileAccess?.viewUrl, null);
    assert.equal(JSON.stringify(allDisabled).includes("PRIVATE-MOD-REASON"), false);
    assert.equal(JSON.stringify(allDisabled).includes("storageKey"), false);

    const allEnabled = getActivePublicPapers({
      realRecords: [live, withdrawn],
      fileDeliveryEnabled: true,
    });
    assert.equal(allEnabled[0].fileAccess?.state, "available");
    assert.equal(allEnabled[0].fileAccess?.viewUrl, "/api/papers/10001/file");
    assert.equal(
      allEnabled[0].fileAccess?.downloadUrl,
      "/api/papers/10001/file?download=1",
    );

    const visible = getActiveVisiblePublicPapers({
      realRecords: [live, withdrawn],
      fileDeliveryEnabled: true,
    });
    assert.deepEqual(
      visible.map((p) => p.id),
      ["10001"],
    );

    // Retired sample IDs must not resolve when Real catalog is active
    assert.equal(
      getActivePaperById("1001", { realRecords: [live, withdrawn] }),
      undefined,
    );
    assert.equal(
      getActivePaperById("10001", { realRecords: [live, withdrawn] })?.status,
      "Real",
    );
    assert.equal(
      getActivePaperById("10002", { realRecords: [live, withdrawn] })?.status,
      "Withdrawn",
    );
  });
});

describe("Step 5B.0: Indexing gate with Real >= 1", () => {
  it("stays noindex, sitemap empty, and robots without sitemap for off/unset/false/1/yes", () => {
    const live = makeRealFixture({ id: "10001" });
    const flagValues: Array<string | undefined | null> = [
      undefined,
      null,
      "",
      "false",
      "0",
      "1",
      "yes",
      "TRUE",
      " true ",
    ];

    for (const flag of flagValues) {
      const config = getActiveSeoConfig({
        realRecords: [live],
        fileDeliveryEnabled: true,
        publicIndexingEnabled: flag,
      });

      const decision = getIndexingDecision({ routeType: "home" }, config);
      assert.equal(decision.indexable, false, `home must be noindex for flag=${String(flag)}`);
      assert.equal(decision.reason, "publication-disabled");

      const sitemap = getSitemapEntries(config);
      assert.deepEqual(sitemap, [], `sitemap must be empty for flag=${String(flag)}`);

      const robots = getRobotsTxtConfig(config);
      assert.equal(robots.sitemap, undefined, `robots must omit sitemap for flag=${String(flag)}`);
      assert.deepEqual(robots.rules, {
        userAgent: "*",
        allow: "/",
        disallow: "/api/",
      });
    }
  });
});

describe("Step 5B.0: Neon fixes (coverage, metadata, variant, matches, r2, abort)", () => {
  it("counts attached downloadable PDFs from projected Real fileAccess", () => {
    const live = makeRealFixture({ id: "10001" });
    const enabledPub = toPublicPaper(live, { fileDeliveryEnabled: true });
    const disabledPub = toPublicPaper(live, { fileDeliveryEnabled: false });

    const enabledCov = computeArchiveCoverage([enabledPub], DEPARTMENTS);
    assert.equal(enabledCov.attachedFileCount, 1);
    const enabledCopy = describeArchiveCoverage(enabledCov);
    assert.match(enabledCopy.body, /1 listing has a downloadable PDF\./);

    const disabledCov = computeArchiveCoverage([disabledPub], DEPARTMENTS);
    assert.equal(disabledCov.attachedFileCount, 0);
    const disabledCopy = describeArchiveCoverage(disabledCov);
    assert.match(disabledCopy.body, /No downloadable files are attached yet\./);
  });

  it("includes PDF available in detail metadata when enabled and distinguishes variants", () => {
    const makeup = makeRealFixture({
      id: "10001",
      slug: "sqa-midterm-2025-makeup",
      variant: "Makeup",
    });
    const regular = makeRealFixture({
      id: "10002",
      slug: "sqa-midterm-2025-set-a",
      variant: "Set A",
    });
    const makeupPub = toPublicPaper(makeup, { fileDeliveryEnabled: true });
    const regularPub = toPublicPaper(regular, { fileDeliveryEnabled: true });

    const copy = buildDetailMetadataCopy(makeupPub, "Software Engineering", {
      allPapers: [makeupPub, regularPub],
    });
    assert.match(copy.title, /\(Makeup\)/);
    assert.match(copy.description, /PDF available\./);

    const disabledPub = toPublicPaper(makeup, { fileDeliveryEnabled: false });
    const disabledCopy = buildDetailMetadataCopy(
      disabledPub,
      "Software Engineering",
      { allPapers: [disabledPub] },
    );
    assert.equal(disabledCopy.description.includes("PDF available"), false);
    assert.match(disabledCopy.description, /File unavailable\./);
  });

  it("uses supplied papers and formatShortCountLabel in findClosestMatches", () => {
    const realPub = toPublicPaper(
      makeRealFixture({
        id: "10001",
        department: "software-engineering",
        course: "Software Quality Assurance",
        courseCode: "CSC-406",
      }),
      { fileDeliveryEnabled: true },
    );
    const matches = findClosestMatches("software", 5, [realPub]);
    const deptMatch = matches.find((m) => m.kind === "department");
    assert.ok(deptMatch, "Expected department match for 'software'");
    assert.equal(deptMatch.meta, "1 paper");
    assert.equal(deptMatch.meta.includes("sample"), false);

    const courseMatch = matches.find((m) => m.kind === "course");
    assert.ok(courseMatch, "Expected course match for 'software'");
    assert.equal(courseMatch.meta, "1 paper");
  });

  it("validates R2 signed URL hostname against accountId and logs secret-free presign errors", async () => {
    assert.equal(DEFAULT_PRESIGN_EXPIRES_SECONDS, 300);
    assert.equal(R2_RESPONSE_CACHE_CONTROL, "private, max-age=300");

    const paper = makeRealFixture({ id: "10001" });

    // Reject foreign hostname
    await assert.rejects(
      presignPaperGetUrl(
        { paper, storageKey: VALID_STORAGE_KEY },
        {
          env: VALID_ENV,
          getClient: () => ({}) as S3Client,
          signUrl: async () => "https://evil.example.com/paper.pdf?X-Amz-Signature=secret",
        },
      ),
      /invalid URL/i,
    );

    // Reject mismatched account ID hostname
    await assert.rejects(
      presignPaperGetUrl(
        { paper, storageKey: VALID_STORAGE_KEY },
        {
          env: VALID_ENV,
          getClient: () => ({}) as S3Client,
          signUrl: async () =>
            "https://ffffffffffffffffffffffffffffffff.r2.cloudflarestorage.com/bucket/key.pdf",
        },
      ),
      /invalid URL/i,
    );

    // Secret-free structured log on handler error
    const logged: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      logged.push(args.map(String).join(" "));
    };
    try {
      const handlers = createPaperFileHandlers({
        papers: [paper],
        env: VALID_ENV,
        getClient: () => ({}) as S3Client,
        signUrl: async () => {
          const err = new Error("super-secret-token-value-123");
          err.name = "MockSignerFailure";
          throw err;
        },
      });
      const res = await handlers.GET(
        new Request("https://puranaparcha.vercel.app/api/papers/10001/file"),
        { params: Promise.resolve({ id: "10001" }) },
      );
      assert.equal(res.status, 503);
    } finally {
      console.error = origError;
    }

    assert.equal(logged.length, 1);
    const entry = JSON.parse(logged[0]) as {
      event: string;
      paperId: string;
      errorName: string;
    };
    assert.deepEqual(entry, {
      event: "r2_presign_error",
      paperId: "10001",
      errorName: "MockSignerFailure",
    });
    assert.equal(logged[0].includes("super-secret-token-value-123"), false);
    assert.equal(logged[0].includes(VALID_ACCOUNT_ID), false);
  });

  it("handles DOMException-style AbortError safely and keeps retired saved IDs removable", () => {
    const repoRoot = findRepoRoot();
    const actionsSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "paper-actions.tsx"),
      "utf8",
    );
    assert.equal(actionsSource.includes("instanceof Error && err.name"), false);
    assert.equal(actionsSource.includes('"name" in err'), true);
    assert.equal(actionsSource.includes('"AbortError"'), true);

    const savedLibSource = fs.readFileSync(
      path.join(repoRoot, "src", "lib", "saved-papers.ts"),
      "utf8",
    );
    assert.equal(savedLibSource.includes("isValidRealPaperId"), true);
    assert.equal(savedLibSource.includes("VALID_PAPER_IDS"), false);

    const savedListSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "saved", "saved-list.tsx"),
      "utf8",
    );
    assert.equal(savedListSource.includes("unavailableIds"), true);
    assert.equal(savedListSource.includes("Listing no longer available"), true);
    assert.equal(savedListSource.includes("Remove unavailable listing #"), true);
  });
});

describe("Step 5B.0: Import boundary, selector wiring, .gitignore, and .env.example", () => {
  it("prevents client components and catalog.ts from importing server-only modules", () => {
    const repoRoot = findRepoRoot();
    const catalogPath = path.join(repoRoot, "src", "lib", "catalog.ts");
    const catalogBad = extractModuleSpecifiers(
      fs.readFileSync(catalogPath, "utf8"),
    ).filter((spec) => isForbiddenServerImport(spec, catalogPath, repoRoot));
    assert.deepEqual(catalogBad, []);

    const violations: string[] = [];
    for (const file of collectSourceFiles(path.join(repoRoot, "src"))) {
      const source = fs.readFileSync(file, "utf8");
      if (!hasUseClientDirective(source)) continue;
      const bad = extractModuleSpecifiers(source).filter((spec) =>
        isForbiddenServerImport(spec, file, repoRoot),
      );
      if (bad.length > 0) {
        violations.push(
          `${path.relative(repoRoot, file).replace(/\\/g, "/")} -> ${bad.join(", ")}`,
        );
      }
    }
    assert.deepEqual(violations, []);
  });

  it("wires detail page, sitemap, robots, and blocks secrets/PDFs in .gitignore and .env.example", () => {
    const repoRoot = findRepoRoot();
    const detailPage = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "page.tsx"),
      "utf8",
    );
    assert.equal(detailPage.includes("SAMPLE_PAPERS"), false);
    assert.equal(detailPage.includes("REAL_PAPERS"), false);
    assert.equal(detailPage.includes("getActivePublicPapers"), true);
    assert.equal(detailPage.includes("getActiveVisiblePublicPapers"), true);
    assert.equal(detailPage.includes("getActiveSeoConfig"), true);

    const sitemapSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "sitemap.ts"),
      "utf8",
    );
    const robotsSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "robots.ts"),
      "utf8",
    );
    assert.equal(sitemapSource.includes("getActiveSeoConfig"), true);
    assert.equal(robotsSource.includes("getActiveSeoConfig"), true);

    const gitignore = fs.readFileSync(path.join(repoRoot, ".gitignore"), "utf8");
    for (const entry of [
      ".env.r2-upload.local",
      "*.r2-upload*",
      "*.r2-verify*",
      "raw-papers/",
      "/*.pdf",
    ]) {
      assert.equal(gitignore.includes(entry), true, `.gitignore missing ${entry}`);
    }

    const envExample = fs.readFileSync(
      path.join(repoRoot, ".env.example"),
      "utf8",
    );
    assert.equal(envExample.includes(".env.r2-upload.local"), true);
    assert.equal(envExample.includes("write"), true);
  });

  it("forwards active papers in getCoursesForDepartmentAndSemester and getRelatedCoursesInDepartment", () => {
    const realA = toPublicPaper(
      makeRealFixture({
        id: "10001",
        department: "software-engineering",
        course: "Software Quality Assurance",
        courseCode: "CSC-406",
        semester: "Semester III",
      }),
      { fileDeliveryEnabled: true },
    );
    const realB = toPublicPaper(
      makeRealFixture({
        id: "10002",
        slug: "formal-methods-midterm-2025",
        department: "software-engineering",
        course: "Formal Methods",
        courseCode: "CSC-407",
        semester: "Semester III",
      }),
      { fileDeliveryEnabled: true },
    );

    const semCourses = getCoursesForDepartmentAndSemester(
      "software-engineering",
      "Semester III",
      [realA, realB],
    );
    assert.deepEqual(
      semCourses.map((c) => c.courseSlug).sort(),
      ["csc-406-software-quality-assurance", "csc-407-formal-methods"],
    );

    const relatedCourses = getRelatedCoursesInDepartment(
      "software-engineering",
      "csc-406-software-quality-assurance",
      5,
      [realA, realB],
    );
    assert.deepEqual(
      relatedCourses.map((c) => c.courseSlug),
      ["csc-407-formal-methods"],
    );

    const repoRoot = findRepoRoot();
    const browserSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "papers-browser.tsx"),
      "utf8",
    );
    assert.match(
      browserSource,
      /getCoursesForDepartmentAndSemester\(\s*activeDepartment\.slug,\s*activeSemesterDef\.label,\s*visiblePapers,?\s*\)/,
    );
  });
});
