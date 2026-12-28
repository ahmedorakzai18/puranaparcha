import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  HeadObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";

// Mirrored strictly from src/lib/catalog.ts and src/lib/r2-storage.ts
export const STORAGE_KEY_RE =
  /^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*\/(?:19|20|21)\d{2}(?:-[a-z0-9]+)+-v[1-9]\d*\.pdf$/;
const MAX_STORAGE_KEY_LENGTH = 200;
export const EXPECTED_BUCKET = "puranaparcha-papers";
const R2_ACCOUNT_ID_RE = /^[a-f0-9]{32}$/i;
const R2_BUCKET_RE = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const WHITESPACE_OR_CONTROL_RE = /[\s\u0000-\u001f\u007f]/;
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const EXPECTED_CONTENT_TYPE = "application/pdf";
const LIST_MAX_KEYS = 1000;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultRepoRoot = path.resolve(__dirname, "..");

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
 * Strictly validates read-only R2 configuration for the puranaparcha-papers bucket.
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

/**
 * Compiles src/data/papers/index.ts into a temp directory via tsc and returns REAL_PAPERS.
 * Always cleans up the temp directory in finally.
 */
export function loadRealPapers(repoRoot = defaultRepoRoot) {
  const outDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "purana-parcha-r2-verify-"),
  );
  try {
    const tscBin = path.join(repoRoot, "node_modules", "typescript", "bin", "tsc");
    const compile = spawnSync(
      process.execPath,
      [
        tscBin,
        "--module",
        "commonjs",
        "--moduleResolution",
        "node",
        "--target",
        "ES2022",
        "--esModuleInterop",
        "--strict",
        "--skipLibCheck",
        "--outDir",
        outDir,
        "--rootDir",
        repoRoot,
        path.join(repoRoot, "src", "data", "papers", "index.ts"),
      ],
      { cwd: repoRoot, encoding: "utf8" },
    );

    if (compile.status !== 0) {
      throw new Error(`TypeScript compile of papers registry failed (status ${compile.status ?? "unknown"})`);
    }

    const require = createRequire(import.meta.url);
    const papersMod = require(
      path.join(outDir, "src", "data", "papers", "index.js"),
    );
    if (!Array.isArray(papersMod.REAL_PAPERS)) {
      throw new Error("REAL_PAPERS export is missing or not an array");
    }
    return papersMod.REAL_PAPERS;
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
}

function parseCliArgs(argv) {
  let checkOrphans = false;
  let includePending = false;
  let help = false;
  let envFile = null;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "-h" || token === "--help") {
      help = true;
      continue;
    }
    if (token === "--check-orphans") {
      checkOrphans = true;
      continue;
    }
    if (token === "--include-pending") {
      includePending = true;
      continue;
    }
    if (token === "--env-file" || token.startsWith("--env-file=")) {
      if (envFile !== null) {
        throw new Error("Duplicate flag: --env-file");
      }
      if (token.startsWith("--env-file=")) {
        envFile = token.slice("--env-file=".length);
      } else {
        if (i + 1 >= argv.length) {
          throw new Error("Missing value for --env-file");
        }
        envFile = argv[i + 1];
        i += 1;
        if (envFile.startsWith("--")) {
          throw new Error("Missing value for --env-file");
        }
      }
      if (envFile.trim().length === 0) {
        throw new Error("Value for --env-file must not be empty");
      }
      continue;
    }
    throw new Error(`Unknown argument: ${token}`);
  }

  return { checkOrphans, includePending, help, envFile };
}

function usageText() {
  return [
    "Usage: node scripts/r2-verify.mjs [options]",
    "",
    "Verifies catalog REAL_PAPERS against private R2 (read-only).",
    "",
    "Options:",
    "  --include-pending  Also verify Real records with pending state and non-null storageKey",
    "  --check-orphans    List up to 1000 objects once and flag unreferenced keys",
    "  --env-file <path>  Named untracked env file (no fallback to .env.local)",
    "  --help             Show this help message",
  ].join("\n");
}

function baseMimeType(contentType) {
  if (typeof contentType !== "string") return "";
  return contentType.split(";")[0].trim().toLowerCase();
}

/**
 * Runs the read-only R2 verification CLI against REAL_PAPERS.
 * Returns exit code (0 when clean, 1 on any mismatch or error).
 */
