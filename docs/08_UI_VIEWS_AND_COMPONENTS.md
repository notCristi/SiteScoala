# 08 — Public UI, Components, Styles & JS Contracts

Frontend guide for the visual & UI rework of **Colegiul Național „Johannes Honterus” Brașov**. Documents the styling architecture, shared components, SVG/brand assets, all 18 public views, and every `data-*` / ID / class hook that client scripts depend on.

---

## 1. Styling & Layout Architecture

### 1.1 Public Shell (`src/layouts/Base.astro`)
Every public page renders inside `Base.astro`:
- `<head>`: `src/styles/a11y.css` after `global.css`; inline `src/scripts/a11y-boot.js` (imported `?raw`) that applies the visitor's accessibility choices before the first paint; `<title>`, meta description, `canonical`, `hreflang` alternates (`ro`, `de`, `en`, `x-default`), OpenGraph/Twitter tags, `theme-color`, favicons/manifest, preload for `/fonts/eb-garamond.woff2`, inline `<script>` upgrading `<html class="no-js">` → `<html class="js">`, and `<script type="application/ld+json">` serialized via `safeJson()`.
- `<body>`:
  1. `<a class="skip-link" href="#main">`
  2. `<NoticeBanner>` (urgent/info/warning bars above header)
  3. `<Header>` (utility bar + masthead + mega-menus + mobile `<dialog>`)
  4. `<main id="main" tabindex="-1">` (optional `.fallback-note` when `fallback={true}`, then `<slot />`)
  5. `<Footer>`
  6. `<SearchDialog>`
  7. `<A11yPanel>` (accessibility panel, see §1.3)
  8. Shared `IntersectionObserver` script adding `.is-in` and `.is-inked` to `[data-reveal]` and `[data-ink]` elements (`rootMargin: '0px 0px -10% 0px'`, `threshold: 0.15`).

### 1.2 Global Stylesheet (`src/styles/global.css`) & Admin Coupling
- **Layer order:** `@layer reset, tokens, base, layout, components, utilities;`
- **Current Fonts:** `EB Garamond` (`eb-garamond.woff2`, `eb-garamond-italic.woff2`) + `Atkinson Hyperlegible Next` (`atkinson-next.woff2`), paired with metric-matched fallback `@font-face` rules (`Garamond Fallback`, `Atkinson Fallback`) for `CLS = 0`.
- **Current CSS Custom Properties (`:root` in `@layer tokens`):**
  - Palette: `--paper`, `--paper-sunk`, `--paper-raised`, `--ink`, `--ink-2`, `--ink-3`, `--rule`, `--rule-strong`, `--rubric`, `--rubric-soft`, `--seal-red`, `--lapis`, `--lapis-hover`, `--lapis-soft`, `--lapis-deep`, `--seal-blue`, `--on-dark`, `--on-dark-2`.
  - Type scale: `--font-serif`, `--font-sans`, `--t-hero`, `--t-h1`, `--t-h2`, `--t-h3`, `--t-lead`, `--t-body`, `--t-ui`, `--t-small`, `--t-label`.
  - Spacing & layout: `--s-1`..`--s-9`, `--gutter`, `--max` (`77.5rem` / `1240px`), `--measure` (`66ch`), `--radius` (`2px`), `--header-h` (`4.5rem`), `--ease-out`, `--ease-ink`, `--focus`.
- **Global layout/component classes:** `.wrap`, `.wrap-narrow`, `.section`, `.section--sunk`, `.book` (3-column `.book__gutter`, `.book__text`, `.book__margin`), `.stack`, `.cluster`, `.kicker`, `.lead`, `.lead--pilcrow`, `.prose` (incl. `.table-scroll` horizontal scroll shadows), `.double-rule`, `.btn` (`.btn--ghost`, `.btn--light`, `.btn--block`), `.link-arrow`, `.chip`, `.tag`, `.page-head`, `.breadcrumbs`, `.margin-note`, `.plate`, `.vh`, `.skip-link`, `.code`, `.nf` (404 styles kept in `global.css` so 404 rewrites share the main stylesheet bundle).
- **View Transitions:** `@view-transition { navigation: auto; }` with `180ms` fade, disabled under `@media (prefers-reduced-motion: reduce)`.

