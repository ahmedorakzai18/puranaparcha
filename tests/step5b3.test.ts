import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import {
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import {
  DEPARTMENTS,
  REAL_PAPER_ID_MIN,
  STANDARD_SEMESTERS,
  isValidStorageKey,
  type RealPaperRecord,
  type StorageKey,
} from "../src/lib/catalog";
import {
  MAX_REAL_PAPER_FILE_SIZE_BYTES,
  validateCatalog,
} from "../src/lib/catalog-validator";
import {
  R2_RESPONSE_CACHE_CONTROL,
  R2_RESPONSE_CONTENT_TYPE,
} from "../src/lib/r2-storage";

type CapturedIO = {
  out: string[];
  err: string[];
  stdout: (line: string) => void;
  stderr: (line: string) => void;
};

type UploadModule = {
  runUpload: (argv?: string[], deps?: Record<string, unknown>) => Promise<number>;
  parseEnvFile: (filePath: string) => Record<string, string>;
  isNotFoundError: (err: unknown) => boolean;
  validateR2Config: (env: Record<string, string | undefined>) => {
    ok: boolean;
    invalid?: string[];
    config?: Record<string, string>;
  };
  formatSafeError: (err: unknown) => string;
  DEPARTMENTS: Array<{ slug: string; aliases: string[] }>;
  MAX_REAL_PAPER_FILE_SIZE_BYTES: number;
  WARN_FILE_SIZE_BYTES: number;
  STORAGE_KEY_RE: RegExp;
  HANDLE_RE: RegExp;
  CANONICAL_SEMESTERS: string[];
};

type VerifyModule = {
  runVerify: (argv?: string[], deps?: Record<string, unknown>) => Promise<number>;
  parseEnvFile: (filePath: string) => Record<string, string>;
  isNotFoundError: (err: unknown) => boolean;
  STORAGE_KEY_RE: RegExp;
  EXPECTED_BUCKET: string;
};

const VALID_ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
const VALID_ACCESS_KEY = "TEST_ACCESS_KEY_SECRET_12345";
const VALID_SECRET_KEY = "TEST_SECRET_ACCESS_KEY_67890";
const VALID_BUCKET = "puranaparcha-papers";
const VALID_KEY: StorageKey = "imsciences/se/csc-406/2025-midterm-v1.pdf";

const VALID_ENV: Record<string, string> = {
  R2_ACCOUNT_ID: VALID_ACCOUNT_ID,
  R2_ACCESS_KEY_ID: VALID_ACCESS_KEY,
  R2_SECRET_ACCESS_KEY: VALID_SECRET_KEY,
  R2_BUCKET: VALID_BUCKET,
};

const nativeImport = new Function("u", "return import(u)") as (
  url: string,
) => Promise<unknown>;

function findRepoRoot(): string {
  for (const start of [process.cwd(), __dirname]) {
    let dir = start;
    while (true) {
      if (
        fs.existsSync(path.join(dir, "package.json")) &&
        fs.existsSync(path.join(dir, "scripts", "r2-upload.mjs"))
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

const REPO_ROOT = findRepoRoot();

async function loadUploadModule(): Promise<UploadModule> {
  return (await nativeImport(
    pathToFileURL(path.join(REPO_ROOT, "scripts", "r2-upload.mjs")).href,
  )) as UploadModule;
}

async function loadVerifyModule(): Promise<VerifyModule> {
  return (await nativeImport(
    pathToFileURL(path.join(REPO_ROOT, "scripts", "r2-verify.mjs")).href,
  )) as VerifyModule;
}

function makeIO(): CapturedIO {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    stdout: (line) => out.push(line),
    stderr: (line) => err.push(line),
  };
}

function makeValidPdfBuffer(targetSize?: number): Buffer {
  const header = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n");
  const footer = Buffer.from("\n%%EOF\n");
  if (!targetSize || targetSize <= header.length + footer.length) {
    return Buffer.concat([header, footer]);
  }
  const padLen = targetSize - header.length - footer.length;
  return Buffer.concat([header, Buffer.alloc(padLen, 0x20), footer]);
}

function withTempDir(fn: (dir: string) => Promise<void> | void): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-step5b3-"));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

function baseUploadArgs(filePath: string, extra: string[] = []): string[] {
  return [
    "--file",
    filePath,
    "--key",
    VALID_KEY,
    "--id",
    String(REAL_PAPER_ID_MIN),
    "--pages",
    "4",
    "--dept",
    "software-engineering",
    "--course",
    "Software Quality Assurance",
    "--course-code",
    "CSC-406",
    "--exam",
    "Midterm",
    "--year",
    "2025",
    "--collected",
    "2026-12-20",
    "--cleaned",
    "ahmed",
    "--verified",
    "partner-1",
    ...extra,
  ];
}

function makeHttpError(name: string, statusCode?: number, message = "raw sdk message"): Error & {
  $metadata?: { httpStatusCode?: number };
} {
  const err = new Error(message) as Error & {
    $metadata?: { httpStatusCode?: number };
  };
  err.name = name;
  if (statusCode !== undefined) {
    err.$metadata = { httpStatusCode: statusCode };
  }
  return err;
}

function assertNoSecrets(io: CapturedIO): void {
  const combined = [...io.out, ...io.err].join("\n");
  assert.ok(!combined.includes(VALID_ACCOUNT_ID), "leaked account ID");
  assert.ok(!combined.includes(VALID_ACCESS_KEY), "leaked access key");
  assert.ok(!combined.includes(VALID_SECRET_KEY), "leaked secret key");
  assert.ok(
    !combined.includes("r2.cloudflarestorage.com"),
    "leaked R2 endpoint",
  );
  assert.ok(!combined.includes("X-Amz-Signature"), "leaked signed URL");
}

function makeRealRecord(
  overrides: Partial<RealPaperRecord> = {},
): RealPaperRecord {
  const key = "storageKey" in overrides ? (overrides.storageKey ?? null) : VALID_KEY;
  return {
    id: overrides.id ?? "10001",
    legacyId: overrides.legacyId ?? "10001",
    slug: overrides.slug ?? "software-quality-assurance-midterm-2025",
    institute: "IMSciences Peshawar",
    title: "Software Quality Assurance Midterm 2025",
    department: "software-engineering",
    courseCode: "CSC-406",
    normalizedCourseCode: "CSC406",
    course: "Software Quality Assurance",
    courseSlug: "csc-406-software-quality-assurance",
    courseAliases: [],
    semester: "semester" in overrides ? (overrides.semester ?? null) : "Semester VII",
    year: overrides.year ?? 2025,
    academicTerm: "academicTerm" in overrides ? (overrides.academicTerm ?? null) : "Fall 2025",
    examType: overrides.examType ?? "Midterm",
    teacher: "teacher" in overrides ? (overrides.teacher ?? null) : null,
    section: "section" in overrides ? (overrides.section ?? null) : null,
    status: overrides.status ?? "Real",
    provenance: {
      source: "Student scan",
      recordedDate: "2026-12-28",
      verification: "Verified",
      sourceType: "student-scan",
      collectedDate: "2026-12-20",
      cleanedBy: "ahmed",
      verifiedBy: "partner-1",
      verifiedDate: "2026-12-27",
      confidenceNotes: null,
      fieldConfidence: {
        courseCode: "Verified",
        semester:
          "semester" in overrides && overrides.semester === null
            ? "Unknown"
            : "Verified",
        academicTerm: "Verified",
        year: "Verified",
        examType: "Verified",
        teacher: "Unknown",
        section: "Unknown",
        completeness: "Verified",
      },
    },
    addedOrder: overrides.addedOrder ?? 10001,
    topics: [],
    completeness: "Complete",
    pageCount: "pageCount" in overrides ? (overrides.pageCount ?? null) : 4,
    fileSizeBytes:
      "fileSizeBytes" in overrides ? (overrides.fileSizeBytes ?? null) : 128,
    sha256: "sha256" in overrides ? (overrides.sha256 ?? null) : "a".repeat(64),
    storageKey: key,
    attachment:
      "attachment" in overrides
        ? overrides.attachment
        : {
            state: "available",
            reference: null,
            storageKey: key,
            storageKeyVerified: true,
          },
    fileStatus: "Available",
    sourceStatus: "student-scan",
    solutionsStatus: "No solutions",
    updatedStatus: "2026-12-28",
    ...("variant" in overrides ? { variant: overrides.variant } : {}),
    ...("withdrawnReason" in overrides
      ? { withdrawnReason: overrides.withdrawnReason }
      : {}),
  };
}

describe("Step 5B.3 R2 upload CLI (mocked, zero network)", () => {
  it("defaults to dry-run with zero HeadObject/PutObject calls and prints skeleton with storageKeyVerified=false", async () => {
    const mod = await loadUploadModule();
    await withTempDir(async (dir) => {
      const pdfBuf = makeValidPdfBuffer(128);
      const pdfPath = path.join(dir, "paper.pdf");
      fs.writeFileSync(pdfPath, pdfBuf);

      let clientCreated = false;
      const io = makeIO();
      const code = await mod.runUpload(baseUploadArgs(pdfPath), {
        env: VALID_ENV,
        cwd: dir,
        stdout: io.stdout,
        stderr: io.stderr,
        createClient: () => {
          clientCreated = true;
          throw new Error("should not create S3Client in dry-run");
        },
        now: () => new Date("2026-12-29T00:00:00Z"),
      });

      assert.equal(code, 0);
      assert.equal(clientCreated, false);
      assertNoSecrets(io);
      assert.ok(io.out[0]?.includes("DRY RUN"));

      const skeleton = JSON.parse(io.out.slice(1).join("\n")) as RealPaperRecord;
      assert.equal(skeleton.id, "10001");
      assert.equal(skeleton.storageKey, VALID_KEY);
      assert.equal(isValidStorageKey(skeleton.storageKey), true);
      assert.equal(skeleton.fileSizeBytes, pdfBuf.length);
      assert.equal(
        skeleton.sha256,
        crypto.createHash("sha256").update(pdfBuf).digest("hex"),
      );
      assert.equal(skeleton.attachment?.storageKeyVerified, false);
      assert.equal(skeleton.attachment?.state, "pending");
      assert.equal(skeleton.provenance.cleanedBy, "ahmed");
      assert.equal(skeleton.provenance.verifiedBy, "partner-1");
      assert.equal(skeleton.provenance.verifiedDate, "2026-12-29");
      const valResult = validateCatalog([skeleton]);
      assert.equal(valResult.ok, true, JSON.stringify(valResult.errors));
    });
  });

  it("rejects directory, wrong extension, empty, bad magic, missing EOF, and oversize PDFs", async () => {
    const mod = await loadUploadModule();
    await withTempDir(async (dir) => {
      const subDir = path.join(dir, "folder.pdf");
      fs.mkdirSync(subDir);
      const txtPath = path.join(dir, "notes.txt");
      fs.writeFileSync(txtPath, makeValidPdfBuffer());
      const emptyPath = path.join(dir, "empty.pdf");
      fs.writeFileSync(emptyPath, Buffer.alloc(0));
      const badMagicPath = path.join(dir, "bad-magic.pdf");
      fs.writeFileSync(badMagicPath, Buffer.from("NOTPDF\n%%EOF\n"));
      const noEofPath = path.join(dir, "no-eof.pdf");
      fs.writeFileSync(
        noEofPath,
        Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(1200, 0x20)]),
      );
      const oversizePath = path.join(dir, "huge.pdf");
      fs.writeFileSync(
        oversizePath,
        makeValidPdfBuffer(MAX_REAL_PAPER_FILE_SIZE_BYTES + 1),
      );

      for (const [label, target, expected] of [
        ["directory", subDir, /directory/i],
        ["non-pdf ext", txtPath, /\.pdf/i],
        ["empty", emptyPath, /empty/i],
        ["bad magic", badMagicPath, /%PDF-/i],
        ["missing eof", noEofPath, /%%EOF/i],
        ["oversize", oversizePath, /5 MiB/i],
      ] as const) {
        const io = makeIO();
        const code = await mod.runUpload(baseUploadArgs(target), {
          cwd: dir,
          env: {},
          stdout: io.stdout,
          stderr: io.stderr,
        });
        assert.equal(code, 1, `${label} should fail`);
        assert.match(io.err.join("\n"), expected, `${label} error message`);
      }
    });
  });

  it("rejects symlink PDF inputs when supported by OS", async (t) => {
    const mod = await loadUploadModule();
    await withTempDir(async (dir) => {
      const realPath = path.join(dir, "real.pdf");
      fs.writeFileSync(realPath, makeValidPdfBuffer());
      const linkPath = path.join(dir, "link.pdf");
      try {
        fs.symlinkSync(realPath, linkPath, "file");
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "EPERM" || code === "EACCES") {
          t.skip("OS does not permit creating file symlinks without elevation");
          return;
        }
        throw err;
      }

      const io = makeIO();
      const code = await mod.runUpload(baseUploadArgs(linkPath), {
        cwd: dir,
        env: {},
        stdout: io.stdout,
        stderr: io.stderr,
      });
      assert.equal(code, 1);
      assert.match(io.err.join("\n"), /symlink/i);
    });
  });

  it("warns on PDFs larger than 2 MiB while still succeeding under 5 MiB", async () => {
    const mod = await loadUploadModule();
    await withTempDir(async (dir) => {
      const pdfPath = path.join(dir, "large-ok.pdf");
      fs.writeFileSync(pdfPath, makeValidPdfBuffer(2 * 1024 * 1024 + 1024));

      const io = makeIO();
      const code = await mod.runUpload(baseUploadArgs(pdfPath), {
        cwd: dir,
        env: {},
        stdout: io.stdout,
        stderr: io.stderr,
      });
      assert.equal(code, 0);
      assert.match(io.err.join("\n"), /2 MiB/);
    });
  });

  it("rejects invalid id, year, pages, storageKey, dept/year/exam mismatch, and PII handles", async () => {
    const mod = await loadUploadModule();
    await withTempDir(async (dir) => {
      const pdfPath = path.join(dir, "valid.pdf");
      fs.writeFileSync(pdfPath, makeValidPdfBuffer());

      const cases: Array<[string, string[]]> = [
        ["id too low", ["--id", "1001"]],
        ["pages zero", ["--pages", "0"]],
        ["year low", ["--year", "1899"]],
        ["year high", ["--year", "2101"]],
        ["invalid key v0", ["--key", "imsciences/se/csc-406/2025-midterm-v0.pdf"]],
        [
          "dept mismatch",
          ["--key", "imsciences/cs/csc-406/2025-midterm-v1.pdf"],
        ],
        [
          "year mismatch",
          ["--key", "imsciences/se/csc-406/2024-midterm-v1.pdf"],
        ],
        [
          "exam mismatch",
          ["--key", "imsciences/se/csc-406/2025-final-v1.pdf"],
        ],
        ["email in cleaned", ["--cleaned", "ahmed@example.com"]],
        ["phone in verified", ["--verified", "03001234567"]],
        ["email in teacher", ["--teacher", "prof@example.com"]],
      ];

      for (const [label, overrides] of cases) {
        const overrideKeys = new Set(overrides.filter((_, i) => i % 2 === 0));
        const filteredBase: string[] = [];
        const base = baseUploadArgs(pdfPath);
        for (let i = 0; i < base.length; i += 2) {
          if (!overrideKeys.has(base[i])) {
            filteredBase.push(base[i], base[i + 1]);
          }
        }
        const io = makeIO();
        const code = await mod.runUpload([...filteredBase, ...overrides], {
          cwd: dir,
          env: {},
          stdout: io.stdout,
          stderr: io.stderr,
        });
        assert.equal(code, 1, `${label} should fail`);
        assert.ok(!io.err.join("\n").includes("ahmed@example.com"), "PII leaked");
        assert.ok(!io.err.join("\n").includes("03001234567"), "PII leaked");
      }
    });
  });

  it("refuses to overwrite when HeadObject succeeds", async () => {
    const mod = await loadUploadModule();
    await withTempDir(async (dir) => {
      const pdfPath = path.join(dir, "exists.pdf");
      fs.writeFileSync(pdfPath, makeValidPdfBuffer());

      const commands: unknown[] = [];
      const io = makeIO();
      const code = await mod.runUpload([...baseUploadArgs(pdfPath), "--upload"], {
        cwd: dir,
        env: VALID_ENV,
        stdout: io.stdout,
        stderr: io.stderr,
        createClient: () => ({
          send: async (cmd: unknown) => {
            commands.push(cmd);
            return { ContentLength: 50, ContentType: "application/pdf" };
          },
        }),
      });

      assert.equal(code, 1);
      assert.equal(commands.length, 1);
      assert.ok(commands[0] instanceof HeadObjectCommand);
      assert.match(io.err.join("\n"), /Refusing to overwrite/i);
      assert.match(io.err.join("\n"), /-v2\.pdf/);
      assertNoSecrets(io);
    });
  });

  it("fails closed when HeadObject returns 403 and leaks no raw SDK message or secrets", async () => {
    const mod = await loadUploadModule();
    await withTempDir(async (dir) => {
      const pdfPath = path.join(dir, "forbidden.pdf");
      fs.writeFileSync(pdfPath, makeValidPdfBuffer());

      const commands: unknown[] = [];
      const io = makeIO();
      const code = await mod.runUpload([...baseUploadArgs(pdfPath), "--upload"], {
        cwd: dir,
        env: VALID_ENV,
        stdout: io.stdout,
        stderr: io.stderr,
        createClient: () => ({
          send: async (cmd: unknown) => {
            commands.push(cmd);
            throw makeHttpError(
              "AccessDenied",
              403,
              `Forbidden ${VALID_SECRET_KEY} https://${VALID_ACCOUNT_ID}.r2.cloudflarestorage.com?X-Amz-Signature=deadbeef`,
            );
          },
        }),
      });

      assert.equal(code, 1);
      assert.equal(commands.length, 1);
      assert.ok(commands[0] instanceof HeadObjectCommand);
      const errText = io.err.join("\n");
      assert.match(errText, /AccessDenied \(status 403\)/);
      assert.ok(!errText.includes("deadbeef"), "leaked raw SDK message");
      assertNoSecrets(io);
    });
  });

  it("uploads exact Buffer with expected ContentLength/ContentType/CacheControl and no ContentDisposition after explicit 404", async () => {
    const mod = await loadUploadModule();
    await withTempDir(async (dir) => {
      const pdfBuf = makeValidPdfBuffer(256);
      const pdfPath = path.join(dir, "new.pdf");
      fs.writeFileSync(pdfPath, pdfBuf);

      const commands: Array<HeadObjectCommand | PutObjectCommand> = [];
      const io = makeIO();
      const code = await mod.runUpload([...baseUploadArgs(pdfPath), "--upload"], {
        cwd: dir,
        env: VALID_ENV,
        stdout: io.stdout,
        stderr: io.stderr,
        createClient: () => ({
          send: async (cmd: HeadObjectCommand | PutObjectCommand) => {
            commands.push(cmd);
            if (cmd instanceof HeadObjectCommand) {
              throw makeHttpError("NotFound", 404);
            }
            return {};
          },
        }),
      });

      assert.equal(code, 0);
      assert.equal(commands.length, 2);
      assert.ok(commands[0] instanceof HeadObjectCommand);
      assert.ok(commands[1] instanceof PutObjectCommand);

      const putInput = commands[1].input;
      assert.equal(putInput.Bucket, VALID_BUCKET);
      assert.equal(putInput.Key, VALID_KEY);
      assert.ok(Buffer.isBuffer(putInput.Body));
      assert.ok(putInput.Body.equals(pdfBuf));
      assert.equal(putInput.ContentLength, pdfBuf.length);
      assert.equal(putInput.ContentType, R2_RESPONSE_CONTENT_TYPE);
      assert.equal(putInput.CacheControl, R2_RESPONSE_CACHE_CONTROL);
      assert.equal(putInput.ContentDisposition, undefined);
      assertNoSecrets(io);
    });
  });

  it("parses named env file strictly without overwriting existing env or falling back to .env.local", async () => {
    const mod = await loadUploadModule();
    await withTempDir(async (dir) => {
      // .env.local present should NOT be picked up automatically
      fs.writeFileSync(
        path.join(dir, ".env.local"),
        [
          `R2_ACCOUNT_ID=${VALID_ACCOUNT_ID}`,
          `R2_ACCESS_KEY_ID=${VALID_ACCESS_KEY}`,
          `R2_SECRET_ACCESS_KEY=${VALID_SECRET_KEY}`,
          `R2_BUCKET=${VALID_BUCKET}`,
        ].join("\n"),
      );
      const pdfPath = path.join(dir, "paper.pdf");
      fs.writeFileSync(pdfPath, makeValidPdfBuffer());

      const ioNoFallback = makeIO();
      const noFallbackCode = await mod.runUpload(
        [...baseUploadArgs(pdfPath), "--upload"],
        {
          cwd: dir,
          env: {},
          stdout: ioNoFallback.stdout,
          stderr: ioNoFallback.stderr,
        },
      );
      assert.equal(noFallbackCode, 1);

      // Named env file parsed cleanly without overwriting existing baseEnv key
      const envPath = path.join(dir, "custom.r2-upload.env");
      fs.writeFileSync(
        envPath,
        [
          "# comment",
          `export R2_ACCOUNT_ID="${VALID_ACCOUNT_ID}"`,
          `R2_ACCESS_KEY_ID='${VALID_ACCESS_KEY}'`,
          `R2_SECRET_ACCESS_KEY=${VALID_SECRET_KEY}`,
          `R2_BUCKET=wrong-bucket-should-not-overwrite`,
        ].join("\n"),
      );

      const baseEnv: Record<string, string> = { R2_BUCKET: VALID_BUCKET };
      let receivedBucket = "";
      const io = makeIO();
      const code = await mod.runUpload(
        [...baseUploadArgs(pdfPath), "--upload", "--env-file", envPath],
        {
          cwd: dir,
          env: baseEnv,
          stdout: io.stdout,
          stderr: io.stderr,
          createClient: (cfg: unknown) => {
            receivedBucket = (cfg as { bucket: string }).bucket;
            return {
              send: async (cmd: unknown) => {
                if (cmd instanceof HeadObjectCommand) {
                  throw makeHttpError("NoSuchKey", 404);
                }
                return {};
              },
            };
          },
        },
      );

      assert.equal(code, 0);
      assert.equal(receivedBucket, VALID_BUCKET);
      assert.equal(baseEnv.R2_ACCESS_KEY_ID, undefined);
      assertNoSecrets(io);
    });
  });

  it("keeps isNotFoundError fail-closed and rejects wrong bucket name", async () => {
    const mod = await loadUploadModule();
    assert.equal(mod.isNotFoundError(makeHttpError("NotFound", 404)), true);
    assert.equal(mod.isNotFoundError(makeHttpError("NoSuchKey")), true);
    assert.equal(mod.isNotFoundError(makeHttpError("Unknown", 404)), true);
    assert.equal(mod.isNotFoundError(makeHttpError("AccessDenied", 403)), false);
    assert.equal(mod.isNotFoundError(makeHttpError("NotFound", 403)), false);
    assert.equal(mod.isNotFoundError(makeHttpError("InternalError", 500)), false);
    assert.equal(mod.isNotFoundError(new TypeError("network")), false);

    const badBucket = mod.validateR2Config({
      ...VALID_ENV,
      R2_BUCKET: "some-other-bucket",
    });
    assert.equal(badBucket.ok, false);
    assert.deepEqual(badBucket.invalid, ["R2_BUCKET"]);

    // Parity check with DEPARTMENTS count
    assert.ok(DEPARTMENTS.length >= 13);
  });
});

describe("Step 5B.3 R2 verify CLI (mocked, zero network)", () => {
  it("exits 0 cleanly for zero REAL_PAPERS without needing R2 credentials", async () => {
    const mod = await loadVerifyModule();
    const io = makeIO();
    const code = await mod.runVerify([], {
      env: {},
      loadPapers: () => [],
      stdout: io.stdout,
      stderr: io.stderr,
      createClient: () => {
        throw new Error("should not create S3Client when 0 papers");
      },
    });
    assert.equal(code, 0);
    assert.match(io.out.join("\n"), /0 Real paper records/i);
  });

  it("passes for verified Real record matching size/type and Withdrawn record returning explicit 404", async () => {
    const mod = await loadVerifyModule();
    const withdrawnKey: StorageKey = "imsciences/se/csc-406/2024-final-v1.pdf";
    const papers = [
      makeRealRecord({ id: "10001", storageKey: VALID_KEY, fileSizeBytes: 128 }),
      makeRealRecord({
        id: "10002",
        status: "Withdrawn",
        storageKey: withdrawnKey,
        withdrawnReason: "SECRET-MODERATION-REASON",
        attachment: {
          state: "unavailable",
          reference: null,
          storageKey: withdrawnKey,
          storageKeyVerified: false,
        },
      }),
    ];

    const io = makeIO();
    const code = await mod.runVerify([], {
      env: VALID_ENV,
      loadPapers: () => papers,
      stdout: io.stdout,
      stderr: io.stderr,
      createClient: () => ({
        send: async (cmd: HeadObjectCommand) => {
          if (cmd.input.Key === VALID_KEY) {
            return {
              ContentLength: 128,
              ContentType: "application/pdf",
            };
          }
          throw makeHttpError("NotFound", 404);
        },
      }),
    });

    assert.equal(code, 0);
    const combined = [...io.out, ...io.err].join("\n");
    assert.ok(!combined.includes("SECRET-MODERATION-REASON"));
    assertNoSecrets(io);
  });

  it("fails on missing Real object, size mismatch, content-type mismatch, Withdrawn still present, and Withdrawn 403", async () => {
    const mod = await loadVerifyModule();
    const scenarios: Array<{
      label: string;
      papers: RealPaperRecord[];
      handler: (cmd: HeadObjectCommand) => Promise<unknown>;
      pattern: RegExp;
    }> = [
      {
        label: "missing Real object",
        papers: [makeRealRecord({ id: "10001", fileSizeBytes: 128 })],
        handler: async () => {
          throw makeHttpError("NotFound", 404);
        },
        pattern: /missing R2 object/i,
      },
      {
        label: "size mismatch",
        papers: [makeRealRecord({ id: "10001", fileSizeBytes: 128 })],
        handler: async () => ({
          ContentLength: 999,
          ContentType: "application/pdf",
        }),
        pattern: /size mismatch/i,
      },
      {
        label: "content-type mismatch",
        papers: [makeRealRecord({ id: "10001", fileSizeBytes: 128 })],
        handler: async () => ({
          ContentLength: 128,
          ContentType: "text/html",
        }),
        pattern: /content-type mismatch/i,
      },
      {
        label: "withdrawn still present",
        papers: [
          makeRealRecord({
            id: "10002",
            status: "Withdrawn",
            withdrawnReason: "DO-NOT-PRINT",
            attachment: { state: "unavailable", reference: null },
          }),
        ],
        handler: async () => ({
          ContentLength: 128,
          ContentType: "application/pdf",
        }),
        pattern: /still present/i,
      },
      {
        label: "withdrawn 403 fail closed",
        papers: [
          makeRealRecord({
            id: "10002",
            status: "Withdrawn",
            withdrawnReason: "DO-NOT-PRINT",
            attachment: { state: "unavailable", reference: null },
          }),
        ],
        handler: async () => {
          throw makeHttpError("AccessDenied", 403, `raw ${VALID_SECRET_KEY}`);
        },
        pattern: /AccessDenied \(status 403\)/i,
      },
    ];

    for (const s of scenarios) {
      const io = makeIO();
      const code = await mod.runVerify([], {
        env: VALID_ENV,
        loadPapers: () => s.papers,
        stdout: io.stdout,
        stderr: io.stderr,
        createClient: () => ({ send: s.handler }),
      });
      assert.equal(code, 1, `${s.label} should fail`);
      assert.match(io.err.join("\n"), s.pattern, s.label);
      assert.ok(![...io.out, ...io.err].join("\n").includes("DO-NOT-PRINT"));
      assertNoSecrets(io);
    }
  });

  it("checks orphans once with MaxKeys 1000 and warns on unreferenced objects and truncation", async () => {
    const mod = await loadVerifyModule();
    const listCommands: ListObjectsV2Command[] = [];
    const io = makeIO();
    const code = await mod.runVerify(["--check-orphans"], {
      env: VALID_ENV,
      loadPapers: () => [
        makeRealRecord({ id: "10001", storageKey: VALID_KEY, fileSizeBytes: 128 }),
      ],
      stdout: io.stdout,
      stderr: io.stderr,
      createClient: () => ({
        send: async (cmd: unknown) => {
          if (cmd instanceof HeadObjectCommand) {
            return { ContentLength: 128, ContentType: "application/pdf" };
          }
          if (cmd instanceof ListObjectsV2Command) {
            listCommands.push(cmd);
            return {
              IsTruncated: true,
              Contents: [
                { Key: VALID_KEY },
                { Key: "imsciences/se/csc-999/2025-final-v1.pdf" },
              ],
            };
          }
          throw new Error("unexpected command");
        },
      }),
    });

    assert.equal(code, 0);
    assert.equal(listCommands.length, 1);
    assert.equal(listCommands[0].input.MaxKeys, 1000);
    const errText = io.err.join("\n");
    assert.match(errText, /unreferenced R2 object: "imsciences\/se\/csc-999\/2025-final-v1\.pdf"/);
    assert.match(errText, /truncated at 1000/i);
    assert.match(io.out.join("\n"), /orphans=1, truncated=true/);
    assertNoSecrets(io);
  });

  it("handles --include-pending, charset content-type, withdrawn null key, ListObjectsV2 403, unknown/duplicate flags, and bad env files", async (t) => {
    const mod = await loadVerifyModule();
    const pendingKey: StorageKey = "imsciences/se/csc-406/2025-final-v1.pdf";
    const pendingWithKey = makeRealRecord({
      id: "10003",
      slug: "sqa-final-2025-pending",
      examType: "Final",
      storageKey: pendingKey,
      fileSizeBytes: 200,
      attachment: {
        state: "pending",
        reference: null,
        storageKey: pendingKey,
        storageKeyVerified: false,
      },
    });
    const pendingNullKey = makeRealRecord({
      id: "10004",
      slug: "sqa-final-2025-null",
      examType: "Final",
      storageKey: null,
      fileSizeBytes: null,
      attachment: { state: "pending", reference: null },
    });
    const withdrawnNullKey = makeRealRecord({
      id: "10005",
      slug: "sqa-midterm-2024-withdrawn",
      year: 2024,
      status: "Withdrawn",
      storageKey: null,
      fileSizeBytes: null,
      attachment: { state: "unavailable", reference: null },
    });

    // Default (without --include-pending): skips pending and withdrawn null -> 0 HeadObject calls
    let headCalls = 0;
    const defaultIO = makeIO();
    const defaultCode = await mod.runVerify([], {
      env: VALID_ENV,
      loadPapers: () => [pendingWithKey, pendingNullKey, withdrawnNullKey],
      stdout: defaultIO.stdout,
      stderr: defaultIO.stderr,
      createClient: () => ({
        send: async () => {
          headCalls += 1;
          return { ContentLength: 200, ContentType: "application/pdf" };
        },
      }),
    });
    assert.equal(defaultCode, 0);
    assert.equal(headCalls, 0);

    // With --include-pending: verifies pendingWithKey (including charset), skips pendingNullKey & withdrawnNullKey
    const checkedKeys: string[] = [];
    const pendingIO = makeIO();
    const pendingCode = await mod.runVerify(["--include-pending"], {
      env: VALID_ENV,
      loadPapers: () => [pendingWithKey, pendingNullKey, withdrawnNullKey],
      stdout: pendingIO.stdout,
      stderr: pendingIO.stderr,
      createClient: () => ({
        send: async (cmd: HeadObjectCommand) => {
          checkedKeys.push(cmd.input.Key ?? "");
          return {
            ContentLength: 200,
            ContentType: "application/pdf; charset=utf-8",
          };
        },
      }),
    });
    assert.equal(pendingCode, 0);
    assert.deepEqual(checkedKeys, [pendingKey]);
    assert.match(pendingIO.out.join("\n"), /verified pending/);
    assertNoSecrets(pendingIO);

    // ListObjectsV2 403 fails closed with secret-free output
    const list403IO = makeIO();
    const list403Code = await mod.runVerify(["--check-orphans"], {
      env: VALID_ENV,
      loadPapers: () => [],
      stdout: list403IO.stdout,
      stderr: list403IO.stderr,
      createClient: () => ({
        send: async () => {
          throw makeHttpError("AccessDenied", 403, `raw ${VALID_SECRET_KEY}`);
        },
      }),
    });
    assert.equal(list403Code, 1);
    assert.match(list403IO.err.join("\n"), /AccessDenied \(status 403\)/);
    assertNoSecrets(list403IO);

    // Unknown and duplicate flags
    const unkIO = makeIO();
    assert.equal(
      await mod.runVerify(["--bogus"], { stdout: unkIO.stdout, stderr: unkIO.stderr }),
      1,
    );
    const dupIO = makeIO();
    assert.equal(
      await mod.runVerify(["--env-file", "a.env", "--env-file", "b.env"], {
        stdout: dupIO.stdout,
        stderr: dupIO.stderr,
      }),
      1,
    );

    // Malformed & symlink env-file
    await withTempDir(async (dir) => {
      const badEnv = path.join(dir, "bad.env");
      fs.writeFileSync(badEnv, "NOT_A_KEY_VALUE_PAIR\n");
      assert.throws(() => mod.parseEnvFile(badEnv), /Invalid env file entry/);

      const badKeyEnv = path.join(dir, "badkey.env");
      fs.writeFileSync(badKeyEnv, "1BAD=value\n");
      assert.throws(() => mod.parseEnvFile(badKeyEnv), /Invalid env key name/);

      const linkEnv = path.join(dir, "link.env");
      try {
        fs.symlinkSync(badEnv, linkEnv, "file");
        assert.throws(() => mod.parseEnvFile(linkEnv), /symlink/i);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== "EPERM" && code !== "EACCES") throw err;
        t.diagnostic("Skipped symlink env test due to OS EPERM/EACCES");
      }
    });
  });
});

