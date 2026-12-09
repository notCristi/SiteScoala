#!/usr/bin/env node
/**
 * Honterus seal — vector build pipeline.
 *
 * Source of truth: docs/assets/logo-original.png (the new official emblem supplied by the school).
 * 1. The woodcut crest (Kronstadt crown-and-roots arms in a Renaissance cartouche) and the blackletter
 *    „Johannes Honterus” are traced with potrace from bitmaps made by trace-prep.py (6× upscale,
 *    ink-preserving threshold), mapped through the ring-fitted ellipse in logo-measure.json.
 * 2. Rings are constructed geometrically (concentric circles, measured from the original).
 * 3. The roman legend is set from Liberation Serif (Times-metric) outlines, each glyph at the angle measured
 *    for it in the original, so the SVG has no font dependency.
 *
 * Outputs (committed, so this script only runs when the mark must be regenerated):
 *   public/brand/honterus-seal.svg            full colour master
 *   public/brand/honterus-seal-mono.svg       single ink (#14171F) on transparent
 *   public/brand/honterus-seal-mono-light.svg single ink (paper) for dark surfaces
 *   public/brand/honterus-crest.svg           crest only, ink
 *   public/brand/honterus-crest-light.svg     crest only on a paper-tone backing (for dark surfaces)
 *   src/brand/seal-geometry.json              path data for the inline/animated component
 *
 *   public/brand/honterus-seal-small.svg      full colour, ≤ 160 CSS px (home title page): re-gridded to 500 units
 *   public/brand/honterus-seal-mono-light-small.svg  footer mark (≤ 96 px): same, single ink for dark surfaces
 *
 * Path data is compacted with scripts/brand/path-min.mjs (relative commands, 0.1-unit grid — visually
 * lossless at any size; the small variant uses a 2-unit grid).
 *
 * Usage: node scripts/brand/build-logo.mjs              full rebuild (needs devDeps: potrace, opentype.js)
 *        node scripts/brand/build-logo.mjs --emit-only  re-emit the SVGs from src/brand/seal-geometry.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { minPath } from './path-min.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const P = JSON.parse(fs.readFileSync(path.join(here, 'logo-params.json'), 'utf8'));
const f = (n) => Math.round(n * 10) / 10;
export const INK = '#14171F';
export const PAPER = '#FBF8F1';
export const RED = '#C40817'; // sampled from the original: rgb(196, 8, 23)
export const BLUE = '#001F77'; // sampled from the original: rgb(0, 31, 119)

async function buildGeometry() {
const opentype = (await import('opentype.js')).default;
const potrace = (await import('potrace')).default;
const M = JSON.parse(fs.readFileSync(path.join(here, 'logo-measure.json'), 'utf8'));
const serif = (() => {
  const b = fs.readFileSync(path.join(here, 'fonts', 'LiberationSerif-Regular.ttf'));
  return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
})();
const upm = serif.unitsPerEm;
const C = 500;
const rad = (d) => (d * Math.PI) / 180;

/** Original-raster pixel → ideal 1000-unit seal (inverse of the fitted ring ellipse). */
const S = M.S;
const toVB = (ox, oy) => {
  const dx = ox - M.centre[0], dy = oy - M.centre[1];
  return [C + S[0][0] * dx + S[0][1] * dy, C + S[1][0] * dx + S[1][1] * dy];
};

/**
 * Six-petal asterisk between „Brașov” and „Kronstadt”, as in the original: pointed, lens-shaped
 * petals around a solid hub, one petal on the radial axis. Drawn as a single non-overlapping
 * outline (valley → tip → valley …) so it fills cleanly under any fill rule.
 */
function asterisk(cx, cy, len, rot) {
  const v = len * 0.24, w = len * 0.21;
  const pt = (a, along, across) => {
    const ux = Math.cos(a), uy = Math.sin(a);
    return `${f(cx + ux * along - uy * across)} ${f(cy + uy * along + ux * across)}`;
  };
  const valley = (a) => pt(a, v * Math.cos(Math.PI / 6), v * Math.sin(Math.PI / 6));
  let d = `M${valley(rot - Math.PI / 3)}`;
  for (let i = 0; i < 6; i++) {
    const a = rot + (i * Math.PI) / 3;
    d += `C${pt(a, len * 0.42, -w)} ${pt(a, len * 0.82, -w * 0.62)} ${pt(a, len, 0)}`;
    d += `C${pt(a, len * 0.82, w * 0.62)} ${pt(a, len * 0.42, w)} ${valley(a)}`;
  }
  return `${d}Z`;
}