> ⚠️ **Critical Pitfall — `Admin.astro` imports `global.css`:**
> `src/layouts/Admin.astro` imports both `~/styles/global.css` and `~/styles/admin.css`. Changing token values/names or deleting base classes (`.btn`, `.chip`, `--paper*`, `--ink*`, `--rubric`, `--lapis`, `--s-*`, `--t-*`, `--radius`) in `global.css` **will also affect `/admin`**. During a public UI rework, either preserve backwards-compatible tokens for `/admin` or move `/admin`-specific tokens into `admin.css` (e.g. scoped to `.adm`).

> ⚠️ **Inline CSS Budget (`astro.config.mjs`):**
> `build.inlineStylesheets: 'auto'` with `vite.build.assetsInlineLimit: 12288` inlines `global.css` inside HTML only while `global.css` stays below ~12 KB raw. Growing `global.css` beyond 12 KB will turn it into an external `<link rel="stylesheet">` request unless `assetsInlineLimit` is raised or public styles are split.

---

### 1.3 Accessibility preferences (panel, tokens, rules)
- **Where:** `src/components/A11yPanel.astro` (modal `<dialog id="a11y-panel">`, right-hand sheet, chapters I–V), opened by the header's accessibility button (`[data-a11y-open]`; a link to the accessibility statement without JS). Storage + before-paint application: `src/scripts/a11y-boot.js` → `window.honterusA11y` (`read`, `save`, `apply`, `system`), event `honterus:a11y`; types in `src/lib/a11y.ts`. Looks: `src/styles/a11y.css` (unlayered, public site only; `/admin` never runs the boot script, so it is untouched). Reading guide: `src/scripts/reading-guide.ts`. Motion for scripts: `reducedMotion()` / `onMotionChange()` in `src/lib/motion.ts` (system setting **or** the panel).
- **Storage:** `localStorage['honterus:a11y']` only (no cookies, HTML identical for everyone, edge cache intact). Only explicit choices are stored; „automatic” = key absent.
- **Attributes on `<html>`:** `data-text="125|150|175"` (root `font-size`; everything is in rem), `data-font="readable"` (`--font-serif` → Atkinson, no long italics), `data-spacing="wide"` (≥ WCAG 1.4.12 values), `data-theme="light|dark"` (always resolved; **light by default**, dark only when the reader picks it, or picks „automat” and the device is dark), `data-contrast="more"` (auto = `prefers-contrast: more`), `data-motion="reduce"` (panel or system), `data-links="highlight"`, `data-focus="strong"`, `data-guide="line|mask"`, `data-a11y="custom"` (rubric dot on the header button + `#a11y-state` description).
- **Night edition (`data-theme="dark"`):** not an inversion but the same book on night paper: `--paper` #0e1118 (iron-gall black), surfaces in three steps (`--paper` page, `--paper-sunk` #12161f bands and hovers, `--paper-raised` #171c27 sheets), `--ink` #ebe5d8 parchment, `--rubric` #ea6f63 cinnabar, `--lapis` #a7b8ee for links, `--lapis-deep` #0c1630 night panels; structural rules use `--rule-ink` (softened parchment at night, full ink by day); the primary button is printed in parchment (`--btn-bg`/`--btn-fg`); floating sheets (search, mega menus, mobile menu, the panel) are raised with `--shadow-sheet`; a faint paper fibre (SVG noise) on `body`; photographs at 92 % brightness. The 3D hero renders its own moonlit model (`NIGHT_PAPER/LIT/SHADE/INK` and uniform `M` in `honterus-hero-3d.ts`, redrawn on `honterus:a11y`) on exactly the night `--paper`, with a moonlight gradient (`.h3d::before`). Switching theme or contrast in the panel dissolves between the editions (View Transition, 380 ms, skipped with reduced motion). Rules for new UI:
  - `--rubric` / `--lapis` are **text** colours and turn light in the night edition. For **fills behind light text** use `--lapis-fill` / `--lapis-fill-hover` / `--rubric-fill` (stay dark in every theme).
  - On the night-blue panels (`--lapis-deep`: utility bar, footer, home heritage, life panel) light ink is `--on-dark` / `--on-dark-2`, **never** `--paper` (which is dark in the night edition); set `--focus-ring: var(--on-dark)` on such panels (the global `:focus-visible` uses `var(--focus-ring, var(--lapis))`).
  - Translucent paper: `color-mix(in srgb, var(--paper) N%, transparent)`, never `rgb(247 243 234 / …)`.
  - Structural 1 px rules: `1px solid var(--rule-ink)`, not `var(--ink)`. The primary button reads `--btn-bg`/`--btn-fg`/`--btn-bg-hover`.
  - The courtyard frieze turns parchment ink (`brightness(0) invert(…) sepia(…)`), in the footer on the night blue.
