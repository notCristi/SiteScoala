# AGENTS.md — Honterus Website Session Context

Onboarding reference for AI coding agents and developers working on the website and `/admin` CMS of **Colegiul Național „Johannes Honterus” Brașov** (*Honterus-Nationalkolleg Kronstadt*, replacing `liceulhonterusbrasov.ro` and `/lic/`).

> **Read order for a new session:**
> 1. This file (`AGENTS.md`) — architecture, non-negotiable invariants, commands, pitfalls.
> 2. `docs/08_UI_VIEWS_AND_COMPONENTS.md` — every public view, component, CSS layer/token, SVG asset, and JS DOM hook.
> 3. `docs/07_CODEBASE_MAP.md` — request lifecycle, routes, all 22 D1 tables, edge cache tags, admin CMS, and pipelines.
> 4. `CLAUDE.md` — original project constitution and factual/language standards.

---

## 1. Current Phase: User-Led UI & Visual Rework

- **What is already complete:** Backend, Cloudflare Worker entry (`src/worker.ts`), Drizzle D1 schema & migrations (`src/db/schema.ts`, `migrations/`), R2 media/document serving, edge HTML caching with tag invalidation + 5-min cron, trilingual router (`ro`/`de`/`en`), seed content (`scripts/seed/content/*.json`), search index, contact form with Turnstile + rate-limit fallback, and the bilingual (`ro`/`de`) `/admin` CMS.
- **Active workflow:** The user is leading a **complete visual & UI rework** step by step, telling the agent directly what to change.
- **Rule for precedence:** Where the user's visual/UI directions supersede the original *"Officina Coronensis"* 16th-century print aesthetic in `CLAUDE.md` / `docs/05_BESPOKE_DESIGN_SYSTEM.md` (palette, backgrounds, card treatments, typography balance, ornaments, layout), **follow the user's explicit UI direction**. Do **not** run unsolicited discovery interviews (`ask_question`)—execute what the user asks, while preserving every technical, factual, i18n, security, and accessibility invariant below.

---

## 2. Stack & Runtime Architecture

| Layer | Technology | Entry / Config |
|---|---|---|
| Framework & SSR | Astro 7 (`output: 'server'`) | `astro.config.mjs` |
| Edge Runtime | Single Cloudflare Worker (`@astrojs/cloudflare` + Static Assets) | `wrangler.jsonc`, `src/worker.ts` |
| Database | Cloudflare D1 (SQLite) + Drizzle ORM (`drizzle-orm`) | `src/db/schema.ts`, `src/server/db.ts`, `migrations/` |
| Object Storage | Cloudflare R2 (`honterus-media`, binding `MEDIA`) | `src/pages/img/[...path].ts`, `src/pages/files/[...path].ts` |
| Caching | Astro `cacheCloudflare()` + tag purge queue (`purge_queue`) | `src/server/cache.ts`, `src/server/admin/purge.ts`, `src/server/scheduled.ts` |
| Spam Protection | Cloudflare Turnstile + IP-prefix rate limit + honeypot | `src/server/security.ts`, `src/server/contact.ts`, `src/server/auth.ts` |
| Auth & CMS | PBKDF2-SHA256 + `AUTH_PEPPER`, D1 sessions, CSRF token | `src/server/auth.ts`, `src/server/admin/*` |

---

## 3. Non-Negotiable Invariants (Must Never Break)

### 3.1 No Timetable (Hard Rule + CI Trap)
- **Never** create an *Orar* / *Stundenplan* / *timetable* page, module, table, route, schema column, or navigation link.
- **CI Enforcement (`.github/workflows/ci.yml`):** CI greps `src/` (`*.astro`, `*.ts`) for `\b(orar|stundenplan|timetable)\b` (case-insensitive, excluding lines containing `no timetable|hard rule|CLAUDE`) and **fails the build** if any match is found. Even comments or CSS class names containing those exact words will fail CI.

