import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  getAttachmentState,
  isValidRealPaperId,
  isValidStorageKey,
  type RealPaperRecord,
  type StorageKey,
} from "./catalog";

/**
 * Server-only Cloudflare R2 presigner and file-route helpers.
 *
 * Security boundaries:
 * - Never import this module from `src/lib/catalog.ts` or any `"use client"` file.
 * - Never use `NEXT_PUBLIC_` environment variables for R2 credentials or account ID.
 * - Never log presigned URLs, account IDs, access keys, or secret keys.
 */

/** Default presigned URL lifetime: 300s (5 minutes). */
export const DEFAULT_PRESIGN_EXPIRES_SECONDS = 300;
export const MAX_PRESIGN_EXPIRES_SECONDS = 600;
export const MIN_PRESIGN_EXPIRES_SECONDS = 1;
export const MAX_DOWNLOAD_FILENAME_LENGTH = 80;
export const R2_RESPONSE_CONTENT_TYPE = "application/pdf";
/** Matches the default 300s (5 minute) presigned URL lifetime. */
export const R2_RESPONSE_CACHE_CONTROL = "private, max-age=300";

const R2_ACCOUNT_ID_RE = /^[a-f0-9]{32}$/i;
const R2_BUCKET_RE = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const WHITESPACE_OR_CONTROL_RE = /[\s\u0000-\u001f\u007f]/;

export type R2Env = Readonly<Record<string, string | undefined>>;

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
};

export type FilenamePaperInput = {
  id: string;
  courseCode?: string | null;
  course?: string | null;
  examType?: string | null;
  year?: number | null;
  variant?: string | null;
};

export type SignGetObjectUrlFn = (
  client: S3Client,
  command: GetObjectCommand,
  options: { expiresIn: number },
) => Promise<string>;

export type PresignDeps = {
  env?: R2Env;
  getClient?: (config: R2Config) => S3Client;
  signUrl?: SignGetObjectUrlFn;
};

export type PresignPaperGetUrlInput = {
  paper: FilenamePaperInput;
  storageKey: StorageKey;
  download?: boolean;
  expiresInSeconds?: number;
};

export type PaperFileRouteDeps = {
  papers: readonly RealPaperRecord[];
  env?: R2Env;
  getClient?: (config: R2Config) => S3Client;
  signUrl?: SignGetObjectUrlFn;
};

const BASE_FILE_RESPONSE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
} as const;

let cachedClientEntry: {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  client: S3Client;
} | null = null;

function isValidR2AccountId(value: unknown): value is string {
  return typeof value === "string" && R2_ACCOUNT_ID_RE.test(value);
}

function isValidR2Bucket(value: unknown): value is string {
  return typeof value === "string" && R2_BUCKET_RE.test(value);
}

function isValidR2Credential(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !WHITESPACE_OR_CONTROL_RE.test(value)
  );
}

/**
 * Reads and strictly validates server-only R2 configuration from environment.
 * Returns null if any required variable is missing or malformed.
 */
export function getR2Config(env: R2Env = process.env): R2Config | null {
  const accountId = env.R2_ACCOUNT_ID;
  const accessKeyId = env.R2_ACCESS_KEY_ID;
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY;
  const bucket = env.R2_BUCKET;

  if (
    !isValidR2AccountId(accountId) ||
    !isValidR2Credential(accessKeyId) ||
    !isValidR2Credential(secretAccessKey) ||
    !isValidR2Bucket(bucket)
  ) {
    return null;
  }

  return { accountId, accessKeyId, secretAccessKey, bucket };
}

/** Returns true only when all server-only R2 env vars are present and valid. */
export function isR2Configured(env: R2Env = process.env): boolean {
  return getR2Config(env) !== null;
}

/** Returns a lazily initialized S3Client pointed strictly at the R2 account endpoint. */
export function getR2Client(config: R2Config): S3Client {
  if (
    cachedClientEntry &&
    cachedClientEntry.accountId === config.accountId &&
    cachedClientEntry.accessKeyId === config.accessKeyId &&
    cachedClientEntry.secretAccessKey === config.secretAccessKey
  ) {
    return cachedClientEntry.client;
  }

  const client = new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  cachedClientEntry = {
    accountId: config.accountId,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    client,
  };

  return client;
}

