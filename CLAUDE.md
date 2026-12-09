# CLAUDE.md — Honterus website constitution

Every agent working in this repository inherits these rules. Read them before touching code or copy.

## Mission

Build the production website and admin CMS of **Colegiul Național „Johannes Honterus” Brașov** (*Honterus-Nationalkolleg Kronstadt*, *“Johannes Honterus” National College Brașov*), replacing `liceulhonterusbrasov.ro` and its `/lic/` WordPress site. The school was reformed as a humanist gymnasium by Johannes Honterus in the 1540s; it teaches in German and Romanian across primary (Clasa pregătitoare–IV), gymnasium (V–VIII) and lyceum (IX–XII), and awards the Deutsches Sprachdiplom (DSD I & II).

Two audiences come first: **a stressed parent on a mid-range phone** and **a school secretary who is not technical**. Everything else follows.

## Hard rules

1. **No timetable.** Do not build an *Orar* / class-schedule page, module, table or link. Ever.
2. **No fake content.** No lorem ipsum, invented people, invented quotes, stock faces, AI-generated portraits or made-up statistics. Every fact traces to `docs/01_…` (legacy site) or `docs/02_…` (verified research). Unverified → leave it out or mark it for the school to confirm.
3. **Staff:** real names as published on the old site; no photos by default (typographic directory). Photos only if uploaded later via `/admin`.
4. **Logo:** always use the vector files in `public/brand/` or `<Seal>` / `<Crest>` components. Never a PNG of the logo in the UI. Regenerate with `python scripts/brand/trace-prep.py` then `node scripts/brand/build-logo.mjs` (see “Logo pipeline” below and `docs/00_LOGO_SPEC.md`).
5. **Three languages, equal quality:** `ro` (default), `de`, `en`. Routes are always prefixed: `/ro/…`, `/de/…`, `/en/…`. Every public page has `hreflang` alternates + `x-default`. Language switcher keeps the user on the equivalent page, labels languages in their own language (Română · Deutsch · English), never flags.
6. **Secrets** never enter git. Config via `wrangler.jsonc` vars + `wrangler secret`. `.dev.vars` is git-ignored.

## Language standards

- **RO:** official Romanian educational terminology (MEN/ME): *clasa pregătitoare, învățământ primar/gimnazial/liceal, profil real/umanist, specializarea matematică-informatică, științe ale naturii, filologie, Evaluarea Națională, examenul de bacalaureat, ROFUIP, ROI, PDI, PAS, CEAC, consiliul de administrație, catedră*. Correct diacritics with comma-below **ș ț** (never cedilla ş ţ). Romanian quotes „…”.
- **DE:** cultivated native academic German written *for* the reader, not translated word-for-word: *Grundschule, Gymnasialstufe / Sekundarstufe I, Lyzealstufe / Sekundarstufe II, Deutsches Sprachdiplom der Kultusministerkonferenz (DSD I/II), Zentralstelle für das Auslandsschulwesen (ZfA), muttersprachlicher Deutschunterricht, Honterushof, Schwarze Kirche*. German quotes „…“.
- **EN:** British English, the register of a European institution: concise, factual, no marketing superlatives. Curly quotes “…”.
- **Banned copy:** “empowering tomorrow’s leaders”, “seamless”, “unlock”, “cutting-edge”, “world-class”, “journey”, “ecosystem” (except literally), exclamation marks in institutional copy, emoji in UI.

## Performance budget (Cloudflare edge)

- Lighthouse Performance ≥ 98 on mobile for public pages; CLS = 0; LCP < 1.5 s on 4G; INP < 100 ms.
- Public JS ≤ 25 KB gzip per page (islands only where interaction is essential: search, language switcher, guides, filters). Admin may be heavier.
- CSS ≤ 30 KB gzip. Fonts: max 2 families, `woff2`, subset (Latin + Latin Ext for ș ț ă â î ä ö ü ß), `font-display: swap`, metric-matched fallbacks, preload only the display face used above the fold.
- Images: explicit `width`/`height` or `aspect-ratio` always; AVIF/WebP; `loading="lazy"` below the fold; hero `fetchpriority="high"`. YouTube only via click-to-load facade (no iframe until click, `youtube-nocookie.com`).
- Navigation: prefetch on hover/viewport, View Transitions for same-origin navigation; feedback < 100 ms.
- Animations: `transform`/`opacity`/`stroke-dashoffset` only, ≤ 600 ms, no scroll-jacking, everything disabled under `prefers-reduced-motion: reduce`.