### 3.2 No Fake Content & Staff Photo Consent
- **Never** add lorem ipsum, invented staff names, invented quotes, stock portraits, AI-generated faces, or fabricated statistics.
- Factual ground truth lives in `docs/01_LEGACY_CONTENT_AND_MIGRATION_MAP.md`, `docs/02_HONTERUS_HERITAGE_AND_MEDIA_DOSSIER.md`, and `scripts/seed/content/*.json`. Unverified facts stay omitted or clearly marked for the school.
- **Staff photos:** `src/views/Staff.astro` is a typographic directory; photos render **only** when `p.photoConsent && p.photoMediaId` are both truthy.
- **Heritage credits:** Stored in `public/media/heritage/credits.json` and `media_assets` (`credit`, `license`, `sourceUrl`), formatted via `creditLine()` in `src/lib/media.ts`.

### 3.3 Official Vector Seal Only
- Always use the vector brand files in `public/brand/` (`honterus-seal*.svg`, `honterus-crest*.svg`, `courtyard-frieze.svg`) or the SVG components `src/components/svg/Seal.astro` / `CrestMark.astro`.
- **Never** use a raster PNG of the logo inside the UI. Rebuild brand vectors via `npm run brand:logo` (`scripts/brand/build-logo.mjs`, configured by `scripts/brand/logo-params.json`).

### 3.4 Trilingual Parity (`ro`, `de`, `en`)
- Default locale is `ro`. All public routes are prefixed: `/ro/...`, `/de/...`, `/en/...` (`prefixDefaultLocale: true` in `astro.config.mjs`).
- **Single source of truth for URLs:** `src/i18n/routes.ts` (`ROUTES`, `GUIDE_SLUGS`, `url()`, `match()`, `alternates()`). **Never hardcode public paths**—always call `url(routeId, locale, params, query)` so `hreflang` alternates (`x-default` → `ro`) and the language switcher stay synchronized.
- **DB Localization:** Translatable columns use `*_ro` (required), `*_de`, `*_en` (nullable). Read them with `pick(row, field, locale)` from `src/i18n/locales.ts`, which returns `{ value, lang, fallback }`. Always pass `lang={res.lang}` on fallback elements and `fallback` to `Base.astro`.
- **UI Strings & Plurals:** Fixed chrome/microcopy lives in `src/i18n/ui.ts` (`ui(locale, key)`), pluralized counters in `src/i18n/plural.ts`, and navigation/audience links in `src/i18n/nav.ts`.
- **Language Standards:**
  - `ro`: official Romanian educational terminology, comma-below **ș ț** (never cedilla ş ţ), Romanian quotes `„…”`.
  - `de`: cultivated native academic German (*Grundschule, Gymnasialstufe, Lyzealstufe, DSD, ZfA, Honterushof, Schwarze Kirche*), quotes `„…“`.
  - `en`: British English (`en-GB`), concise institutional register, curly quotes `“…”`.
  - Language switcher displays endonyms (`Română · Deutsch · English`), never country flags.

### 3.5 Edge Cache, Cookies, CSP & Security (`src/middleware.ts`)
- **Zero cookies on public pages:** Public responses must never emit `Set-Cookie` (the middleware strips and logs an error if any leaks outside `/api/` and `/admin`). Client-side persistence (notice banner dismissal, guide checklists) must use `localStorage`.
- **Strict Content Security Policy (CSP) in `src/middleware.ts`:**
  - `default-src 'self'`
  - `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com`
  - `style-src 'self' 'unsafe-inline'`
  - `img-src 'self' data: blob: https://i.ytimg.com`
  - `font-src 'self'`
  - `connect-src 'self' https://challenges.cloudflare.com`
  - `frame-src https://www.youtube-nocookie.com https://challenges.cloudflare.com https://www.openstreetmap.org`
  - **Impact on UI changes:** External CDN fonts (e.g., Google Fonts), external stylesheets, or external icon scripts will be **blocked by CSP** unless self-hosted under `public/` or explicitly added to `CSP` in `src/middleware.ts`.
- **Stored-XSS Guard on JSON-LD:** Serialize any `<script type="application/ld+json">` with `safeJson()` (as in `src/layouts/Base.astro`), escaping `<`, `>`, `&`, `\u2028`, `\u2029`.
- **Admin i18n Rewrite Trick (`src/server/auth.ts`):** Because `astro.config.mjs` sets `i18n.routing.prefixDefaultLocale: true`, Astro converts any page route without a valid locale prefix into a 404 after rendering. Therefore `/admin/...` pages live under `src/pages/admin/[ui]/...` (`ui` = `ro` or `de`), while `adminGate` internally rewrites `/admin/...` → `/admin/<ui>/...`. Keep public admin URLs without the `[ui]` segment (`publicAdminPath()`).

