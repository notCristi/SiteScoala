# 07 — Codebase Technical Map

Complete technical reference for the **SiteScoala** backend, routing, D1 schema, caching, CMS, and asset/seed pipelines. Written from the live implementation so new sessions can navigate directly to the right module.

---

## 1. Request Lifecycle & Worker Entry

### 1.1 Worker Entry (`src/worker.ts`)
- **`fetch`**: Delegated directly to `@astrojs/cloudflare/handler` (`handle`).
- **`scheduled`** (cron `*/5 * * * *` in `wrangler.jsonc`):
  1. Calls `purgeDateBoundaries()` (`src/server/scheduled.ts`) — checks an 11-minute lookback window (`WINDOW = 11 * 60_000`) for recently expired notice banners (`bannerUntil`), opening/closing guide steps (`startsAt`/`endsAt`), finished events (`eventStart` / `eventEnd + 1 day`), and expired documents (`validUntil`), queueing edge tag purges automatically.
  2. Calls `processPurgeQueue()` (`src/server/admin/purge.ts`) — coalesces pending `purge_queue` rows (up to 100 tags per Cloudflare Cache API call), retries via `cloudflare:workers` `cache.purge()`, deletes resolved queue rows older than 30 days, and prunes expired `sessions`.

### 1.2 Middleware (`src/middleware.ts`)
Runs on every request in four stages:
1. **Canonicalization (HTTP 301)**:
   - `/` or `''`: checks legacy WordPress query IDs (`?p=`, `?page_id=`, `?cat=`, `?attachment_id=`) in D1 `redirects` via `lookupRedirect('/', u.search)`; otherwise redirects `301` → `/ro/`.
   - Any `/ro|de|en/...` path (case-insensitive): lowercases, strips `/index.html?`, collapses duplicate slashes, removes trailing slashes on non-root paths while preserving `/ro/`, `/de/`, `/en/`.
   - GET requests with tracking query params (`utm_*`, `fbclid`, `gclid`, `dclid`, `msclkid`, `mc_cid`, `mc_eid`, `_ga`, `igshid`, `ref_src`): strips them and redirects `301`.
2. **Admin Gate (`/admin`, `/admin/**`, `/api/admin/**`)**:
   - Delegates to `adminGate(ctx)` (`src/server/auth.ts`).
   - Enforces `Cache-Control: private, no-store` and `X-Robots-Tag: noindex, nofollow`.
   - Sets `X-Frame-Options: SAMEORIGIN` and `CSP` with `frame-ancestors 'self'`.
3. **Public Route Execution**:
   - Calls `await next()`.
