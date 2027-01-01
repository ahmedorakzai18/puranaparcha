import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  SAMPLE_PAPERS,
  UNIDENTIFIED_TEACHER,
  buildCourseSlug,
  formatFileSizeBytes,
  formatPageCount,
  formatPaperFileMeta,
  getPaperFileAvailabilityText,
  getPaperPath,
  getValidatedPaperFileAccess,
  isSafePaperFileUrl,
  isValidSha256,
  normalizeCourseCode,
  resolveCanonicalTeacher,
  slugify,
  toPublicPaper,
  type PublicPaper,
  type RealPaperProvenance,
  type RealPaperRecord,
  type StorageKey,
} from "../src/lib/catalog";
import {
  SITE_ORIGIN,
  buildBreadcrumbJsonLd,
  getIndexingDecision,
  serializeJsonLd,
} from "../src/lib/seo-policy";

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
            reference: "/files/internal-ref.pdf",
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

describe("Step 5A.5: File access link attrs, regex, and no Link/prefetch to /api", () => {
  it("enforces exact link attrs, min-h-11, sr-only new tab, and no download attr on paper-actions.tsx", () => {
    const repoRoot = findRepoRoot();
    const actions = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "paper-actions.tsx"),
      "utf8",
    );

    assert.match(actions, /<a\s+href=\{validatedAccess\.downloadUrl\}\s+rel="noreferrer"/);
    assert.match(
      actions,
      /<a\s+href=\{validatedAccess\.viewUrl\}\s+target="_blank"\s+rel="noopener noreferrer"/,
    );
    assert.equal(
      /<a[\s\S]*?href=\{validatedAccess\.downloadUrl\}[\s\S]*?\bdownload\b/.test(actions),
      false,
    );
    assert.equal(actions.includes("min-h-11"), true);
    assert.equal(actions.includes("aria-describedby={describedByIds}"), true);
    assert.equal(actions.includes("(opens in a new tab)"), true);
    assert.equal(actions.includes('aria-hidden="true"'), true);
    assert.equal(actions.includes('focusable="false"'), true);
    assert.equal(actions.includes("motion-safe:transition-colors"), true);
    assert.equal(actions.includes("sr-only"), true);
    assert.equal(/<h2[^>]*className="sr-only"/.test(actions), true);
    assert.equal(/<Link[\s\S]*?validatedAccess/.test(actions), false);
    assert.equal(actions.includes("prefetch"), false);
    assert.equal(actions.includes("/api/"), false);
  });

  it("rejects evil, sample, extra-query, and mismatched URLs via regex validation", () => {
    assert.equal(isSafePaperFileUrl("/api/papers/10001/file", "view"), true);
    assert.equal(
      isSafePaperFileUrl("/api/papers/10001/file?download=1", "download"),
      true,
    );

    const badUrls = [
      "javascript:alert(1)",
      "https://evil.example/api/papers/10001/file",
      "//evil.example/api/papers/10001/file",
      "/api/papers/1001/file",
      "/api/papers/1999/file?download=1",
      "/api/papers/010001/file",
      "/api/papers/10001/file?download=1&extra=true",
      "/api/papers/10001/file?foo=bar",
      "/api/papers/10001/file#frag",
      "/api/papers/10001/file?download=2",
    ];
    for (const url of badUrls) {
      assert.equal(isSafePaperFileUrl(url, "view"), false, `view rejected: ${url}`);
      assert.equal(isSafePaperFileUrl(url, "download"), false, `download rejected: ${url}`);
    }

    const samplePub = toPublicPaper(SAMPLE_PAPERS[0], { fileDeliveryEnabled: true });
    assert.equal(getValidatedPaperFileAccess(samplePub), null);

    const spoofedSample: PublicPaper = {
      ...samplePub,
      fileAccess: {
        state: "available",
        viewUrl: "/api/papers/1001/file",
        downloadUrl: "/api/papers/1001/file?download=1",
      },
    };
    assert.equal(getValidatedPaperFileAccess(spoofedSample), null);

    const mismatchedReal: PublicPaper = {
      ...toPublicPaper(makeRealFixture({ id: "10001" })),
      fileAccess: {
        state: "available",
        viewUrl: "/api/papers/10002/file",
        downloadUrl: "/api/papers/10002/file?download=1",
      },
    };
    assert.equal(getValidatedPaperFileAccess(mismatchedReal), null);
  });

  it("ensures no Link/prefetch targets /api and sw.js never cache-firsts detail HTML", () => {
    const repoRoot = findRepoRoot();
    const pageSource = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "page.tsx"),
      "utf8",
    );
    const paperRowSource = fs.readFileSync(
      path.join(repoRoot, "src", "components", "paper-row.tsx"),
      "utf8",
    );
    const swSource = fs.readFileSync(path.join(repoRoot, "public", "sw.js"), "utf8");

    assert.equal(pageSource.includes("/api/"), false);
    assert.equal(pageSource.includes("contentUrl"), false);
    assert.equal(pageSource.includes("prefetch"), false);
    assert.equal(paperRowSource.includes("/api/"), false);
    assert.equal(paperRowSource.includes("download"), false);

    assert.equal(swSource.includes('request.mode === "navigate"'), true);
    assert.equal(swSource.includes('url.pathname.startsWith("/api/")'), true);
    assert.equal(swSource.includes('url.pathname === "/saved"'), true);
    assert.equal(swSource.includes("/papers/"), false);
    assert.equal(swSource.includes("r2.cloudflarestorage.com"), true);
  });
});