### 3.6 Accessibility & Shared Style Coupling
- Maintain WCAG 2.2 AA minimum: one `<h1>` per page, no skipped heading levels, visible `:focus-visible` ring, skip link (`#main`), `Ctrl/Cmd + K` search, `≥ 44px` interactive targets, `prefers-reduced-motion: reduce` support, and zero horizontal overflow down to `320px`.
- **Accessibility panel & night edition** (`A11yPanel.astro`, `a11y-boot.js`, `a11y.css`; full contract in `docs/08_UI_VIEWS_AND_COMPONENTS.md` §1.3): every new style must survive `data-theme="dark"`, `data-contrast="more"` and `data-text="175"`. The site is light by default; the night edition appears only by the reader's choice. Use `--lapis-fill`/`--rubric-fill` for fills behind light text, `1px solid var(--rule-ink)` (not `var(--ink)`) for structural rules, `--on-dark` (not `--paper`) for light ink on `--lapis-deep` panels, `color-mix(…var(--paper)…)` instead of hard-coded paper rgb, and `reducedMotion()` from `src/lib/motion.ts` instead of a bare `matchMedia('(prefers-reduced-motion…)')`. No third-party accessibility overlay widgets (CSP blocks them, and they are not used by design).
- **Shared Stylesheet Coupling (`Admin.astro` vs `Base.astro`):** Both `src/layouts/Base.astro` and `src/layouts/Admin.astro` import `src/styles/global.css`. If you rename/remove CSS tokens or base classes in `global.css` during a public UI rework, either preserve compatibility for `/admin` or move admin-needed tokens into `src/styles/admin.css`.
- **Inline CSS Budget (`astro.config.mjs`):** `build.inlineStylesheets: 'auto'` with `vite.build.assetsInlineLimit: 12288` inlines `global.css` directly into HTML only while its raw size stays under 12 KB; exceeding 12 KB turns it into a separate blocking stylesheet request unless `assetsInlineLimit` is adjusted.

---

## 4. Essential Commands & Windows Notes

| Command | Purpose |
|---|---|
| `npm run dev` | Run Astro dev server on Workers runtime (local D1 + R2 in `.wrangler/state`) |
| `npm run check` | Run `astro check` (strict TS) + `eslint .` — **must pass before finishing code changes** |
| `npm run build` | Production build (`dist/client` + `dist/server`) — **must pass before finishing code changes** |
| `npm run preview` | Build + serve via `wrangler dev --port 4321` |
| `npm run setup` | Apply local D1 migrations (`migrations/`) + build & load `seed/seed.sql` |
| `npm run db:generate` | Generate Drizzle SQL migration after editing `src/db/schema.ts` |
| `npm run db:seed:local` | Rebuild `seed/seed.sql` from `scripts/seed/content/*.json` and load into local D1 |
| `npm run brand:logo` | Regenerate vector seals in `public/brand/` and `src/brand/seal-geometry.json` |
| `npm run format` | Format codebase with Prettier |

> **Windows Pitfall:** `npm run db:reset:local` in `package.json` invokes `rm -rf .wrangler/state/v3/d1`, which fails in Windows CMD/PowerShell. Instead run:
> `Remove-Item -Recurse -Force .wrangler/state/v3/d1 -ErrorAction SilentlyContinue; npm run setup`

---

## 5. Repository Map

