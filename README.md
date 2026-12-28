# Purana Parcha

University past papers, department by department.

Live: https://puranaparcha.vercel.app

## Stack

- Next.js 16 + TypeScript + Tailwind CSS
- Supabase (Postgres, Auth, Storage)
- Vercel (hosting)

## Getting started

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in your Supabase project URL
   and anon key (Supabase dashboard -> Project Settings -> API)
3. `npm run dev`

## Publication gate & search indexing

Public search-engine indexing is **disabled by default** in Step 4A.

- **Environment variable:** `PUBLIC_INDEXING_ENABLED` (server-only — never prefix with `NEXT_PUBLIC_`).
- **Default:** `false`. Missing, empty, uppercase, whitespace-padded, or any value other than the exact string `"true"` keeps indexing disabled.
- **Why both checks are required:** A page may be indexed only when **both** owner permission (`PUBLIC_INDEXING_ENABLED=true`) **and** at least one genuinely published `Real` paper exist in the catalog (`src/lib/catalog.ts`). `Sample` and `Withdrawn` listings never count.
- **Central policy:** All robots metadata, canonical URLs, `robots.txt`, and `sitemap.xml` are driven by `src/lib/seo-policy.ts`.
- **Eligible route types after launch** (clean URLs with no query parameters only; each evaluated independently):
  - Homepage (`/`)
  - Department landings (`/departments/[dept]`) with at least one matching `Real` paper
  - Course landings (`/departments/[dept]/courses/[course]`) with at least one matching `Real` paper for that exact department and course
  - Course-exam landings (`/departments/[dept]/courses/[course]/[exam]`) with at least one matching `Real` paper for that exact department, course, and exam
- **Always `noindex` under Step 4A:** `/papers`, individual paper detail pages (including `Real` papers, until a separate decision), `/search`, `/saved`, `/offline`, semester routes, department exam/exam-year routes, sample-only/empty/withdrawn/invalid routes, filtered/sort/pagination/tracking query variants, and info/utility pages.
- **Crawling vs indexing:** `robots.txt` stays open (`Allow: /`) so crawlers can read `<meta name="robots" content="noindex">` directives. The `Sitemap:` line is omitted while disabled or when zero eligible entries exist.
- **Rebuild & redeploy required:** Because Next.js prerenders metadata, `robots.txt`, and `sitemap.xml` under `cacheComponents: true`, changing `PUBLIC_INDEXING_ENABLED` requires a fresh build and deploy.
- **How to verify locally:**
  1. Run `node tests/run-tests.mjs`
  2. Run `npm.cmd run build` and `npm.cmd run start`
  3. Inspect `/robots.txt` (no `Sitemap:` line, no `Disallow: /`), `/sitemap.xml` (empty `<urlset>`), and `<meta name="robots" content="noindex, follow">` on representative pages.
- **How to disable again:** Set `PUBLIC_INDEXING_ENABLED=false` (or unset it) in the hosting environment and trigger a fresh build and deploy.
- **Pre-launch checklist (requires explicit owner authorization):**
  1. At least one verified, genuinely published `Real` paper exists in the catalog (no sample placeholders marked `Real`).
  2. `PUBLIC_INDEXING_ENABLED=true` is explicitly approved by the site owner.
  3. Rebuild and redeploy, then verify `robots.txt`, `sitemap.xml`, and clean vs filtered HTML responses (`noindex` on filtered/sort/pagination/tracking variants).
  4. Do not submit sitemaps or enable Search Console until the owner explicitly approves launch.

## Catalog validation (Step 5A.3)

Run the catalog validator before publishing or updating Real paper records in `src/data/papers/`:

```bash
npm run validate:catalog
```

- Uses the existing TypeScript compiler (`tsc`) via `scripts/validate-catalog.mjs` and core rules in `src/lib/catalog-validator.ts` (no extra packages).
- Passes cleanly when zero Real papers exist (`0 Real paper records checked, 0 errors`).
- Exits non-zero with per-record errors if any invariant fails:
  - Missing required provenance or verification fields (`sourceType`, `collectedDate`, plus `cleanedBy`, `verifiedBy`, and `verifiedDate` for `Real` papers with available attachments) and `fieldConfidence` consistency.
  - Duplicate `sha256` checksums or duplicate logical keys (`institute`, `department`, `courseCode`/`courseSlug`, `examType`, `year`, `academicTerm`, `section`, `teacher`, `variant`) without an explicit `variant` distinction (e.g. `"Makeup"`, `"Set A"`).
  - Invalid `fileSizeBytes` (> 5 MiB / 5,242,880 bytes), invalid `pageCount`, or invalid `completeness`.
  - Malformed `storageKey` or mismatch with record `department`, `course`, `year`, or `examType` tokens; malformed `sha256`; Real paper IDs outside `10001+` or duplicate IDs/slugs.
  - `attachment.state === "available"` without `storageKeyVerified === true` and matching record-level `storageKey`, or any `Withdrawn` record with an available attachment.
  - Email-like or phone-like personal data patterns in public free-text fields (`provenance.source`, `provenance.verification`, `fileStatus`, `sourceStatus`, `updatedStatus`, `title`, `topics`).
  - Unknown `department` slugs, mismatched `REAL_PAPERS_BY_DEPARTMENT` bucket keys, malformed/non-canonical `courseSlug`, or `courseSlug` values mapped in catalog offerings (`SUBJECTS`) to a different department. (New courses not yet in `SAMPLE_PAPERS` remain allowed unless strict offering mode is requested.)
- **Curator checklist:** Never include personal data (emails, phone numbers, roll numbers, or uploader contact details) in public free-text strings. Keep `withdrawnReason`, internal reviewer notes, and private R2 `storageKey` values strictly server-side.

## Private R2 PDF delivery (Step 5A.4)

PDF downloads and previews for verified `Real` papers are delivered through the server-only Route Handler `/api/papers/[id]/file` (redirecting `302` to a short-lived presigned Cloudflare R2 URL):

- **Server-only environment variables:** `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. Never prefix any R2 variable with `NEXT_PUBLIC_`, and never commit real credentials.
- **Fail-closed default:** When any R2 variable is missing or malformed, `isR2Configured()` returns `false`, `toPublicPaper()` emits `fileAccess.state = "unavailable"` with `null` URLs, detail pages render no PDF links, and `/api/papers/[id]/file` returns `503`.
- **Rebuild & redeploy required:** Because Next.js may prerender `/papers/[paper]` detail pages under `cacheComponents: true`, adding, changing, or removing R2 environment variables requires a fresh build and redeploy so detail-page `fileAccess` state stays in sync with `/api/papers/[id]/file`.

## Roadmap

 Part 1: Setup & accounts
 Part 2: Auth & users (university-email signup)
 Part 3: Data & storage (courses and papers tables)
 Part 4: Upload flow
 Part 5: Browse & search
 Part 6: Quality & launch

## License

MIT
