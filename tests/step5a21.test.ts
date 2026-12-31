import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  REAL_PAPERS,
  getPublicRealPapers,
  getRealPapersForDepartment,
  getVisiblePublicRealPapers,
} from "../src/data/papers";
import {
  LIVE_URL,
  SAMPLE_PAPERS,
  buildCourseSlug,
  getAttachmentState,
  getVisiblePapers,
  hasAttachedFile,
  isValidFileReference,
  normalizeCourseCode,
  slugify,
  toPublicPaper,
  type PublicPaper,
  type RealPaperProvenance,
  type RealPaperRecord,
  type SamplePaper,
  type StorageKey,
} from "../src/lib/catalog";

const VALID_SHA256 =
  "a3f1b2c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f80";
const VALID_STORAGE_KEY: StorageKey =
  "imsciences/se/csc-406/2025-midterm-v1.pdf";
const ALT_STORAGE_KEY: StorageKey =
  "imsciences/se/csc-406/2025-midterm-v2.pdf";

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
  throw new Error("Could not locate repository root for import boundary test");
}

function stripCommentsPreservingStrings(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    // String literals (single, double, template)
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < source.length) {
        const cur = source[i];
        out += cur;
        if (cur === "\\") {
          if (i + 1 < source.length) {
            out += source[i + 1];
            i += 2;
            continue;
          }
        }
        if (cur === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    // Line comment
    if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") {
        i += 1;
      }
      continue;
    }

    // Block comment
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

