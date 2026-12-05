# 00 — Logo forensics & vector reconstruction spec

**Source:** `docs/assets/logo-original.png` — the new official emblem supplied by the school (1254 × 1254 px, RGB, JPEG-derived raster with mild ringing around edges).
**Result:** `public/brand/*.svg` + `src/brand/seal-geometry.json`, generated in two steps: `python3 scripts/brand/trace-prep.py` (raster forensics → bitmaps + `logo-measure.json`) then `node scripts/brand/build-logo.mjs` (vectors).

## 1. Anatomy

The mark is a **circular seal** in three concentric zones:

| Zone | Content | Notes |
|---|---|---|
| Outer band | Two equal-width rings: **red** outside, **blue** inside, each with a hairline black keyline | Red + blue on white reads as the Romanian *and* Transylvanian-Saxon colour pairing (Saxon red/blue). No yellow band. |
| Legend field (white) | Upper legend clockwise: „Colegiul Național” (roman) · **„Johannes Honterus”** (Fraktur, ≈1.5× larger) · „-Naționalkolleg” (roman). Lower legend counter-clockwise, read left→right: „Brașov ✶ Kronstadt” | Romanian + German name of the school, Romanian + German name of the city. The star separator is a six-spoke asterisk. |
| Centre | **The Kronstadt arms**: a crown whose stem ends in roots (*Corona* — the city's canting arms), drawn as a 16th-century **woodcut** inside a Renaissance **cartouche shield** with four volutes (two at the top, two at the bottom, two lateral scrolls) and a small suspension ring at the top | Dense parallel hatching, white highlights on the right half (light from the right), root system fanning across the lower field. This is the signature element: Honterus himself was a woodcut artist and printer (Kronstadt press, 1539). |

### Measured geometry (normalised to a 1000 × 1000 viewBox)

The raster is off-centre and slightly elliptical (scanner/export artefact). An ellipse is least-squares fitted to the outer ring edge sampled at 180 angles: centre **(625.6, 614.3) px**, semi-axes **603.0 × 595.7 px** (≈ 1.2 % vertical squash). Its inverse maps the raster onto an ideal circle of r = 480 units; the matrix is stored in `scripts/brand/logo-measure.json` and used for every traced element, so traced artwork and constructed geometry share one coordinate system.

| Element | Value (viewBox units) |
|---|---|
| Outer ring radius | 480 |
| Ring width (red, blue) | 25 each (red 480→455, blue 455→430) |
| Keylines | 1.6 at r = 480 and r = 430 |
| Upper roman legend | „Colegiul Național” (≈ 200° → 142°) and „-Naționalkolleg” (≈ 32° → −20°): one size **54.1**, baseline **r = 343.5**, least-squares fit over all glyphs (rms 1.8) |
| „Johannes Honterus” | ≈ 138° → 34°, traced lettering (see §2) |
| Lower legend | „Brașov ✶ Kronstadt”, ≈ 246° → 307°, size **52.8**, baseline **r = 386.2** (rms 1.9) |
| Glyph positions | every roman glyph sits at the angle measured for it in the original (`logo-measure.json`), not at uniform tracking |
| Crest bounding box | `crestBox` in `seal-geometry.json` (≈ x 279–732, y 229–798) |

### Colours (sampled, flat areas, median)

| Token | Sampled | Hex |
|---|---|---|
| Seal red | rgb(196, 8, 23) | `#C40817` |
| Seal blue | rgb(0, 31, 119) | `#001F77` |
| Ink | near-black | `#111111` (master) / `#14171F` (UI ink) |
| Field | white | `#FFFFFF` |

## 2. Typography in the mark

- **Roman legend:** a Times-style transitional serif (bracketed serifs, moderate contrast). Rebuilt with **Liberation Serif** (Times-metric) — glyphs are converted to outlines, the font is not shipped to browsers.
- **„Johannes Honterus”:** a Fraktur with a swashed *J* and a looped *H* that no available font reproduces (UnifrakturMaguntia, used earlier, has a different *J*, *h* and *H*). The run is therefore **traced from the original** with the same 6× pipeline as the crest, so the letterforms are the school's own.
- Roman glyphs are placed one by one at their measured angles; size and baseline radius are solved from the measured ink extents against the font's glyph boxes.
- The separator is a drawn six-petal asterisk (lens-shaped petals around a solid hub), sized and placed from the measured ink box.

> ⚠️ **Spelling observation:** the official artwork spells the German line **„Naționalkolleg”** with a Romanian *ț*. Correct German is *Nationalkolleg*. The seal reproduces the artwork faithfully (it is the official mark); all site copy uses *Honterus-Nationalkolleg*. Setting `"germanLine": "-Nationalkolleg"` in `scripts/brand/logo-params.json` and rebuilding produces a corrected seal if the school wishes.

## 3. Construction method

1. **Crest:** masked to r < 297 units (removes the legend), cropped (330, 260)–(935, 985), lightly Gaussian-smoothed to remove JPEG ringing, upscaled ×6 bicubic, then thresholded at the grey level that makes the black area equal to the source's ink coverage (a fixed threshold thickens the hatching). Traced with **potrace** (`turdSize 18`, `alphaMax 1`, `optTolerance 0.4`). This keeps every hatch line of the woodcut as true vector geometry — hand-redrawing 1 400+ hatch strokes would only lose fidelity. A second trace of the flood-filled, smoothed exterior gives the **silhouette** (`crestBack`) used as a paper backing on dark surfaces.
   The blackletter run is traced the same way (`alphaMax 0.85` keeps the broad-nib corners sharp); the legend path is filled `evenodd` so its counters stay open.
2. **Rings:** pure circles from the measured radii (not traced), so they are mathematically clean.
3. **Legend:** roman text from font outlines placed per glyph (see §2), blackletter traced; coordinates rounded to 0.1 unit.
4. Verified by a two-colour overlay of the render on the original through the fitted ellipse: crest and blackletter coincide to sub-pixel level; roman glyphs within ≈ 2 units (the residual is the raster's own irregularity, ±4 units on the outer ring).

## 4. Variants

| File | Use |
|---|---|
| `public/brand/honterus-seal.svg` | Full colour master (white field, red/blue rings). Print, hero, OG image. The 500-unit `honterus-seal-small.svg` is the site header mark (56 px). |
| `public/brand/honterus-seal-mono.svg` | One ink (`#14171F`) on transparent — light surfaces, letterheads, watermark. |
| `public/brand/honterus-seal-mono-light.svg` | Paper-tone rings/legend for dark surfaces; crest keeps a paper backing so the woodcut never reads as a negative. |
| `public/brand/honterus-crest.svg` / `-light.svg` | Crest only (header lockup, favicon base, section marks). |
| `src/brand/seal-geometry.json` | Path data for the inline Astro component (`<Seal>`), which supports `variant`, `size` and an **ink-draw reveal** (rings drawn with `stroke-dashoffset`, legend and crest revealed by a radial mask; disabled under `prefers-reduced-motion`). |
| Favicon / app icons / share card | `node scripts/brand/build-icons.mjs`. `favicon.svg` / `favicon-32.png`: the red/blue rings around the simplified crest (woodcut hatching turns to noise ≤ 48 px). `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`: full colour seal on paper. `og-default.png`: the share card with the seal replaced in place. |

### Clear space & minimum sizes

- Clear space: ≥ 0.12 × diameter on all sides.
- Full seal with legend: minimum **96 px** on screen (legend becomes illegible below).
- Crest only: minimum **28 px** tall; below that use the simplified favicon crest.
- Never recolour the rings except to a single ink; never stretch, rotate, outline or put the seal on photographs without a solid field behind it.

## 5. Weight budget

The master SVG is ≈ 120 KB raw / ≈ 43 KB gzip because of the woodcut detail. It is therefore **never inlined on every page**: the header uses the crest via `<img>` (cached immutable) at small size, and the full seal is inlined only where it is animated (homepage hero), loaded once and cached thereafter.