- **Text size and breakpoints:** `Header.astro` and `Footer.astro` use **container queries in em** (`@container site-header (max-width: 64em)` etc.), so their breakpoints move with the reader's text size the way they do with browser zoom. With enlarged/spaced/readable text the utility bar and masthead may wrap (never at the default size), long words break (`overflow-wrap: anywhere`), and the home title page grows (`overflow: clip` + `min-height: auto` instead of a locked 100:38 frame).
- **Report a problem:** the panel links to `contact?despre=accesibilitate&pagina=<path>#formular`; `Contact.astro` preselects „Altceva” and writes the page's address into the message (path validated: `/ro|de|en/...`, ≤ 300 chars).

## 2. Shared Components & Client JS Contracts (`src/components/`)

| Component | Purpose | Required DOM / JS Hooks (Do Not Break) |
|---|---|---|
| `Header.astro` | Utility bar (founded tagline, phone, Staff, Documents, language switcher) + sticky masthead (`NAV` mega-menus) + mobile `<dialog>` menu | `[data-header]` (`.is-condensed` at `scrollY > 80`); `a[data-mega-toggle]` upgraded to `<button>` controlling `#mega-${id}`; `.primary` & `.primary__item` for outside-click / `focusout` closing; `a[data-search-open]` upgraded to `<button>`; `a[data-menu-open]` / `[data-menu-close]` controlling `dialog[data-mobile-menu]` (`#mobile-menu`, plus `.no-js .mobile-menu:target` fallback); `.lang a[hreflang]` preserves `location.search`; `[data-kbd]` rewritten to `⌘ K` on Apple platforms. |
| `A11yPanel.astro` | Accessibility panel (§1.3): text size, typeface, spacing, theme, contrast, links, animations, reading guide, focus ring, keyboard shortcuts, reset, statement + report links | `dialog[data-a11y-panel]#a11y-panel`; `[data-a11y-form]` with native radio groups named after the setting (`text`, `font`, `spacing`, `theme`, `contrast`, `links`, `motion`, `guide`, `focus`); `[data-a11y-close]`, `[data-a11y-reset]`, `[data-a11y-status]` (`data-done`), `[data-motion-system]`; opens on any `[data-a11y-open]` (delegated); `[data-kbd]` → `⌘ K` on Apple platforms. Needs `window.honterusA11y` (a11y-boot.js). |
| `Footer.astro` | Full-width `courtyard-frieze.svg`, 4 columns (Contact, Quick links, `AUDIENCES`, Institution), colophon with `honterus-seal-mono-light-small.svg` | Static HTML; reads `settings.contact`, `settings.links`, `AUDIENCES`. |
| `NoticeBanner.astro` | Renders up to 2 deduplicated active banners (`info`, `warning`, `critical`) | `[data-notice="n${b.id}-${b.rev}"]` and `[data-notice-close]`. Stores dismissal in `localStorage` under `notice:${dataset.notice}` (no cookies!). |
| `SearchDialog.astro` | Instant in-memory search modal (`Ctrl/Cmd + K`) | `dialog[data-search]` with `data-index="/api/search/${locale}.json"`, `data-groups`, `data-noresults`, `data-emptyhint`, `data-hint`, `data-forms`, `data-intl`, `data-q`; `<input>` combobox; `[data-search-close]`; `[data-status]`; `[data-results]`; delegated click/hover listeners on any `[data-search-open]`. |
| `PageHead.astro` | Breadcrumbs, kicker, `<h1>`, `.lead`, optional `<slot />`, bottom rule | Pure markup (`<header class="page-head wrap">`). |
| `CycleTriptych.astro` | Primar (`P–IV`) / Gimnaziu (`V–VIII`) / Liceu (`IX–XII`) 3-panel showcase | Pure markup; used by `Home.astro` and `Education.astro`. |
| `DateMark.astro` | Large day + month/year rubric block | Pure markup; used by `Home.astro`, `NewsList.astro`, `Article.astro`. |
| `Picture.astro` | Responsive `<img>` with `srcset`, `width`/`height`, `aspect-ratio`, focal point (`object-position`), and placeholder color | Pure markup; reads `Media` row via `src/lib/media.ts`. |
| `YouTube.astro` | Click-to-load `youtube-nocookie.com` facade with local poster fallback | `button[data-yt][data-title]` replaced on click with `<iframe>`. |
| `HonterusHero3D.astro` | Home hero: eye-level panorama of the Honterus courtyard as a paper-and-ink 3D maquette, looking west from the east of the court: school buildings B and C on the left, the houses at Piața Johannes Honterus 6–9 closing the court in the centre, the Black Church's buttressed south flank (engraved ashlar courses) with the Honterus statue on the right, a paved grid, and drawn foliage hanging into the top edge (leaves cast no shadow). Modelled in metres from the OSM footprints. Renderer: `src/scripts/honterus-hero-3d.ts` — zero-dependency WebGL2/WebGL1 (GLSL ES 1.00), ≈ 9 KB gzip; RGBA-packed shadow map (1024² phones / 2048² desktop) + maquette pass (warm diffuse, 3×3 PCF, ground occlusion, elliptical paper fog) + ink-line pass. Level camera (`CAM.eye` / `CAM.look`, verticals stay vertical) with a fixed horizontal field of view (`CAM.hfov` 80°) and a vertical lens shift (`CAM.horizon`) that sets the horizon low: every canvas shows the same panorama. | `div[data-h3d]` (`aria-hidden`) → `data-ready` after the first frame (canvas fades in 280 ms), `data-state="fallback"` without WebGL or after `webglcontextlost` (shows the cached `/brand/courtyard-frieze.svg`, also under `.no-js`); `canvas[data-honterus-3d]`. Starts on `IntersectionObserver` + `requestIdleCallback`. Renders on demand only: pointer parallax — the eye slides ±1.3 m sideways and ±0.5 m up while the gaze stays on the court's end, so the overhead leaves move most (sun ±3°; fine pointers only) — and passive scroll drift (eye rises 1.5 m); the rAF loop stops once settled (`> 0.0004` threshold), when `.title-page` is off-screen or the tab is hidden. `prefers-reduced-motion: reduce` → one static frame, no motion listeners. DPR capped at 1.5 (< 768 px) / 2. Parent sets edge fades with `--h3d-fl/-fr/-ft/-fb` and a solid-paper left band with `--h3d-fs`. |