function sanitizeAsciiSegment(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\.pdf$/i, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Builds a sanitized ASCII PDF filename capped at <= 80 characters total
 * (including `.pdf`), falling back to `purana-parcha-{id}.pdf` when metadata
 * produces an empty stem.
 */
export function buildDownloadFilename(paper: FilenamePaperInput): string {
  const maxStemLength = MAX_DOWNLOAD_FILENAME_LENGTH - 4; // reserve ".pdf"
  const safeId = sanitizeAsciiSegment(String(paper.id ?? "")) || "paper";
  const fallbackStem = `purana-parcha-${safeId}`.slice(0, maxStemLength).replace(/-+$/g, "");
  const fallbackFilename = `${fallbackStem || "purana-parcha-paper"}.pdf`;

  const rawParts: string[] = [];
  const primary = paper.courseCode?.trim() || paper.course?.trim() || "";
  if (primary) rawParts.push(primary);
  if (paper.examType?.trim()) rawParts.push(paper.examType.trim());
  if (typeof paper.year === "number" && Number.isFinite(paper.year)) {
    rawParts.push(String(Math.trunc(paper.year)));
  }
  if (paper.variant?.trim()) rawParts.push(paper.variant.trim());

  const stem = rawParts
    .map(sanitizeAsciiSegment)
    .filter(Boolean)
    .join("-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxStemLength)
    .replace(/-+$/g, "");

  return stem ? `${stem}.pdf` : fallbackFilename;
}

/** Normalizes and caps presign expiry to [1, 600] seconds (default 300). */
export function normalizePresignExpiry(expiresInSeconds?: number): number {
  if (
    typeof expiresInSeconds !== "number" ||
    !Number.isFinite(expiresInSeconds)
  ) {
    return DEFAULT_PRESIGN_EXPIRES_SECONDS;
  }
  const whole = Math.floor(expiresInSeconds);
  if (whole < MIN_PRESIGN_EXPIRES_SECONDS) {
    return DEFAULT_PRESIGN_EXPIRES_SECONDS;
  }
  return Math.min(whole, MAX_PRESIGN_EXPIRES_SECONDS);
}

function isSafeSignedUrl(
  value: unknown,
  expectedAccountId: string,
): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  if (CONTROL_CHAR_RE.test(value)) return false;
  try {
    const parsed = new URL(value);
    const expectedHost = `${expectedAccountId.toLowerCase()}.r2.cloudflarestorage.com`;
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.toLowerCase() === expectedHost
    );
  } catch {
    return false;
  }
}

/**
 * Generates a short-lived presigned GET URL for a verified private R2 object.
 * Throws generic errors without leaking secrets or URLs.
 */
export async function presignPaperGetUrl(
  input: PresignPaperGetUrlInput,
  deps: PresignDeps = {},
): Promise<string> {
  const config = getR2Config(deps.env ?? process.env);
  if (!config) {
    throw new Error("R2 storage is not configured");
  }
  if (!isValidStorageKey(input.storageKey)) {
    throw new Error("Invalid storage key");
  }

  const filename = buildDownloadFilename(input.paper);
  const disposition = input.download ? "attachment" : "inline";
  const expiresIn = normalizePresignExpiry(input.expiresInSeconds);

  const command = new GetObjectCommand({
    Bucket: config.bucket,
    Key: input.storageKey,
    ResponseContentType: R2_RESPONSE_CONTENT_TYPE,
    ResponseContentDisposition: `${disposition}; filename="${filename}"`,
    ResponseCacheControl: R2_RESPONSE_CACHE_CONTROL,
  });

  const client = (deps.getClient ?? getR2Client)(config);
  const signUrl = deps.signUrl ?? ((c, cmd, opts) => getSignedUrl(c, cmd, opts));
  const signedUrl = await signUrl(client, command, { expiresIn });

  if (!isSafeSignedUrl(signedUrl, config.accountId)) {
    throw new Error("Presigner returned an invalid URL");
  }

  return signedUrl;
}

function notFoundResponse(): Response {
  return new Response("Not found", {
    status: 404,
    headers: {
      ...BASE_FILE_RESPONSE_HEADERS,
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}

function serviceUnavailableResponse(): Response {
  return new Response("File service unavailable", {
    status: 503,
    headers: {
      ...BASE_FILE_RESPONSE_HEADERS,
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}

/**
 * Builds the fail-closed GET and HEAD handlers for `/api/papers/[id]/file`.
 * Kept as a factory so route tests can inject mock records, env, and signer
 * without network access or global state mutation.
 */
export function createPaperFileHandlers(deps: PaperFileRouteDeps) {
  async function GET(
    request: Request,
    context: { params: Promise<{ id: string }> },
  ): Promise<Response> {
    const { id } = await context.params;
    if (!isValidRealPaperId(id)) {
      return notFoundResponse();
    }

    const paper = deps.papers.find((record) => record.id === id);
    if (!paper) {
      return notFoundResponse();
    }

    if (
      paper.status !== "Real" ||
      getAttachmentState(paper) !== "available" ||
      !isValidStorageKey(paper.storageKey)
    ) {
      return notFoundResponse();
    }

    const env = deps.env ?? process.env;
    if (!isR2Configured(env)) {
      return serviceUnavailableResponse();
    }

    let download = false;
    try {
      const searchParams = new URL(request.url).searchParams;
      const downloadValues = searchParams.getAll("download");
      download = downloadValues.length === 1 && downloadValues[0] === "1";
    } catch {
      download = false;
    }

    try {
      const signedUrl = await presignPaperGetUrl(
        {
          paper,
          storageKey: paper.storageKey,
          download,
        },
        {
          env,
          getClient: deps.getClient,
          signUrl: deps.signUrl,
        },
      );

      return new Response(null, {
        status: 302,
        headers: {
          ...BASE_FILE_RESPONSE_HEADERS,
          Location: signedUrl,
        },
      });
    } catch (err) {
      const errorName =
        err instanceof Error
          ? err.name
          : typeof err === "object" &&
              err !== null &&
              "name" in err &&
              typeof (err as { name?: unknown }).name === "string"
            ? (err as { name: string }).name
            : "UnknownError";
      console.error(
        JSON.stringify({
          event: "r2_presign_error",
          paperId: id,
          errorName,
        }),
      );
      return serviceUnavailableResponse();
    }
  }

  function HEAD(): Response {
    return new Response(null, {
      status: 405,
      headers: {
        ...BASE_FILE_RESPONSE_HEADERS,
        Allow: "GET",
      },
    });
  }

  return { GET, HEAD };
}