/**
 * Roman legend: Liberation Serif (Times-metric) outlines, each glyph placed at the angle where the
 * original has it (measured ink box, logo-measure.json). Size and baseline radius are solved per run
 * by least squares from every glyph's measured inner and outer ink radius against the font's glyph
 * boxes, so letter heights match the original to a fraction of a unit.
 * dir = 1 → upper legend, tops outward;  dir = -1 → lower legend, tops inward.
 */
function fitRuns(runs, dir, skipFit) {
  const rows = [];
  for (const run of runs) {
    const chars = [...run.text.replace(/ /g, '')];
    if (chars.length !== run.glyphs.length) throw new Error(`glyph count mismatch: ${run.text}`);
    chars.forEach((ch, i) => {
      if (ch === '*' || skipFit.includes(ch)) return;
      const bb = serif.charToGlyph(ch).getBoundingBox();
      const m = run.glyphs[i];
      if (dir === 1) { rows.push([bb.y1 / upm, m.r0]); if (ch !== 'i') rows.push([bb.y2 / upm, m.r1]); }
      else { rows.push([-bb.y2 / upm, m.r0]); rows.push([-bb.y1 / upm, m.r1]); }
    });
  }
  const n = rows.length, sx = rows.reduce((a, r) => a + r[0], 0), sy = rows.reduce((a, r) => a + r[1], 0);
  const sxx = rows.reduce((a, r) => a + r[0] * r[0], 0), sxy = rows.reduce((a, r) => a + r[0] * r[1], 0);
  const size = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  const rb = (sy - size * sx) / n;
  const rms = Math.sqrt(rows.reduce((a, [x, y]) => a + (rb + size * x - y) ** 2, 0) / n);
  console.log(`  fit ${runs.map((r) => r.text).join(' + ')}: size ${size.toFixed(2)}, baseline r ${rb.toFixed(2)}, rms ${rms.toFixed(2)}`);
  return { size, rb };
}

function placedRun(run, dir, { size, rb }) {
  const chars = [...run.text.replace(/ /g, '')];
  const gl = chars.map((ch) => (ch === '*' ? null : serif.charToGlyph(ch)));
  let out = '';
  chars.forEach((ch, i) => {
    const m = run.glyphs[i];
    const mid = rad((m.a0 + m.a1) / 2);
    if (!gl[i]) {
      const rr = (m.r0 + m.r1) / 2, len = (m.r1 - m.r0) / 2;
      out += asterisk(C + rr * Math.cos(mid), C - rr * Math.sin(mid), len, -mid);
      return;
    }
    const bb = gl[i].getBoundingBox();
    const px = C + rb * Math.cos(mid), py = C - rb * Math.sin(mid);
    const th = rad((dir === 1 ? 90 : -90) - (mid * 180) / Math.PI);
    const cs = Math.cos(th), sn = Math.sin(th);
    const T = (x, y) => `${f(px + x * cs - y * sn)} ${f(py + x * sn + y * cs)}`;
    const x0 = (-(bb.x1 + bb.x2) / 2) * size / upm;
    for (const c of gl[i].getPath(x0, 0, size).commands) {
      if (c.type === 'M') out += `M${T(c.x, c.y)}`;
      else if (c.type === 'L') out += `L${T(c.x, c.y)}`;
      else if (c.type === 'Q') out += `Q${T(c.x1, c.y1)} ${T(c.x, c.y)}`;
      else if (c.type === 'C') out += `C${T(c.x1, c.y1)} ${T(c.x2, c.y2)} ${T(c.x, c.y)}`;
      else if (c.type === 'Z') out += 'Z';
    }
  });
  return out;
}

const trace = (file, opts) =>
  new Promise((res, rej) =>
    potrace.trace(file, { blackOnWhite: true, ...opts }, (e, svg) => (e ? rej(e) : res(svg))),
  );
/** potrace SVG (bitmap px of a SCALE× crop at box[0..1]) → path data in seal units. */
const tracedPath = (svgText, box) => [...svgText.matchAll(/<path d="([^"]+)"/g)]
  .map((m) => m[1])
  .join('')
  .replace(/(-?\d+(?:\.\d+)?)[ ,]+(-?\d+(?:\.\d+)?)/g, (_, x, y) => {
    const [vx, vy] = toVB(box[0] + parseFloat(x) / M.scale, box[1] + parseFloat(y) / M.scale);
    return `${f(vx)} ${f(vy)}`;
  })
  .replace(/\s*([MCLZ])\s*/g, '$1');