---

## 3. SVG & Brand Assets

### 3.1 Static Brand SVGs (`public/brand/`)
- `honterus-seal.svg` & `honterus-seal-small.svg` (full-color official seal; small variant used in header/hero)
- `honterus-seal-mono.svg`, `honterus-seal-mono-light.svg`, `honterus-seal-mono-light-small.svg` (monochrome / dark-surface footer variants)
- `honterus-crest.svg` & `honterus-crest-light.svg` (crest-only variants)
- `courtyard-frieze.svg` (full-width Honterushof + Black Church architectural frieze in `Footer.astro`; viewBox `-400 -60 2400 320`. Tâmpa behind: forested crest, summit plateau with the relay mast and cable-car top station, the cable-car clearing, the BRASOV letters on the summit rock, woods engraved as rows of crown scallops (path `WOODS`, lighter), and the Postăvarul ridge faintly behind the east slope (path `FAR`). Drawn by `scripts/brand/draw-courtyard.py`, which writes the paths into `CourtyardElevation.astro`; `scripts/brand/build-frieze.mjs` then emits this file)

### 3.2 Bespoke SVG Components (`src/components/svg/`)
- `Seal.astro`, `CrestMark.astro`, `CourtyardElevation.astro`, `CompassRose.astro`, `Graticule.astro`, `DoubleRule.astro`, `Fleuron.astro`, `Manicule.astro`, `RubricNumeral.astro`
- `FleuronRule.astro`: divider with the ivy leaf (`<Fleuron>`) between two CSS hairlines ending in lozenges, one ink, `aria-hidden`; on Home between the title page and the audience index
- Stage/section emblems: `EmblemPrimar.astro`, `EmblemGimnaziu.astro`, `EmblemLiceu.astro`, `EmblemDSD.astro`, `EmblemCoetus.astro`, `EmblemPress.astro`
- `Icon.astro` — 24×24 functional UI glyphs (`currentColor`, `stroke-width="1.5"`):
  `search`, `menu`, `close`, `arrow-right`, `arrow-left`, `external`, `download`, `file-pdf`, `file-doc`, `file-sheet`, `phone`, `mail`, `map-pin`, `clock`, `calendar`, `chevron-down`, `check`, `alert`, `play`, `language`, `user`, `lock`, `upload`, `edit`, `trash`, `eye`, `plus`, `filter`, `grip`.