describe("Step 5B.3.1 hardening (validator, upload parity, flags, edge cases)", () => {
  it("enforces mirrored parity between r2-upload, r2-verify, catalog, and validator", async () => {
    const uploadMod = await loadUploadModule();
    const verifyMod = await loadVerifyModule();

    assert.deepEqual(
      uploadMod.DEPARTMENTS,
      DEPARTMENTS.map((d) => ({ slug: d.slug, aliases: d.aliases })),
    );
    assert.equal(
      uploadMod.MAX_REAL_PAPER_FILE_SIZE_BYTES,
      MAX_REAL_PAPER_FILE_SIZE_BYTES,
    );
    assert.equal(uploadMod.WARN_FILE_SIZE_BYTES, 2 * 1024 * 1024);
    assert.equal(uploadMod.STORAGE_KEY_RE.source, verifyMod.STORAGE_KEY_RE.source);
    assert.equal(verifyMod.EXPECTED_BUCKET, VALID_BUCKET);
    assert.deepEqual(
      uploadMod.CANONICAL_SEMESTERS,
      STANDARD_SEMESTERS.map((s) => s.label),
    );
    for (const sample of [
      "imsciences/se/csc-406/2025-midterm-v1.pdf",
      "imsciences/se/csc-406/2025-midterm-v0.pdf",
      "imsciences/se/csc-406/2025-midterm.pdf",
      "../se/csc-406/2025-midterm-v1.pdf",
    ]) {
      assert.equal(
        uploadMod.STORAGE_KEY_RE.test(sample),
        isValidStorageKey(sample),
        `STORAGE_KEY_RE parity mismatch for ${sample}`,
      );
    }
  });

  it("enforces two-eye, handles, unique storageKey, PII fields, and canonical semester in catalog-validator", () => {
    // Valid baseline
    assert.equal(validateCatalog([makeRealRecord()]).ok, true);

    // Two-eye case-insensitive
    const selfReviewed = makeRealRecord();
    selfReviewed.provenance.cleanedBy = "Ahmed";
    selfReviewed.provenance.verifiedBy = "ahmed";
    const twoEyeRes = validateCatalog([selfReviewed]);
    assert.equal(twoEyeRes.ok, false);
    assert.ok(
      twoEyeRes.errors.some(
        (e) => e.rule === "provenance" && e.field === "provenance.verifiedBy",
      ),
    );

    // Handle PII & invalid handle format
    const piiHandle = makeRealRecord();
    piiHandle.provenance.cleanedBy = "ahmed@example.com";
    const piiHandleRes = validateCatalog([piiHandle]);
    assert.equal(piiHandleRes.ok, false);
    assert.ok(piiHandleRes.errors.some((e) => e.rule === "pii"));
    assert.ok(!JSON.stringify(piiHandleRes.errors).includes("ahmed@example.com"));

    const badHandle = makeRealRecord();
    badHandle.provenance.verifiedBy = "bad handle!";
    const badHandleRes = validateCatalog([badHandle]);
    assert.equal(badHandleRes.ok, false);
    assert.ok(
      badHandleRes.errors.some(
        (e) => e.rule === "provenance" && e.field === "provenance.verifiedBy",
      ),
    );

    // Duplicate non-null storageKey rejected; two null storageKeys allowed
    const dupKeyA = makeRealRecord({ id: "10001", slug: "sqa-2025-a" });
    dupKeyA.sha256 = "a".repeat(64);
    dupKeyA.variant = "Set A";
    const dupKeyB = makeRealRecord({ id: "10002", slug: "sqa-2025-b" });
    dupKeyB.sha256 = "b".repeat(64);
    dupKeyB.variant = "Set B";
    const dupKeyRes = validateCatalog([dupKeyA, dupKeyB]);
    assert.equal(dupKeyRes.ok, false);
    assert.ok(
      dupKeyRes.errors.some(
        (e) => e.rule === "storage-key" && /Duplicate storageKey/i.test(e.message),
      ),
    );

    const nullKeyA = makeRealRecord({
      id: "10001",
      slug: "sqa-2025-null-a",
      storageKey: null,
      sha256: null,
      fileSizeBytes: null,
      pageCount: null,
      attachment: { state: "none", reference: null },
      variant: "Set A",
    });
    const nullKeyB = makeRealRecord({
      id: "10002",
      slug: "sqa-2025-null-b",
      storageKey: null,
      sha256: null,
      fileSizeBytes: null,
      pageCount: null,
      attachment: { state: "none", reference: null },
      variant: "Set B",
    });
    assert.equal(validateCatalog([nullKeyA, nullKeyB]).ok, true);

    // PII checks on course, teacher, section, academicTerm, variant, courseAliases
    const piiFields: Array<[string, (r: RealPaperRecord) => void, string]> = [
      ["course", (r) => { r.course = "Call 03001234567"; }, "03001234567"],
      ["teacher", (r) => { r.teacher = "prof@example.com"; }, "prof@example.com"],
      ["section", (r) => { r.section = "Sec 0300-1234567"; }, "0300-1234567"],
      ["academicTerm", (r) => { r.academicTerm = "Fall user@example.com"; }, "user@example.com"],
      ["variant", (r) => { r.variant = "Makeup 03111234567"; }, "03111234567"],
      ["courseAliases[0]", (r) => { r.courseAliases = ["alias@example.com"]; }, "alias@example.com"],
    ];
    for (const [field, mutate, secret] of piiFields) {
      const rec = makeRealRecord();
      mutate(rec);
      const res = validateCatalog([rec]);
      assert.equal(res.ok, false, `expected PII failure for ${field}`);
      assert.ok(
        res.errors.some((e) => e.rule === "pii" && e.field === field),
        `missing pii error on ${field}`,
      );
      assert.ok(!JSON.stringify(res.errors).includes(secret), `leaked PII from ${field}`);
    }

    // Canonical semester enforcement
    for (const badSem of ["Sem 3", "3rd", "Semester IX", "semester iii"]) {
      const rec = makeRealRecord({ semester: badSem });
      const res = validateCatalog([rec]);
      assert.equal(res.ok, false, `expected semester failure for ${badSem}`);
      assert.ok(
        res.errors.some((e) => e.rule === "schema" && e.field === "semester"),
      );
    }
    assert.equal(validateCatalog([makeRealRecord({ semester: null })]).ok, true);
    assert.equal(
      validateCatalog([makeRealRecord({ semester: "Semester VIII" })]).ok,
      true,
    );
  });

  it("hardens r2-upload: two-eye, verified-date, semester, institute prefix, course-token, slug term/section, exact 2MiB, flags, env, and secret-free PutObject failure", async (t) => {
    const mod = await loadUploadModule();
    await withTempDir(async (dir) => {
      const pdfPath = path.join(dir, "paper.pdf");
      fs.writeFileSync(pdfPath, makeValidPdfBuffer(2 * 1024 * 1024));

      // Exact 2 MiB passes with zero 2 MiB warning
      const exactIO = makeIO();
      const exactCode = await mod.runUpload(
        baseUploadArgs(pdfPath, ["--semester", "Semester VII"]),
        {
          cwd: dir,
          env: {},
          stdout: exactIO.stdout,
          stderr: exactIO.stderr,
          now: () => new Date("2026-12-29T00:00:00Z"),
        },
      );
      assert.equal(exactCode, 0);
      assert.equal(exactIO.err.length, 0, "exact 2 MiB should not warn");

      // Explicit --verified-date >= --collected
      const vdIO = makeIO();
      const vdCode = await mod.runUpload(
        baseUploadArgs(pdfPath, ["--verified-date", "2026-12-25"]),
        {
          cwd: dir,
          env: {},
          stdout: vdIO.stdout,
          stderr: vdIO.stderr,
          now: () => new Date("2026-12-29T00:00:00Z"),
        },
      );
      assert.equal(vdCode, 0);
      const vdSkeleton = JSON.parse(vdIO.out.slice(1).join("\n")) as RealPaperRecord;
      assert.equal(vdSkeleton.provenance.verifiedDate, "2026-12-25");
      assert.equal(validateCatalog([vdSkeleton]).ok, true);

      // Unverified skeleton sets verifiedDate = null
      const unvArgs = baseUploadArgs(pdfPath).filter(
        (v, i, arr) => v !== "--verified" && arr[i - 1] !== "--verified",
      );
      const unvIO = makeIO();
      const unvCode = await mod.runUpload(unvArgs, {
        cwd: dir,
        env: {},
        stdout: unvIO.stdout,
        stderr: unvIO.stderr,
        now: () => new Date("2026-12-29T00:00:00Z"),
      });
      assert.equal(unvCode, 0);
      const unvSkeleton = JSON.parse(unvIO.out.slice(1).join("\n")) as RealPaperRecord;
      assert.equal(unvSkeleton.provenance.verifiedDate, null);
      assert.equal(validateCatalog([unvSkeleton]).ok, true);

      // Slug disambiguates term & section deterministically
      const slugIO1 = makeIO();
      assert.equal(
        await mod.runUpload(
          baseUploadArgs(pdfPath, ["--term", "Fall 2025", "--section", "A"]),
          {
            cwd: dir,
            env: {},
            stdout: slugIO1.stdout,
            stderr: slugIO1.stderr,
            now: () => new Date("2026-12-29T00:00:00Z"),
          },
        ),
        0,
      );
      const slugIO2 = makeIO();
      assert.equal(
        await mod.runUpload(
          baseUploadArgs(pdfPath, ["--term", "Spring 2025", "--section", "B"]),
          {
            cwd: dir,
            env: {},
            stdout: slugIO2.stdout,
            stderr: slugIO2.stderr,
            now: () => new Date("2026-12-29T00:00:00Z"),
          },
        ),
        0,
      );
      const s1 = JSON.parse(slugIO1.out.slice(1).join("\n")) as RealPaperRecord;
      const s2 = JSON.parse(slugIO2.out.slice(1).join("\n")) as RealPaperRecord;
      assert.notEqual(s1.slug, s2.slug);
      assert.match(s1.slug, /fall-2025-a$/);
      assert.match(s2.slug, /spring-2025-b$/);

      // Reject cases: two-eye, verified-date < collected, bad semester, segment1 != imsciences, course-token mismatch
      const replaceFlag = (args: string[], flag: string, val: string): string[] => {
        const out: string[] = [];
        for (let i = 0; i < args.length; i += 2) {
          if (args[i] !== flag) out.push(args[i], args[i + 1]);
        }
        out.push(flag, val);
        return out;
      };
      const rejectCases: Array<[string, string[], RegExp]> = [
        ["two-eye case-insensitive", replaceFlag(baseUploadArgs(pdfPath), "--verified", "AHMED"), /two-eye/i],
        ["verified-date before collected", [...baseUploadArgs(pdfPath), "--verified-date", "2026-12-19"], /earlier than/i],
        ["non-canonical semester", [...baseUploadArgs(pdfPath), "--semester", "Sem 3"], /canonical/i],
        ["non-imsciences segment1", replaceFlag(baseUploadArgs(pdfPath), "--key", "other/se/csc-406/2025-midterm-v1.pdf"), /imsciences/i],
        ["course-token mismatch", replaceFlag(baseUploadArgs(pdfPath), "--key", "imsciences/se/csc-999/2025-midterm-v1.pdf"), /course token/i],
        ["unknown flag", [...baseUploadArgs(pdfPath), "--unknown-flag", "x"], /Unknown flag/i],
        ["duplicate flag", [...baseUploadArgs(pdfPath), "--id", "10002"], /Duplicate flag/i],
      ];
      for (const [label, args, pattern] of rejectCases) {
        const io = makeIO();
        const code = await mod.runUpload(args, {
          cwd: dir,
          env: {},
          stdout: io.stdout,
          stderr: io.stderr,
          now: () => new Date("2026-12-29T00:00:00Z"),
        });
        assert.equal(code, 1, `${label} should fail`);
        assert.match(io.err.join("\n"), pattern, label);
      }

      // PutObject failure is secret-free
      const putFailIO = makeIO();
      const putFailCode = await mod.runUpload(
        [...baseUploadArgs(pdfPath), "--upload"],
        {
          cwd: dir,
          env: VALID_ENV,
          stdout: putFailIO.stdout,
          stderr: putFailIO.stderr,
          now: () => new Date("2026-12-29T00:00:00Z"),
          createClient: () => ({
            send: async (cmd: unknown) => {
              if (cmd instanceof HeadObjectCommand) {
                throw makeHttpError("NotFound", 404);
              }
              throw makeHttpError(
                "InternalError",
                500,
                `raw ${VALID_SECRET_KEY} ${VALID_ACCESS_KEY} ${VALID_ACCOUNT_ID}`,
              );
            },
          }),
        },
      );
      assert.equal(putFailCode, 1);
      assert.match(putFailIO.err.join("\n"), /InternalError \(status 500\)/);
      assertNoSecrets(putFailIO);

      // Malformed & symlink env-file
      const badEnv = path.join(dir, "bad.env");
      fs.writeFileSync(badEnv, "BADLINE\n");
      assert.throws(() => mod.parseEnvFile(badEnv), /Invalid env file entry/);
      const linkEnv = path.join(dir, "link.env");
      try {
        fs.symlinkSync(badEnv, linkEnv, "file");
        assert.throws(() => mod.parseEnvFile(linkEnv), /symlink/i);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== "EPERM" && code !== "EACCES") throw err;
        t.diagnostic("Skipped symlink env test due to OS EPERM/EACCES");
      }
    });
  });
});