function resolvesToDataPapers(
  specifier: string,
  fromFile: string,
  repoRoot: string,
): boolean {
  const dataPapersDir = path.resolve(repoRoot, "src", "data", "papers");
  const normalizedSpec = specifier.replace(/\\/g, "/");

  let candidate: string | null = null;
  if (normalizedSpec.startsWith("@/")) {
    candidate = path.resolve(repoRoot, "src", normalizedSpec.slice(2));
  } else if (normalizedSpec.startsWith("./") || normalizedSpec.startsWith("../")) {
    candidate = path.resolve(path.dirname(fromFile), normalizedSpec);
  } else if (
    normalizedSpec === "src/data/papers" ||
    normalizedSpec.startsWith("src/data/papers/")
  ) {
    candidate = path.resolve(repoRoot, normalizedSpec);
  }

  if (!candidate) return false;
  const rel = path.relative(dataPapersDir, candidate).replace(/\\/g, "/");
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function findForbiddenDataPaperImports(
  source: string,
  fromFile: string,
  repoRoot: string,
): string[] {
  return extractModuleSpecifiers(source).filter((spec) =>
    resolvesToDataPapers(spec, fromFile, repoRoot),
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

describe("Step 5A.2.1: Dual storageKey null bypass fixes", () => {
  it("fails closed when record storageKey is null even if attachment has verified valid key", () => {
    const bypass = makeRealFixture({
      storageKey: null,
      attachment: {
        state: "available",
        storageKey: VALID_STORAGE_KEY,
        storageKeyVerified: true,
      },
    });
    assert.equal(getAttachmentState(bypass), "unavailable");
    assert.equal(hasAttachedFile(bypass), false);
  });

  it("fails closed when attachment storageKey is null even if record has valid key", () => {
    const reverseBypass = makeRealFixture({
      storageKey: VALID_STORAGE_KEY,
      attachment: {
        state: "available",
        storageKey: null,
        storageKeyVerified: true,
      },
    });
    assert.equal(getAttachmentState(reverseBypass), "unavailable");
    assert.equal(hasAttachedFile(reverseBypass), false);
  });

  it("fails closed on mismatch or undefined record storageKey, allows authoritative agreement", () => {
    const mismatch = makeRealFixture({
      storageKey: VALID_STORAGE_KEY,
      attachment: {
        state: "available",
        storageKey: ALT_STORAGE_KEY,
        storageKeyVerified: true,
      },
    });
    assert.equal(getAttachmentState(mismatch), "unavailable");

    const undefinedRecordKey = {
      ...makeRealFixture(),
      storageKey: undefined as unknown as StorageKey | null,
    };
    assert.equal(getAttachmentState(undefinedRecordKey), "unavailable");

    const authoritativeOnly = makeRealFixture({
      storageKey: VALID_STORAGE_KEY,
      attachment: { state: "available", storageKeyVerified: true },
    });
    assert.equal(getAttachmentState(authoritativeOnly), "available");
    assert.equal(hasAttachedFile(authoritativeOnly), true);

    const bothAgree = makeRealFixture({
      storageKey: VALID_STORAGE_KEY,
      attachment: {
        state: "available",
        storageKey: VALID_STORAGE_KEY,
        storageKeyVerified: true,
      },
    });
    assert.equal(getAttachmentState(bothAgree), "available");
    assert.equal(hasAttachedFile(bothAgree), true);
  });

  it("preserves backward compatibility for non-Real-shape fixtures without record storageKey", () => {
    const legacyFixture: SamplePaper = {
      ...SAMPLE_PAPERS[0],
      status: "Real",
      attachment: {
        state: "available",
        reference: "/files/demo.pdf",
        storageKey: VALID_STORAGE_KEY,
        storageKeyVerified: true,
      },
    };
    assert.equal("storageKey" in legacyFixture, false);
    assert.equal(getAttachmentState(legacyFixture), "available");
    assert.equal(hasAttachedFile(legacyFixture), true);

    const legacyNullKey: SamplePaper = {
      ...SAMPLE_PAPERS[0],
      status: "Real",
      attachment: {
        state: "available",
        storageKey: null,
        storageKeyVerified: true,
      },
    };
    assert.equal(getAttachmentState(legacyNullKey), "unavailable");
    assert.equal(hasAttachedFile(legacyNullKey), false);
  });
});

describe("Step 5A.2.1: Static import boundary for src/data/papers", () => {
  it("detects forbidden static, re-export, alias, dynamic, and require imports without comment false positives", () => {
    const repoRoot = findRepoRoot();
    const catalogFile = path.join(repoRoot, "src", "lib", "catalog.ts");
    const clientFile = path.join(repoRoot, "src", "components", "sample.tsx");

    assert.deepEqual(
      findForbiddenDataPaperImports(
        'import { REAL_PAPERS } from "../data/papers";',
        catalogFile,
        repoRoot,
      ),
      ["../data/papers"],
    );
    assert.deepEqual(
      findForbiddenDataPaperImports(
        'export * from "@/data/papers/software-engineering";',
        clientFile,
        repoRoot,
      ),
      ["@/data/papers/software-engineering"],
    );
    assert.deepEqual(
      findForbiddenDataPaperImports(
        'const mod = import("../data/papers/index");',
        catalogFile,
        repoRoot,
      ),
      ["../data/papers/index"],
    );
    assert.deepEqual(
      findForbiddenDataPaperImports(
        'const mod = require("../data/papers");',
        catalogFile,
        repoRoot,
      ),
      ["../data/papers"],
    );
    assert.deepEqual(
      findForbiddenDataPaperImports(
        '// Do not import "../data/papers"\n/* from "@/data/papers" */\nimport { SAMPLE_PAPERS } from "./catalog";',
        catalogFile,
        repoRoot,
      ),
      [],
    );
    assert.equal(hasUseClientDirective('"use client";\nexport const x = 1;'), true);
    assert.equal(
      hasUseClientDirective("/* header */\n'use client'\nexport const x = 1;"),
      true,
    );
    assert.equal(hasUseClientDirective("export const x = 1;"), false);
  });

  it("ensures src/lib/catalog.ts and all 'use client' files never import src/data/papers", () => {
    const repoRoot = findRepoRoot();
    const catalogPath = path.join(repoRoot, "src", "lib", "catalog.ts");
    const catalogSource = fs.readFileSync(catalogPath, "utf8");
    const catalogViolations = findForbiddenDataPaperImports(
      catalogSource,
      catalogPath,
      repoRoot,
    );
    assert.deepEqual(
      catalogViolations,
      [],
      `src/lib/catalog.ts must not import src/data/papers: ${catalogViolations.join(", ")}`,
    );

    const srcFiles = collectSourceFiles(path.join(repoRoot, "src"));
    const violations: string[] = [];
    let clientFileCount = 0;

    for (const file of srcFiles) {
      const source = fs.readFileSync(file, "utf8");
      if (!hasUseClientDirective(source)) continue;
      clientFileCount += 1;
      const bad = findForbiddenDataPaperImports(source, file, repoRoot);
      if (bad.length > 0) {
        violations.push(`${path.relative(repoRoot, file)} -> ${bad.join(", ")}`);
      }
    }

    assert.ok(clientFileCount > 0, "Expected at least one 'use client' file in src/");
    assert.deepEqual(
      violations,
      [],
      `Client files must not import src/data/papers:\n${violations.join("\n")}`,
    );
  });
});

describe("Step 5A.2.1: Defensive helpers and guards", () => {
  it("getVisiblePublicRealPapers excludes withdrawn while getPublicRealPapers keeps tombstones", () => {
    assert.equal(REAL_PAPERS.length, 12);
    assert.equal(getPublicRealPapers().length, 12);
    assert.equal(getVisiblePublicRealPapers().length, 12);
    assert.deepEqual(getPublicRealPapers([]), []);
    assert.deepEqual(getVisiblePublicRealPapers([]), []);

    const live = makeRealFixture({ id: "10001", status: "Real" });
    const withdrawn = makeRealFixture({
      id: "10002",
      status: "Withdrawn",
      withdrawnReason: "SECRET-MOD-REASON",
    });

    const allPublic = getPublicRealPapers([live, withdrawn]);
    assert.equal(allPublic.length, 2);
    assert.deepEqual(
      allPublic.map((p) => [p.id, p.status]),
      [
        ["10001", "Real"],
        ["10002", "Withdrawn"],
      ],
    );
    assert.equal("withdrawnReason" in allPublic[1], false);
    assert.equal("storageKey" in allPublic[1], false);

    const visibleOnly = getVisiblePublicRealPapers([live, withdrawn]);
    assert.equal(visibleOnly.length, 1);
    assert.equal(visibleOnly[0].id, "10001");
    assert.equal(visibleOnly[0].status, "Real");
  });

  it("rejects prototype keys in getRealPapersForDepartment", () => {
    const protoKeys = [
      "__proto__",
      "constructor",
      "toString",
      "valueOf",
      "hasOwnProperty",
      "prototype",
      " __proto__ ",
      "CONSTRUCTOR",
    ];
    for (const key of protoKeys) {
      assert.deepEqual(
        getRealPapersForDepartment(key),
        [],
        `Should return empty array for prototype key: ${key}`,
      );
    }
  });

  it("getVisiblePapers includes strictly Real and Sample statuses only", () => {
    const real = toPublicPaper(makeRealFixture({ id: "10001", status: "Real" }));
    const sample = SAMPLE_PAPERS[0];
    const withdrawn = toPublicPaper(
      makeRealFixture({ id: "10002", status: "Withdrawn" }),
    );
    const unknownStatus = {
      ...SAMPLE_PAPERS[1],
      id: "1099",
      status: "Draft",
    } as unknown as SamplePaper;
    const lowercaseReal = {
      ...SAMPLE_PAPERS[2],
      id: "1098",
      status: "real",
    } as unknown as SamplePaper;
    const missingStatus = {
      ...SAMPLE_PAPERS[3],
      id: "1097",
      status: undefined,
    } as unknown as SamplePaper;

    const visible = getVisiblePapers([
      real,
      sample,
      withdrawn,
      unknownStatus,
      lowercaseReal,
      missingStatus,
    ]);
    assert.deepEqual(
      visible.map((p) => p.id),
      ["10001", sample.id],
    );
  });

  it("rejects /api navigation paths in isValidFileReference", () => {
    const apiPaths = [
      "/api",
      "/api/",
      "/api/papers/10001/file",
      "/API/papers/10001/file",
      "/api?foo=bar",
      "/api#section",
      "//api/file",
      "/%61pi/papers/10001/file",
      `${LIVE_URL}/api`,
      `${LIVE_URL}/api/papers/10001/file`,
    ];
    for (const ref of apiPaths) {
      assert.equal(
        isValidFileReference(ref),
        false,
        `Must reject api navigation path: ${ref}`,
      );
    }
    assert.equal(isValidFileReference("/files/demo.pdf"), true);
  });

  it("supports optional variant field on RealPaperRecord for duplicate exam slots", () => {
    const makeup = makeRealFixture({ id: "10003", variant: "Makeup" });
    const setA = makeRealFixture({ id: "10004", variant: "Set A" });
    const standard = makeRealFixture({ id: "10005", variant: null });
    assert.equal(makeup.variant, "Makeup");
    assert.equal(setA.variant, "Set A");
    assert.equal(standard.variant, null);
  });
});

describe("Step 5A.2.1: Tightened PublicPaper projection and fileAccess contract", () => {
  it("prevents un-projected RealPaperRecord from satisfying PublicPaper and strips internal fields", () => {
    const raw = makeRealFixture({
      variant: "Set B",
      withdrawnReason: "SECRET-WITHDRAW-123",
      attachment: {
        state: "available",
        reference: "/files/internal-ref.pdf",
        storageKey: VALID_STORAGE_KEY,
        storageKeyVerified: true,
      },
    });

    // @ts-expect-error Un-projected RealPaperRecord must not satisfy narrowed PublicPaper
    const _rejectedUnprojected: PublicPaper = raw;
    assert.ok(_rejectedUnprojected);

    const projected: PublicPaper = toPublicPaper(raw);
    assert.deepEqual(projected.attachment, {
      state: "unavailable",
      reference: null,
    });
    assert.deepEqual(projected.fileAccess, {
      state: "unavailable",
      viewUrl: null,
      downloadUrl: null,
    });
    assert.equal("withdrawnReason" in projected, false);
    assert.equal("storageKey" in projected, false);
    assert.equal("storageKey" in (projected.attachment ?? {}), false);
    assert.equal("storageKeyVerified" in (projected.attachment ?? {}), false);
    assert.equal("confidenceNotes" in projected.provenance, false);
    assert.equal("cleanedBy" in projected.provenance, false);
    assert.equal("verifiedBy" in projected.provenance, false);

    const json = JSON.stringify(projected);
    assert.equal(json.includes("SECRET-WITHDRAW-123"), false);
    assert.equal(json.includes(VALID_STORAGE_KEY), false);
    assert.equal(json.includes("/files/internal-ref.pdf"), false);
    assert.equal(json.includes("storageKey"), false);
    assert.equal(json.includes("withdrawnReason"), false);
    assert.equal(json.includes("INTERNAL NOTE"), false);
  });
});