4. **404 Legacy Redirects & Security Hardening**:
   - On `GET` returning `404`: checks D1 `redirects` via `lookupRedirect(path, u.search)` (increments `hits` + `lastHitAt` asynchronously via `ctx.locals.cfContext?.waitUntil`).
   - Any unmatched `/lic*` or `/wp-*` path redirects `301` → `/ro/`.
   - Any unmatched path without a locale prefix (outside `/api/`) is rewritten via `ctx.rewrite('/ro/--404--')` so `NotFound.astro` renders in Romanian sharing the main stylesheet bundle.
   - Strips `Set-Cookie` on non-`/api/` public responses (logging an error if triggered).
   - Attaches security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`, `X-Frame-Options: DENY`, `Content-Security-Policy`, `Strict-Transport-Security` on HTTPS, `Cross-Origin-Resource-Policy: same-site` on HTML).

### 1.3 Non-View Endpoints
| File | Route | Behavior |
|---|---|---|
| `src/pages/img/[...path].ts` | `/img/<sha16>/<w>.webp` | Serves processed WebP image variants from R2 (`serveR2(ctx, 'img', KEY)`). Originals are never served. |
| `src/pages/files/[...path].ts` | `/files/<yyyy>/<sha12>-<name>.<ext>` or `/files/legacy/...` | Serves published document binaries from R2 (`serveR2(ctx, 'files', KEY)`). |
| `src/pages/api/search/[locale].json.ts` | `/api/search/ro.json`, `de.json`, `en.json` | Returns JSON array of `SearchRecord` built by `buildSearchIndex(locale)` (`src/server/search.ts`), edge-cached. |
| `src/pages/api/contact.ts` | `POST /api/contact` | JSON/form contact submission endpoint sharing `handleContact()` (`src/server/contact.ts`). |
| `src/pages/sitemap.xml.ts` | `/sitemap.xml` | Dynamic XML sitemap covering static routes, 8 guides, and published articles, projects, student life, and galleries with `xhtml:link hreflang`. Edge-cached (`tags: ['site', 'sitemap']`). |

---

## 2. Public Routing Table (`src/i18n/routes.ts` & `src/pages/[lang]/[...path].astro`)

`src/pages/[lang]/[...path].astro` resolves `{ lang, path }` using `match(locale, path)` (`src/i18n/routes.ts`), loads layout settings + active banners in one D1 batch (`getLayoutData()`), loads entity details for parameterized routes, handles `POST` on `contact`, sets edge cache TTL & tags, and renders one of the 18 views in `src/views/`.

| `RouteId` | `ro` path | `de` path | `en` path | View (`src/views/`) | Dynamic Entity / Page Key |
|---|---|---|---|---|---|
| `home` | `/ro/` | `/de/` | `/en/` | `Home.astro` | `pages`: `home`, `primar`, `gimnaziu`, `liceu` + news/events/timeline |
| `admissions` | `admitere` | `aufnahme` | `admissions` | `Admissions.astro` | `pages.key = 'admissions'` + `guides` |
| `guide` | `admitere/:slug` | `aufnahme/:slug` | `admissions/:slug` | `Guide.astro` | `guides.kind` mapped via `GUIDE_SLUGS` |
| `school` | `scoala` | `schule` | `school` | `Editorial.astro` | `pages.key = 'school'` |
| `history` | `scoala/istorie` | `schule/geschichte` | `school/history` | `History.astro` | `pages.key = 'history'` + `timeline_events` |
| `honterus` | `scoala/johannes-honterus` | `schule/johannes-honterus` | `school/johannes-honterus` | `Editorial.astro` | `pages.key = 'honterus'` |
| `campus` | `scoala/curtea-honterus` | `schule/honterushof` | `school/honterus-courtyard` | `Editorial.astro` | `pages.key = 'campus'` |
| `staff` | `scoala/personal` | `schule/kollegium` | `school/staff` | `Staff.astro` | `pages.key = 'staff'` + `staff` + `departments` |
| `education` | `educatie` | `bildung` | `education` | `Education.astro` | `pages`: `education`, `german`, `projects`, `primar`, `gimnaziu`, `liceu` |
| `primar` | `educatie/primar` | `bildung/grundschule` | `education/primary` | `Editorial.astro` | `pages.key = 'primar'` |
| `gimnaziu` | `educatie/gimnaziu` | `bildung/gymnasialstufe` | `education/lower-secondary` | `Editorial.astro` | `pages.key = 'gimnaziu'` |
| `liceu` | `educatie/liceu` | `bildung/lyzealstufe` | `education/upper-secondary` | `Editorial.astro` | `pages.key = 'liceu'` |
| `german` | `educatie/germana-dsd` | `bildung/deutsch-dsd` | `education/german-dsd` | `Editorial.astro` | `pages.key = 'german'` |
| `projects` | `educatie/proiecte` | `bildung/projekte` | `education/projects` | `Projects.astro` | `pages.key = 'projects'` + `projects` |
| `project` | `educatie/proiecte/:slug` | `bildung/projekte/:slug` | `education/projects/:slug` | `Entry.astro` | `projects.slug` |
| `life` | `viata-scolara` | `schulleben` | `school-life` | `Life.astro` | `pages`: `life`, `coetus` + `student_life` + `galleries` |
| `coetus` | `viata-scolara/coetus` | `schulleben/coetus` | `school-life/coetus` | `Editorial.astro` | `pages.key = 'coetus'` + `student_life` |
| `lifeEntry` | `viata-scolara/:slug` | `schulleben/:slug` | `school-life/:slug` | `Entry.astro` | `student_life.slug` |
| `news` | `noutati` | `aktuelles` | `news` | `NewsList.astro` | `pages.key = 'news'` + `announcements` |
| `article` | `noutati/:slug` | `aktuelles/:slug` | `news/:slug` | `Article.astro` | `announcements.slug` |
| `gallery` | `galerie` | `galerie` | `gallery` | `GalleryList.astro` | `galleries` |
| `galleryItem` | `galerie/:slug` | `galerie/:slug` | `gallery/:slug` | `Gallery.astro` | `galleries.slug` + `gallery_items` |
| `documents` | `documente` | `dokumente` | `documents` | `Documents.astro` | `pages.key = 'documents'` + `documents` |
| `contact` | `contact` | `kontakt` | `contact` | `Contact.astro` | `pages.key = 'contact'` + `settings.contact` (also handles `POST`) |
| `search` | `cautare` | `suche` | `search` | `Search.astro` | Server-side search via `buildSearchIndex(locale)` |
| *(unmatched)* | `/*` | `/*` | `/*` | `NotFound.astro` | HTTP 404 |

### Localized Guide Slugs (`GUIDE_SLUGS` in `src/i18n/routes.ts`)
`pregatitoare` (`clasa-pregatitoare` / `vorbereitungsklasse` / `preparatory-class`), `clasa-v` (`clasa-a-v-a` / `klasse-5` / `year-5`), `clasa-ix` (`clasa-a-ix-a` / `klasse-9` / `year-9`), `transfer` (`transferuri` / `schulwechsel` / `transfers`), `evaluare-nationala` (`evaluare-nationala` / `nationale-evaluierung` / `national-assessment`), `bacalaureat` (`bacalaureat` / `bakkalaureat` / `baccalaureate`), `dsd` (`dsd` / `dsd` / `dsd`), `olimpiade` (`olimpiade` / `olympiaden` / `olympiads`).

---

## 3. D1 Database Schema (`src/db/schema.ts` — 22 Tables)

### Schema Conventions
- **Timestamps:** Unix milliseconds (`integer`), displayed in `Europe/Bucharest`.
- **Localization:** Every translatable field has `*_ro` (required where core), `*_de`, `*_en` (nullable; falls back to RO in `pick()`).
- **Translation Tracking (`translation()` helper):** `rev`, `deRev`, `enRev`, `deState`, `enState` (`'missing' | 'draft' | 'done'`).
- **Pre-rendered Markdown:** `*_md_*` fields are compiled and sanitized at save time in `/admin` via `renderMarkdown()` (`src/server/markdown.ts`) into `*_html_*`. Public views never parse Markdown at request time. `renderMarkdown()` wraps tables in `<div class="table-scroll" role="region" tabindex="0">` and wraps hyphenated codes (`>= 8` chars, `>= 3` segments) in `<span class="code">`.
- **Publishing Status:** `'draft' | 'published' | 'archived'`. Public queries in `src/server/content.ts` filter strictly on `published` (and `active` for `staff`).

### Tables by Domain
1. **Authentication & Audit**
   - `admin_users`: `id`, `email`, `displayName`, `role` (`'admin' | 'editor' | 'translator'`), `status` (`'invited' | 'active' | 'disabled'`), `passwordHash`, `passwordChangedAt`, `uiLocale` (`'ro' | 'de'`), `failedLogins`, `lockedUntil`, `lastLoginAt`.
   - `sessions`: `idHash`, `userId`, `csrfSecret`, `createdAt`, `lastSeenAt`, `expiresAt` (12h idle), `absoluteExpiresAt` (7d), `userAgent`, `ipPrefix`.
   - `invites`: `tokenHash`, `userId`, `purpose` (`'invite' | 'reset'`), `expiresAt` (7d), `usedAt`.
   - `audit_log`: `id`, `at`, `userId`, `action`, `entityType`, `entityId`, `summary`, `ipPrefix`.
2. **Configuration & Redirects**
   - `settings`: `key`, `valueJson`, `updatedAt`, `updatedBy`. Keys: `contact`, `links`, `facts` (merged over `DEFAULT_SETTINGS` in `src/server/content.ts`). The former `hero` key is no longer read or written: the home hero is the fixed 3D maquette (`HonterusHero3D.astro`); a leftover `hero` row in an existing database is harmless.
   - `redirects`: `id`, `fromPath` (unique), `toPath`, `code` (default 301), `note`, `hits`, `lastHitAt`.
3. **Media & Galleries**
   - `media_assets`: `id` (text PK), `kind` (`'image' | 'youtube'`), `src`, `variantsJson` (`[{ w, key }]`), `mime`, `sizeBytes`, `sha256`, `width`, `height`, `focalX`, `focalY`, `placeholder` (hex), `youtubeId`, `altRo/De/En`, `captionRo/De/En`, `credit`, `license`, `sourceUrl`, `originalFilename`.
   - `galleries`: `id`, `slug`, `title*`, `description*`, `coverMediaId`, `eventDate`, `status`, `publishedAt`, `sortOrder`, `translation()`, `audit()`.
   - `gallery_items`: `(galleryId, mediaId)` PK, `sortOrder`.
4. **Announcements & Editable Pages**
   - `announcements`: `id`, `slug`, `type` (`'news' | 'urgent' | 'event' | 'achievement'`), `status`, `title*`, `summary*`, `bodyMd*`/`bodyHtml*`, `coverMediaId`, `pinnedBanner`, `bannerLevel` (`'info' | 'warning' | 'critical'`), `bannerText*`, `bannerUntil`, `eventStart`, `eventEnd`, `pinnedTop`, `sourceUrl`, `publishedAt`, `translation()`, `audit()`.
   - `pages`: `id`, `key` (unique route key), `title*`, `lead*`, `bodyMd*`/`bodyHtml*`, `metaDescription*`, `heroMediaId`, `dataJson` (structured facts/notes/related/video), `status`, `publishedAt`, `translation()`, `audit()`.
5. **Documents & Guides**
   - `documents`: `id`, `title*`, `description*`, `category` (16 `DOCUMENT_CATEGORIES`: `regulamente`, `strategie`, `rapoarte`, `oferta`, `admitere`, `examene`, `buget`, `declaratii`, `posturi`, `dezbateri`, `achizitii`, `formulare`, `burse`, `calendar`, `gdpr`, `alte`), `cycles` (comma-separated subset of `primar,gimnazial,liceal`), `academicYear`, `docLanguage` (`'ro' | 'de' | 'en' | 'multi'`), `r2Key`, `externalUrl`, `originalFilename`, `mime`, `fileExt`, `sizeBytes`, `sha256`, `pages`, `issuedAt`, `registrationNo`, `validUntil`, `status`, `publishedAt`, `sortOrder`.
   - `guides`: `id`, `slug`, `kind` (8 `GUIDE_KINDS`), `academicYear`, `title*`, `lead*`, `bodyMd*`/`bodyHtml*`, `faqJson`, `status`, `publishedAt`, `sortOrder`.
   - `guide_steps`: `id`, `guideId`, `sortOrder` (unique with `guideId`), `title*`, `bodyMd*`/`bodyHtml*`, `when*`, `startsAt`, `endsAt`, `isDeadline`, `checklistJson` (`{ ro: [], de: [], en: [] }`), `linkUrl`, `documentId`.
6. **People**
   - `departments`: `id`, `slug`, `nameRo/De/En`, `sortOrder`.
   - `staff`: `id`, `fullName`, `sortName`, `titlePrefix`, `roleRo/De/En`, `category` (`'conducere' | 'profesori' | 'zfa' | 'auxiliar' | 'nedidactic'`), `departmentId`, `subjectRo/De/En`, `email`, `showEmail`, `photoMediaId`, `photoConsent`, `sortOrder`, `status` (`'active' | 'hidden' | 'former'`).
7. **Projects, Student Life & Heritage**
   - `projects`: `id`, `slug`, `kind` (`'erasmus' | 'etwinning' | 'pasch' | 'dsd' | 'schimb' | 'concurs' | 'comunitate' | 'alte'`), `title*`, `summary*`, `bodyMd*`/`bodyHtml*`, `partners`, `funding`, `period`, `coverMediaId`, `galleryId`, `externalUrl`, `status`, `publishedAt`, `sortOrder`.
   - `student_life`: `id`, `slug`, `kind` (`'coetus' | 'consiliul-elevilor' | 'traditie' | 'olimpiade' | 'arte' | 'publicatii' | 'club' | 'sport' | 'voluntariat' | 'alte'`), `title*`, `summary*`, `bodyMd*`/`bodyHtml*`, `coverMediaId`, `galleryId`, `status`, `publishedAt`, `sortOrder`.
   - `timeline_events`: `id`, `year`, `yearLabel`, `title*`, `bodyRo/De/En`, `mediaId`, `sourceUrl`, `era` (`'origins' | 'honterus' | 'saxon' | 'modern' | 'today'`), `highlight`, `status`.
8. **Workflow & Inbox**
   - `revisions`: `id`, `entityType`, `entityId`, `dataJson`, `savedBy`, `savedAt`.
   - `purge_queue`: `id`, `tagsJson`, `createdAt`, `attempts`, `doneAt`.
   - `contact_messages`: `id`, `name`, `email`, `phone`, `topic` (`'secretariat' | 'admitere' | 'documente' | 'altele'`), `message`, `locale`, `status` (`'new' | 'read' | 'archived'`), `ipPrefix`, `createdAt`.

---

## 4. Edge Caching & Purge Matrix (`src/server/cache.ts`)

- **Browser Cache-Control:** `public, max-age=0, must-revalidate` (404 uses `max-age=60`).
- **Edge TTL (`edgeTtlFor`):**
  - `DATED` routes (`home`, `admissions`, `guide`, `news`, `article`, `documents`): `maxAge: 600` (10 min), `swr: 3600` (1 h).
  - All other public routes: `maxAge: 86400` (24 h), `swr: 604800` (7 d).
- **Tags (`cacheTagsFor`):** Always includes `'site'` and `'layout'` plus route-specific section tags (`home`, `ann`, `docs`, `guides`, `staff`, `timeline`, `life`, `proj`, `gal`, `pages`, `search`).
- **Purge on Admin Save (`PURGE_TAGS`):** Saving an entity writes tags to `purge_queue` and attempts immediate `cache.purge()` inside `waitUntil()`. R2 file updates also purge per-object tags (`obj:<sha24>` via `purgeObjects()`).

---

## 5. Admin CMS Architecture (`/admin`)

- **UI Localization & Routing:** Admin UI is bilingual (`ro` / `de`) via `src/server/admin/i18n.ts`. Pages live under `src/pages/admin/[ui]/` and are served at `/admin/...` via internal `ctx.rewrite()` in `adminGate()`.
- **Role Capabilities (`src/server/admin/audit.ts`):**
  - `admin`: `content`, `translate`, `publish`, `banner`, `admin` (users, settings, redirects, audit log).
  - `editor`: `content`, `translate`, `publish`, `banner`.
  - `translator`: `translate` only (edits DE/EN fields).
- **Declarative CRUD Entities (`src/server/admin/entities.ts`):**
  Rendered generically by `src/pages/admin/[ui]/[entity]/index.astro` and `[id].astro` using `EntityForm.astro`, `Field.astro`, `Repeater.astro`, and `MediaPicker.astro`:
  - `anunturi` (`announcements`), `documente` (`documents`), `ghiduri` (`guides`), `pasi` (`guide_steps`, hidden sub-entity of `ghiduri`), `pagini` (`pages`), `personal` (`staff`), `catedre` (`departments`), `proiecte` (`projects`), `viata-scolara` (`student_life`), `istorie` (`timeline_events`), `galerii` (`galleries`).
- **Dedicated Admin Pages:**
  - `/admin` (`index.astro`): dashboard.
  - `/admin/media`, `/admin/media/[id]`: R2 image library, variant uploads, focal point editor, image replacement.
  - `/admin/mesaje`, `/admin/mesaje/[id]`: contact form inbox (`contact_messages`).
  - `/admin/redirectionari`: 301/302 redirect manager (`redirects`) with hit counts.
  - `/admin/setari`: site-wide settings (`contact`, `links`) and the cache purge. No home-image picker: the home hero is not CMS-driven.
  - `/admin/utilizatori`: user management + one-time invite/reset tokens (`activare.astro`).
  - `/admin/jurnal`: `audit_log` viewer.
  - `/admin/cont`, `/admin/login`, `/admin/logout`, `/admin/ui`: account password change, login, session teardown, UI language switch.
- **Admin API Endpoints (`src/pages/api/admin/`):**
  `gallery.ts`, `preview.ts`, `reorder.ts`, `documents/list.ts`, `documents/file/[id].ts`, `media/list.ts`, `media/upload.ts`.

---

## 6. Build, Media & Seed Pipelines (`scripts/`)

- **`scripts/brand/`**:
  - `build-logo.mjs` — regenerates `public/brand/honterus-seal*.svg`, `honterus-crest*.svg`, and `src/brand/seal-geometry.json` from traced assets + `logo-params.json`.
  - `build-frieze.mjs` — generates `public/brand/courtyard-frieze.svg`.
  - `build-icons.mjs` — generates `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png`, `og-default.png`.
  - `subset-fonts.py` — font subsetting for `public/fonts/*.woff2`.
- **`scripts/seed/`**:
  - `scripts/seed/content/*.json` (`settings`, `pages`, `guides`, `documents`, `documents-files`, `documents-excluded`, `staff`, `news`, `projects`, `life`, `timeline`, `media`, `redirects`).
  - `build-seed.mjs` compiles JSON + renders Markdown into `seed/seed.sql`.
- **`scripts/media/`**:
  - `fetch-heritage.mjs` — fetches Wikimedia heritage images into `public/media/heritage/`.
  - `import-legacy-documents.mjs` — downloads legacy documents and uploads them to R2 (`--local` or `--remote`).
- **`scripts/pages/snapshot.mjs`**: Builds a static snapshot (`.pages/`) for previewing routes.