---

## 4. Public Views Reference (`src/views/` — 18 Views)

| View | Route(s) | Data & Structured `dataJson` | Client `<script>` / Interactive Hooks |
|---|---|---|---|
| `Home.astro` | `home` | `pages` (`home`, `primar`, `gimnaziu`, `liceu`), `listNews`, `listTimeline`; `home.dataJson`: `{ heritageMediaId?, video?: { id, title, posterMediaId? } }`. The hero reads **no** media: `home.heroMediaId` and the old `settings.hero` are ignored. | Title page = text column + `<HonterusHero3D class="title-page__scene">` (desktop ≥ 64rem: the panorama is the section's full-bleed ground, `inset: 0`, solid paper to 14 % fading out by 52 % behind the text; below: the whole panorama as a full-bleed band under the text, `aspect-ratio: 2/1`); `[data-reveal]` on audience columns, news, timeline highlights; optional `<YouTube>` facade; Quick links (`Documents`, `Staff`, `Contact`). |
| `Admissions.astro` | `admissions` | `pages.admissions`, `listGuides()`, `NAV` admissions columns | `[data-reveal]` on register rows. |
| `Guide.astro` | `guide` | `getGuide(kind)` (`guide`, `steps`, `docs`); `guide.faqJson`: `[{ q_ro/de/en, a_ro/de/en }]`; `step.checklistJson`: `{ ro/de/en: string[] }`; computed step state (`open` / `upcoming` / `closed` from `startsAt`/`endsAt`) | `[data-guide={guide.slug}]` + `input[data-check="${sortOrder}-${i}"]` synced to `localStorage` (`guide:${slug}`). |
| `Documents.astro` | `documents` | `pages.documents`, `listDocuments()`, `DOCUMENT_CATEGORIES`, `CYCLES`; grouped by `academicYear` | Uses `<style is:global>` under `.docs` to avoid `data-astro-cid` attribute bloat on 300+ rows. Inline pre-paint script collapses `[data-filters-box]` on `max-width: 40rem` when no filter query exists. Module script wires `[data-docs]`, `[data-filters]`, `[data-nojs]`, `[data-active-n]`, `[data-count]`, `[data-empty]`, `tbody[data-group]`, `tr[data-row]`, `.cats a[data-cat]`, `[data-clear]`, updating `history.replaceState`. |
| `Staff.astro` | `staff` | `pages.staff`, `listStaff()` (`people`, `depts`), `getMediaMap()` (only `photoConsent`) | `[data-staff]`, `[data-staff-q]`, `[data-staff-count]`, `.person[data-hay]`, `.dept`, `.cat`. Anchors `#p${p.id}` targeted by global search. |
| `History.astro` | `history` | `pages.history`, `listTimeline()`, `getMediaMap()` | Scroll listener updates `--progress` CSS custom property on `.tl .events`. Year anchors `#${ev.year}` and era anchors `#era-${era}`. |
| `Editorial.astro` | `school`, `honterus`, `campus`, `primar`, `gimnaziu`, `liceu`, `german`, `coetus`, `privacy`, `accessibility` | `getPage(match.id)`, `heroMedia`, `listLife()` (when `coetus`); `dataJson`: `{ facts?, related?, notes? }` | `[data-ink]` on gutter emblem (`EmblemPrimar`..`EmblemPress`, `CompassRose`). |
| `Education.astro` | `education` | `pages`: `education`, `german`, `projects`, `primar`, `gimnaziu`, `liceu` | `<CycleTriptych>` + `[data-reveal]` on DSD & Projects panels. |
| `Life.astro` | `life` | `pages`: `life`, `coetus`, `listLife()`, `listGalleries()`, `getMediaMap()` | `[data-ink]` on Coetus emblem, `[data-reveal]` on grid items; Gallery link shown only if `galleries.length > 0`. |
| `Projects.astro` | `projects` | `pages.projects`, `listProjects()`, `getMediaMap()` | `[data-reveal]` on list items. |
| `Entry.astro` | `project`, `lifeEntry` | `Project` or `Life` entity + `coverMedia` | Pure SSR view; `project` renders `period`, `funding`, `partners`, `externalUrl` in `.book__margin`. |
| `NewsList.astro` | `news` | `pages.news`, `listNews({ limit: 15, offset, type })`; filters `?tip=` and `?p=` | `[data-reveal]` on news entries. |
| `Article.astro` | `article` | `Announcement`, `coverMedia`, recent 4 news; builds `NewsArticle` JSON-LD | Pure SSR view with sticky gutter `DateMark`. |
| `GalleryList.astro` | `gallery` | `listGalleries()`, `getMediaMap()` | Empty state with links to `news` & `life` when `galleries.length === 0`. |
| `Gallery.astro` | `galleryItem` | `getGallery(slug)` (`gallery`, `items`) | Multi-column layout with `<Picture>` and `<YouTube>` items. |
| `Contact.astro` | `contact` | `pages.contact`, `settings.contact`, optional `form?: ContactResult` | `[data-contact-form]`, `.cf-turnstile`, honeypot `<input name="website">`. Lazy-loads Turnstile API on first `focusin`/`pointerdown` and waits up to 5s on submit for token. |
| `Search.astro` | `search` | Server-side `buildSearchIndex(locale)` + `searchRecords()` for `?q=` | Pure SSR no-JS fallback (`noindex`). |
| `NotFound.astro` | *(404)* | `locale`, `alternates`, `settings`, `banners` | `<a data-search-open>` triggers `SearchDialog`; `[data-ink]` on `CompassRose`. |