## UX laws (applied, not decorative)

- **Jakob:** conventional header (seal/name left → home; ≤ 6 primary items; utility row with search, language, NoteInCatalog), conventional footer with contacts. Innovate in craft, never in navigation mechanics.
- **Hick:** audience router (*Elevi · Părinți · Viitori elevi · Profesori*) on home; mega-menus ≤ 7 links per column.
- **Fitts:** targets ≥ 44 × 44 px (48 on touch), primary actions full-width on mobile.
- **Miller / Common Region:** admissions & exams as numbered steps in bounded regions, ≤ 7 items per group.
- **Doherty:** every interaction responds < 100 ms (optimistic UI in admin, instant search index in memory).
- **Peak-End:** a memorable heritage moment on home; a calm, useful footer.
- **Tesler (admin):** the CMS absorbs complexity — staff never see Markdown syntax errors, file-type issues, or slugs unless they want to.
- Keyboard: everything reachable, visible `:focus-visible` ring, skip link, `Ctrl/Cmd + K` opens search. WCAG 2.2 AA minimum.

## Anti-AI-slop quality gate

Reject any change that introduces:
- purple/indigo/cyan gradients, glowing blobs, glassmorphism, neon, generic dark-mode SaaS look;
- identical 3-column card grids with a stock icon on every card; Lucide/Heroicons sprinkled as decoration;
- Inter/system-only typography; centered-everything hero with a vague headline and two pill buttons;
- stock-photo clichés, AI faces, placeholder imagery, “Lorem”;
- hover effects that scale cards, random parallax, scroll-jacking, confetti;
- copy that could describe any school on earth.

Each section must answer: *could another school use this unchanged?* If yes, it fails.
Design source material: Honterus’s woodcuts and printed books (1530s–40s), the *Rudimenta Cosmographica* maps, the Honterushof and the Black Church, the seal’s red/blue/ink palette. See `docs/05_BESPOKE_DESIGN_SYSTEM.md`.

## Repository map

- `docs/` — numbered deliverables (00 logo, 01 legacy content, 02 heritage, 03 UX, 04 architecture, 05 design system, 06 jury, deployment, admin manual). Treat 01–02 as the factual ground truth.
- `scripts/brand/` — logo vector pipeline. `scripts/seed/` — D1 seed generation from docs data.
- `migrations/` — D1 SQL migrations (Drizzle-generated, committed).
- `src/` — application. `public/` — static assets (`brand/`, `media/` with `credits.json`).

## Working rules

- TypeScript strict. `npm run check` (types + lint) and `npm run build` must pass before any commit.
- Small, atomic commits with clear messages; push the working branch at the end of each wave.
- Verify UI in a real browser (Playwright) at 390 / 768 / 1440 px in all three languages before declaring done.

## Project context (for a fresh session)