```text
CLAUDE.md                 # Constitution (hard rules, language standards, performance budget)
AGENTS.md                 # This file (auto-loaded session context)
astro.config.mjs          # Astro 7 + Cloudflare adapter + i18n prefixDefaultLocale + inline CSS limit
wrangler.jsonc            # Worker entry (src/worker.ts), D1 (DB), R2 (MEDIA), 5-min cron
drizzle.config.ts         # Drizzle config pointing to src/db/schema.ts & migrations/
migrations/               # Committed D1 SQL migrations
scripts/
  brand/                  # Vector seal, icons & courtyard frieze pipeline
  media/                  # Wikimedia heritage downloader & legacy R2 document uploader
  seed/content/*.json     # Canonical seed content + build-seed.mjs → seed/seed.sql
  pages/snapshot.mjs      # Static preview snapshot exporter
public/
  brand/                  # Official vector seals, crests, courtyard-frieze.svg
  fonts/                  # Self-hosted variable woff2 (eb-garamond*, atkinson-next.woff2)
  media/heritage/         # Verified heritage WebPs + credits.json
  _headers                # Immutable cache headers for /_astro/* and /fonts/*
src/
  worker.ts               # Worker fetch + scheduled cron entry
  middleware.ts           # Canonical 301s, admin gate, CSP/security headers, 404 legacy redirects
  db/schema.ts            # 22 Drizzle D1 tables (no timetable)
  i18n/                   # locales.ts, routes.ts, nav.ts, ui.ts, plural.ts
  lib/                    # media.ts, documents.ts, search-core.ts (shared client/server helpers)
  layouts/                # Base.astro (public shell), Admin.astro (CMS shell)
  styles/                 # global.css (layers/tokens/base), admin.css
  components/             # Header, Footer, NoticeBanner, SearchDialog, PageHead, CycleTriptych, DateMark, Picture, YouTube, HonterusHero3D
  components/admin/       # AuthShell, EntityForm, Field, Flash, MediaPicker, Repeater, *-client.ts
  components/svg/         # Icon.astro (29 glyphs) + bespoke illustrations/emblems
  scripts/                # client-only modules: honterus-hero-3d.ts (home courtyard panorama, 3D maquette; used by HonterusHero3D.astro)
  views/                  # 18 public page view templates rendered by src/pages/[lang]/[...path].astro
  pages/                  # Public catch-all router, /admin/[ui]/*, /api/*, /img/*, /files/*, sitemap.xml.ts
  server/                 # db, content, auth, cache, contact, markdown, redirects, scheduled, search, security, admin/*
```

---

## 6. Reference Index (`docs/`)

| Document | Contents |
|---|---|
| [docs/00_LOGO_SPEC.md](docs/00_LOGO_SPEC.md) | Official seal anatomy, geometry, color tokens, SVG variants |
| [docs/01_LEGACY_CONTENT_AND_MIGRATION_MAP.md](docs/01_LEGACY_CONTENT_AND_MIGRATION_MAP.md) | Legacy `/lic/` crawl, migrated content, exclusions |
| [docs/02_HONTERUS_HERITAGE_AND_MEDIA_DOSSIER.md](docs/02_HONTERUS_HERITAGE_AND_MEDIA_DOSSIER.md) | Verified school history & licensed heritage media catalog |
| [docs/03_UX_LAWS_AND_ACADEMIC_BENCHMARK.md](docs/03_UX_LAWS_AND_ACADEMIC_BENCHMARK.md) | Information architecture, UX laws, acceptance criteria |
| [docs/04_CLOUDFLARE_EDGE_AND_CMS_ARCHITECTURE.md](docs/04_CLOUDFLARE_EDGE_AND_CMS_ARCHITECTURE.md) | Edge architecture, caching, security, CMS spec |
| [docs/05_BESPOKE_DESIGN_SYSTEM.md](docs/05_BESPOKE_DESIGN_SYSTEM.md) | Original v1 *Officina Coronensis* design system |
| [docs/06_DESIGN_JURY_SIGN_OFF.md](docs/06_DESIGN_JURY_SIGN_OFF.md) | Round 1 & 2 jury audits, fixes, and open content items |
| [docs/07_CODEBASE_MAP.md](docs/07_CODEBASE_MAP.md) | Deep map: lifecycle, routes, 22 D1 tables, caching, CMS |
| [docs/08_UI_VIEWS_AND_COMPONENTS.md](docs/08_UI_VIEWS_AND_COMPONENTS.md) | Frontend UI map: layouts, CSS, components, views, JS hooks |
| [docs/09_ADMIN_WP_UI_REWORK_PLAN.md](docs/09_ADMIN_WP_UI_REWORK_PLAN.md) | Planned 1:1 WordPress-style `/admin` UI + WYSIWYG rework spec |
| [docs/ADMIN_MANUAL_RO_DE.md](docs/ADMIN_MANUAL_RO_DE.md) | Secretariat CMS manual (RO & DE) |
| [docs/DEPLOYMENT_CLOUDFLARE.md](docs/DEPLOYMENT_CLOUDFLARE.md) | Production Cloudflare deployment checklist |