describe("Step 5A.5: Canonical share flow, partial aria, honest states, and withdrawn", () => {
  it("uses SITE_ORIGIN canonical share URL stripping query/hash, AbortError ignored, textarea + input fallbacks", () => {
    const repoRoot = findRepoRoot();
    const actions = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "paper-actions.tsx"),
      "utf8",
    );

    assert.equal(actions.includes("SITE_ORIGIN"), true);
    assert.equal(actions.includes("window.location"), false);
    assert.equal(actions.includes('canonicalPath.split(/[?#]/)[0]'), true);
    assert.equal(actions.includes('url.search = ""'), true);
    assert.equal(actions.includes('url.hash = ""'), true);
    assert.equal(actions.includes("navigator.share"), true);
    assert.equal(actions.includes("AbortError"), true);
    assert.equal(actions.includes("navigator.clipboard"), true);
    assert.equal(actions.includes('document.createElement("textarea")'), true);
    assert.equal(actions.includes('document.execCommand("copy")'), true);
    assert.equal(actions.includes('id="paper-share-fallback"'), true);
    assert.equal(actions.includes("readOnly"), true);
    assert.equal(actions.includes('aria-live="polite"'), true);
    assert.equal(actions.includes("Link copied. Ready to paste into WhatsApp."), true);

    // Verify canonical URL building logic strips query and pins SITE_ORIGIN
    const canonical = getPaperPath(SAMPLE_PAPERS[0]);
    const built = new URL(canonical.split(/[?#]/)[0] || "/", SITE_ORIGIN);
    built.search = "";
    built.hash = "";
    assert.equal(built.toString(), `${SITE_ORIGIN}${canonical}`);
    assert.equal(built.toString().includes("?"), false);
    assert.equal(built.toString().includes("/api/"), false);
  });

  it("wires partial warning role=note id=paper-partial-warning and metadata id=paper-file-meta", () => {
    const repoRoot = findRepoRoot();
    const actions = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "paper-actions.tsx"),
      "utf8",
    );

    assert.equal(actions.includes('const metaId = "paper-file-meta"'), true);
    assert.equal(
      actions.includes('const partialWarningId = "paper-partial-warning"'),
      true,
    );
    assert.equal(actions.includes('role="note"'), true);
    assert.equal(actions.includes("Partial paper:"), true);
    assert.equal(actions.includes("Some pages"), true);
    assert.equal(actions.includes("WhatsApp"), true);
    assert.equal(actions.includes("Temporary links expire"), true);
    assert.equal(actions.includes("Saved papers stay in this browser only"), true);
  });

  it("renders exact honest non-available wording with zero buttons and withdrawn without Save/reason", () => {
    const repoRoot = findRepoRoot();
    const actions = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "paper-actions.tsx"),
      "utf8",
    );
    const page = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "page.tsx"),
      "utf8",
    );

    // Honest non-available copy present inside the non-validated branch
    assert.equal(
      actions.includes(
        "No file or scan is attached to this sample listing yet. Real files will only appear after student submission and review.",
      ),
      true,
    );
    assert.equal(
      actions.includes(
        "A file for this listing is pending review and is not available yet.",
      ),
      true,
    );
    assert.equal(
      actions.includes(
        "This past paper record does not have a file attached yet. You can request a copy or contribute a readable scan once uploads open.",
      ),
      true,
    );
    assert.equal(
      actions.includes(
        "No accessible file is available for this listing right now. You can request a copy or contribute a readable scan once uploads open.",
      ),
      true,
    );

    // Only validatedAccess branch renders Download/Open anchors
    const unavailableSection = actions.split(") : (")[1] ?? "";
    assert.equal(unavailableSection.includes("Download PDF"), false);
    assert.equal(unavailableSection.includes("Open PDF"), false);
    assert.equal(unavailableSection.includes('href="/contribute"'), true);
    assert.equal(unavailableSection.includes("href={requestHref}"), true);

    // Withdrawn branch has Removed pill, zero SaveButton/PaperActions, no reason, recovery links
    const withdrawnMatch = page.match(
      /if \(lookup\.status === "withdrawn"\) \{([\s\S]*?)\n  \}/,
    );
    assert.ok(withdrawnMatch, "Expected withdrawn branch in detail page");
    const withdrawnBlock = withdrawnMatch[1];
    assert.equal(withdrawnBlock.includes("Removed"), true);
    assert.equal(withdrawnBlock.includes("This listing has been withdrawn"), true);
    assert.equal(withdrawnBlock.includes("SaveButton"), false);
    assert.equal(withdrawnBlock.includes("PaperActions"), false);
    assert.equal(withdrawnBlock.includes("withdrawnReason"), false);
    assert.equal(withdrawnBlock.includes('href="/papers"'), true);
    assert.equal(withdrawnBlock.includes("/report?paper="), true);

    // Future withdrawn paper stays noindex, nofollow in seo-policy
    const withdrawnRecord = makeRealFixture({
      id: "10099",
      status: "Withdrawn",
      withdrawnReason: "SECRET-MOD-REASON",
    });
    const decision = getIndexingDecision(
      { routeType: "detail", rawPaperParam: getPaperPath(withdrawnRecord).slice(8) },
      { publicIndexingEnabled: "true", papers: [withdrawnRecord] },
    );
    assert.equal(decision.indexable, false);
    assert.equal(decision.follow, false);
    assert.equal(decision.reason, "withdrawn");
    assert.equal(decision.canonicalPath, null);
  });

  it("enforces layout polish, breadcrumbs wrap, SHA-256 collapsed details, and Unidentified teacher", () => {
    const repoRoot = findRepoRoot();
    const page = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "page.tsx"),
      "utf8",
    );
    const breadcrumbs = fs.readFileSync(
      path.join(repoRoot, "src", "components", "breadcrumbs.tsx"),
      "utf8",
    );

    assert.equal(page.includes("max-w-3xl"), true);
    assert.equal(page.includes("overflow-x-clip"), true);
    assert.equal(page.includes('isSample ? "Sample" : "Past paper"'), true);
    assert.equal(page.includes("sm:grid-cols-2"), true);
    assert.equal(page.includes("lg:grid-cols-3"), false);
    assert.equal(page.includes("resolveCanonicalTeacher(paper.teacher)"), true);
    assert.equal(page.includes("paper.solutionsStatus"), true);
    assert.equal(page.includes("isValidSha256(paper.sha256)"), true);
    assert.equal(page.includes("<details"), true);
    assert.equal(page.includes("File checksum (SHA-256)"), true);
    assert.equal(page.includes("View all {paper.course}"), true);
    assert.equal(page.includes("{relatedItems.length > 0 &&"), true);
    assert.equal(page.includes("data-sticky-back-link"), false); // kept inside Breadcrumbs
    assert.equal(breadcrumbs.includes("data-sticky-back-link"), true);
    assert.equal(breadcrumbs.includes("flex-wrap"), true);
    assert.equal(breadcrumbs.includes("min-w-0"), true);

    // Subtitle omits null semester (never prints "Not recorded" in subtitle)
    assert.match(page, /paper\.semester\s*&&\s*paper\.semester\.trim\(\)/);
  });
});