export async function runVerify(argv = process.argv.slice(2), deps = {}) {
  const stdout = deps.stdout ?? ((line) => process.stdout.write(`${line}\n`));
  const stderr = deps.stderr ?? ((line) => process.stderr.write(`${line}\n`));
  const cwd = deps.cwd ?? process.cwd();
  const baseEnv = deps.env ?? process.env;
  const loadPapers = deps.loadPapers ?? (() => loadRealPapers(deps.repoRoot ?? defaultRepoRoot));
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

  let papers;
  try {
    papers = loadPapers();
  } catch (err) {
    stderr(`Error: ${err instanceof Error ? err.message : "Failed to load REAL_PAPERS"}`);
    return 1;
  }

  if (papers.length === 0 && !parsed.checkOrphans) {
    stdout("R2 verify passed: 0 Real paper records in catalog (nothing to verify).");
    return 0;
  }

  let scopedEnv;
  try {
    scopedEnv = loadScopedEnv(parsed.envFile, baseEnv, cwd);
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
  const referencedKeys = new Set();
  let checked = 0;
  let mismatches = 0;

  for (const record of papers) {
    const id = typeof record?.id === "string" ? record.id : "(unknown)";
    const key = record?.storageKey;

    if (typeof key === "string" && key.length > 0) {
      referencedKeys.add(key);
    }

    if (record?.status === "Real") {
      const isVerified =
        record.attachment?.state === "available" ||
        record.attachment?.storageKeyVerified === true;
      const isPendingWithKey =
        parsed.includePending &&
        record.attachment?.state === "pending" &&
        key !== null &&
        key !== undefined;

      if (!isVerified && !isPendingWithKey) {
        continue;
      }

      const modeLabel = isVerified ? "verified" : "pending";
      checked += 1;
      if (!isValidStorageKey(key)) {
        mismatches += 1;
        stderr(`[FAIL] ${id}: invalid or missing storageKey for ${modeLabel} Real record.`);
        continue;
      }

      try {
        const head = await client.send(
          new HeadObjectCommand({
            Bucket: r2Check.config.bucket,
            Key: key,
          }),
        );

        const actualSize = head?.ContentLength;
        const actualType = baseMimeType(head?.ContentType);

        if (
          typeof record.fileSizeBytes !== "number" ||
          !Number.isInteger(record.fileSizeBytes) ||
          actualSize !== record.fileSizeBytes
        ) {
          mismatches += 1;
          stderr(
            `[FAIL] ${id}: size mismatch for "${key}" (expected ${String(record.fileSizeBytes)}, got ${String(actualSize)}).`,
          );
          continue;
        }

        if (actualType !== EXPECTED_CONTENT_TYPE) {
          mismatches += 1;
          stderr(
            `[FAIL] ${id}: content-type mismatch for "${key}" (expected "${EXPECTED_CONTENT_TYPE}", got "${actualType || "missing"}").`,
          );
          continue;
        }

        stdout(
          `[OK] ${id}: verified ${isVerified ? "" : "pending "}"${key}" (${actualSize} bytes, ${actualType}).`,
        );
      } catch (err) {
        mismatches += 1;
        if (isNotFoundError(err)) {
          stderr(`[FAIL] ${id}: missing R2 object "${key}".`);
        } else {
          stderr(`[FAIL] ${id}: HeadObject failed closed for "${key}": ${formatSafeError(err)}`);
        }
      }
      continue;
    }

    if (record?.status === "Withdrawn") {
      if (key === null || key === undefined) {
        continue;
      }
      checked += 1;
      if (!isValidStorageKey(key)) {
        mismatches += 1;
        stderr(`[FAIL] ${id}: withdrawn record has invalid storageKey.`);
        continue;
      }

      try {
        await client.send(
          new HeadObjectCommand({
            Bucket: r2Check.config.bucket,
            Key: key,
          }),
        );
        mismatches += 1;
        stderr(`[FAIL] ${id}: withdrawn record object is still present in R2 at "${key}".`);
      } catch (err) {
        if (isNotFoundError(err)) {
          stdout(`[OK] ${id}: withdrawn record object confirmed absent at "${key}".`);
        } else {
          mismatches += 1;
          stderr(
            `[FAIL] ${id}: withdrawn absence check failed closed for "${key}": ${formatSafeError(err)}`,
          );
        }
      }
      continue;
    }

    mismatches += 1;
    stderr(`[FAIL] ${id}: unexpected record status.`);
  }

  let orphanCount = 0;
  let truncated = false;

  if (parsed.checkOrphans) {
    try {
      const list = await client.send(
        new ListObjectsV2Command({
          Bucket: r2Check.config.bucket,
          MaxKeys: LIST_MAX_KEYS,
        }),
      );

      truncated = list?.IsTruncated === true;
      const contents = Array.isArray(list?.Contents) ? list.Contents : [];
      for (const item of contents) {
        const objKey = item?.Key;
        if (typeof objKey === "string" && !referencedKeys.has(objKey)) {
          orphanCount += 1;
          stderr(`[WARN] unreferenced R2 object: "${objKey}"`);
        }
      }
      if (truncated) {
        stderr(
          `[WARN] R2 listing truncated at ${LIST_MAX_KEYS} objects; orphan check is incomplete.`,
        );
      }
    } catch (err) {
      mismatches += 1;
      stderr(`[FAIL] ListObjectsV2 failed closed: ${formatSafeError(err)}`);
    }
  }

  if (mismatches > 0) {
    stderr(
      `R2 verify failed: ${mismatches} mismatch(es) across ${checked} checked record(s) (orphans=${orphanCount}, truncated=${truncated}).`,
    );
    return 1;
  }

  stdout(
    `R2 verify passed: ${checked} checked record(s), 0 mismatches (orphans=${orphanCount}, truncated=${truncated}).`,
  );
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
  const exitCode = await runVerify(process.argv.slice(2));
  process.exitCode = exitCode;
}