- **Owner:** Cristi (GitHub `notCristi`), a student at the school, builds this site for it. Talk to Cristi in Romanian unless asked otherwise; code, commits and docs stay in English.
- **Repository:** `https://github.com/notCristi/SiteScoala`. Working copy on Cristi's Windows PC: `C:\Users\chris\Documents\SiteScoala`.
- **Stack:** Astro 7 (SSR) on one Cloudflare Worker with static assets, D1 (SQLite, Drizzle ORM) and R2; TypeScript strict; ESLint + Prettier; Node ≥ 22. No framework UI library, no Tailwind: bespoke CSS and SVG (`docs/05_BESPOKE_DESIGN_SYSTEM.md`).
- **Admin:** `/admin`, Romanian and German UI, for the secretariat (news, urgent banners, documents in R2, guides, staff, pages, history, projects, media, messages, users/roles, redirects, audit log). Locally, the first login with `ADMIN_BOOTSTRAP_EMAIL` / `ADMIN_BOOTSTRAP_PASSWORD` from `.dev.vars` creates the administrator.
- **Staff and media decisions:** staff are listed by real name as on the old site, with no photos (typographic directory); photos only if uploaded later via `/admin` with consent. Heritage images are freely licensed Wikimedia Commons files with credits in `public/media/heritage/credits.json`, shown beside each image. Legacy documents with personal data (`scripts/seed/content/documents-excluded.json`) are never imported. No timetable, no invented content (see hard rules).

## Branches and deploys

- **`main` is the source of truth** and the Cloudflare production branch (Workers Builds: `npm run build`, then `npm run deploy`). Work on a feature branch and open a PR into `main`; never push to `main` directly.
- The GitHub *default* branch is still the old work branch `claude/project-thread-0ir3dz` (merged via PR #1, now behind `main`). Always base new branches on `origin/main`, not on the default branch.
- `audit-fixes` → open PR #2 (security and admin fixes after the full audit).
- `gh-pages` holds a static preview snapshot made with `npm run pages:snapshot` (base path `/SiteScoala`; no admin, no D1).
- CI (`.github/workflows/ci.yml`) runs typecheck, lint, build, local migrations + seed, and the no-timetable grep on every push.
- Deployment step by step: `docs/DEPLOYMENT_CLOUDFLARE.md`. `npm run db:seed:prod` runs **once before launch only**; afterwards `/admin` owns the content.

## Logo pipeline

The seal is rebuilt from the school's official raster `docs/assets/logo-original.png` in two steps:

1. `python scripts/brand/trace-prep.py` (needs numpy + Pillow): fits an ellipse to the outer ring and maps everything through its inverse (the raster is ≈ 1.2 % squashed and off-centre), writes `scripts/brand/logo-measure.json` and the 6× upscaled bitmaps `crest-source-bw.png`, `crest-silhouette.png`, `fraktur-source-bw.png` (ink-preserving threshold, so hatching does not thicken).
2. `node scripts/brand/build-logo.mjs` (`npm run brand:logo`): potrace for the crest and the blackletter, constructed circles for the rings, writes `public/brand/*.svg` and `src/brand/seal-geometry.json`. `node scripts/brand/build-icons.mjs` then regenerates favicon, apple-touch/manifest icons and `og-default.png`.

Decisions to keep:
- **„Johannes Honterus” is traced** from the original. No font (UnifrakturMaguntia included) matches its J, h and H.
- **Roman legend** („Colegiul Național”, „-Naționalkolleg”, „Brașov ✶ Kronstadt”) uses **Liberation Serif** glyph outlines, each glyph at the angle measured in the original; size and baseline radius come from a least-squares fit. The ✶ is a drawn six-petal asterisk.
- The **legend path must use `fill-rule="evenodd"`** (also in `src/components/svg/Seal.astro`), otherwise the blackletter counters fill in.
- The seal keeps the artwork's spelling „Naționalkolleg”; site copy uses *Honterus-Nationalkolleg*. `germanLine` in `scripts/brand/logo-params.json` can correct the seal if the school asks.
- Header uses the full colour seal (`honterus-seal-small.svg`); favicon is the simplified crest in red/blue rings.

## Working locally on Windows

- Shells: PowerShell or Git Bash. Python is `python` (not `python3`) on this machine.
- First run: `npm ci`, `Copy-Item .dev.vars.example .dev.vars`, `npm run setup`, `npm run dev` → http://localhost:4321/ro/ and `/admin`.
- `npm run db:reset:local` uses `rm -rf`, so run it from Git Bash (or delete `.wrangler\state\v3\d1` by hand, then `npm run setup`).
- Before a commit: `npm run check` and `npm run build`.