describe("Step 5A.5: Formatter edges, SHA validation, leak check, and import boundary", () => {
  it("covers formatter edge cases and never infers Complete", () => {
    assert.equal(formatPaperFileMeta({}), "PDF");
    assert.equal(
      formatPaperFileMeta({ pageCount: 0, fileSizeBytes: -10, completeness: null }),
      "PDF",
    );
    assert.equal(
      formatPaperFileMeta({ pageCount: 1, fileSizeBytes: 500, completeness: undefined }),
      "PDF · 1 page · 500 B",
    );
    assert.equal(
      formatPaperFileMeta({
        pageCount: 6,
        fileSizeBytes: 2 * 1024 * 1024,
        completeness: "Partial",
      }),
      "PDF · 6 pages · 2.0 MB · Partial",
    );
    assert.equal(formatPaperFileMeta({ completeness: "Complete" }).includes("Complete"), true);
    assert.equal(formatPaperFileMeta({}).includes("Complete"), false);
    assert.equal(formatFileSizeBytes(Number.NaN), null);
    assert.equal(formatPageCount(1.5), null);
    assert.equal(resolveCanonicalTeacher(null), UNIDENTIFIED_TEACHER);
    assert.equal(resolveCanonicalTeacher("   "), UNIDENTIFIED_TEACHER);
    assert.equal(resolveCanonicalTeacher("Dr. A. Khan"), "Dr. A. Khan");
    assert.equal(isValidSha256(VALID_SHA256), true);
    assert.equal(isValidSha256(VALID_SHA256.toUpperCase()), false);
    assert.equal(isValidSha256("abc123"), false);
    assert.equal(isValidSha256(null), false);

    const livePub = toPublicPaper(makeRealFixture({ id: "10001" }), {
      fileDeliveryEnabled: true,
    });
    assert.equal(getPaperFileAvailabilityText(livePub), "PDF available");
  });

  it("never leaks private fields or R2 host in PublicPaper, JSON-LD, or detail source", () => {
    const repoRoot = findRepoRoot();
    const raw = makeRealFixture({
      id: "10005",
      withdrawnReason: "SECRET-REASON-XYZ",
    });
    const pub = toPublicPaper(raw, { fileDeliveryEnabled: true });
    const serialized = JSON.stringify(pub);

    const breadcrumbJson = serializeJsonLd(
      buildBreadcrumbJsonLd([
        { name: "Home", path: "/" },
        { name: "Papers", path: "/papers" },
        { name: "2025", path: getPaperPath(pub) },
      ]),
    );
    assert.equal(breadcrumbJson.includes("contentUrl"), false);
    assert.equal(breadcrumbJson.includes("/api/"), false);
    assert.equal(breadcrumbJson.includes("r2.cloudflarestorage.com"), false);

    const page = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "page.tsx"),
      "utf8",
    );
    const actions = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "paper-actions.tsx"),
      "utf8",
    );

    for (const secret of [
      "storageKey",
      "storageKeyVerified",
      "withdrawnReason",
      "r2.cloudflarestorage.com",
      "cleanedBy",
      "verifiedBy",
      "confidenceNotes",
      "X-Amz",
      "IMSciences",
      "Peshawar",
    ]) {
      assert.equal(serialized.includes(secret), false, `PublicPaper leaked ${secret}`);
      assert.equal(page.includes(secret), false, `page.tsx leaked ${secret}`);
      assert.equal(actions.includes(secret), false, `paper-actions.tsx leaked ${secret}`);
    }
  });

  it("enforces client import boundary on paper-actions.tsx", () => {
    const repoRoot = findRepoRoot();
    const actions = fs.readFileSync(
      path.join(repoRoot, "src", "app", "papers", "[paper]", "paper-actions.tsx"),
      "utf8",
    );
    const imports = extractModuleSpecifiers(actions);
    for (const spec of imports) {
      assert.equal(spec.includes("r2-storage"), false, `Forbidden import: ${spec}`);
      assert.equal(spec.includes("data/papers"), false, `Forbidden import: ${spec}`);
      assert.equal(spec.startsWith("@aws-sdk"), false, `Forbidden import: ${spec}`);
    }
  });
});