// Blackletter „Johannes Honterus”: traced from the original. No font reproduces its swashed J
// and looped H, so the lettering itself is the source.
const fraktur = tracedPath(
  await trace(path.join(here, 'fraktur-source-bw.png'), { turdSize: 30, alphaMax: 0.85, optCurve: true, optTolerance: 0.25 }),
  M.frakturBox,
);
// One size and one baseline for both roman runs of the upper legend (the raster's residual
// distortion would otherwise give them 2 units of difference); the lower legend is fitted alone.
const topFit = fitRuns([M.runs.colegiul, M.runs.national], 1, 'ț-');
// NB: the official artwork spells the German line „Naționalkolleg” (with Romanian ț). We reproduce the
// mark faithfully; "germanLine": "-Nationalkolleg" in logo-params.json gives the corrected spelling.
const national = { ...M.runs.national, text: P.germanLine ?? M.runs.national.text };
const legendTop = placedRun(M.runs.colegiul, 1, topFit) + fraktur + placedRun(national, 1, topFit);
const legendBottom = placedRun(M.runs.city, -1, fitRuns([M.runs.city], -1, 'ș*'));

const crest = tracedPath(
  await trace(path.join(here, 'crest-source-bw.png'), { turdSize: 18, alphaMax: 1, optCurve: true, optTolerance: 0.4 }),
  M.crestBox,
);
const crestBack = tracedPath(
  await trace(path.join(here, 'crest-silhouette.png'), { turdSize: 400, optTolerance: 1 }),
  M.crestBox,
);
const nums = [...crestBack.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => [+m[1], +m[2]]);
const xs = nums.map((p) => p[0]), ys = nums.map((p) => p[1]);
const pad = 4;
const crestBox = [Math.floor(Math.min(...xs) - pad), Math.floor(Math.min(...ys) - pad)];
crestBox.push(Math.ceil(Math.max(...xs) + pad) - crestBox[0], Math.ceil(Math.max(...ys) + pad) - crestBox[1]);

const R = P.ringR, t = P.ringT, hair = P.hair;
return {
  viewBox: '0 0 1000 1000',
  ring: { r: R, t, hair, red: RED, blue: BLUE },
  legendTop, legendBottom, crest, crestBack, crestBox,
};
}

const EMIT_ONLY = process.argv.includes('--emit-only');
const geometry = EMIT_ONLY ? JSON.parse(fs.readFileSync(path.join(root, 'src/brand/seal-geometry.json'), 'utf8')) : await buildGeometry();
const R = geometry.ring.r, t = geometry.ring.t, hair = geometry.ring.hair;
for (const k of ['legendTop', 'legendBottom', 'crest', 'crestBack']) geometry[k] = minPath(geometry[k], 1);
const { legendTop, legendBottom, crest, crestBack } = geometry;

const rings = (ink, red, blue, paper) => `${paper ? `<circle cx="500" cy="500" r="${R}" fill="${paper}"/>` : ''}
<circle cx="500" cy="500" r="${f(R - t / 2)}" fill="none" stroke="${red}" stroke-width="${t}"/>
<circle cx="500" cy="500" r="${f(R - t * 1.5)}" fill="none" stroke="${blue}" stroke-width="${t}"/>
<circle cx="500" cy="500" r="${R}" fill="none" stroke="${ink}" stroke-width="${hair}"/>
<circle cx="500" cy="500" r="${f(R - 2 * t)}" fill="none" stroke="${ink}" stroke-width="${hair}"/>`;

const seal = (title, ink, red, blue, paper, crestPaper = null, crestInk = null) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" role="img" aria-labelledby="t">
<title id="t">${title}</title>
${rings(ink, red, blue, paper)}
<path fill="${ink}" fill-rule="evenodd" d="${legendTop}${legendBottom}"/>
${crestPaper ? `<path fill="${crestPaper}" d="${crestBack}"/>` : ''}<path fill="${crestInk ?? ink}" fill-rule="evenodd" d="${crest}"/>
</svg>
`;
const crestOnly = (ink, back) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${geometry.crestBox.join(' ')}" role="img" aria-label="Stema Colegiului Național „Johannes Honterus”"><path fill="${back}" d="${crestBack}"/><path fill="${ink}" fill-rule="evenodd" d="${crest}"/></svg>
`;

