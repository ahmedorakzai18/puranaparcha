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

## Roadmap

 Part 1: Setup & accounts
 Part 2: Auth & users (university-email signup)
 Part 3: Data & storage (courses and papers tables)
 Part 4: Upload flow
 Part 5: Browse & search
 Part 6: Quality & launch

## License

MIT