const name = 'Colegiul Național „Johannes Honterus” Brașov — Honterus-Nationalkolleg Kronstadt';
const out = (p, s) => {
  fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
  fs.writeFileSync(path.join(root, p), s);
  console.log(p.padEnd(46), (s.length / 1024).toFixed(1), 'KB');
};
out('public/brand/honterus-seal.svg', seal(name, '#111111', RED, BLUE, '#FFFFFF'));
out('public/brand/honterus-seal-mono.svg', seal(name, INK, INK, INK, null));
out('public/brand/honterus-seal-mono-light.svg', seal(name, PAPER, PAPER, PAPER, null, PAPER, INK));
out('public/brand/honterus-crest.svg', crestOnly(INK, '#FFFFFF'));
out('public/brand/honterus-crest-light.svg', crestOnly(INK, PAPER));
// Footer-size mark (≤ 96 px): the same drawing on a 500-unit grid — a third of the bytes, no visible change.
const q = (d) => minPath(d, 0, 0.5);
const sm = (v) => Math.round(v * 50) / 100;
out(
  'public/brand/honterus-seal-mono-light-small.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500"><g fill="none" stroke="${PAPER}"><circle cx="250" cy="250" r="${sm(R - t / 2 - 1)}" stroke-width="${sm(t - 2)}"/><circle cx="250" cy="250" r="${sm(R - t * 1.5 + 1)}" stroke-width="${sm(t - 2)}"/></g><path fill="${PAPER}" fill-rule="evenodd" d="${q(legendTop + legendBottom)}"/><path fill="${PAPER}" d="${q(crestBack)}"/><path fill="${INK}" fill-rule="evenodd" d="${q(crest)}"/></svg>\n`,
);
out(
  'public/brand/honterus-seal-small.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500"><circle cx="250" cy="250" r="${sm(R)}" fill="#FFFFFF"/><g fill="none"><circle cx="250" cy="250" r="${sm(R - t / 2)}" stroke="${RED}" stroke-width="${sm(t)}"/><circle cx="250" cy="250" r="${sm(R - t * 1.5)}" stroke="${BLUE}" stroke-width="${sm(t)}"/><circle cx="250" cy="250" r="${sm(R)}" stroke="#111111" stroke-width="${sm(hair)}"/><circle cx="250" cy="250" r="${sm(R - 2 * t)}" stroke="#111111" stroke-width="${sm(hair)}"/></g><path fill="#111111" fill-rule="evenodd" d="${q(legendTop + legendBottom)}"/><path fill="#111111" fill-rule="evenodd" d="${q(crest)}"/></svg>\n`,
);
// Stand-in picture for a news item without a cover (home page, "De actualitate"): the traced woodcut crest
// printed in faded lapis on paper, on the 500-unit grid like the footer seal. Decorative, so no accessible name.
out(
  'public/brand/honterus-crest-placeholder.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${geometry.crestBox.map(sm).join(' ')}" aria-hidden="true"><path fill="${PAPER}" d="${q(crestBack)}"/><path fill="#6F7BAA" fill-rule="evenodd" d="${q(crest)}"/></svg>\n`,
);
// Sprite for <CrestMark> (src/components/svg/CrestMark.astro): the same traced crest as symbols, so a page
// references one cached file instead of inlining the paths. The ink takes the referencing element's color
// (currentColor); the paper behind the white highlights takes --crest-paper. `silhouette` is the outer
// cartouche alone, for marks too small to carry the woodcut hatching.
out(
  'public/brand/honterus-crest-sprite.svg',
  `<svg xmlns="http://www.w3.org/2000/svg"><symbol id="crest" viewBox="${geometry.crestBox.map(sm).join(' ')}"><path style="fill:var(--crest-paper,${PAPER})" d="${q(crestBack)}"/><path fill="currentColor" fill-rule="evenodd" d="${q(crest)}"/></symbol><symbol id="silhouette" viewBox="${geometry.crestBox.map(sm).join(' ')}"><path fill="currentColor" d="${q(crestBack)}"/></symbol></svg>\n`,
);
out('src/brand/seal-geometry.json', JSON.stringify(geometry));
