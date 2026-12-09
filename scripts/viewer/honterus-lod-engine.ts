/**
 * Honterushof maquette — the home title page's 3D scene.
 *
 * A zero-dependency WebGL2 renderer (with automatic WebGL1 fallback) that draws a paper-and-ink architectural model
 * of the Honterus courtyard: the Black Church (south-west tower with clock and spire, buttressed hall nave), the
 * Honterus statue (Harro Magnussen, 1898), school buildings B and C with their courtyard façades, the old Bibliotheca,
 * Casa Parohială nr. 2, and the corner linden tree framing the upper-right margin.
 *
 * Geometry is procedural, built at start-up from OpenStreetMap footprints in local metres: origin at the centre of
 * the courtyard (45.64080 N, 25.58805 E), +x east, +y up, +z south. Invisible back-walls, occluded street blocks, and
 * out-of-frustum elements are culled with a generous safety margin covering mouse parallax, scroll drift, and ultrawide
 * viewports, while out-of-view shadow casters are partitioned into a shadow-only buffer slice.
 *
 * WebGL2 high-quality pipeline:
 *  (1) 4096×4096 (2048×2048 on mobile) 24-bit hardware depth shadow map tightly fitted to visible courtyard receivers,
 *      sampled with hardware bilinear comparison + 16-tap Vogel-disk PCF (64 effective samples per pixel);
 *  (2) Offscreen supersampled (up to 2× SSAA) + hardware multisampled (up to 8× MSAA) RGBA8 + 24-bit depth FBO
 *      resolved with a multi-tap tent downsample filter to full physical device DPR;
 *  (3) Instanced screen-space analytical anti-aliased ink lines with subpixel energy conservation (zero jaggedness or
 *      parallax shimmer across 1080p and 4K/Retina displays).
 *
 * Rendering is strictly on demand: 0 % CPU/GPU once the damped camera/light state settles or leaves the viewport.
 */

type V2 = [number, number];
type V3 = [number, number, number];
type Frame = (s: number, y: number, t: number) => V3;

// ───────────── palette (sRGB, 0–1) ─────────────
const rgb = (h: number): V3 => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const PAPER = rgb(0xf7f3ea);
const INK = rgb(0x15171e);
const WALL = rgb(0xfbf8f1);
const STONE = rgb(0xf2ece0);
const ROOF = rgb(0xe9e1d2);
const PANE = rgb(0xd9d0be);
const GRANITE = rgb(0xe4dccc);
const BRONZE = rgb(0x2a2d37);
const BARK = rgb(0xd7cec0);
const LEAF = rgb(0xe5decb);
const LEAF_SHADE = rgb(0xd6ceb9);
/** the school's roofs: paper-sunk mixed with rubric at 14 % — the one warm accent of the model */
const SCHOOL_ROOF: V3 = [0.86 * 0.937 + 0.14 * 0.69, 0.86 * 0.91 + 0.14 * 0.071, 0.86 * 0.855 + 0.14 * 0.118];

// ───────────── vector helpers ─────────────
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const lerp2 = (a: V2, b: V2, t: number): V2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const centroid = (P: V2[]): V2 => {
  let x = 0;
  let z = 0;
  for (const p of P) {
    x += p[0];
    z += p[1];
  }
  return [x / P.length, z / P.length];
};
const avg3 = (P: V3[]): V3 => {
  const c: V3 = [0, 0, 0];
  for (const p of P) for (let i = 0; i < 3; i++) c[i]! += p[i]! / P.length;
  return c;
};

// ───────────── LOD tiers & active build profile ─────────────
export type LodTier = 'ultra' | 'high' | 'medium' | 'low';

export interface LodSpec {
  id: LodTier;
  rank: 3 | 2 | 1 | 0;
  label: string;
  subtitle: string;
  ashlar: 'full' | 'primary' | 'courses' | 'none';
  ashlarScale: number;
  coursesStep: number;
  coursesHeadJoints: boolean;
  crockets: 'full' | 'simple' | 'none';
  archSegs: number;
  roundSegs: number;
  mouldingMode: 'full' | 'medium' | 'outline';
  roofHatchScale: number;
  windowDetail: 'full' | 'no-bars' | 'simplified' | 'flat';
  facadeOrnament: 'full' | 'reduced' | 'minimal' | 'none';
  letteringMode: 'full' | 'major' | 'none';
  statueSides: [number, number];
  statueCurlsStep: number;
  statueReliefs: 'full' | 'plaques' | 'none';
  statueSettStep: number;
  gravelKeep: number;
  gravelSizeScale: number;
  pebbleRings: boolean;
  settJointStep: number;
  settStaggerTicks: boolean;
  railingSpears: boolean;
  railingBarStep: number;
  benchDetail: 'full' | 'medium' | 'box';
  farBlockWindows: boolean;
  tampaContours: number;
  treeLimbSidesScale: number;
  treeBarkFurrows: boolean;
  treeFineTwigs: boolean;
  treeLeafKeep: number;
  treeLeafScale: number;
  treeLeafKite: boolean;
  treeLeafInkProb: number;
  maxDprDesktop: number;
  maxDprMobile: number;
  ssaaDesktop: number;
  ssaaMobile: number;
  msaaSamples: number;
  shadowSizeDesktop: number;
  shadowSizeMobile: number;
  pcfTaps: 16 | 8 | 4 | 1;
  dynamicSunOnSite: boolean;
}

export const LOD_ORDER: readonly LodTier[] = ['ultra', 'high', 'medium', 'low'];

export const LOD_SPECS: Record<LodTier, LodSpec> = {
  ultra: {
    id: 'ultra',
    rank: 3,
    label: 'Ultra (LOD 0)',
    subtitle: 'GPU dedicat / Apple Silicon M-series — 100% detalii gravate, 4096² shadow 16-tap PCF, SSAA + 8× MSAA',
    ashlar: 'full',
    ashlarScale: 1.0,
    coursesStep: 1.0,
    coursesHeadJoints: true,
    crockets: 'full',
    archSegs: 5,
    roundSegs: 12,
    mouldingMode: 'full',
    roofHatchScale: 1.0,
    windowDetail: 'full',
    facadeOrnament: 'full',
    letteringMode: 'full',
    statueSides: [40, 20],
    statueCurlsStep: 1,
    statueReliefs: 'full',
    statueSettStep: 0.15,
    gravelKeep: 1.0,
    gravelSizeScale: 1.0,
    pebbleRings: true,
    settJointStep: 0.22,
    settStaggerTicks: true,
    railingSpears: true,
    railingBarStep: 0.15,
    benchDetail: 'full',
    farBlockWindows: true,
    tampaContours: 3,
    treeLimbSidesScale: 1.0,
    treeBarkFurrows: true,
    treeFineTwigs: true,
    treeLeafKeep: 1.0,
    treeLeafScale: 1.0,
    treeLeafKite: false,
    treeLeafInkProb: 0.6,
    maxDprDesktop: 3.0,
    maxDprMobile: 2.0,
    ssaaDesktop: 2.0,
    ssaaMobile: 1.5,
    msaaSamples: 8,
    shadowSizeDesktop: 4096,
    shadowSizeMobile: 2048,
    pcfTaps: 16,
    dynamicSunOnSite: true,
  },
  high: {
    id: 'high',
    rank: 2,
    label: 'High (LOD 1)',
    subtitle: 'Laptop modern (Iris Xe / Radeon iGPU) / Telefon flagship — ~60% geometrie, 2048² shadow 8-tap, DPR nativ + 4× MSAA',
    ashlar: 'primary',
    ashlarScale: 1.35,
    coursesStep: 1.4,
    coursesHeadJoints: false,
    crockets: 'simple',
    archSegs: 4,
    roundSegs: 8,
    mouldingMode: 'full',
    roofHatchScale: 0.5,
    windowDetail: 'no-bars',
    facadeOrnament: 'reduced',
    letteringMode: 'full',
    statueSides: [24, 12],
    statueCurlsStep: 2,
    statueReliefs: 'full',
    statueSettStep: 0.26,
    gravelKeep: 0.42,
    gravelSizeScale: 1.18,
    pebbleRings: false,
    settJointStep: 0.44,
    settStaggerTicks: false,
    railingSpears: false,
    railingBarStep: 0.18,
    benchDetail: 'medium',
    farBlockWindows: true,
    tampaContours: 2,
    treeLimbSidesScale: 0.75,
    treeBarkFurrows: false,
    treeFineTwigs: true,
    treeLeafKeep: 0.68,
    treeLeafScale: 1.14,
    treeLeafKite: false,
    treeLeafInkProb: 0.3,
    maxDprDesktop: 2.0,
    maxDprMobile: 1.75,
    ssaaDesktop: 1.0,
    ssaaMobile: 1.0,
    msaaSamples: 4,
    shadowSizeDesktop: 2048,
    shadowSizeMobile: 1024,
    pcfTaps: 8,
    dynamicSunOnSite: true,
  },
  medium: {
    id: 'medium',
    rank: 1,
    label: 'Medium (LOD 2)',
    subtitle: 'Laptop mai vechi (Intel HD/UHD) / Telefon mid-range — ~33% geometrie, 1024² shadow 4-tap static, DPR 1.5 + 2× MSAA',
    ashlar: 'courses',
    ashlarScale: 1.6,
    coursesStep: 2.0,
    coursesHeadJoints: false,
    crockets: 'none',
    archSegs: 3,
    roundSegs: 6,
    mouldingMode: 'medium',
    roofHatchScale: 0.22,
    windowDetail: 'simplified',
    facadeOrnament: 'minimal',
    letteringMode: 'major',
    statueSides: [14, 8],
    statueCurlsStep: 0,
    statueReliefs: 'plaques',
    statueSettStep: 0,
    gravelKeep: 0,
    gravelSizeScale: 1.0,
    pebbleRings: false,
    settJointStep: 0.88,
    settStaggerTicks: false,
    railingSpears: false,
    railingBarStep: 0.32,
    benchDetail: 'medium',
    farBlockWindows: false,
    tampaContours: 1,
    treeLimbSidesScale: 0.55,
    treeBarkFurrows: false,
    treeFineTwigs: false,
    treeLeafKeep: 0.42,
    treeLeafScale: 1.32,
    treeLeafKite: true,
    treeLeafInkProb: 0.08,
    maxDprDesktop: 1.5,
    maxDprMobile: 1.35,
    ssaaDesktop: 1.0,
    ssaaMobile: 1.0,
    msaaSamples: 2,
    shadowSizeDesktop: 1024,
    shadowSizeMobile: 1024,
    pcfTaps: 4,
    dynamicSunOnSite: false,
  },
  low: {
    id: 'low',
    rank: 0,
    label: 'Low / Eco (LOD 3)',
    subtitle: 'Dispozitive slabe / Save-Data / WebGL1 — ~18% geometrie siluetă gravură, 1024² shadow 1-tap, DPR 1.0 direct (0 FBO)',
    ashlar: 'none',
    ashlarScale: 2.0,
    coursesStep: 0,
    coursesHeadJoints: false,
    crockets: 'none',
    archSegs: 2,
    roundSegs: 4,
    mouldingMode: 'outline',
    roofHatchScale: 0,
    windowDetail: 'flat',
    facadeOrnament: 'none',
    letteringMode: 'none',
    statueSides: [8, 6],
    statueCurlsStep: 0,
    statueReliefs: 'none',
    statueSettStep: 0,
    gravelKeep: 0,
    gravelSizeScale: 1.0,
    pebbleRings: false,
    settJointStep: 0,
    settStaggerTicks: false,
    railingSpears: false,
    railingBarStep: 0,
    benchDetail: 'box',
    farBlockWindows: false,
    tampaContours: 0,
    treeLimbSidesScale: 0.4,
    treeBarkFurrows: false,
    treeFineTwigs: false,
    treeLeafKeep: 0.24,
    treeLeafScale: 1.52,
    treeLeafKite: true,
    treeLeafInkProb: 0,
    maxDprDesktop: 1.0,
    maxDprMobile: 1.0,
    ssaaDesktop: 1.0,
    ssaaMobile: 1.0,
    msaaSamples: 0,
    shadowSizeDesktop: 1024,
    shadowSizeMobile: 512,
    pcfTaps: 1,
    dynamicSunOnSite: false,
  },
};

let LOD: LodSpec = LOD_SPECS.ultra;
let HERO_CULL = true;

// ───────────── geometry buffers ─────────────
/** triangles: position, normal, albedo (9 floats per vertex), partitioned into [0..N_BOTH) visible casters, [N_BOTH..N_MAIN) visible foliage, [N_MAIN..N_SHADOW_END) shadow-only casters */
const TRI: number[] = [];
const SHADOW_ONLY_TRI: number[] = [];
/** ink lines: position, opacity (4 floats per vertex; 2 vertices per segment) */
const LIN: number[] = [];
let CASTERS = 0;
let N_BOTH = 0;
let N_MAIN = 0;
let N_SHADOW_END = 0;
let EMIT_SHADOW_ONLY = false;

/** active local-to-world placement transform (used by the corner linden tree) */
let XFORM_P: ((p: V3) => V3) | null = null;
let XFORM_N: ((n: V3) => V3) | null = null;

const TREE_PLACE = { pivot: [12.26, -7.2] as V2, move: [-11.926, 0.6, 8.871] as V3, rot: -61 };
function withPlacement<T>(place: { pivot: V2; move: V3; rot: number }, fn: () => T): T {
  const a = (place.rot * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const prevP = XFORM_P;
  const prevN = XFORM_N;
  XFORM_P = (p) => {
    const dx = p[0] - place.pivot[0];
    const dz = p[2] - place.pivot[1];
    return [c * dx - s * dz + place.pivot[0] + place.move[0], p[1] + place.move[1], s * dx + c * dz + place.pivot[1] + place.move[2]];
  };
  XFORM_N = (n) => [c * n[0] - s * n[2], n[1], s * n[0] + c * n[2]];
  try {
    return fn();
  } finally {
    XFORM_P = prevP;
    XFORM_N = prevN;
  }
}

/** A planar convex polygon; the normal (Newell) is turned to agree with `out`. */
function face(P: V3[], col: V3, out: V3) {
  let n: V3 = [0, 0, 0];
  for (let i = 0; i < P.length; i++) {
    const a = P[i]!;
    const b = P[(i + 1) % P.length]!;
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  n = unit(n);
  if (dot(n, out) < 0) n = [-n[0], -n[1], -n[2]];
  const wn = XFORM_N ? XFORM_N(n) : n;
  const WP = XFORM_P ? P.map(XFORM_P) : P;
  const dst = EMIT_SHADOW_ONLY ? SHADOW_ONLY_TRI : TRI;
  for (let i = 1; i < WP.length - 1; i++)
    for (const p of [WP[0]!, WP[i]!, WP[i + 1]!]) {
      dst.push(p[0], p[1], p[2], wn[0], wn[1], wn[2], col[0], col[1], col[2]);
    }
}
/** face whose outward side points away from an interior reference point */
const faceRef = (P: V3[], col: V3, ref: V3) => face(P, col, sub(avg3(P), ref));

function line(a: V3, b: V3, al: number) {
  if (al <= 0 || EMIT_SHADOW_ONLY) return;
  const wa = XFORM_P ? XFORM_P(a) : a;
  const wb = XFORM_P ? XFORM_P(b) : b;
  LIN.push(wa[0], wa[1], wa[2], al, wb[0], wb[1], wb[2], al);
}
function path(P: V3[], al: number, closed = true) {
  for (let i = 0; i < P.length - (closed ? 0 : 1); i++) line(P[i]!, P[(i + 1) % P.length]!, al);
}

/** Local frame on the ground plane: s along `u`, t along the outward normal `n`, y up. */
const frame =
  (o: V2, u: V2, n: V2): Frame =>
  (s, y, t) => [o[0] + u[0] * s + n[0] * t, y, o[1] + u[1] * s + n[1] * t];

/** Frame for the wall a→b, its t axis pointing away from `inside`. Returns the frame and the wall's length. */
function wall(a: V2, b: V2, inside: V2): [Frame, number] {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  let n: V2 = [u[1], -u[0]];
  if (n[0] * (inside[0] - a[0]) + n[1] * (inside[1] - a[1]) > 0) n = [-n[0], -n[1]];
  return [frame(a, u, n), L];
}

/** Extruded footprint: walls, optional flat cap, crease lines. */
function prism(P: V2[], y0: number, y1: number, col: V3, al = 0.6, cap = true) {
  const c = centroid(P);
  const ref: V3 = [c[0], (y0 + y1) / 2, c[1]];
  P.forEach((a, i) => {
    const b = P[(i + 1) % P.length]!;
    faceRef([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], col, ref);
    line([a[0], y0, a[1]], [a[0], y1, a[1]], al);
    line([a[0], y1, a[1]], [b[0], y1, b[1]], al);
    line([a[0], y0, a[1]], [b[0], y0, b[1]], al * 0.7);
  });
  if (cap) face(P.map((p): V3 => [p[0], y1, p[1]]), col, [0, 1, 0]);
}

/** Box in a frame, s∈[s0,s1], y∈[y0,y1], t∈[t0,t1]. When `backFace` is false, omits the wall-buried t0 quad. */
function box(F: Frame, s0: number, s1: number, y0: number, y1: number, t0: number, t1: number, col: V3, al = 0.3, backFace = true) {
  const v = (i: number): V3 => F(i & 1 ? s1 : s0, i & 2 ? y1 : y0, i & 4 ? t1 : t0);
  const ref = F((s0 + s1) / 2, (y0 + y1) / 2, (t0 + t1) / 2);
  const quads = backFace
    ? [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]
    : [[4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]];
  for (const q of quads) faceRef(q.map(v), col, ref);
  if (al > 0)
    for (const [a, b] of [
      [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
    ] as const)
      line(v(a), v(b), al);
}

/** Sloped weathering of a buttress offset: the top falls from the wall (t0, y1) to the face (t1, y0). */
function wedge(F: Frame, s0: number, s1: number, y0: number, y1: number, t0: number, t1: number, col: V3, al = 0.3) {
  const ref = F((s0 + s1) / 2, y0 - 0.5, (t0 + t1) / 2);
  const top = [F(s0, y0, t1), F(s1, y0, t1), F(s1, y1, t0), F(s0, y1, t0)];
  faceRef(top, col, ref);
  faceRef([F(s0, y0, t0), F(s0, y0, t1), F(s0, y1, t0)], col, ref);
  faceRef([F(s1, y0, t0), F(s1, y0, t1), F(s1, y1, t0)], col, ref);
  path(top, al);
}

/** Small gable (triangular termination) on top of a block, ridge running along t. */
function gablet(F: Frame, s0: number, s1: number, y: number, h: number, t0: number, t1: number, col: V3, al = 0.35) {
  const sm = (s0 + s1) / 2;
  const ref = F(sm, y - 0.5, (t0 + t1) / 2);
  faceRef([F(s0, y, t1), F(sm, y + h, t1), F(sm, y + h, t0), F(s0, y, t0)], col, ref);
  faceRef([F(s1, y, t1), F(sm, y + h, t1), F(sm, y + h, t0), F(s1, y, t0)], col, ref);
  faceRef([F(s0, y, t1), F(s1, y, t1), F(sm, y + h, t1)], col, ref);
  path([F(s0, y, t1), F(sm, y + h, t1), F(s1, y, t1)], al, false);
  line(F(sm, y + h, t1), F(sm, y + h, t0), al);
}

/**
 * Stacked rings (square, octagonal…): tower stages, flared roofs, spires, pedestals, pinnacles.
 * rings: [y, apothem]; sides share the frame rotation `ang` (radians, measured from +x towards +z).
 */
function stack(c: V2, ang: number, sides: number, rings: V2[], col: V3, al = 0.5, edges = true) {
  const k = 1 / Math.cos(Math.PI / sides);
  const ring = (y: number, r: number) =>
    Array.from({ length: sides }, (_, i): V3 => {
      const a = ang + ((i + 0.5) * 2 * Math.PI) / sides;
      return [c[0] + Math.cos(a) * r * k, y, c[1] + Math.sin(a) * r * k];
    });
  for (let j = 0; j < rings.length - 1; j++) {
    const [y0, r0] = rings[j]!;
    const [y1, r1] = rings[j + 1]!;
    const A = ring(y0, r0);
    const B = ring(y1, r1);
    for (let i = 0; i < sides; i++) {
      const i2 = (i + 1) % sides;
      const m = ang + ((i + 1) * 2 * Math.PI) / sides;
      // outward normal of the frustum side in the (radial, y) plane
      const out: V3 = [Math.cos(m) * (y1 - y0), r0 - r1, Math.sin(m) * (y1 - y0)];
      const q = r1 === 0 ? [A[i]!, A[i2]!, B[i]!] : r0 === 0 ? [A[i]!, B[i2]!, B[i]!] : [A[i]!, A[i2]!, B[i2]!, B[i]!];
      if (r0 || r1) face(q, col, out);
      if (edges && (r0 || r1)) line(A[i]!, B[i]!, al * 0.8);
    }
    if (r1) path(B, al);
  }
  const top = rings[rings.length - 1]!;
  if (top[1]) face(ring(top[0], top[1]), col, [0, 1, 0]);
  if (rings[0]![1]) path(ring(rings[0]![0], rings[0]![1]), al * 0.7);
}

/**
 * Hip or gable roof over the quad a-b-c-d (a→b and c→d the long eaves). `inset` = how far the ridge stops short
 * of each end (0 → gable: the end triangles are walls in `endCol`).
 */
function roof(Q: [V2, V2, V2, V2], eave: number, ridge: number, inset: number, col: V3, endCol: V3, over = 0.5, hatch = 0) {
  const c = centroid(Q);
  const g = Q.map((p): V3 => {
    const dx = p[0] - c[0];
    const dz = p[1] - c[1];
    const l = Math.hypot(dx, dz);
    return [p[0] + (dx / l) * over, eave, p[1] + (dz / l) * over];
  }) as [V3, V3, V3, V3];
  const [a, b, cc, d] = g;
  const m1 = lerp2([a[0], a[2]], [d[0], d[2]], 0.5);
  const m2 = lerp2([b[0], b[2]], [cc[0], cc[2]], 0.5);
  const len = Math.hypot(m2[0] - m1[0], m2[1] - m1[1]);
  const t = Math.min(0.49, inset / len);
  const r1p = lerp2(m1, m2, t);
  const r2p = lerp2(m2, m1, t);
  const r1: V3 = [r1p[0], ridge, r1p[1]];
  const r2: V3 = [r2p[0], ridge, r2p[1]];
  const ref: V3 = [c[0], eave, c[1]];
  faceRef([a, b, r2, r1], col, ref);
  faceRef([cc, d, r1, r2], col, ref);
  faceRef([b, cc, r2], inset ? col : endCol, ref);
  faceRef([d, a, r1], inset ? col : endCol, ref);
  path(g, 0.55);
  line(r1, r2, 0.6);
  for (const [p, r] of [[a, r1], [d, r1], [b, r2], [cc, r2]] as const) line(p, r, inset ? 0.45 : 0.55);
  // engraved tile courses on the long slopes
  const effHatch = Math.round(hatch * LOD.roofHatchScale);
  for (let i = 1; i <= effHatch; i++) {
    const f = i / (effHatch + 1);
    for (const [p, q, rA, rB] of [[a, b, r1, r2], [cc, d, r2, r1]] as const) {
      const P1 = p.map((v, k) => v + (rA[k]! - v) * f) as V3;
      const P2 = q.map((v, k) => v + (rB[k]! - v) * f) as V3;
      line(P1, P2, 0.13);
    }
  }
}

/**
 * A hip roof with a kicked (bell-cast) eave, as on the old Saxon houses of the court: a flatter apron `kd` deep that
 * rises only `kh`, then the steep main roof up to the ridge; the kink is inked like an eave.
 */
function roofKick(Q: [V2, V2, V2, V2], eave: number, ridge: number, inset: number, col: V3, endCol: V3, over: number, hatch: number, kd = 0.85, kh = 0.35) {
  const c = centroid(Q);
  const inward = (a: V2, b: V2): V2 => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let n: V2 = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    if (n[0] * (c[0] - (a[0] + b[0]) / 2) + n[1] * (c[1] - (a[1] + b[1]) / 2) < 0) n = [-n[0], -n[1]];
    return n;
  };
  // every side moves by the same distance (mitred corners): out by `over`, then in by `kd` for the kink
  const shift = (P: V2[], d: number) =>
    P.map((p, i): V2 => {
      const n1 = inward(P[(i + 3) % 4]!, p);
      const n2 = inward(p, P[(i + 1) % 4]!);
      const k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
      return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
    });
  const g = shift(Q, -over);
  const inner = shift(g, kd) as [V2, V2, V2, V2];
  const below: V3 = [c[0], eave - 2, c[1]];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    faceRef([[g[i]![0], eave, g[i]![1]], [g[j]![0], eave, g[j]![1]], [inner[j]![0], eave + kh, inner[j]![1]], [inner[i]![0], eave + kh, inner[i]![1]]], col, below);
    line([g[i]![0], eave, g[i]![1]], [inner[i]![0], eave + kh, inner[i]![1]], 0.4);
  }
  path(g.map((p): V3 => [p[0], eave, p[1]]), 0.55);
  path(inner.map((p): V3 => [p[0], eave + kh, p[1]]), 0.3);
  roof(inner, eave + kh, ridge, Math.max(0.2, inset - kd), col, endCol, 0, hatch);
}

/** Pointed (equilateral) Gothic arch outline in a frame, as a closed polygon. */
function pointed(F: Frame, sc: number, w: number, y0: number, ys: number, t: number): V3[] {
  const r = w;
  const segs = LOD.archSegs;
  const P: V3[] = [F(sc - w / 2, y0, t)];
  for (let i = 0; i <= segs; i++) {
    const a = Math.PI - (i / segs) * (Math.PI / 3);
    P.push(F(sc + w / 2 + Math.cos(a) * r, ys + Math.sin(a) * r, t));
  }
  for (let i = segs - 1; i >= 0; i--) {
    const a = (i / segs) * (Math.PI / 3);
    P.push(F(sc - w / 2 + Math.cos(a) * r, ys + Math.sin(a) * r, t));
  }
  P.push(F(sc + w / 2, y0, t));
  return P;
}
function rect(F: Frame, sc: number, w: number, y0: number, y1: number, t: number): V3[] {
  return [F(sc - w / 2, y0, t), F(sc + w / 2, y0, t), F(sc + w / 2, y1, t), F(sc - w / 2, y1, t)];
}
/** outward direction of a frame's t axis */
const outOf = (F: Frame) => sub(F(0, 0, 1), F(0, 0, 0));
/** An opening: a darker pane just proud of the wall, with its ink outline. */
function pane(F: Frame, P: V3[], al = 0.5, col = PANE) {
  face(P, col, outOf(F));
  path(P, al);
}

/** Ashlar courses engraved on a wall: horizontal beds and staggered head joints, faint so they read as texture. */
function courses(F: Frame, s0: number, s1: number, y0: number, y1: number, h = 0.62) {
  if (LOD.coursesStep <= 0) return;
  const stepH = h * LOD.coursesStep;
  let row = 0;
  for (let y = y0 + stepH; y < y1; y += stepH, row++) {
    line(F(s0, y, 0.015), F(s1, y, 0.015), 0.085);
    if (LOD.coursesHeadJoints) {
      for (let x = s0 + (row % 2 ? 0.55 : 1.35); x < s1; x += 1.6) line(F(x, y - stepH, 0.015), F(x, y, 0.015), 0.05);
    }
  }
}

// ───────────── the model ─────────────
/** the Black Church's weathered sandstone, a shade darker and greyer than the town's stone */
const CH_STONE: V3 = [0.865, 0.84, 0.79];
/** the restored limestone of the nave's buttresses and pinnacles, lighter than the walls */
const LIME: V3 = STONE.map((v, i) => v * 0.65 + WALL[i]! * 0.35) as V3;
/** the church's high roof, old red-brown tiles muted into the paper */
const CH_ROOF: V3 = [0.8, 0.7, 0.645];

/** Dressed sandstone in the courtyard elevation. Each bed has its own bond;
 * the narrow joints expose the underlying stone-coloured mass. Here and there a grey block. */
function churchAshlar(F: Frame, left: number, right: number, bottom: number, top: number, seed: number, base: V3 = STONE, maxX = Infinity, secondary = false) {
  if (LOD.ashlar === 'none') return;
  if (LOD.ashlar === 'courses' || (LOD.ashlar === 'primary' && secondary)) {
    if (!secondary) courses(F, left, Math.min(right, maxX), bottom, top, 0.75);
    return;
  }
  const sc = LOD.ashlarScale;
  let state = seed;
  const random = () => (state = state * 16807 % 2147483647) / 2147483647;
  const normal = outOf(F);
  for (let y = bottom; y < top - 0.04;) {
    const next = Math.min(top, y + (0.38 + random() * 0.16) * sc);
    for (let x = left; x < right - 0.04;) {
      const end = Math.min(right, x + (0.48 + random() * 0.67) * sc);
      const tint = 0.94 + random() * 0.06;
      const grey = random() < 0.12 ? 0.92 : 1;
      if (x < maxX) {
        const colour: V3 = [base[0] * tint * grey, base[1] * tint * grey, base[2] * tint * grey * 1.01];
        face(rect(F, (x + end) / 2, end - x - 0.018, y + 0.012, next - 0.012, 0.018), colour, normal);
        line(F(x, y, 0.025), F(x, next, 0.025), 0.13);
      }
      x = end;
    }
    if (left < maxX) line(F(left, next, 0.025), F(Math.min(right, maxX), next, 0.025), 0.14);
    y = next;
  }
}

/** Stone moulding swept around the jambs and both arcs; each profile step
 * has a separate depth so its light and shadow follow the courtyard sun. */
function archMoulding(F: Frame, sc: number, width: number, sill: number, spring: number,
  profile: readonly V2[]) {
  if (LOD.mouldingMode === 'outline') {
    const outer = profile[profile.length - 1] ?? [0.15, 0.12];
    path(pointed(F, sc, width + 2 * outer[0], sill, spring, outer[1]), 0.34, false);
    return;
  }
  const steps = LOD.mouldingMode === 'medium' && profile.length > 2 ? [profile[0]!, profile[profile.length - 1]!] : profile;
  let previous: V3[] | undefined;
  for (const [offset, depth] of steps) {
    const ring = pointed(F, sc, width + 2 * offset, sill, spring, depth);
    if (previous) {
      for (let j = 1; j < ring.length; j++) {
        const surface = [previous[j-1]!, previous[j]!, ring[j]!, ring[j-1]!];
        const inward = sub(F(sc, spring, depth + 2), avg3(surface));
        face(surface, STONE, inward);
      }
    }
    path(ring, 0.31, false);
    previous = ring;
  }
}

function churchWindow(F: Frame, sc: number, width: number, sill: number, spring: number, lights: number) {
  const glass: V3 = [0.64, 0.62, 0.58];
  pane(F, pointed(F, sc, width, sill, spring, 0.05), 0.42, glass);
  archMoulding(F, sc, width, sill, spring, [[0, 0.06], [0.09, 0.19], [0.16, 0.17], [0.28, 0.30]]);
  const pitch = width / lights;
  for (let i = 0; i < lights; i++) {
    const x = sc - width / 2 + pitch * (i + 0.5);
    if (LOD.rank >= 1) {
      const crown = pointed(F, x, pitch - 0.07, sill, spring, 0.10);
      path(crown.slice(1, -1), 0.55, false);
    }
    if (i) {
      if (LOD.rank >= 1) box(F, x-pitch/2-0.045, x-pitch/2+0.045, sill, spring, 0.055, 0.205, STONE, 0.22);
      else line(F(x - pitch / 2, sill, 0.08), F(x - pitch / 2, spring, 0.08), 0.38);
    }
  }
  const barStep = LOD.rank >= 2 ? 0.82 : 1.64;
  for (let y = sill + barStep; y < spring; y += barStep)
    line(F(sc-width/2, y, 0.09), F(sc+width/2, y, 0.09), 0.34);
  if (LOD.rank >= 1) {
    // Net tracery in the head: pointed arcs over every pair of lights, a row higher over every light, crossing.
    const inside = (x: number, y: number) => {
      const c = x < sc ? sc + width / 2 : sc - width / 2;
      return y <= spring + Math.sqrt(Math.max(0, width * width - (x - c) ** 2)) - 0.06;
    };
    const arc = (xc: number, span: number, y0: number) => {
      const pts = pointed(F, xc, span, y0, y0, 0.12).slice(1, -1);
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k]!;
        const b = pts[k + 1]!;
        const back = (p: V3): [number, number] => {
          const o = F(sc, 0, 0.12);
          const e = sub(F(sc + 1, 0, 0.12), o);
          return [sc + ((p[0] - o[0]) * e[0] + (p[2] - o[2]) * e[2]) / (e[0] * e[0] + e[2] * e[2]), p[1]];
        };
        const [ax, ay] = back(a);
        const [bx, by] = back(b);
        if (inside(ax, ay) && inside(bx, by)) line(a, b, 0.42);
      }
    };
    if (lights > 1) {
      for (let i = 0; i < lights - 1; i++) arc(sc - width / 2 + pitch * (i + 1), 2 * pitch, spring);
      if (LOD.rank >= 2) {
        for (let i = 0; i < lights; i++) arc(sc - width / 2 + pitch * (i + 0.5), pitch * 1.4, spring + pitch * 0.9);
        if (lights >= 4) arc(sc, width * 0.62, spring + pitch * 1.5);
      }
    }
  }
  box(F, sc-width/2-0.27, sc+width/2+0.27, sill-0.16, sill, 0, 0.34, STONE, 0.32);
}

/** A single lancet behind an iron grille of square bars with a cross in each square (the tower, behind the statue). */
function latticeWindow(F: Frame, sc: number, w: number, sill: number, spring: number) {
  pane(F, pointed(F, sc, w, sill, spring, 0.05), 0.42, PANE.map((v, i) => v * 0.7 + INK[i]! * 0.3) as V3);
  archMoulding(F, sc, w, sill, spring, [[0, 0.06], [0.09, 0.19], [0.16, 0.17], [0.28, 0.30]]);
  box(F, sc - w / 2 - 0.27, sc + w / 2 + 0.27, sill - 0.16, sill, 0, 0.34, STONE, 0.32);
  if (LOD.rank === 0) return;
  // the top of the opening at x (the two arcs of an equilateral pointed arch)
  const top = (x: number) => spring + Math.sqrt(Math.max(0, w * w - (x - (x < sc ? sc + w / 2 : sc - w / 2)) ** 2));
  const divs = LOD.rank >= 2 ? 6 : 3;
  const g = w / divs;
  const t = 0.08;
  for (let i = 1; i < divs; i++) {
    const x = sc - w / 2 + g * i;
    line(F(x, sill, t), F(x, top(x), t), 0.4);
  }
  const yStep = LOD.rank >= 2 ? 0.2 : 0.45;
  for (let y = sill + yStep; y < spring + w * 0.85; y += yStep) {
    let x0 = sc - w / 2;
    let x1 = sc + w / 2;
    if (y > spring) {
      const dx = Math.sqrt(Math.max(0, w * w - (y - spring) ** 2));
      x0 = sc + w / 2 - dx;
      x1 = sc - w / 2 + dx;
      if (x1 <= x0) continue;
    }
    line(F(x0, y, t), F(x1, y, t), 0.4);
  }
  // a cross in each full square below the springing (Ultra only)
  if (LOD.rank >= 3) {
    for (let i = 0; i < 6; i++)
      for (let y = sill; y + 0.2 <= spring; y += 0.2) {
        const x = sc - w / 2 + g * i;
        line(F(x, y, t), F(x + g, y + 0.2, t), 0.22);
        line(F(x + g, y, t), F(x, y + 0.2, t), 0.22);
      }
  }
}

/** A small knob of carved foliage (a crocket) at p, leaning out along (dx, dz). */
function crocket(p: V3, dx: number, dz: number, col: V3 = LIME, k = 1) {
  if (LOD.crockets === 'none') return;
  const l = Math.hypot(dx, dz) || 1;
  const ox = (dx / l) * 0.13 * k;
  const oz = (dz / l) * 0.13 * k;
  const tip: V3 = [p[0] + ox, p[1] + 0.05 * k, p[2] + oz];
  const sx = (-dz / l) * 0.06 * k;
  const sz = (dx / l) * 0.06 * k;
  const B = [[p[0] + sx, p[1] - 0.05 * k, p[2] + sz], [p[0] - sx, p[1] - 0.05 * k, p[2] - sz], [p[0] - sx, p[1] + 0.07 * k, p[2] - sz], [p[0] + sx, p[1] + 0.07 * k, p[2] + sz]] as V3[];
  for (let i = 0; i < 4; i++) faceRef([B[i]!, B[(i + 1) % 4]!, tip], col, p);
  if (LOD.crockets === 'full') line(B[0]!, tip, 0.22);
}

/** A two-centred arch of width w rising `rise` above `spring` (flatter than the equilateral one). */
function arch2(F: Frame, sc: number, w: number, y0: number, spring: number, rise: number, t: number): V3[] {
  const rho = (rise * rise + (w / 2) * (w / 2)) / w;
  const cx = w / 2 - rho; // the left arc's centre lies at sc - cx, right of the middle when pointed
  const segs = Math.max(2, LOD.archSegs + 1);
  const P: V3[] = [F(sc - w / 2, y0, t)];
  const a1 = Math.acos(Math.max(-1, Math.min(1, cx / rho)));
  for (let i = 0; i <= segs; i++) {
    const a = Math.PI - (i / segs) * (Math.PI - a1);
    P.push(F(sc - cx + Math.cos(a) * rho , spring + Math.sin(a) * rho, t));
  }
  for (let i = segs - 1; i >= 0; i--) {
    const a = Math.PI - (i / segs) * (Math.PI - a1);
    P.push(F(sc + cx - Math.cos(a) * rho, spring + Math.sin(a) * rho, t));
  }
  P.push(F(sc + w / 2, y0, t));
  return P;
}

/** A square bar of width wd from a to b (iron railings), with or without its ink edges. */
function bar(a: V3, b: V3, wd: number, col: V3, al = 0) {
  const d = sub(b, a);
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  const up: V3 = Math.abs(d[1]) / l > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = unit(cross(d, up));
  const v = unit(cross(u, d));
  const h = wd / 2;
  const corner = (p: V3, i: number): V3 => {
    const su = i === 0 || i === 3 ? -h : h;
    const sv = i < 2 ? -h : h;
    return [p[0] + u[0] * su + v[0] * sv, p[1] + u[1] * su + v[1] * sv, p[2] + u[2] * su + v[2] * sv];
  };
  const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  for (let i = 0; i < 4; i++) {
    const q = [corner(a, i), corner(a, (i + 1) % 4), corner(b, (i + 1) % 4), corner(b, i)];
    faceRef(q, col, mid);
    if (al) line(q[0]!, q[3]!, al);
  }
}

/**
 * The west portal of the south side, as photographed: a carved double door under a pointed arch, a frame of four
 * mouldings (upright jambs, rounded shoulders, sloping sides and a flat top) with a barred trapezoid window over a
 * lintel in its head, all under a lean-to of red tiles on a dark timber eave between the two buttresses.
 */
function canopyPortal(F: Frame, sc: number, s0: number, s1: number) {
  const DOOR: V3 = [0.56, 0.5, 0.44];
  const CARVE: V3 = DOOR.map((v) => v * 0.86) as V3;
  const FRAME: V3 = CH_STONE.map((v) => v * 0.96) as V3;
  const n = outOf(F);
  // the threshold
  box(F, sc - 2.5, sc + 2.5, 0, 0.12, 0, 0.7, GRANITE, 0.3);
  // the door: two leaves under a pointed arch, a rail at the springing, carved panels above and below
  const W = 2.1;
  const spring = 1.32;
  const rise = 1.3;
  const y0 = 0.12;
  pane(F, arch2(F, sc, W + 0.2, y0, spring, rise + 0.1, 0.021), 0.45, CH_STONE.map((v) => v * 0.8) as V3);
  const door = arch2(F, sc, W, y0, spring, rise, 0.024);
  pane(F, door, 0.55, DOOR);
  path(arch2(F, sc, W - 0.12, y0, spring, rise - 0.07, 0.03), 0.3, false);
  box(F, sc - 0.045, sc + 0.045, y0, spring + rise - 0.08, 0.02, 0.05, DOOR, 0.35);
  box(F, sc - W / 2 + 0.06, sc + W / 2 - 0.06, spring - 0.04, spring + 0.04, 0.02, 0.045, DOOR, 0.3);
  for (const side of [-1, 1]) {
    const x = sc + side * 0.53;
    if (LOD.rank >= 1) {
      // lower panel with carving
      box(F, x - 0.25, x + 0.25, 0.32, 1.32, 0.02, 0.035, CARVE, 0.3);
      if (LOD.rank >= 2) {
        const ovalPts = LOD.rank >= 3 ? 8 : 6;
        for (let k = 0; k < 5; k++) {
          const yy = 0.45 + k * 0.19;
          pane(F, Array.from({ length: ovalPts }, (_, i): V3 => F(x + Math.cos((i / ovalPts) * Math.PI * 2) * 0.13, yy + 0.06 + Math.sin((i / ovalPts) * Math.PI * 2) * 0.07, 0.04)), 0.18, DOOR);
        }
      }
      // upper panel: the arch's own shape, with a carved rosette
      const top = arch2(F, sc, W - 0.36, spring + 0.1, spring + 0.1, rise - 0.26, 0.035).filter((p) => {
        const o = F(sc, 0, 0.035);
        const e = sub(F(sc + 1, 0, 0.035), o);
        const s = ((p[0] - o[0]) * e[0] + (p[2] - o[2]) * e[2]) / (e[0] * e[0] + e[2] * e[2]);
        return side < 0 ? s <= 0.02 : s >= -0.02;
      });
      const foot = [F(sc + side * 0.07, spring + 0.1, 0.035)];
      const half = side < 0 ? [...top, ...foot] : [...foot, ...top];
      pane(F, half, 0.3, CARVE);
      if (LOD.rank >= 2) {
        pane(F, Array.from({ length: 10 }, (_, i): V3 => {
          const a2 = (i / 10) * Math.PI * 2;
          const r = 0.13 * (0.75 + 0.25 * Math.cos(5 * a2));
          return F(x + Math.cos(a2) * r, spring + 0.48 + Math.sin(a2) * r, 0.04);
        }), 0.22, DOOR);
      }
    }
    pane(F, rect(F, sc + side * 0.18, 0.05, 0.98, 1.18, 0.05), 0.3, BRONZE);
  }
  // the frame: four mouldings swept along the inner outline (jambs, rounded shoulders, sloping sides, flat top)
  const bez = (p0: V2, c: V2, p2: V2, k: number): V2 => [
    (1 - k) * (1 - k) * p0[0] + 2 * (1 - k) * k * c[0] + k * k * p2[0],
    (1 - k) * (1 - k) * p0[1] + 2 * (1 - k) * k * c[1] + k * k * p2[1],
  ];
  const bezSteps = LOD.rank >= 2 ? [1, 2, 3, 4, 5] : [2, 5];
  const left: V2[] = [[-1.93, 0.12], [-1.93, 2.75], ...bezSteps.map((i) => bez([-1.93, 2.75], [-1.93, 2.97], [-1.6, 3.13], i / 5)), [-0.5, 3.71]];
  const inner: V2[] = [...left, ...[...left].reverse().map(([x, y]): V2 => [-x, y])];
  const offset = (P: V2[], o: number): V2[] =>
    P.map((p, i) => {
      const a = P[Math.max(0, i - 1)]!;
      const c = P[Math.min(P.length - 1, i + 1)]!;
      const d1 = i > 0 ? unit([p[0] - a[0], 0, p[1] - a[1]]) : unit([c[0] - p[0], 0, c[1] - p[1]]);
      const d2 = i < P.length - 1 ? unit([c[0] - p[0], 0, c[1] - p[1]]) : d1;
      // outward = left of the direction of travel
      const n1: V2 = [-d1[2], d1[0]];
      const n2: V2 = [-d2[2], d2[0]];
      const m: V2 = [n1[0] + n2[0], n1[1] + n2[1]];
      const k = o / Math.max(0.35, (m[0] * n1[0] + m[1] * n1[1]));
      return [p[0] + m[0] * k, i === 0 || i === P.length - 1 ? p[1] : p[1] + m[1] * k];
    });
  // the profile from the inner edge out: a hollow, three rolls with grooves between, a fillet on the wall
  const fullProfile: Array<[number, number]> = [[0, 0.0], [0.02, 0.1], [0.07, 0.15], [0.11, 0.08], [0.15, 0.17], [0.2, 0.2], [0.24, 0.1], [0.28, 0.16], [0.33, 0.17], [0.37, 0.07], [0.41, 0.05], [0.42, 0.0]];
  const profile: Array<[number, number]> =
    LOD.rank >= 3 ? fullProfile
    : LOD.rank === 2 ? [[0, 0.0], [0.07, 0.15], [0.2, 0.2], [0.33, 0.17], [0.42, 0.0]]
    : [[0, 0.04], [0.21, 0.18], [0.42, 0.0]];
  let prev: V3[] | undefined;
  profile.forEach(([o, t], j) => {
    const ring = offset(inner, o).map(([x, y]): V3 => F(sc + x, y, t + 0.02));
    if (prev) {
      // rising faces catch the light, falling ones (the grooves) are in shade
      const rising = t >= profile[j - 1]![1];
      const shade = rising ? 1.04 : 0.84;
      for (let i = 0; i < ring.length - 1; i++) face([prev[i]!, prev[i + 1]!, ring[i + 1]!, ring[i]!], FRAME.map((v) => v * shade) as V3, n);
    }
    path(ring, j === 0 || j === profile.length - 1 ? 0.45 : 0.16, false);
    prev = ring;
  });
  // the mouldings stand on low bases
  for (const side of [-1, 1]) box(F, sc + side * 1.9 - 0.27 * (side < 0 ? 1 : 0) - 0.02, sc + side * 1.9 + 0.27 * (side > 0 ? 1 : 0) + 0.02, 0.12, 0.55, 0, 0.26, FRAME, 0.35);
  // the lintel and the trapezoid window above it, its sides parallel to the frame's, barred
  box(F, sc - 1.05, sc + 1.05, 2.96, 3.06, 0, 0.07, FRAME, 0.35);
  const trap = [F(sc - 0.88, 3.06, 0.03), F(sc + 0.88, 3.06, 0.03), F(sc + 0.43, 3.6, 0.03), F(sc - 0.43, 3.6, 0.03)];
  pane(F, trap, 0.5, PANE.map((v, i) => v * 0.6 + INK[i]! * 0.4) as V3);
  if (LOD.rank >= 1) {
    const kStep = LOD.rank >= 2 ? 1 : 2;
    for (let k = -3; k <= 3; k += kStep) {
      const x0 = k * 0.22;
      line(F(sc + x0, 3.06, 0.04), F(sc + x0 * 0.5, 3.6, 0.04), 0.35);
    }
    for (const y of [3.24, 3.42]) {
      const hw = 0.88 - ((y - 3.06) / 0.54) * 0.45;
      line(F(sc - hw, y, 0.04), F(sc + hw, y, 0.04), 0.35);
    }
  }
  // the lean-to of red tiles on a dark timber eave with the rafter ends showing, between the buttresses
  const top = 6.55;
  const eave = 5.35;
  const out = 1.45;
  const TILE: V3 = SCHOOL_ROOF.map((v, i) => v * 0.93 + RUBRIC_HUE[i]! * 0.04) as V3;
  const TIMBER_D: V3 = DOOR.map((v) => v * 0.78) as V3;
  face([F(s0, top, 0), F(s1, top, 0), F(s1, eave, out), F(s0, eave, out)], TILE, [n[0], 1.2, n[2]]);
  face([F(s0, eave - 0.14, out - 0.1), F(s1, eave - 0.14, out - 0.1), F(s1, top - 0.45, 0), F(s0, top - 0.45, 0)], TIMBER_D, [n[0], -1, n[2]]);
  box(F, s0, s1, eave - 0.16, eave + 0.02, out - 0.16, out + 0.02, TIMBER_D, 0.45);
  box(F, s0, s1, top - 0.62, top - 0.45, 0, 0.18, TIMBER_D, 0.35);
  if (LOD.rank >= 1) {
    const rafterStep = LOD.rank >= 2 ? 0.48 : 0.96;
    for (let x = s0 + 0.25; x < s1 - 0.1; x += rafterStep) {
      bar(F(x, top - 0.5, 0.05), F(x, eave - 0.07, out - 0.08), 0.09, TIMBER_D, LOD.rank >= 2 ? 0.2 : 0);
    }
  }
  const tileRows = Math.round(8 * LOD.roofHatchScale);
  for (let k = 1; k < tileRows; k++) {
    const f = k / tileRows;
    line(F(s0, top + (eave - top) * f + 0.012, out * f), F(s1, top + (eave - top) * f + 0.012, out * f), 0.2);
  }
  if (LOD.rank >= 3) {
    for (let x = s0 + 0.22; x < s1; x += 0.22) {
      const k = Math.round((x - s0) / 0.22) % 2;
      for (let r = 0; r < 8; r++) {
        const f0 = r / 8;
        const f1 = (r + 1) / 8;
        const xx = x + (r % 2 === k ? 0.11 : 0);
        if (xx < s1) line(F(xx, top + (eave - top) * f0 + 0.012, out * f0), F(xx, top + (eave - top) * f1 + 0.012, out * f1), 0.08);
      }
    }
  }
  line(F(s0, top, 0.02), F(s1, top, 0.02), 0.45);
}

/** The narrow bay between the tower and the first buttress: a little pointed door, a barred round-headed window, a lancet. */
function narrowBay(F: Frame, sc: number) {
  const WOOD_DARK: V3 = [0.6, 0.55, 0.49];
  // the little door, boarded
  const door = pointed(F, sc, 0.8, 0.12, 1.22, 0.03);
  pane(F, door, 0.5, WOOD_DARK);
  for (let x = sc - 0.27; x < sc + 0.3; x += 0.27) line(F(x, 0.12, 0.04), F(x, 1.75, 0.04), 0.2);
  for (const y of [0.5, 1.3]) line(F(sc - 0.4, y, 0.04), F(sc + 0.4, y, 0.04), 0.3);
  archMoulding(F, sc, 0.8, 0.12, 1.22, [[0, 0.03], [0.08, 0.1], [0.15, 0.05]]);
  // the round-headed window with its grille
  const w = 1.05;
  const sill = 3.6;
  const spring = 4.95;
  const head = (o: number, t: number): V3[] => [
    F(sc - w / 2 - o, sill, t),
    ...Array.from({ length: 13 }, (_, i): V3 => {
      const a = Math.PI - (i / 12) * Math.PI;
      return F(sc + Math.cos(a) * (w / 2 + o), spring + Math.sin(a) * (w / 2 + o), t);
    }),
    F(sc + w / 2 + o, sill, t),
  ];
  pane(F, head(0, 0.04), 0.45, PANE.map((v, i) => v * 0.72 + INK[i]! * 0.28) as V3);
  path(head(0.16, 0.08), 0.35, false);
  for (let x = sc - w / 2 + 0.15; x < sc + w / 2; x += 0.15) {
    const yt = spring + Math.sqrt(Math.max(0, (w / 2) ** 2 - (x - sc) ** 2));
    line(F(x, sill, 0.07), F(x, yt, 0.07), 0.32);
  }
  for (let y = sill + 0.2; y < spring + w / 2; y += 0.2) {
    const dx = y > spring ? Math.sqrt(Math.max(0, (w / 2) ** 2 - (y - spring) ** 2)) : w / 2;
    line(F(sc - dx, y, 0.07), F(sc + dx, y, 0.07), 0.32);
  }
  box(F, sc - w / 2 - 0.2, sc + w / 2 + 0.2, sill - 0.14, sill, 0, 0.26, STONE, 0.3);
  // the lancet high up, two lights
  churchWindow(F, sc, 1.1, 11.6, 15.0, 2);
}

/** Black Church: visible south-west nave bays & tower + shadow-casting roof/spire volumes. */
function church() {
  // hall nave (OSM way 866090448), wall height 21 m, steep two-slope roof, ridge 42 m
  const SW: V2 = [-13.1, -3.0];
  const SE: V2 = [26.4, -15.9];
  const NE: V2 = [18.3, -40.3];
  const NW: V2 = [-21.2, -27.3];
  const nave: V2[] = [NW, [-16.3, -12.6], SW, SE, NE];
  const nc = centroid(nave);
  prism(nave, 0, 21, CH_STONE, 0.6, false);
  roof([SW, SE, NE, NW], 21, 42, 0, CH_ROOF, CH_STONE, 0.6, 0);

  // south side (towards the courtyard): only s ∈ [0, 17.5] can ever enter the camera frustum (+ ultrawide & parallax margin)
  const [S, LS] = wall(SW, SE, nc);
  const VIS_S = 17.5;
  churchAshlar(S, 0, LS, 0, 21, 17, CH_STONE, VIS_S);
  const axis = Math.atan2(-12.9, 39.5);
  const bs = [3.1, 10.9];
  for (const b of bs) {
    for (const [low, high, half, depth, nextDepth] of [
      [0, 6.5, 0.79, 2.65, 2.08], [7.28, 13.4, 0.68, 2.08, 1.44], [14.18, 19.3, 0.57, 1.44, 0.86],
    ] as const) {
      box(S, b - half, b + half, low, high, 0, depth, LIME, 0.32);
      const nose: Frame = (s, y, t) => S(b + s, y, depth + t);
      churchAshlar(nose, -half, half, low, high, Math.round(171 + b + high), LIME);
      for (const side of [-1, 1]) {
        const flank: Frame = (s, y, t) => S(b + side * (half + t), y, s);
        churchAshlar(flank, 0, depth, low, high, Math.round(505 + b + side + high), LIME, Infinity, true);
      }
      box(S, b - half - 0.055, b + half + 0.055, high - 0.16, high, 0, depth + 0.1, LIME, 0.3);
      box(S, b - half, b + half, high, high + 0.78, 0, nextDepth, LIME, 0.2);
      wedge(S, b - half, b + half, high, high + 0.78, nextDepth, depth, LIME, 0.32);
    }
    box(S, b - 0.92, b + 0.92, 0, 0.78, 0, 2.78, GRANITE, 0.34);
    {
      const lo = [S(b - 0.92, 0.78, 0), S(b - 0.92, 0.78, 2.78), S(b + 0.92, 0.78, 2.78), S(b + 0.92, 0.78, 0)];
      const hi = [S(b - 0.79, 0.98, 0), S(b - 0.79, 0.98, 2.65), S(b + 0.79, 0.98, 2.65), S(b + 0.79, 0.98, 0)];
      const ref = S(b, 0.4, 1.3);
      for (let k = 0; k < 3; k++) {
        faceRef([lo[k]!, lo[k + 1]!, hi[k + 1]!, hi[k]!], LIME, ref);
        line(lo[k + 1]!, hi[k + 1]!, 0.26);
      }
      path(lo, 0.3, false);
    }
    const pc = S(b, 0, 0.68);
    const rings: V2[] = [[19.9, 0.43], [21.0, 0.43], [21.12, 0.49], [21.28, 0.49], [23.6, 0.32], [23.72, 0.38], [23.86, 0.38], [26.7, 0]];
    stack([pc[0], pc[2]], axis, 4, rings, LIME, 0.39);
    for (let k = 0; k < 4; k++) {
      const a = axis + ((k + 0.5) * Math.PI) / 2;
      for (let y = 24.15; y < 26.4; y += 0.52) {
        const r = 0.38 * Math.SQRT2 * (1 - (y - 23.86) / (26.7 - 23.86));
        crocket([pc[0] + Math.cos(a) * r, y, pc[2] + Math.sin(a) * r], Math.cos(a), Math.sin(a));
      }
    }
    line([pc[0], 26.7, pc[2]], [pc[0], 27.15, pc[2]], 0.5);
    crocket([pc[0], 27.0, pc[2]], Math.cos(axis), Math.sin(axis));
    crocket([pc[0], 27.0, pc[2]], -Math.cos(axis), -Math.sin(axis));
  }
  // Buttresses 2 & 3 (s = 18.7, 26.5) are behind the camera right edge, but their tall shafts & pinnacles cast
  // shadows south-east onto the courtyard & Casa Parohială — emit plain shadow-only hulls (zero ashlar / lines).
  for (const b of [18.7, 26.5]) {
    box(S, b - 0.79, b + 0.79, 0, 6.5, 0, 2.65, LIME, 0);
    box(S, b - 0.68, b + 0.68, 6.5, 13.4, 0, 2.08, LIME, 0);
    box(S, b - 0.57, b + 0.57, 13.4, 19.9, 0, 1.44, LIME, 0);
    const pc = S(b, 0, 0.68);
    stack([pc[0], pc[2]], axis, 4, [[19.9, 0.46], [23.86, 0.38], [26.7, 0]], LIME, 0, false);
  }
  box(S, 0, 28, 19.94, 21.02, 0, 0.38, STONE, 0);
  box(S, 0, VIS_S, 19.94, 20.15, 0, 0.26, STONE, 0.36);
  if (LOD.rank >= 1) {
    const arcStep = LOD.rank >= 2 ? 0.56 : 1.12;
    for (let s = 0.35; s < VIS_S - 0.3; s += arcStep) {
      path([S(s - 0.24, 20.15, 0.08), S(s - 0.22, 20.42, 0.08), S(s - 0.12, 20.6, 0.08), S(s, 20.68, 0.08), S(s + 0.12, 20.6, 0.08), S(s + 0.22, 20.42, 0.08), S(s + 0.24, 20.15, 0.08)], 0.3, false);
    }
  }
  box(S, 0, VIS_S, 20.76, 21.02, 0, 0.38, STONE, 0.36);
  narrowBay(S, 1.15);
  box(S, 0.06, 0.18, 0, 20.0, 0.04, 0.16, CH_STONE.map((v) => v * 0.62) as V3, 0.3);
  {
    const sc = (bs[0]! + bs[1]!) / 2;
    churchWindow(S, sc, 3.3, 7.75, 15.85, 4);
    canopyPortal(S, sc, bs[0]! + 0.79, bs[1]! - 0.79);
  }

  // west front corner buttress & pinnacle (shadow caster only; faces away from courtyard)
  const [W] = wall(NW, [-16.3, -12.6], nc);
  box(W, 0, 1.5, 0, 18.5, 0, 2.2, STONE, 0);
  gablet(W, 0, 1.5, 18.5, 1.8, 0, 2.2, STONE, 0);
  {
    const wp = W(0.75, 0, 1.1);
    stack([wp[0], wp[2]], axis, 4, [[20.3, 0.5], [21.6, 0.5], [24.0, 0]], STONE, 0, false);
  }

  // tower (OSM way 1552524394): south face (i === 1) faces the courtyard; faces 2 & 3 only contribute buttress shadows
  const T: V2[] = [[-16.3, -12.6], [-13.1, -3.0], [-22.2, 0.1], [-25.4, -9.5]];
  const tc = centroid(T);
  const ang = Math.atan2(-12.9, 39.5);
  prism(T, 0, 37.3, CH_STONE, 0.44);
  stack(tc, ang, 4, [[37.3, 5.05], [37.6, 5.5], [38.3, 5.5]], STONE, 0, false);
  T.forEach((a, i) => {
    if (i === 0) return;
    const b = T[(i + 1) % 4]!;
    const [F, L] = wall(a, b, tc);
    if (i !== 1) {
      // west & north tower faces: unseen from courtyard, keep plain corner buttresses + gallery + pinnacles for shadow silhouette
      box(F, 1.25, L - 1.25, 20.72, 22.04, 0, 0.86, STONE, 0);
      for (const [s0, s1] of [[0, 1.3], [L - 1.3, L]] as const) {
        box(F, s0, s1, 0, 14, 0, 1.5, STONE, 0);
        wedge(F, s0, s1, 14, 15.2, 0.8, 1.5, STONE, 0);
        box(F, s0, s1, 14, 29, 0, 0.8, STONE, 0);
        wedge(F, s0, s1, 29, 30, 0, 0.8, STONE, 0);
        const pt = F((s0 + s1) / 2, 0, 0.42);
        stack([pt[0], pt[2]], ang, 4, [[30, 0.3], [31.4, 0.3], [31.5, 0.35], [31.6, 0.35], [33.6, 0]], STONE, 0, false);
      }
      return;
    }
    churchAshlar(F, 0, L, 0, 13.5, 43 + i, CH_STONE);
    courses(F, 0, L, 13.5, 37.3);
    for (const y of [3.8, 4.53, 17.8, 28.0]) box(F, 0, L, y - 0.14, y, 0, 0.2, STONE, 0.28);
    for (const [s0, s1] of [[0, 1.3], [L - 1.3, L]] as const) {
      box(F, s0, s1, 0, 14, 0, 1.5, STONE, 0.35);
      const towerPier: Frame = (s, y, t) => F(s, y, 1.5 + t);
      churchAshlar(towerPier, s0, s1, 0, 14, 907 + i, CH_STONE);
      for (const [edge, direction] of [[s0, -1], [s1, 1]] as const) {
        const flank: Frame = (s, y, t) => F(edge + direction * t, y, s);
        churchAshlar(flank, 0, 1.5, 0, 14, 787 + i + direction, CH_STONE, Infinity, true);
      }
      box(F, s0 - 0.09, s1 + 0.09, 0, 0.72, 0, 1.61, GRANITE, 0.31);
      wedge(F, s0, s1, 14, 15.2, 0.8, 1.5, STONE);
      box(F, s0, s1, 14, 29, 0, 0.8, STONE, 0.35);
      wedge(F, s0, s1, 29, 30, 0, 0.8, STONE);
      const pt = F((s0 + s1) / 2, 0, 0.42);
      stack([pt[0], pt[2]], ang, 4, [[30, 0.3], [31.4, 0.3], [31.5, 0.35], [31.6, 0.35], [33.6, 0]], STONE, 0.4);
      for (let k = 0; k < 4; k++) {
        const a3 = ang + ((k + 0.5) * Math.PI) / 2;
        for (const y of [31.95, 32.5, 33.05]) {
          const r = 0.35 * Math.SQRT2 * (1 - (y - 31.6) / 2.0);
          crocket([pt[0] + Math.cos(a3) * r, y, pt[2] + Math.sin(a3) * r], Math.cos(a3), Math.sin(a3), STONE, 0.8);
        }
      }
    }
    const m = L / 2;
    box(F, 1.3, L - 1.3, 20.72, 20.96, 0, 0.82, STONE, 0.4);
    if (LOD.rank >= 1) {
      for (let x = 1.6; x < L - 1.4; x += 0.75) wedge(F, x - 0.12, x + 0.12, 20.3, 20.72, 0.05, 0.6, STONE, 0.25);
    }
    box(F, 1.3, L - 1.3, 20.96, 21.92, 0.7, 0.8, STONE, 0.4);
    box(F, 1.25, L - 1.25, 21.92, 22.04, 0.66, 0.86, STONE, 0.35);
    if (LOD.rank >= 1) {
      const qPts = LOD.rank >= 3 ? 16 : 8;
      for (let x = 1.75; x < L - 1.5; x += 0.62) {
        pane(F, Array.from({ length: qPts }, (_, k): V3 => {
          const a2 = (k / qPts) * Math.PI * 2;
          const r = 0.2 * (0.78 + 0.22 * Math.cos(4 * a2));
          return F(x + Math.cos(a2) * r, 21.44 + Math.sin(a2) * r, 0.805);
        }), 0.35, CH_STONE.map((v) => v * 0.7) as V3);
      }
    }
    pane(F, pointed(F, m, 0.85, 29.3, 34.6, 0.06), 0.5, PANE.map((v, k) => v * 0.7 + INK[k]! * 0.3) as V3);
    archMoulding(F, m, 0.85, 29.3, 34.6, [[0, 0.06], [0.1, 0.18], [0.2, 0.3]]);
    if (LOD.rank >= 1) {
      for (let y = 29.7; y < 34.6; y += 0.38) line(F(m - 0.42, y, 0.08), F(m + 0.42, y, 0.08), 0.3);
    }
    // the south face: painted clock above the gallery
    const GOLD: V3 = [0.9, 0.81, 0.6];
    const RED: V3 = WALL.map((v, k) => v * 0.45 + RUBRIC_HUE[k]! * 0.55) as V3;
    const BLUE: V3 = [0.62, 0.66, 0.74];
    box(F, m - 2.15, m + 2.15, 22.35, 27.55, 0, 0.05, GOLD, 0.5);
    path(rect(F, m, 4.1, 22.45, 27.45, 0.055), 0.35);
    const discSegs = Math.max(12, LOD.roundSegs * 2 + 8);
    const disc = (r: number, t: number): V3[] => Array.from({ length: discSegs }, (_, k) => {
      const a2 = (k / discSegs) * Math.PI * 2;
      return F(m + Math.cos(a2) * r, 25.2 + Math.sin(a2) * r, t);
    });
    pane(F, disc(1.45, 0.06), 0.5, RED);
    pane(F, disc(1.12, 0.065), 0.4, WALL);
    pane(F, disc(0.35, 0.07), 0.3, RED);
    for (let k = 0; k < 12; k++) {
      const a2 = (k / 12) * Math.PI * 2;
      line(F(m + Math.cos(a2) * 1.15, 25.2 + Math.sin(a2) * 1.15, 0.075), F(m + Math.cos(a2) * 1.42, 25.2 + Math.sin(a2) * 1.42, 0.075), 0.6);
    }
    line(F(m, 25.2, 0.08), F(m + 0.1, 26.05, 0.08), 0.9);
    line(F(m, 25.2, 0.08), F(m - 0.55, 24.85, 0.08), 0.9);
    for (const [x, y, c] of [[-1.7, 25.9, BLUE], [1.7, 25.9, RED], [-1.7, 23.2, RED], [1.7, 23.2, BLUE]] as Array<[number, number, V3]>) {
      pane(F, [F(m + x - 0.22, y - 0.6, 0.06), F(m + x + 0.22, y - 0.6, 0.06), F(m + x + 0.14, y + 0.35, 0.06), F(m + x - 0.14, y + 0.35, 0.06)], 0.25, c);
      pane(F, Array.from({ length: 8 }, (_, k): V3 => F(m + x + Math.cos((k / 8) * Math.PI * 2) * 0.13, y + 0.52 + Math.sin((k / 8) * Math.PI * 2) * 0.14, 0.06)), 0.25, WALL);
    }
    for (const y of [22.75, 22.95]) line(F(m - 1.0, y, 0.06), F(m + 1.0, y, 0.06), 0.25);
    const nx = m + 0.4;
    pane(F, pointed(F, nx, 2.2, 8.2, 15.4, 0.02), 0.4, CH_STONE.map((v) => v * 0.82) as V3);
    archMoulding(F, nx, 2.2, 8.2, 15.4, [[0, 0.02], [0.12, 0.2], [0.24, 0.12], [0.36, 0.3]]);
    pane(F, pointed(F, nx, 1.3, 13.3, 15.6, 0.04), 0.45, PANE.map((v, k) => v * 0.7 + INK[k]! * 0.3) as V3);
    line(F(nx, 13.3, 0.06), F(nx, 15.9, 0.06), 0.4);
    gablet(F, nx - 0.62, nx + 0.62, 12.3, 0.85, 0.02, 0.36, STONE, 0.35);
    box(F, nx - 0.66, nx + 0.66, 12.1, 12.3, 0.02, 0.4, STONE, 0.3);
    for (const y of [12.55, 12.8, 13.0]) {
      crocket(F(nx - 0.62 + (y - 12.3) * 0.73, y, 0.36), -sub(F(1, 0, 0), F(0, 0, 0))[0]!, -sub(F(1, 0, 0), F(0, 0, 0))[2]!, STONE, 0.7);
      crocket(F(nx + 0.62 - (y - 12.3) * 0.73, y, 0.36), sub(F(1, 0, 0), F(0, 0, 0))[0]!, sub(F(1, 0, 0), F(0, 0, 0))[2]!, STONE, 0.7);
    }
    pane(F, pointed(F, nx, 0.7, 8.8, 10.9, 0.04), 0.45, PANE.map((v, k) => v * 0.7 + INK[k]! * 0.3) as V3);
    for (const [edge, dir] of [[0, -1], [L, 1]] as const) {
      for (let y = 6.2; y < 13.8; y += 0.62) {
        const p = F(edge + dir * 0.02, y, 1.48);
        const o = sub(F(edge + dir, 0, 1.48), F(edge, 0, 1.48));
        crocket(p, o[0]!, o[2]!, CH_STONE, 0.9);
      }
    }
    latticeWindow(F, m + 1.3, 1.25, 4.59, 6.0);
  });
  // flared two-stage baroque roof & spire to 65 m (casts shadow across courtyard; above camera frame)
  stack(
    tc,
    ang,
    4,
    [
      [38.3, 5.9], [40.2, 4.5], [44, 3.2], [44, 3.55], [44.7, 3.55], [44.7, 2.75], [47.4, 2.75], [47.4, 3.05], [49, 2.2],
      [52.6, 1.35], [52.6, 1.15], [54.9, 1.15], [54.9, 1.35], [56.5, 0.85], [63.4, 0],
    ],
    ROOF,
    HERO_CULL ? 0 : 0.36,
    !HERO_CULL,
  );
}

/**
 * Honterus statue (OSM node 3811038217): Harro Magnussen's bronze (1898, 2.5 m tall) pointing at the school, as
 * photographed (Street View, December 2026). Granite pedestal: a low slab with cut corners, the inscribed block, a step,
 * the shaft with HONTERUS 1498-1549 in front and a bronze relief on either side, the cornice and the bronze plinth.
 */
function statue() {
  const c: V2 = [-16.4, 1.5];
  // facing the court, turned -10° around its pedestal axis; +s is his right
  const a0 = (-10 * Math.PI) / 180;
  const d: V2 = [0.153 * Math.cos(a0) - 0.9882 * Math.sin(a0), 0.153 * Math.sin(a0) + 0.9882 * Math.cos(a0)];
  const r: V2 = [-d[1], d[0]];
  const P = frame(c, r, d);
  const PED: V3 = GRANITE.map((v) => v * 0.9) as V3;
  // the figure stands on the plinth at 3.0 m and is 2.5 m tall: its sculpting is in units of the old 2.41 m model
  const K = 2.5 / 2.41;
  const F: Frame = (s, y, t) => P(s * K, 3.0 + (y - 2.8) * K, t * K);
  // a prism through rings of one outline (corners in (s, t), scaled by k at height y); equal heights make a ledge
  const loft = (outline: V2[], rings: Array<[number, number]>, col: V3, al = 0.32) => {
    const at = (y: number, k: number) => outline.map(([s, t]): V3 => P(s * k, y, t * k));
    for (let j = 0; j < rings.length - 1; j++) {
      const [y0, k0] = rings[j]!;
      const [y1, k1] = rings[j + 1]!;
      const A = at(y0, k0);
      const B = at(y1, k1);
      const mid = P(0, (y0 + y1) / 2, 0);
      for (let i = 0; i < outline.length; i++) {
        const i2 = (i + 1) % outline.length;
        const q = [A[i]!, A[i2]!, B[i2]!, B[i]!];
        if (Math.abs(y1 - y0) < 1e-6) face(q, col, [0, k1 < k0 ? 1 : -1, 0]);
        else faceRef(q, col, mid);
        if (Math.abs(y1 - y0) > 1e-6) line(A[i]!, B[i]!, al * 0.7);
      }
      path(B, al);
    }
    path(at(...rings[0]!), al * 0.8);
    face(at(...rings[rings.length - 1]!), col, [0, 1, 0]);
  };
  const cut = (k: number): V2[] => [[1, 1 - k], [1 - k, 1], [k - 1, 1], [-1, 1 - k], [-1, k - 1], [k - 1, -1], [1 - k, -1], [1, k - 1]];
  const square: V2[] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  loft(cut(0.28), [[0, 1.66], [0.34, 1.74], [0.44, 1.78], [0.5, 1.76]], PED, 0.4);
  loft(square, [[0.5, 1.22], [1.05, 1.22], [1.1, 1.17]], PED);
  loft(square, [[1.1, 0.8], [1.25, 0.8], [1.25, 0.72], [1.31, 0.72], [1.38, 0.62], [1.4, 0.605]], PED);
  const half = (y: number) => 0.605 - ((y - 1.4) * 0.02) / 1.2; // the shaft narrows a little
  loft(square, [[1.4, 0.605], [2.6, 0.585], [2.63, 0.63], [2.72, 0.63], [2.75, 0.59]], PED);
  loft(cut(0.25), [[2.75, 0.56], [2.87, 0.56], [2.99, 0.47], [3.0, 0.46]], BRONZE, 0.34);
  // the inscription on the block, three lines too small to read from the court
  if (LOD.letteringMode === 'full') {
    [[0.97, 1.42], [0.82, 1.24], [0.66, 0.45]].forEach(([y, wd], k) => {
      let x = -wd! / 2;
      let n = 0;
      while (x < wd! / 2) {
        const gap = (k * 7 + n * 13) % 9 === 0 ? 0.05 : 0;
        x += gap;
        if (x < wd! / 2) line(P(-x, y!, 1.224), P(-x, y! + 0.05, 1.224), 0.16);
        x += 0.03;
        n++;
      }
    });
  }
  const patina = rgb(0x505054);
  const polished = rgb(0x676562);
  const cloth = rgb(0x3e4047);
  type Section = [side: number, height: number, front: number, width: number, depth: number];
  // An open angular range leaves the centre of the mantle open over the tunic.
  const sculpt = (sections: Section[], colour: V3, folds = 0, opening = 0, G: Frame = F) => {
    const sides = folds ? LOD.statueSides[0] : LOD.statueSides[1];
    let previous: V3[] = [];
    let lastCentre: V3 | undefined;
    for (const [s, y, t, w, depth] of sections) {
      const centre = G(s, y, t);
      const ring = Array.from({ length: sides + 1 }, (_, i) => {
        const a = Math.PI/2 + opening + i/sides * (2*Math.PI - 2*opening);
        const pleat = 1 + folds * (Math.cos(8*a + 0.7*y) + 0.35*Math.cos(5*a-y));
        return G(s + w*Math.cos(a)*pleat, y, t + depth*Math.sin(a)*pleat);
      });
      if (lastCentre) {
        const inside = avg3([centre,lastCentre]);
        for (let i=0; i<sides; i++)
          faceRef([previous[i]!,previous[i+1]!,ring[i+1]!,ring[i]!],colour,inside);
      } else if (!opening) face(ring.slice(0,-1),colour,[0,-1,0]);
      previous = ring;
      lastCentre = centre;
    }
    if (!opening) face(previous.slice(0,-1),colour,[0,1,0]);
  };

  // Shoes and stockings are visible beneath two different hem lengths.
  for (const side of [-1,1]) {
    const s = side * 0.17;
    const t = side * 0.045;
    sculpt([[s,2.80,t+0.07,0.12,0.215],[s,2.86,t+0.09,0.128,0.22],
      [s,2.94,t+0.02,0.09,0.14],[s,3.31,t,0.078,0.095]],cloth);
  }
  sculpt([[0,3.18,0,0.32,0.20],[0,3.48,0,0.31,0.21],[0,4.07,0,0.225,0.18],
    [0,4.47,0,0.30,0.21],[0,4.63,0,0.32,0.20],[0,4.71,0,0.14,0.13]],cloth,0.075);
  sculpt([[0,4.045,0,0.24,0.195],[0,4.12,0.01,0.25,0.20],[0,4.18,0,0.24,0.195]],patina);
  sculpt([[0,3.025,-0.035,0.385,0.29],[0,3.12,-0.045,0.39,0.29],
    [0,3.67,-0.06,0.35,0.25],[0,4.13,-0.04,0.31,0.235],
    [0,4.54,-0.01,0.39,0.255],[0,4.66,0,0.33,0.22],[0,4.74,0,0.14,0.13]],cloth,0.065,0.62);
  for (const side of [-1,1]) {
    sculpt([[side*0.236,3.04,0.16,0.065,0.066],[side*0.228,3.15,0.18,0.076,0.072],
      [side*0.20,3.7,0.16,0.077,0.07],[side*0.17,4.15,0.18,0.072,0.07],
      [side*0.205,4.53,0.19,0.096,0.088],[side*0.19,4.65,0.15,0.096,0.085],
      [side*0.095,4.74,0.087,0.073,0.065]],patina,0.16);
  }
  // Shallow chased curls catch the light along the fur lining.
  if (LOD.statueCurlsStep > 0) {
    for (const side of [-1,1]) {
      for (let i=0; i<35; i += LOD.statueCurlsStep) {
        const t = i/34, y = 3.09 + t*1.52;
        const x = side*(0.223 - 0.045*Math.sin(t*Math.PI));
        const z = 0.246 + 0.015*Math.cos(t*2*Math.PI);
        const curl = [F(x-0.032,y+0.034,z-0.018), F(x+0.006,y+0.02,z+0.012),
          F(x+0.024,y+0.005,z+0.017), F(x+0.014,y-0.012,z+0.001)];
        face(curl,patina,[0,1,0]);
        path(curl,0.42,false);
      }
    }
  }
  if (LOD.rank >= 2) {
    for (let i=0;i<7;i++) {
      const y = 4.22 + 0.057*i;
      sculpt([[0.045,y,0.208,0.017,0.016],[0.045,y+0.014,0.218,0.023,0.023],
        [0.045,y+0.03,0.207,0.016,0.014]],polished);
    }
  }
  // The head turns a little to his right, along the pointing arm.
  const turn = (20 * Math.PI) / 180;
  const Fh: Frame = (s, y, t) => F(s * Math.cos(turn) + t * Math.sin(turn), y, -s * Math.sin(turn) + t * Math.cos(turn));
  const sculptH = (sections: Section[], colour: V3, folds = 0) => sculpt(sections, colour, folds, 0, Fh);
  // Cheeks, projecting brow, swept moustache and the two lobes of the beard.
  sculptH([[0,4.71,0,0.11,0.105],[0,4.85,0.02,0.145,0.15],
    [0,4.97,0.025,0.16,0.157],[0,5.08,0.012,0.158,0.15]],patina);
  for (const side of [-1,1]) {
    sculptH([[side*0.10,4.655,0.18,0.028,0.032],[side*0.077,4.725,0.20,0.087,0.064],
      [side*0.088,4.81,0.158,0.091,0.08],[side*0.104,4.91,0.105,0.052,0.055]],patina,0.17);
    sculptH([[side*0.096,4.79,0.209,0.015,0.018],[side*0.066,4.84,0.207,0.057,0.037],
      [side*0.028,4.883,0.187,0.041,0.034]],polished);
    const eye = side*0.076;
    const orbit = [Fh(eye-0.047,4.946,0.166),Fh(eye,4.963,0.181),
      Fh(eye+0.047,4.951,0.154),Fh(eye,4.934,0.17)];
    face(orbit,BRONZE,outOf(F));
    path(orbit.slice(0,3),0.65,false);
    sculptH([[side*0.093,4.882,0.124,0.049,0.032],[side*0.096,4.92,0.141,0.052,0.035],
      [side*0.094,4.939,0.135,0.041,0.025]],patina);
    sculptH([[side*0.079,4.973,0.153,0.065,0.035],[side*0.064,4.999,0.153,0.066,0.034]],patina);
  }
  sculptH([[0,4.877,0.18,0.046,0.037],[0,4.902,0.199,0.042,0.056],
    [0,4.966,0.171,0.029,0.033],[0,4.994,0.156,0.026,0.03]],polished);
  sculptH([[0,5.02,0,0.169,0.164],[0,5.052,0,0.184,0.177],
    [0,5.17,-0.014,0.182,0.171],[0,5.21,-0.017,0.158,0.15]],cloth);

  // The right arm points at the school: straight out from the shoulder, forward and to his right, a little raised,
  // so that the index finger is at the height of his eyes. The wide sleeve hangs from it like a bag down to his
  // waist and is trimmed with fur at the cuff, out of which the pointing hand comes.
  {
    const yaw = (25 * Math.PI) / 180;
    const pitch = (18 * Math.PI) / 180;
    const dir: V3 = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    const across: V3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const S0: V3 = [0.25, 4.6, 0.02];
    // a ring across the arm, in a vertical plane: half-width wd, rt above the axis and rb below it; `bag`
    // narrows the lower half the way hanging cloth gathers
    const armSegs = LOD.rank >= 3 ? 18 : LOD.rank === 2 ? 12 : LOD.rank === 1 ? 8 : 6;
    const ring = (p: number, wd: number, rt: number, rb: number, bag = 0.45, lift = 0): V3[] =>
      Array.from({ length: armSegs }, (_, i) => {
        const a = (i / armSegs) * Math.PI * 2;
        const up = Math.sin(a);
        const x = wd * Math.cos(a) * (up < 0 ? 1 + bag * up : 1);
        const y = (up > 0 ? rt : rb) * up + lift;
        return F(S0[0] + dir[0] * p + across[0] * x, S0[1] + dir[1] * p + y, S0[2] + dir[2] * p + across[2] * x);
      });
    const skin = (rings: V3[][], col: V3) => {
      for (let j = 0; j < rings.length - 1; j++) {
        const A = rings[j]!;
        const B = rings[j + 1]!;
        const ref = avg3([...A, ...B]);
        for (let i = 0; i < A.length; i++) {
          const i2 = (i + 1) % A.length;
          faceRef([A[i]!, A[i2]!, B[i2]!, B[i]!], col, ref);
        }
      }
    };
    const L = 0.62;
    const sleeve = [ring(0, 0.13, 0.12, 0.13), ring(0.15, 0.14, 0.1, 0.24), ring(0.32, 0.15, 0.095, 0.37), ring(0.5, 0.155, 0.095, 0.46), ring(L, 0.16, 0.1, 0.52)];
    skin(sleeve, cloth);
    if (LOD.rank >= 2) for (const k of [2, 3]) path(sleeve[k]!.slice(Math.floor(armSegs * 0.66), Math.floor(armSegs * 0.89)), 0.3, false);
    // the fur cuff, and the dark inside of the sleeve
    // only its upper part is open, round the wrist; below, the bag is closed behind the fur
    const cuffIn = ring(L, 0.16, 0.1, 0.52);
    const cuffOut = ring(L + 0.055, 0.19, 0.13, 0.56);
    const rim = ring(L + 0.06, 0.135, 0.085, 0.49);
    const mouth = ring(L + 0.045, 0.1, 0.065, 0.2, 0);
    skin([cuffIn, cuffOut], patina);
    skin([cuffOut, rim], patina);
    skin([rim, mouth], cloth);
    face(mouth, cloth.map((v) => v * 0.55) as V3, F(dir[0], dir[1], dir[2]).map((v, i) => v - F(0, 0, 0)[i]!) as V3);
    path(cuffOut, 0.42);
    if (LOD.rank >= 1) path(rim, 0.25);
    // shallow curls along the fur
    if (LOD.statueCurlsStep > 0) {
      for (let i = 0; i < armSegs; i += LOD.statueCurlsStep) {
        const p = cuffOut[i]!;
        const q = rim[i]!;
        const m = avg3([p, q]);
        line(m, avg3([m, q]), 0.2);
      }
    }
    // the hand, its index finger and thumb
    const hand = [ring(L - 0.02, 0.045, 0.045, 0.045, 0), ring(L + 0.06, 0.06, 0.05, 0.05, 0), ring(L + 0.12, 0.055, 0.045, 0.04, 0), ring(L + 0.16, 0.034, 0.028, 0.025, 0)];
    skin(hand, patina);
    face(hand[3]!, patina, F(dir[0], dir[1], dir[2]).map((v, i) => v - F(0, 0, 0)[i]!) as V3);
    const finger = [ring(L + 0.13, 0.021, 0.02, 0.02, 0, 0.015), ring(L + 0.245, 0.016, 0.016, 0.016, 0, 0.02)];
    skin(finger, polished);
    face(finger[1]!, polished, F(dir[0], dir[1], dir[2]).map((v, i) => v - F(0, 0, 0)[i]!) as V3);
    path(finger[1]!, 0.4);
    path(hand[1]!, 0.3);
  }
  // The book hangs vertically from the left hand, away from the hem.
  sculpt([[-0.405,3.99,0.235,0.113,0.12],[-0.444,4.07,0.20,0.15,0.16],
    [-0.433,4.26,0.105,0.145,0.16],[-0.38,4.51,0,0.175,0.19],
    [-0.31,4.63,-0.015,0.155,0.155]],cloth,0.08);
  sculpt([[-0.422,3.942,0.30,0.059,0.086],[-0.423,4.015,0.265,0.082,0.11],
    [-0.419,4.067,0.24,0.091,0.099]],patina);
  for (const side of [-1,1]) {
    const page = (u: number, y: number, offset = 0) =>
      F(-0.44+side*0.25*u,y-0.045*u,0.385-0.11*u+0.032*Math.sin(Math.PI*u)+offset);
    const top = 3.975, bottom = 3.65;
    const pSteps = LOD.rank >= 2 ? 5 : 2;
    for (let i=0; i<pSteps; i++) {
      const u=i/pSteps, v=(i+1)/pSteps;
      face([page(u,bottom),page(v,bottom),page(v,top),page(u,top)],polished,outOf(F));
      face([page(u,top),page(v,top),page(v,top,-0.035),page(u,top,-0.035)],patina,[0,1,0]);
      face([page(u,bottom,-0.035),page(v,bottom,-0.035),page(v,top,-0.035),page(u,top,-0.035)],cloth,sub(F(0,0,0),F(0,0,1)));
      face([page(u,bottom),page(v,bottom),page(v,bottom,-0.035),page(u,bottom,-0.035)],patina,[0,-1,0]);
    }
    faceRef([page(1,bottom),page(1,top),page(1,top,-0.035),page(1,bottom,-0.035)],patina,page(0,bottom));
    if (LOD.rank >= 2) {
      for (const y of [3.74,3.775,3.85,3.885]) path([page(0.13,y,0.004),page(0.51,y,0.004),page(0.86,y,0.004)],0.39,false);
    }
  }
  // Stroke lettering on the granite follows the front inscription.
  const letters: Record<string,string[]> = {
    H:['06 00','03 43','46 40'], O:['10 30 41 45 36 16 05 01 10'],
    N:['00 06 40 46'], T:['06 46','26 20'], E:['46 06 00 40','03 33'],
    R:['00 06 36 45 44 33 03','23 40'], U:['06 01 10 30 41 46'],
    S:['45 36 16 05 04 13 33 42 41 30 10 01'],
    '1':['14 26 20','10 30'], '4':['36 02 42','36 30'], '9':['03 13 33 44 45 36 16 05 04 13','44 41 30 10'],
    '8':['13 04 05 16 36 45 44 33 13 02 01 10 30 41 42 33'], '5':['46 06 03 33 42 41 30 10 01'],
    '-':['13 33'],
  };
  const engrave = (word: string, y: number, ux: number, uy: number) => {
    const left = -((word.length * 6 - 2) * ux) / 2;
    [...word].forEach((letter, i) => {
      for (const stroke of letters[letter]!) {
        const points = stroke.split(' ').map((point) => {
          const h = y + Number(point[1]) * uy;
          // P's first axis follows the statue's right, the viewer's left.
          return P(-(left + (i * 6 + Number(point[0])) * ux), h, half(h) + 0.004);
        });
        path(points, 0.68, false);
      }
    });
  };
  if (LOD.letteringMode !== 'none') {
    engrave('HONTERUS', 1.945, 0.0146, 0.025);
    if (LOD.letteringMode === 'full') engrave('1498-1549', 1.73, 0.0112, 0.0167);
  }
  // the two bronze reliefs on the sides of the shaft (the school and its printing press): figures in low relief
  for (const side of [-1, 1]) {
    const R: Frame = (u, y, t) => P(side * (half(y) + t), y, u);
    box(R, -0.43, 0.43, 1.76, 2.48, 0.003, 0.03, BRONZE, 0.37);
    if (LOD.statueReliefs === 'none') continue;
    path(rect(R, 0, 0.8, 1.8, 2.44, 0.032), 0.55);
    if (LOD.statueReliefs !== 'full') continue;
    const raise = (pts: V2[], tone: V3) => {
      const front = pts.map(([u, y]): V3 => R(u, y, 0.046));
      face(front, tone, outOf(R));
      path(front, 0.45);
    };
    const figure = (u: number, y0: number, h: number, seated: boolean) => {
      if (seated)
        raise([[u - 0.09, y0], [u + 0.1, y0], [u + 0.1, y0 + 0.16], [u + 0.04, y0 + 0.19], [u + 0.05, y0 + 0.4], [u - 0.06, y0 + 0.4], [u - 0.08, y0 + 0.2]], patina);
      else raise([[u - 0.07, y0], [u + 0.07, y0], [u + 0.055, y0 + h * 0.76], [u - 0.055, y0 + h * 0.76]], patina);
      const hy = y0 + (seated ? 0.47 : h * 0.86);
      raise(Array.from({ length: 8 }, (_, i): V2 => [u + Math.cos((i / 8) * Math.PI * 2) * 0.045, hy + Math.sin((i / 8) * Math.PI * 2) * 0.05]), patina);
    };
    figure(-0.26 * side, 1.86, 0.5, true);
    figure(-0.02 * side, 1.86, 0.5, false);
    figure(0.16 * side, 1.86, 0.46, false);
    raise([[0.25 * side - 0.08, 1.86], [0.25 * side + 0.08, 1.86], [0.25 * side + 0.08, 2.1], [0.25 * side - 0.08, 2.1]], polished);
  }
}

/**
 * Round the statue: the granite setts between the tower's buttresses, edged by a darker kerb, the stone ledge along
 * the foot of the wall and the white notice boards on the two buttresses (they keep square to the tower).
 */
function statueSurround() {
  const o: V2 = [-13.1, -3.0];
  const a: V2 = [-0.94659, 0.32246];
  const n: V2 = [0.32246, 0.94659];
  const W = frame(o, a, n); // s along the tower's south face from its east corner, t out into the court
  const SETT: V3 = GRANITE.map((v) => v * 0.86) as V3;
  const KERB: V3 = GRANITE.map((v) => v * 0.74) as V3;
  // the ledge: two courses of stone along the wall between the buttresses
  box(W, 1.3, 8.31, 0, 0.32, 0, 0.44, GRANITE.map((v) => v * 0.9) as V3, 0.3);
  box(W, 1.3, 8.31, 0.32, 0.56, 0, 0.27, GRANITE.map((v) => v * 0.93) as V3, 0.3);
  wedge(W, 1.3, 8.31, 0.56, 0.64, 0.08, 0.27, GRANITE.map((v) => v * 0.93) as V3, 0.25);
  for (let s = 1.3 + 0.9; s < 8.3; s += 0.9 + ((s * 7) % 3) * 0.15) line(W(s, 0, 0.445), W(s, 0.32, 0.445), 0.2);
  // the setts, inside the kerb
  const rim: V2[] = [[1.3, 1.62], [1.5, 4.6], [3.2, 6.0], [6.0, 6.0], [7.7, 4.6], [8.31, 1.62]];
  const area: V2[] = [[1.3, 0.44], [8.31, 0.44], ...[...rim].reverse()];
  face(area.map(([s, t]): V3 => W(s, 0.02, t)), SETT, [0, 1, 0]);
  const inside = (s: number, t: number, m: number) =>
    area.every(([s0, t0], i) => {
      const [s1, t1] = area[(i + 1) % area.length]!;
      const ex = s1 - s0;
      const et = t1 - t0;
      const l = Math.hypot(ex, et);
      return ((s - s0) * et - (t - t0) * ex) / l <= -m;
    });
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sc = 4.575;
  const tc = 3.196;
  if (LOD.statueSettStep > 0) {
    const stp = LOD.statueSettStep;
    const sizeMul = stp / 0.15;
    for (let t = 0.52; t < 6.0; t += stp) {
      for (let s = 1.35 + rnd() * 0.12; s < 8.3; s += (0.13 + rnd() * 0.05) * sizeMul) {
        if (!inside(s, t, 0.2) || Math.hypot(s - sc, t - tc) < 1.6) continue;
        const w2 = (0.05 + rnd() * 0.015) * sizeMul;
        const h2 = (0.05 + rnd() * 0.012) * sizeMul;
        const tone = 0.95 + rnd() * 0.07;
        const j = () => (rnd() - 0.5) * 0.02;
        face([W(s - w2 + j(), 0.026, t - h2 + j()), W(s + w2 + j(), 0.026, t - h2 + j()), W(s + w2 + j(), 0.026, t + h2 + j()), W(s - w2 + j(), 0.026, t + h2 + j())], SETT.map((v) => v * tone) as V3, [0, 1, 0]);
      }
    }
  }
  // the kerb, a band of darker granite along the open sides
  for (let i = 0; i < rim.length - 1; i++) {
    const [s0, t0] = rim[i]!;
    const [s1, t1] = rim[i + 1]!;
    const l = Math.hypot(s1 - s0, t1 - t0);
    // inward normal (towards the statue)
    let ns = -(t1 - t0) / l;
    let nt = (s1 - s0) / l;
    if (ns * (sc - s0) + nt * (tc - t0) < 0) {
      ns = -ns;
      nt = -nt;
    }
    const q = [W(s0, 0.035, t0), W(s1, 0.035, t1), W(s1 + ns * 0.16, 0.035, t1 + nt * 0.16), W(s0 + ns * 0.16, 0.035, t0 + nt * 0.16)];
    face(q, KERB, [0, 1, 0]);
    line(q[0]!, q[1]!, 0.32);
    line(q[3]!, q[2]!, 0.18);
    for (let k = 1; k < Math.floor(l / 0.62); k++) {
      const f = k / Math.floor(l / 0.62);
      const ps = s0 + (s1 - s0) * f;
      const pt = t0 + (t1 - t0) * f;
      line(W(ps, 0.036, pt), W(ps + ns * 0.16, 0.036, pt + nt * 0.16), 0.16);
    }
  }
  // the notice boards on the buttresses' fronts
  for (const s of [0.65, 8.96]) {
    const B: Frame = (u, y, t) => W(s + u, y, 1.5 + t);
    box(B, -0.21, 0.21, 2.45, 3.01, 0, 0.025, WALL, 0.45);
    for (let y = 2.62; y < 2.92; y += 0.06) line(B(-0.15, y, 0.027), B(0.15, y, 0.027), 0.12);
  }
}

/** Stepped plaster reveal, timber casements, transom and projecting sill. */
function casement(F: Frame, s: number, w: number, bottom: number, top: number) {
  if (LOD.windowDetail === 'flat') {
    pane(F, rect(F, s, w, bottom, top, 0.04), 0.36);
    const transom = top - (top - bottom) * 0.32;
    line(F(s, bottom, 0.05), F(s, top, 0.05), 0.2);
    line(F(s - w / 2, transom, 0.05), F(s + w / 2, transom, 0.05), 0.2);
    return;
  }
  pane(F, rect(F, s, w + 0.24, bottom - 0.1, top + 0.13, 0.06), 0.24, STONE);
  pane(F, rect(F, s, w, bottom, top, 0.08), 0.42);
  const transom = top - (top - bottom) * 0.32;
  if (LOD.windowDetail === 'simplified') {
    line(F(s, bottom, 0.09), F(s, top, 0.09), 0.2);
    line(F(s - w / 2, transom, 0.09), F(s + w / 2, transom, 0.09), 0.2);
    return;
  }
  pane(F, rect(F, s, 0.055, bottom, top, 0.10), 0.13, WALL);
  pane(F, rect(F, s, w, transom - 0.025, transom + 0.025, 0.105), 0.13, WALL);
  box(F, s-w/2-0.16, s+w/2+0.16, bottom-0.13, bottom-0.03, 0, 0.22, STONE, 0.22);
}

// ───────────── the school: buildings B (Curtea Honterus 3) and C (nr. 5) ─────────────
// Measured on street photographs (Google Street View, December 2026): bays, storey heights and mouldings.

/** C's brown timber windows, doors and gate, muted into the paper palette */
const WOOD = rgb(0xcab9a3);
/** glazing and dark openings, seen behind the reveals */
const GLASS: V3 = PANE.map((v, i) => v * 0.76 + INK[i]! * 0.24) as V3;
/** B's rusticated ground floor, a shade deeper than its plaster */
const RUSTIC: V3 = WALL.map((v, i) => (v + STONE[i]!) / 2) as V3;

/** A rectangular or round-headed opening in a wall, in frame coordinates; an arch's crown is y1. */
type Hole = { s0: number; s1: number; y0: number; y1: number; arch?: boolean };
/** An area the engraved joints stop at (window surrounds, portals, signs). */
type Zone = [number, number, number, number];

const hole = (sc: number, w: number, y0: number, y1: number, arch = false): Hole => ({ s0: sc - w / 2, s1: sc + w / 2, y0, y1, arch });

/** The outline of an opening at depth t (round heads with `seg` segments). */
function outline(F: Frame, h: Hole, t: number, grow = 0, seg = LOD.roundSegs): V3[] {
  const s0 = h.s0 - grow;
  const s1 = h.s1 + grow;
  if (!h.arch) return [F(s0, h.y0, t), F(s1, h.y0, t), F(s1, h.y1 + grow, t), F(s0, h.y1 + grow, t)];
  const r = (h.s1 - h.s0) / 2;
  const sc = (h.s0 + h.s1) / 2;
  const spring = h.y1 - r;
  const P: V3[] = [F(s0, h.y0, t), F(s1, h.y0, t)];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI;
    P.push(F(sc + Math.cos(a) * (r + grow), spring + Math.sin(a) * (r + grow), t));
  }
  return P;
}

/** The wall plane (t = 0) over [s0,s1]×[y0,y1] with the holes left open; round heads keep their spandrels. */
function holedWall(F: Frame, s0: number, s1: number, y0: number, y1: number, holes: Hole[], col: V3) {
  const n = outOf(F);
  const hs = holes.filter((h) => h.s1 > s0 && h.s0 < s1 && h.y1 > y0 && h.y0 < y1);
  const cuts = (vals: number[], lo: number, hi: number) => [...new Set([lo, hi, ...vals.filter((v) => v > lo && v < hi)])].sort((a, b) => a - b);
  const xs = cuts(hs.flatMap((h) => [h.s0, h.s1]), s0, s1);
  const ys = cuts(hs.flatMap((h) => [h.y0, h.y1]), y0, y1);
  const open = (s: number, y: number) => hs.some((h) => s > h.s0 && s < h.s1 && y > h.y0 && y < h.y1);
  for (let j = 0; j < ys.length - 1; j++) {
    const ya = ys[j]!;
    const yb = ys[j + 1]!;
    let start = -1;
    for (let i = 0; i < xs.length - 1; i++) {
      const vacant = !open((xs[i]! + xs[i + 1]!) / 2, (ya + yb) / 2);
      if (vacant && start < 0) start = i;
      const last = i === xs.length - 2;
      if (start >= 0 && (!vacant || last)) {
        const a = xs[start]!;
        const b = vacant ? xs[i + 1]! : xs[i]!;
        face([F(a, ya, 0), F(b, ya, 0), F(b, yb, 0), F(a, yb, 0)], col, n);
        start = -1;
      }
    }
  }
  for (const h of hs) {
    if (!h.arch) continue;
    const arc = outline(F, h, 0).slice(2);
    for (let i = 0; i < arc.length - 1; i++) {
      const a = arc[i]!;
      const b = arc[i + 1]!;
      face([a, b, [b[0], h.y1, b[2]], [a[0], h.y1, a[2]]], col, n);
    }
  }
}

/** The reveal of an opening, from the face t0 back to t1 (t1 < t0), with its edge inked. */
function reveal(F: Frame, h: Hole, t0: number, t1: number, col: V3 = STONE, al = 0.36) {
  if (LOD.windowDetail === 'flat' && !h.arch && h.s1 - h.s0 < 1.4) {
    path(outline(F, h, 0.012), al);
    return;
  }
  const A = outline(F, h, t0);
  const B = outline(F, h, t1);
  const c = avg3(B);
  A.forEach((v, i) => {
    const j = (i + 1) % A.length;
    const q = [v, A[j]!, B[j]!, B[i]!];
    face(q, col, sub(c, avg3(q)));
  });
  path(A, al);
}

/** A flat raised frame of width w and relief d around an opening (jambs and head; `sill` adds the bottom). */
function surround(F: Frame, h: Hole, w: number, d: number, col: V3 = STONE, sill = false, al = 0.34) {
  const I = outline(F, h, d);
  const O = outline(F, h, d, w);
  const closed = sill && !h.arch;
  if (closed) {
    O[0] = F(h.s0 - w, h.y0 - w, d);
    O[1] = F(h.s1 + w, h.y0 - w, d);
  }
  if (LOD.windowDetail === 'flat' && !h.arch && h.s1 - h.s0 < 1.4) {
    path(closed ? O : [...O.slice(1), O[0]!], al * 0.85, closed);
    return;
  }
  const n = outOf(F);
  const emitSideReturns = LOD.windowDetail === 'full' || LOD.windowDetail === 'no-bars' || h.arch;
  const dv = sub(F(0, 0, d), F(0, 0, 0));
  const centre = avg3(I);
  for (let i = closed ? 0 : 1; i < I.length; i++) {
    const j = (i + 1) % I.length;
    face([I[i]!, I[j]!, O[j]!, O[i]!], col, n);
    if (emitSideReturns) {
      const q = [O[i]!, O[j]!, sub(O[j]!, dv), sub(O[i]!, dv)];
      face(q, col, sub(avg3(q), centre));
    }
  }
  path(closed ? O : [...O.slice(1), O[0]!], al, closed);
}

/** Glass set back in an opening, with its sash: stiles, mullion and transom, panes inked. */
function sash(F: Frame, h: Hole, t: number, col: V3, transom = 0.7, bars = true) {
  if (LOD.windowDetail === 'flat') {
    const gt = !h.arch && h.s1 - h.s0 < 1.4 ? -0.02 : t;
    const grow = !h.arch && h.s1 - h.s0 < 1.4 ? 0.06 : 0;
    face(outline(F, h, gt, grow), GLASS, outOf(F));
    const sc = (h.s0 + h.s1) / 2;
    const yT = h.y0 + (h.y1 - h.y0) * transom;
    line(F(sc, h.y0, gt + 0.025), F(sc, h.y1, gt + 0.025), 0.26);
    line(F(h.s0, yT, gt + 0.025), F(h.s1, yT, gt + 0.025), 0.26);
    return;
  }
  pane(F, outline(F, h, t), 0.3, GLASS);
  const sc = (h.s0 + h.s1) / 2;
  const yT = h.y0 + (h.y1 - h.y0) * transom;
  if (LOD.windowDetail === 'simplified') {
    const n = outOf(F);
    const ft = t + 0.03;
    const m = 0.045;
    face([F(sc - m, h.y0, ft), F(sc + m, h.y0, ft), F(sc + m, h.y1, ft), F(sc - m, h.y1, ft)], col, n);
    face([F(h.s0, yT - m, ft), F(h.s1, yT - m, ft), F(h.s1, yT + m, ft), F(h.s0, yT + m, ft)], col, n);
    line(F(sc, h.y0, ft + 0.004), F(sc, h.y1, ft + 0.004), 0.24);
    line(F(h.s0, yT, ft + 0.004), F(h.s1, yT, ft + 0.004), 0.24);
    return;
  }
  const n = outOf(F);
  const k = 0.075;
  const m = 0.045;
  const ft = t + 0.04;
  const strip = (s0: number, s1: number, y0: number, y1: number) => face([F(s0, y0, ft), F(s1, y0, ft), F(s1, y1, ft), F(s0, y1, ft)], col, n);
  strip(h.s0, h.s1, h.y0, h.y0 + k);
  strip(h.s0, h.s1, h.y1 - k, h.y1);
  strip(h.s0, h.s0 + k, h.y0, h.y1);
  strip(h.s1 - k, h.s1, h.y0, h.y1);
  strip(sc - m, sc + m, h.y0, h.y1);
  strip(h.s0, h.s1, yT - m, yT + m);
  const lights: Array<[number, number, number, number]> = [
    [h.s0 + k, sc - m, h.y0 + k, yT - m],
    [sc + m, h.s1 - k, h.y0 + k, yT - m],
    [h.s0 + k, sc - m, yT + m, h.y1 - k],
    [sc + m, h.s1 - k, yT + m, h.y1 - k],
  ];
  for (const [a, b, c, d] of lights) path([F(a, c, ft + 0.002), F(b, c, ft + 0.002), F(b, d, ft + 0.002), F(a, d, ft + 0.002)], 0.26);
  if (bars && LOD.windowDetail === 'full') for (const [a, b] of [[h.s0 + k, sc - m], [sc + m, h.s1 - k]] as const) line(F(a, (h.y0 + yT) / 2, ft + 0.002), F(b, (h.y0 + yT) / 2, ft + 0.002), 0.2);
}

/** Box on a wall: lifted off the plane with its buried back quad omitted. */
const on = (F: Frame, s0: number, s1: number, y0: number, y1: number, d: number, col: V3 = STONE, al = 0.3) =>
  box(F, s0, s1, y0, y1, 0.004, d, col, al, false);

/** Engraved horizontal joint at height y, broken where a zone covers it. */
function joint(F: Frame, y: number, s0: number, s1: number, zones: Zone[], al: number, t = 0.012) {
  if (LOD.facadeOrnament === 'none') return;
  const cut = zones.filter((z) => y > z[2] && y < z[3]).map((z) => [Math.max(s0, z[0]), Math.min(s1, z[1])] as const).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  let x = s0;
  for (const [a, b] of cut) {
    if (a > x) line(F(x, y, t), F(a, y, t), al);
    x = Math.max(x, b);
  }
  if (x < s1) line(F(x, y, t), F(s1, y, t), al);
}
const free = (zones: Zone[], s: number, y0: number, y1: number) => !zones.some((z) => s > z[0] && s < z[1] && y1 > z[2] && y0 < z[3]);

/** A small relief ornament (rosette and two scrolls) engraved on a panel centred at (sc, y). */
function relief(F: Frame, sc: number, y: number, w: number, h: number, t: number, al = 0.2) {
  if (LOD.facadeOrnament === 'minimal' || LOD.facadeOrnament === 'none') return;
  const rPts = LOD.facadeOrnament === 'full' ? 10 : 6;
  const sPts = LOD.facadeOrnament === 'full' ? 14 : 7;
  path(Array.from({ length: rPts }, (_, i): V3 => F(sc + Math.cos((i / rPts) * Math.PI * 2) * h * 0.22, y + Math.sin((i / rPts) * Math.PI * 2) * h * 0.22, t)), al);
  for (const side of [-1, 1]) {
    path(Array.from({ length: sPts }, (_, i): V3 => {
      const u = i / (sPts - 1);
      return F(sc + side * (h * 0.3 + u * (w / 2 - h * 0.35)), y + Math.sin(u * Math.PI * 2) * h * 0.32 * (1 - u * 0.5), t);
    }), al, false);
  }
}

/** Wall-mounted lantern on a bracket, the lamp hanging `reach` out along `dir`: paper like the walls, inked. */
function lantern(origin: V2, dir: V2, y: number, reach = 0.62) {
  const tip: V2 = [origin[0] + dir[0] * reach, origin[1] + dir[1] * reach];
  line([origin[0], y, origin[1]], [tip[0], y + 0.14, tip[1]], 0.5);
  line([origin[0], y - 0.28, origin[1]], [tip[0], y + 0.06, tip[1]], 0.38);
  stack(tip, 0, 4, [[y + 0.14, 0.06], [y + 0.24, 0.2], [y + 0.62, 0.24], [y + 0.78, 0.06], [y + 0.88, 0]], WALL, 0.46);
  line([tip[0], y + 0.24, tip[1]], [tip[0], y + 0.62, tip[1]], 0.22);
}

/** direction on the ground of a 3D vector */
const unit3to2 = (v: V3): V2 => {
  const l = Math.hypot(v[0], v[2]) || 1;
  return [v[0] / l, v[2] / l];
};

/** ground point (x, z) of a frame position */
const at = (F: Frame, s: number, t: number): V2 => {
  const p = F(s, 0, t);
  return [p[0], p[2]];
};

/** Steps up to a door: `n` treads of height `rise`, each `run` deep, narrowing by `step` per tread. */
function steps(F: Frame, sc: number, half: number, n: number, rise: number, run: number, narrow: number) {
  for (let k = 0; k < n; k++) {
    const w = half - k * narrow;
    box(F, sc - w, sc + w, k * rise, (k + 1) * rise, 0.004, (n - k) * run, GRANITE, 0.3);
  }
}

/** Plain back and end walls with simple windows (out of the camera's sight, but they close the volume). */
function plainSide(a: V2, b: V2, inside: V2, top: number, floors: number[], bands: number[], windows = true) {
  const [F, L] = wall(a, b, inside);
  face([F(0, 0, 0), F(L, 0, 0), F(L, top, 0), F(0, top, 0)], WALL, outOf(F));
  for (const y of bands) on(F, -0.1, L + 0.1, y - 0.2, y, 0.14, STONE, 0.22);
  if (!windows) return;
  const n = Math.max(1, Math.round(L / 3.2));
  for (let i = 0; i < n; i++) for (const y of floors) casement(F, (L * (i + 0.5)) / n, 1.1, y, y + 2.0);
}

/**
 * Building B, the old gymnasium (Curtea Honterus 3, OSM way 315441674): three storeys of five bays under a giant
 * order of pilasters, the window pairs of each bay, the centre bay over the arched portal with its paired windows,
 * a rusticated ground floor with quoins, pedimented first-floor windows, dentil cornice, a steep tiled hip roof with
 * small vent dormers.
 */
function buildingB() {
  const P: [V2, V2, V2, V2] = [[-29.4, 29], [-1.9, 18.4], [3.2, 31.5], [-24.4, 42.1]];
  const c = centroid(P);
  const [F, L] = wall(P[0], P[1], c);
  // storey heights (m)
  const PLINTH = 0.85;
  const RUST = 5.25;
  const BELT = 5.9;
  const PANEL = 6.65;
  const CAP = 12.85;
  const ARCHI = 13.15;
  const DENT = 13.95;
  const TOP = 14.95;
  const g1: [number, number] = [1.55, 3.78];
  const f1: [number, number] = [6.77, 9.0];
  const f2: [number, number] = [10.6, 12.45];
  // bays: four pairs of windows and the centre pair, giant pilasters between them, symmetric about the portal
  const half = [2.3, 4.64, 7.98, 10.52];
  const AX = [...half, ...half.map((a) => L - a).reverse()];
  const C0 = L / 2;
  const PAIR = [C0 - 0.79, C0 + 0.79];
  const PIL = [6.4, 12.06, L - 12.06, L - 6.4];

  const holes: Hole[] = [];
  for (const a of AX) holes.push(hole(a, 1.24, ...g1), hole(a, 1.27, ...f1), hole(a, 1.24, ...f2));
  for (const a of PAIR) holes.push(hole(a, 1.2, ...f1), hole(a, 1.18, ...f2));
  const portal = hole(C0, 1.6, 0.6, 4.5, true);
  holes.push(portal);
  holedWall(F, 0, L, 0, RUST, holes, RUSTIC);
  holedWall(F, 0, L, RUST, TOP, holes, WALL);

  // ground floor: plinth, rusticated courses with quoins under each pilaster, framed windows with cornice hoods
  on(F, -0.06, C0 - 2.15, 0, PLINTH, 0.07, WALL, 0.3);
  on(F, C0 + 2.15, L + 0.06, 0, PLINTH, 0.07, WALL, 0.3);
  const zones: Zone[] = [[C0 - 2.15, C0 + 2.15, 0, RUST]];
  for (const a of AX) zones.push([a - 0.81, a + 0.81, 1.4, 3.95], [a - 1.0, a + 1.0, 3.92, 4.42]);
  for (const v of [C0 - 2.7, C0 + 2.7]) zones.push([v - 0.62, v + 0.62, 1.5, 4.3]);
  const course = (RUST - PLINTH) / 7;
  for (let k = 1; k < 7; k++) joint(F, PLINTH + k * course, 0, L, zones, 0.2);
  for (let k = 0; k < 7; k++) {
    const y0 = PLINTH + k * course;
    const y1 = y0 + course;
    const long = k % 2 === 0;
    if (LOD.rank >= 2) {
      for (const p of PIL) for (const e of [p - (long ? 0.55 : 0.34), p + (long ? 0.55 : 0.34)]) if (free(zones, e, y0, y1)) line(F(e, y0, 0.012), F(e, y1, 0.012), 0.17);
      for (let s = (k % 2) * 0.78 + 1.75; s < L - 1.5; s += 1.56) {
        if (free(zones, s, y0, y1) && !PIL.some((p) => Math.abs(s - p) < 0.72)) line(F(s, y0, 0.012), F(s, y1, 0.012), 0.1);
      }
    }
    // projecting corner quoins, long and short in turn
    if (LOD.rank >= 1) {
      for (const [s0, s1] of [[-0.02, long ? 1.25 : 0.8], [L - (long ? 1.25 : 0.8), L + 0.02]] as const) box(F, s0, s1, y0 + 0.025, y1 - 0.025, 0.004, 0.08, RUSTIC, 0.3);
    }
  }
  for (const a of AX) {
    const h = hole(a, 1.24, ...g1);
    reveal(F, h, 0.07, -0.3);
    surround(F, h, 0.14, 0.07);
    sash(F, h, -0.3, WALL, 0.7);
    on(F, a - 0.82, a + 0.82, g1[0] - 0.13, g1[0], 0.17);
    on(F, a - 0.76, a + 0.76, 3.92, 4.15, 0.07, STONE, 0.24);
    on(F, a - 1.0, a + 1.0, 4.15, 4.42, 0.22, STONE, 0.33);
  }

  // portal: three steps, a round-arched doorway in a moulded surround with keystone, flanked by pilasters
  // whose entablature breaks the belt forward; panelled double door and a radiating fanlight
  steps(F, C0, 2.8, 3, 0.2, 0.36, 0.3);
  reveal(F, portal, 0.06, -0.46);
  surround(F, portal, 0.32, 0.06);
  const spring = portal.y1 - 0.8;
  for (const side of [-1, 1]) {
    on(F, side < 0 ? C0 - 1.22 : C0 + 0.8, side < 0 ? C0 - 0.8 : C0 + 1.22, spring - 0.2, spring, 0.12);
    const p0 = C0 + side * 1.44;
    const p1 = C0 + side * 2.04;
    on(F, Math.min(p0, p1), Math.max(p0, p1), 0.6, 4.8, 0.15);
    on(F, Math.min(p0, p1) - 0.05, Math.max(p0, p1) + 0.05, 0.6, 0.85, 0.2, STONE, 0.24);
    on(F, Math.min(p0, p1) - 0.06, Math.max(p0, p1) + 0.06, 4.8, 5.02, 0.21, STONE, 0.28);
    on(F, Math.min(p0, p1) - 0.1, Math.max(p0, p1) + 0.1, 5.02, 5.19, 0.25, STONE, 0.3);
    for (const e of [p0, p1]) path(Array.from({ length: 8 }, (_, i): V3 => F(e + Math.cos((i / 8) * Math.PI * 2) * 0.07, 4.93 + Math.sin((i / 8) * Math.PI * 2) * 0.07, 0.215)), 0.22);
  }
  on(F, C0 - 0.21, C0 + 0.21, portal.y1 - 0.08, 5.19, 0.16, STONE, 0.34);
  on(F, C0 - 2.2, C0 + 2.2, 5.19, 5.44, 0.24, STONE, 0.3);
  on(F, C0 - 2.36, C0 + 2.36, 5.44, BELT + 0.02, 0.44, STONE, 0.36);
  {
    const t = -0.45;
    face([F(C0 - 0.8, 0.6, t), F(C0 + 0.8, 0.6, t), F(C0 + 0.8, spring, t), F(C0 - 0.8, spring, t)], WOOD, outOf(F));
    line(F(C0, 0.6, t + 0.01), F(C0, spring, t + 0.01), 0.45);
    for (const side of [-1, 1]) {
      const a = C0 + side * 0.08;
      const b = C0 + side * 0.68;
      for (const [y0, y1] of [[0.85, 1.75], [1.95, 2.75], [2.95, spring - 0.2]] as const) path(rect(F, (a + b) / 2, Math.abs(b - a), y0, y1, t + 0.01), 0.3);
    }
    box(F, C0 - 0.8, C0 + 0.8, spring - 0.08, spring + 0.05, t, t + 0.08, WOOD, 0.3);
    const fan = outline(F, portal, t).slice(2);
    face([F(C0, spring, t), ...fan], GLASS, outOf(F));
    for (let i = 1; i < fan.length - 1; i += 2) line(F(C0, spring, t + 0.01), [fan[i]![0], fan[i]![1], fan[i]![2]], 0.3);
    path(Array.from({ length: 9 }, (_, i): V3 => F(C0 + Math.cos((i / 8) * Math.PI) * 0.22, spring + Math.sin((i / 8) * Math.PI) * 0.22, t + 0.01)), 0.3, false);
  }
  // the anniversary banner, hung across the belt over the portal (the court sees +s on its left)
  honterusBanner(F, C0 + 2.25, C0 - 2.25, 5.38, 0.5);
  // notice cases and name boards either side of the portal, stone planters on the plinth
  for (const v of [C0 - 2.7, C0 + 2.7]) {
    on(F, v - 0.58, v + 0.58, 1.55, 2.95, 0.14, WOOD, 0.36);
    pane(F, rect(F, v, 0.98, 1.65, 2.85, 0.145), 0.28, PANE);
    line(F(v, 1.65, 0.15), F(v, 2.85, 0.15), 0.22);
    on(F, v - 0.62, v + 0.62, 3.55, 4.22, 0.035, PANE, 0.36);
  }
  for (const v of [C0 - 4.0, C0 + 4.0]) {
    const base = at(F, v, 0.5);
    stack(base, 0, 10, [[0, 0.24], [0.1, 0.24], [0.14, 0.3], [0.66, 0.34], [0.74, 0.37], [0.8, 0.34]], GRANITE, 0.34);
    stack(base, 0.3, 7, [[0.8, 0.32], [0.98, 0.3], [1.12, 0.16], [1.18, 0]], LEAF_SHADE, 0.22);
  }

  // belt, panelled pedestal zone, pilaster pedestals
  on(F, -0.15, L + 0.15, RUST, RUST + 0.2, 0.14, STONE, 0.28);
  on(F, -0.3, L + 0.3, RUST + 0.2, BELT, 0.3, STONE, 0.36);
  for (const a of AX) path(rect(F, a, 1.5, BELT + 0.12, PANEL - 0.12, 0.012), 0.2);
  path(rect(F, C0, 3.1, BELT + 0.12, PANEL - 0.12, 0.012), 0.2);

  // giant order: pedestals, shafts, capitals; corner pilasters return on the ends
  const pilaster = (s0: number, s1: number) => {
    on(F, s0 - 0.07, s1 + 0.07, BELT, PANEL, 0.13, STONE, 0.24);
    on(F, s0, s1, PANEL, CAP, 0.1, STONE, 0.26);
    on(F, s0 - 0.05, s1 + 0.05, CAP, CAP + 0.15, 0.15, STONE, 0.28);
    on(F, s0 - 0.11, s1 + 0.11, CAP + 0.15, ARCHI, 0.19, STONE, 0.3);
    for (const e of [s0 + 0.04, s1 - 0.04]) path(Array.from({ length: 8 }, (_, i): V3 => F(e + Math.cos((i / 8) * Math.PI * 2) * 0.07, CAP + 0.08 + Math.sin((i / 8) * Math.PI * 2) * 0.07, 0.156)), 0.2);
  };
  for (const p of PIL) pilaster(p - 0.31, p + 0.31);
  pilaster(-0.1, 0.8);
  pilaster(L - 0.8, L + 0.1);

  // first floor (piano nobile): framed windows on sills, frieze, cornice and pediment; one wide pediment over the centre pair
  for (const a of [...AX, ...PAIR]) {
    const centre = PAIR.includes(a);
    const h = hole(a, centre ? 1.2 : 1.27, ...f1);
    reveal(F, h, 0.07, -0.28);
    surround(F, h, 0.15, 0.07);
    sash(F, h, -0.28, WALL, 0.72);
    if (centre) continue;
    on(F, a - 0.84, a + 0.84, f1[0] - 0.12, f1[0], 0.19);
    on(F, a - 0.79, a + 0.79, f1[1] + 0.15, f1[1] + 0.35, 0.07, STONE, 0.22);
    on(F, a - 0.98, a + 0.98, f1[1] + 0.35, f1[1] + 0.5, 0.24);
    gablet(F, a - 0.98, a + 0.98, f1[1] + 0.5, 0.5, 0.004, 0.22, STONE, 0.4);
    path([F(a - 0.72, f1[1] + 0.56, 0.226), F(a, f1[1] + 0.88, 0.226), F(a + 0.72, f1[1] + 0.56, 0.226)], 0.22, false);
  }
  on(F, C0 - 1.63, C0 + 1.63, f1[0] - 0.12, f1[0], 0.19);
  on(F, C0 - 1.55, C0 + 1.55, f1[1] + 0.15, f1[1] + 0.35, 0.07, STONE, 0.22);
  on(F, C0 - 1.78, C0 + 1.78, f1[1] + 0.35, f1[1] + 0.5, 0.25);
  gablet(F, C0 - 1.78, C0 + 1.78, f1[1] + 0.5, 0.72, 0.004, 0.23, STONE, 0.42);
  path([F(C0 - 1.45, f1[1] + 0.57, 0.236), F(C0, f1[1] + 1.1, 0.236), F(C0 + 1.45, f1[1] + 0.57, 0.236)], 0.22, false);
  // the flags over the portal, Romania and the European Union, on poles leaning out from the centre pier
  for (const [k, side] of [[0, -1], [1, 1]] as const) {
    const base = F(C0 + side * 0.06, 8.65, 0.1);
    const dir = unit(sub(F(C0 + side * 0.75, 9.55, 1.15), F(C0, 8.65, 0.1)));
    const p = (d: number): V3 => [base[0] + dir[0] * d, base[1] + dir[1] * d, base[2] + dir[2] * d];
    line(base, p(1.75), 0.6);
    const drop = (q: V3, f: number): V3 => [q[0], q[1] - 0.68 * f, q[2]];
    const cloth = [p(0.6), p(1.65), drop(p(1.65), 1), drop(p(0.6), 1)];
    face(cloth, k ? GLASS : PANE, outOf(F));
    path(cloth, 0.42);
    if (!k) for (const f of [1 / 3, 2 / 3]) line(drop(p(0.6), f), drop(p(1.65), f), 0.3);
  }

  // second floor: string course, framed windows with sills and flat hoods
  on(F, -0.12, L + 0.12, f2[0] - 0.27, f2[0] - 0.12, 0.08, STONE, 0.22);
  for (const a of [...AX, ...PAIR]) {
    const centre = PAIR.includes(a);
    const h = hole(a, centre ? 1.18 : 1.24, ...f2);
    reveal(F, h, 0.06, -0.26);
    surround(F, h, 0.13, 0.06);
    sash(F, h, -0.26, WALL, 0.7, false);
    if (centre) continue;
    on(F, a - 0.8, a + 0.8, f2[0] - 0.12, f2[0], 0.15);
    on(F, a - 0.86, a + 0.86, f2[1] + 0.15, f2[1] + 0.3, 0.17, STONE, 0.28);
  }
  on(F, C0 - 1.6, C0 + 1.6, f2[0] - 0.12, f2[0], 0.15);
  on(F, C0 - 1.6, C0 + 1.6, f2[1] + 0.15, f2[1] + 0.3, 0.17, STONE, 0.28);

  // entablature: two-fascia architrave, plain frieze, dentils, deep cornice; it runs round the corners
  const entablature = (G: Frame, len: number) => {
    on(G, -0.12, len + 0.12, ARCHI, ARCHI + 0.3, 0.12, STONE, 0.28);
    if (LOD.rank >= 2) line(G(-0.12, ARCHI + 0.15, 0.126), G(len + 0.12, ARCHI + 0.15, 0.126), 0.16);
    on(G, -0.25, len + 0.25, DENT, DENT + 0.15, 0.22, STONE, 0.26);
    if (LOD.facadeOrnament === 'full' || LOD.facadeOrnament === 'reduced') {
      const dStep = LOD.facadeOrnament === 'full' ? 0.22 : 0.44;
      for (let x = 0; x < len; x += dStep) line(G(x, DENT, 0.226), G(x, DENT + 0.15, 0.226), 0.13);
    }
    on(G, -0.5, len + 0.5, DENT + 0.15, DENT + 0.55, 0.56, STONE, 0.34);
    on(G, -0.78, len + 0.78, DENT + 0.55, TOP, 0.8, STONE, 0.4);
  };
  entablature(F, L);

  // the east end on Strada Hans Benkner: four axes, no pilasters between them; a door near the corner and a
  // blank bay on the ground floor, blind windows upstairs with flat hoods on the first floor, quoins round the corner
  {
    const [E, LE] = wall(P[1], P[2], c);
    const ax = [2.4, 5.35, 8.3, 11.25];
    const door = hole(ax[0]!, 1.3, 0.15, 3.6);
    const eh: Hole[] = [door];
    for (const [i, a] of ax.entries()) {
      if (i > 1) eh.push(hole(a, 1.24, ...g1));
      eh.push(hole(a, 1.27, ...f1), hole(a, 1.24, ...f2));
    }
    holedWall(E, 0, LE, 0, RUST, eh, RUSTIC);
    holedWall(E, 0, LE, RUST, TOP, eh, WALL);
    on(E, -0.06, door.s0 - 0.2, 0, PLINTH, 0.07, WALL, 0.3);
    on(E, door.s1 + 0.2, LE + 0.06, 0, PLINTH, 0.07, WALL, 0.3);
    const ez: Zone[] = [[door.s0 - 0.25, door.s1 + 0.25, 0, 4.42]];
    for (const a of ax.slice(2)) ez.push([a - 0.81, a + 0.81, 1.4, 3.95], [a - 1.0, a + 1.0, 3.92, 4.42]);
    for (let k = 1; k < 7; k++) joint(E, PLINTH + k * course, 0, LE, ez, 0.2);
    for (let k = 0; k < 7; k++) {
      const y0 = PLINTH + k * course;
      const y1 = y0 + course;
      for (let s = (k % 2) * 0.78 + 1.7; s < LE - 0.3; s += 1.56) if (free(ez, s, y0, y1)) line(E(s, y0, 0.012), E(s, y1, 0.012), 0.1);
      box(E, -0.02, k % 2 ? 1.25 : 0.8, y0 + 0.025, y1 - 0.025, 0.004, 0.08, RUSTIC, 0.3);
    }
    on(E, -0.15, LE + 0.15, RUST, RUST + 0.2, 0.14, STONE, 0.28);
    on(E, -0.3, LE + 0.3, RUST + 0.2, BELT, 0.3, STONE, 0.36);
    on(E, -0.12, LE + 0.12, f2[0] - 0.27, f2[0] - 0.12, 0.08, STONE, 0.22);
    for (const [s0, s1] of [[-0.1, 0.8], [LE - 0.8, LE + 0.1]] as const) {
      on(E, s0 - 0.07, s1 + 0.07, BELT, PANEL, 0.13, STONE, 0.24);
      on(E, s0, s1, PANEL, CAP, 0.1, STONE, 0.26);
      on(E, s0 - 0.11, s1 + 0.11, CAP, ARCHI, 0.19, STONE, 0.3);
    }
    // the door: framed, a notice case behind its glazed leaf, a step and a cornice hood
    reveal(E, door, 0.08, -0.24);
    surround(E, door, 0.16, 0.08);
    face(outline(E, door, -0.23), WOOD, outOf(E));
    pane(E, rect(E, ax[0]!, 0.95, 0.45, 2.85, -0.22), 0.3, PANE);
    path(rect(E, ax[0]!, 1.1, 2.95, 3.5, -0.22), 0.26);
    box(E, door.s0 - 0.2, door.s1 + 0.2, 0, 0.15, 0.004, 0.32, GRANITE, 0.3);
    on(E, ax[0]! - 0.85, ax[0]! + 0.85, 3.76, 4.0, 0.08, STONE, 0.24);
    on(E, ax[0]! - 1.05, ax[0]! + 1.05, 4.0, 4.3, 0.24, STONE, 0.33);
    for (const a of ax.slice(2)) {
      const h = hole(a, 1.24, ...g1);
      reveal(E, h, 0.07, -0.3);
      surround(E, h, 0.14, 0.07);
      sash(E, h, -0.3, WALL, 0.7);
      on(E, a - 0.82, a + 0.82, g1[0] - 0.13, g1[0], 0.17);
      on(E, a - 0.76, a + 0.76, 3.92, 4.15, 0.07, STONE, 0.24);
      on(E, a - 1.0, a + 1.0, 4.15, 4.42, 0.22, STONE, 0.33);
    }
    for (const a of ax) {
      path(rect(E, a, 1.5, BELT + 0.12, PANEL - 0.12, 0.012), 0.2);
      // the upper windows on the lane are blind: framed and hooded like the others, the opening plastered
      // up a hand's depth behind the frame
      for (const [k, y] of [f1, f2].entries()) {
        const h = hole(a, k ? 1.24 : 1.27, ...y);
        reveal(E, h, 0.07, -0.09);
        surround(E, h, k ? 0.13 : 0.15, 0.07);
        pane(E, outline(E, h, -0.09), 0.22, WALL);
        path(rect(E, a, (k ? 1.24 : 1.27) - 0.16, y[0] + 0.08, y[1] - 0.08, -0.085), 0.12);
        on(E, a - 0.84, a + 0.84, y[0] - 0.12, y[0], 0.18);
      }
      on(E, a - 0.79, a + 0.79, f1[1] + 0.15, f1[1] + 0.35, 0.07, STONE, 0.22);
      on(E, a - 0.97, a + 0.97, f1[1] + 0.35, f1[1] + 0.55, 0.24, STONE, 0.32);
      on(E, a - 0.86, a + 0.86, f2[1] + 0.15, f2[1] + 0.3, 0.17, STONE, 0.28);
    }
    entablature(E, LE);
    lantern(at(E, 0.35, 0), unit3to2(sub(E(-1, 0, 1), E(0, 0, 0))), 3.7, 0.7);
  }
  // the west end faces C across the passage; the back faces the garden
  {
    const [Wd, LW] = wall(P[3], P[0], c);
    face([Wd(0, 0, 0), Wd(LW, 0, 0), Wd(LW, TOP, 0), Wd(0, TOP, 0)], WALL, outOf(Wd));
    on(Wd, -0.3, LW + 0.3, RUST + 0.2, BELT, 0.3, STONE, 0.3);
    entablature(Wd, LW);
  }
  plainSide(P[2], P[3], c, TOP, [], [], false);
  lantern(at(F, 0.35, 0), unit3to2(sub(F(-1, 0, 1), F(0, 0, 0))), 3.7, 0.7);
  roof(P, TOP, TOP + 6.0, 7, SCHOOL_ROOF, WALL, 0.85, 22);
  // small sheet-metal vent dormers on the court slope and the aerial mast
  const onRoof = (d: number) => TOP + (0.85 + d) * (6.0 / (7.03 + 0.85));
  for (const s of [7.2, 11.1, 13.4, 19.6]) {
    const y = onRoof(2.6);
    box(F, s - 0.42, s + 0.42, y - 0.55, y + 0.5, -3.7, -2.6, ROOF, 0.32);
    wedge(F, s - 0.5, s + 0.5, y + 0.5, y + 0.74, -3.8, -2.5, ROOF, 0.34);
    pane(F, rect(F, s, 0.5, y + 0.05, y + 0.38, -2.597), 0.3, GLASS);
  }
  {
    const base = F(14.5, onRoof(4), -4);
    const top: V3 = [base[0], base[1] + 2.4, base[2]];
    line(base, top, 0.5);
    for (const [h, r] of [[2.0, 0.55], [2.25, 0.4]] as const) line(F(14.5 - r, base[1] + h, -4), F(14.5 + r, base[1] + h, -4), 0.4);
  }
}


/**
 * Building C, the old museum and library (Curtea Honterus 5, OSM way 270786585): eleven window axes and the
 * Renaissance gateway in the middle; a rusticated ashlar ground floor with two entrances on steps, banded white
 * upper storeys, first-floor windows on carved aprons under ornamented friezes and hoods, modillion cornice,
 * red roof. Brown timber windows and doors.
 */
function buildingC() {
  const P: [V2, V2, V2, V2] = [[-65.2, 44], [-31.1, 30], [-24.3, 47.9], [-60.2, 57.1]];
  const c = centroid(P);
  const [F, L] = wall(P[0], P[1], c);
  const PLINTH = 0.85;
  const RUST = 4.85;
  const BELT = 5.35;
  const g1: [number, number] = [1.85, 4.0];
  const f1: [number, number] = [6.0, 8.35];
  const f2: [number, number] = [9.8, 11.75];
  const BAND = 9.55;
  const FRIEZE = 12.6;
  const CORN = 13.25;
  const TOP = 13.85;
  // axes from the west end: five, the gateway, five
  const west = [0, 1, 2, 3, 4].map((i) => 2.36 + 3 * i);
  const GATE = west[4]! + 4.0;
  const east = [0, 1, 2, 3, 4].map((i) => GATE + 4.0 + 3 * i);
  const DOORS = [west[2]!, east[2]!];
  const AX = [...west, GATE, ...east];
  const ground = AX.filter((a) => a !== GATE && !DOORS.includes(a));
  const ARCH = hole(0.85, 0.9, 0.02, 2.6, true);

  const gate = hole(GATE, 2.95, 0.02, 4.2, true);
  const doors = DOORS.map((d) => hole(d, 1.56, 0.76, 4.0));
  const holes: Hole[] = [gate, ARCH, ...doors];
  for (const a of ground) holes.push(hole(a, 1.15, ...g1));
  for (const a of AX) holes.push(hole(a, 1.15, ...f1), hole(a, 1.1, ...f2));
  holedWall(F, 0, L, 0, BELT, holes, STONE);
  holedWall(F, 0, L, BELT, TOP, holes, WALL);

  // plinth with cellar windows, ashlar ground floor, belt
  const gaps: Array<[number, number]> = [[ARCH.s0 - 0.1, ARCH.s1 + 0.1], [GATE - 2.6, GATE + 2.6], ...DOORS.map((d): [number, number] => [d - 1.0, d + 1.0])];
  gaps.sort((a, b) => a[0] - b[0]);
  let x = -0.05;
  for (const [a, b] of gaps) {
    if (a > x) on(F, x, a, 0, PLINTH, 0.08, GRANITE, 0.28);
    x = b;
  }
  on(F, x, L + 0.05, 0, PLINTH, 0.08, GRANITE, 0.28);
  for (const a of ground) {
    const cw = hole(a, 0.66, 0.22, 0.6);
    pane(F, outline(F, cw, 0.082), 0.32, GLASS);
    if (LOD.rank >= 2) {
      for (let k = 1; k < 5; k++) line(F(cw.s0 + (k * 0.66) / 5, 0.22, 0.09), F(cw.s0 + (k * 0.66) / 5, 0.6, 0.09), 0.3);
    }
  }
  const zones: Zone[] = [[GATE - 2.6, GATE + 2.6, 0, BELT], [ARCH.s0 - 0.25, ARCH.s1 + 0.25, 0, 2.95], ...DOORS.map((d): Zone => [d - 0.98, d + 0.98, 0, 4.2])];
  for (const a of ground) zones.push([a - 0.75, a + 0.75, 1.7, 4.18]);
  zones.push([DOORS[1]! + 1.1, DOORS[1]! + 2.05, 2.3, 3.95], [DOORS[0]! - 1.95, DOORS[0]! - 1.0, 3.05, 3.75]);
  const row = (RUST - PLINTH) / 8;
  for (let k = 1; k < 8; k++) joint(F, PLINTH + k * row, 0, L, zones, 0.18);
  if (LOD.rank >= 2) {
    for (let k = 0; k < 8; k++) {
      const y0 = PLINTH + k * row;
      for (let s = (k % 2) * 0.62 + 0.3; s < L; s += 1.24) if (free(zones, s, y0, y0 + row)) line(F(s, y0, 0.012), F(s, y0 + row, 0.012), 0.12);
    }
  }
  on(F, -0.1, L + 0.1, RUST, RUST + 0.2, 0.12, STONE, 0.26);
  on(F, -0.3, L + 0.3, RUST + 0.2, BELT, 0.3, STONE, 0.34);

  // ground-floor windows in plain stone frames
  for (const a of ground) {
    const h = hole(a, 1.15, ...g1);
    reveal(F, h, 0.06, -0.26);
    surround(F, h, 0.15, 0.06, WALL);
    sash(F, h, -0.26, WOOD, 0.72);
    on(F, a - 0.75, a + 0.75, g1[0] - 0.12, g1[0], 0.15);
  }
  // the two entrances: steps, stone frame, panelled timber doors under an iron-grilled transom
  for (const h of doors) {
    const d = (h.s0 + h.s1) / 2;
    steps(F, d, 2.05, 4, 0.19, 0.3, 0.22);
    reveal(F, h, 0.08, -0.3);
    surround(F, h, 0.18, 0.08, WALL);
    const t = -0.29;
    face(outline(F, { ...h, y1: 3.25 }, t), WOOD, outOf(F));
    line(F(d, h.y0, t + 0.01), F(d, 3.25, t + 0.01), 0.42);
    for (const side of [-1, 1]) for (const [y0, y1] of [[0.95, 1.95], [2.1, 3.1]] as const) path(rect(F, d + side * 0.39, 0.56, y0, y1, t + 0.01), 0.28);
    box(F, h.s0, h.s1, 3.25, 3.33, t, t + 0.07, WOOD, 0.3);
    pane(F, outline(F, { ...h, y0: 3.33 }, t), 0.3, GLASS);
    for (let k = 1; k < 9; k++) line(F(h.s0 + (k * (h.s1 - h.s0)) / 9, 3.33, t + 0.02), F(h.s0 + (k * (h.s1 - h.s0)) / 9, 4.0, t + 0.02), 0.32);
  }
  on(F, DOORS[1]! + 1.15, DOORS[1]! + 2.0, 3.2, 3.9, 0.035, PANE, 0.34);
  on(F, DOORS[1]! + 1.3, DOORS[1]! + 1.85, 2.4, 3.0, 0.03, GRANITE, 0.3);
  on(F, DOORS[0]! - 1.9, DOORS[0]! - 1.05, 3.1, 3.7, 0.035, PANE, 0.34);
  // the narrow arched door at the west end
  reveal(F, ARCH, 0.05, -0.25);
  surround(F, ARCH, 0.14, 0.05, WALL);
  pane(F, outline(F, ARCH, -0.25), 0.34, GLASS);
  for (const k of [-0.25, 0, 0.25]) line(F(0.85, 2.15, -0.24), F(0.85 + k * 1.4, 2.6, -0.24), 0.26);

  // the gateway: arch in a moulded surround with keystone, carved spandrels, engaged columns on pedestals,
  // an entablature at the belt and urn finials over the columns; herringbone timber leaves with a wicket
  {
    const spring = gate.y1 - 1.475;
    reveal(F, gate, 0.1, -0.36);
    surround(F, gate, 0.36, 0.1);
    path(outline(F, gate, 0.105, 0.17).slice(2), 0.2, false);
    on(F, GATE - 0.24, GATE + 0.24, gate.y1 - 0.05, 4.55, 0.18, STONE, 0.34);
    for (const side of [-1, 1]) {
      on(F, side < 0 ? GATE - 1.95 : GATE + 1.475, side < 0 ? GATE - 1.475 : GATE + 1.95, spring - 0.22, spring, 0.14);
      const cx = GATE + side * 2.18;
      on(F, cx - 0.36, cx + 0.36, 0, 1.1, 0.44, STONE, 0.32);
      stack(at(F, cx, 0.12), 0, 12, [[1.1, 0.27], [1.22, 0.27], [1.28, 0.22], [3.78, 0.19], [3.84, 0.23]], STONE, 0.3);
      on(F, cx - 0.33, cx + 0.33, 3.84, 4.2, 0.42, STONE, 0.32);
      relief(F, GATE + side * 1.55, 3.75, 0.9, 0.5, 0.012, 0.2);
      const top = at(F, cx, 0.3);
      on(F, cx - 0.24, cx + 0.24, BELT, BELT + 0.24, 0.5, STONE, 0.3);
      stack(top, 0, 8, [[BELT + 0.24, 0.12], [BELT + 0.36, 0.22], [BELT + 0.58, 0.18], [BELT + 0.66, 0.08], [BELT + 1.05, 0]], STONE, 0.34);
    }
    on(F, GATE - 2.6, GATE + 2.6, 4.2, 4.5, 0.46, STONE, 0.3);
    on(F, GATE - 2.75, GATE + 2.75, 4.5, RUST, 0.52, STONE, 0.34);
    const t = -0.35;
    face(outline(F, gate, t), WOOD, outOf(F));
    line(F(GATE, 0, t + 0.01), F(GATE, gate.y1, t + 0.01), 0.45);
    for (const side of [-1, 1]) {
      const mid = GATE + side * 0.74;
      for (let y = 0.25; y < spring - 0.2; y += 0.42) {
        line(F(mid, y + 0.3, t + 0.01), F(GATE + side * 0.06, y, t + 0.01), 0.16);
        line(F(mid, y + 0.3, t + 0.01), F(GATE + side * 1.42, y, t + 0.01), 0.16);
      }
    }
    path(rect(F, GATE - 0.74, 0.9, 0.15, 2.1, t + 0.012), 0.34);
  }

  // upper storeys: banded plaster; first floor windows on carved aprons with ornamented friezes and hoods,
  // second floor windows on a continuous sill band with flat hoods
  if (LOD.rank >= 2) {
    const upper: Zone[] = [];
    for (const a of AX) upper.push([a - 0.73, a + 0.73, BELT, 9.05], [a - 0.95, a + 0.95, 8.85, 9.06], [a - 0.69, a + 0.69, 9.6, 12.06], [a - 0.81, a + 0.81, 11.87, 12.06]);
    upper.push([GATE - 2.45, GATE + 2.45, BELT, BELT + 1.1]);
    const uStep = LOD.rank >= 3 ? 0.36 : 0.72;
    for (let y = BELT + uStep; y < FRIEZE; y += uStep) if (y < BAND - 0.02 || y > BAND + 0.18) joint(F, y, 0, L, upper, 0.11);
  }
  for (const a of AX) {
    const h = hole(a, 1.15, ...f1);
    reveal(F, h, 0.06, -0.25);
    surround(F, h, 0.14, 0.06, WALL);
    sash(F, h, -0.25, WOOD, 0.7);
    on(F, a - 0.8, a + 0.8, f1[0] - 0.12, f1[0], 0.16);
    on(F, a - 0.72, a + 0.72, BELT + 0.06, f1[0] - 0.12, 0.05, WALL, 0.24);
    relief(F, a, (BELT + f1[0]) / 2 - 0.03, 1.3, 0.42, 0.056);
    on(F, a - 0.72, a + 0.72, f1[1] + 0.14, 8.85, 0.05, WALL, 0.22);
    relief(F, a, (f1[1] + 0.14 + 8.85) / 2, 1.3, 0.3, 0.056, 0.17);
    on(F, a - 0.95, a + 0.95, 8.85, 9.05, 0.22, STONE, 0.33);
  }
  on(F, -0.1, L + 0.1, BAND, BAND + 0.17, 0.12, STONE, 0.26);
  for (const a of AX) {
    const h = hole(a, 1.1, ...f2);
    reveal(F, h, 0.05, -0.24);
    surround(F, h, 0.13, 0.05, WALL);
    sash(F, h, -0.24, WOOD, 0.7, false);
    on(F, a - 0.8, a + 0.8, f2[1] + 0.13, f2[1] + 0.3, 0.15, STONE, 0.28);
  }
  // frieze with modillions under the cornice; it runs round the corners
  const cornice = (G: Frame, len: number) => {
    on(G, -0.1, len + 0.1, FRIEZE, FRIEZE + 0.16, 0.08, STONE, 0.24);
    on(G, -0.4, len + 0.4, CORN, CORN + 0.3, 0.45, STONE, 0.33);
    on(G, -0.66, len + 0.66, CORN + 0.3, TOP, 0.68, STONE, 0.38);
  };
  cornice(F, L);
  if (LOD.facadeOrnament === 'full' || LOD.facadeOrnament === 'reduced') {
    const mStep = LOD.facadeOrnament === 'full' ? 0.72 : 1.44;
    for (let s = 0.5; s < L; s += mStep) box(F, s - 0.08, s + 0.08, CORN - 0.24, CORN, 0.004, 0.3, STONE, 0.14);
  }
  // lanterns either side of the gateway
  for (const s of [GATE - 5.5, GATE + 5.5]) lantern(at(F, s, 0), unit3to2(sub(F(0, 0, 1), F(0, 0, 0))), 3.45);

  for (const [a, b] of [[P[1], P[2]], [P[2], P[3]], [P[3], P[0]]] as const) {
    plainSide(a, b, c, TOP, [], [], false);
    const [G, len] = wall(a, b, c);
    cornice(G, len);
  }
  roof(P, TOP, TOP + 6.5, 9.5, SCHOOL_ROOF, WALL, 0.72, 20);
  // gabled dormers on the court slope and a chimney at the east end
  const onRoof = (d: number) => TOP + (0.72 + d) * (6.5 / (9.57 + 0.72));
  for (const s of [5.7, 11.7, 25.0, 31.0]) {
    const y = onRoof(2.8);
    box(F, s - 0.55, s + 0.55, y - 0.5, y + 0.85, -4.4, -2.8, WALL, 0.32);
    gablet(F, s - 0.66, s + 0.66, y + 0.85, 0.48, -4.5, -2.7, SCHOOL_ROOF, 0.36);
    const win = hole(s, 0.62, y + 0.12, y + 0.72);
    pane(F, outline(F, win, -2.796), 0.3, GLASS);
    line(F(s, win.y0, -2.79), F(s, win.y1, -2.79), 0.24);
  }
  box(F, L - 3.3, L - 2.6, onRoof(6.5) - 0.6, onRoof(6.5) + 1.25, -6.9, -6.2, WALL, 0.34);
  box(F, L - 3.38, L - 2.52, onRoof(6.5) + 1.25, onRoof(6.5) + 1.4, -6.98, -6.12, STONE, 0.34);
}

// ───────────── the west end of the court: the old school library, the house at the end of the lane, the back passage ─────────────

/** the library's salmon plaster, and the deeper rose of its plinth, quoins and string-course band */
const RUBRIC_HUE: V3 = [0.69, 0.071, 0.118];
const SALMON: V3 = WALL.map((v, i) => v * 0.5 + STONE[i]! * 0.46 + RUBRIC_HUE[i]! * 0.04) as V3;
const ROSE: V3 = WALL.map((v, i) => (v * 0.5 + STONE[i]! * 0.5) * 0.91 + RUBRIC_HUE[i]! * 0.09) as V3;
/** old lime plaster of the houses along the passage */
const OLD_PLASTER: V3 = STONE.map((v, i) => v * 0.94 + INK[i]! * 0.04) as V3;

/** Single-stroke capitals on a 4 × 6 grid, for the painted inscriptions under the eaves. */
const GLYPHS: Record<string, Array<Array<[number, number]>>> = {
  A: [[[0, 0], [2, 6], [4, 0]], [[0.8, 2.4], [3.2, 2.4]]],
  B: [[[0, 0], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]], [[3, 3], [4, 2], [4, 1], [3, 0], [0, 0]]],
  C: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1]]],
  E: [[[4, 6], [0, 6], [0, 0], [4, 0]], [[0, 3], [3, 3]]],
  F: [[[4, 6], [0, 6], [0, 0]], [[0, 3], [3, 3]]],
  H: [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3], [4, 3]]],
  I: [[[0.5, 0], [0.5, 6]]],
  J: [[[3, 6], [3, 1], [2, 0], [1, 0], [0, 1]]],
  L: [[[0, 6], [0, 0], [4, 0]]],
  N: [[[0, 0], [0, 6], [4, 0], [4, 6]]],
  O: [[[1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 1], [3, 0], [1, 0]]],
  P: [[[0, 0], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]]],
  R: [[[0, 0], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]], [[2, 3], [4, 0]]],
  S: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 4], [1, 3], [3, 3], [4, 2], [4, 1], [3, 0], [1, 0], [0, 1]]],
  T: [[[0, 6], [4, 6]], [[2, 6], [2, 0]]],
  U: [[[0, 6], [0, 1], [1, 0], [3, 0], [4, 1], [4, 6]]],
  '1': [[[0.5, 5], [1.5, 6], [1.5, 0]]],
  '3': [[[0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [1.5, 3]], [[3, 3], [4, 2], [4, 1], [3, 0], [1, 0], [0, 1]]],
  '4': [[[3, 0], [3, 6], [0, 2], [4, 2]]],
  '5': [[[4, 6], [0, 6], [0, 3.4], [3, 3.6], [4, 2.6], [4, 1], [3, 0], [1, 0], [0, 1]]],
  '7': [[[0, 6], [4, 6], [1.5, 0]]],
  '8': [[[1, 3], [0, 4], [0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [1, 3], [0, 2], [0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3]]],
  D: [[[0, 0], [0, 6], [2.5, 6], [4, 4.5], [4, 1.5], [2.5, 0], [0, 0]]],
  G: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [4, 3], [2.2, 3]]],
  K: [[[0, 0], [0, 6]], [[4, 6], [0, 2]], [[1.4, 3.4], [4, 0]]],
  M: [[[0, 0], [0, 6], [2, 2.6], [4, 6], [4, 0]]],
  X: [[[0, 0], [4, 6]], [[0, 6], [4, 0]]],
  '0': [[[1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 1], [3, 0], [1, 0]]],
  '2': [[[0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [0, 0], [4, 0]]],
  '·': [[[1, 2.6], [1.4, 3], [1, 3.4], [0.6, 3], [1, 2.6]]],
  '–': [[[0.3, 3], [2.7, 3]]],
};
const glyphAdvance = (c: string) => (c === 'I' ? 2 : c === ' ' ? 2.2 : c === '·' ? 3 : c === '1' ? 3.2 : c === '–' ? 3.6 : 5);

/** Letters a text along a wall between s = from and s = to (from > to runs it the other way round), base y, cap height h. */
function lettering(F: Frame, text: string, from: number, to: number, y: number, h: number, t: number, al = 0.32) {
  if (LOD.letteringMode === 'none') return;
  const total = [...text].reduce((a, c) => a + glyphAdvance(c), 0) - 1;
  const k = (to - from) / total;
  const ky = h / 6;
  let x = 0;
  for (const c of text) {
    for (const stroke of GLYPHS[c] ?? []) path(stroke.map(([gx, gy]): V3 => F(from + (x + gx) * k, y + gy * ky, t)), al, false);
    x += glyphAdvance(c);
  }
}

/** Painted letters as filled strokes of width `wd` (for light lettering on a dark ground, where ink lines cannot go). */
function strokeText(F: Frame, text: string, from: number, to: number, y: number, h: number, t: number, wd: number, col: V3, major = false) {
  if (LOD.letteringMode === 'none') return;
  if (LOD.letteringMode === 'major' && !major) return;
  const total = [...text].reduce((a, c) => a + glyphAdvance(c), 0) - 1;
  const k = (to - from) / total;
  const ky = h / 6;
  const n = outOf(F);
  let x = 0;
  for (const c of text) {
    for (const stroke of GLYPHS[c] ?? []) {
      for (let i = 0; i < stroke.length - 1; i++) {
        const [ax, ay] = stroke[i]!;
        const [bx, by] = stroke[i + 1]!;
        const s0 = from + (x + ax) * k;
        const y0 = y + ay * ky;
        const s1 = from + (x + bx) * k;
        const y1 = y + by * ky;
        const l = Math.hypot(s1 - s0, y1 - y0) || 1;
        const ds = ((s1 - s0) / l) * (wd / 2);
        const dy = ((y1 - y0) / l) * (wd / 2);
        face([F(s0 - ds - dy, y0 - dy + ds, t), F(s1 + ds - dy, y1 + dy + ds, t), F(s1 + ds + dy, y1 + dy - ds, t), F(s0 - ds + dy, y0 - dy - ds, t)], col, n);
      }
    }
    x += glyphAdvance(c);
  }
}

/** A filled ring (annulus) on a wall, centred at (s, y). */
function ringFace(F: Frame, s: number, y: number, r0: number, r1: number, t: number, col: V3, ky = 1) {
  const n = outOf(F);
  const segs = LOD.rank >= 2 ? 28 : 12;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    face([F(s + Math.cos(a0) * r0, y + Math.sin(a0) * r0 * ky, t), F(s + Math.cos(a1) * r0, y + Math.sin(a1) * r0 * ky, t), F(s + Math.cos(a1) * r1, y + Math.sin(a1) * r1 * ky, t), F(s + Math.cos(a0) * r1, y + Math.sin(a0) * r1 * ky, t)], col, n);
  }
}

/**
 * The anniversary banner over B's portal (2021): navy cloth, "COLEGIUL NATIONAL / JOHANNES HONTERUS /
 * NATIONALKOLLEG", a red ribbon "480 ANI DE EXISTENTA · JAHRE JUBILAUM", the school's seal and "1541 – 2021".
 * Laid out as photographed; `left` and `right` are the s of the banner's ends as the viewer sees them.
 */
function honterusBanner(F: Frame, left: number, right: number, y0: number, t: number) {
  const W = Math.abs(right - left);
  const H = 1.15;
  const dir = Math.sign(right - left);
  const S = (u: number) => left + dir * u;
  const NAVY: V3 = [0.2, 0.23, 0.34];
  const RIBBON: V3 = WALL.map((v, i) => v * 0.35 + RUBRIC_HUE[i]! * 0.65) as V3;
  const LIGHT = WALL;
  box(F, Math.min(left, right), Math.max(left, right), y0, y0 + H, t - 0.025, t, NAVY, 0.4);
  const f = t + 0.004;
  // grommets along the hems
  if (LOD.letteringMode === 'full') {
    for (let u = 0.15; u < W; u += 0.55) for (const v of [0.06, H - 0.06]) face([F(S(u) - 0.02, y0 + v - 0.02, f), F(S(u) + 0.02, y0 + v - 0.02, f), F(S(u) + 0.02, y0 + v + 0.02, f), F(S(u) - 0.02, y0 + v + 0.02, f)], LIGHT, outOf(F));
  }
  strokeText(F, 'COLEGIUL NATIONAL', S(0.72), S(1.55), y0 + 0.86, 0.085, f, 0.014, LIGHT);
  strokeText(F, 'JOHANNES HONTERUS', S(0.95), S(3.25), y0 + 0.6, 0.27, f, 0.038, LIGHT, true);
  strokeText(F, 'NATIONALKOLLEG', S(2.62), S(3.42), y0 + 0.46, 0.075, f, 0.013, LIGHT);
  // the red ribbon with its arrow head, and the jubilee on it
  const rib: Array<[number, number]> = [[1.36, 0.06], [2.62, 0.1], [2.82, 0.28], [2.62, 0.46], [1.36, 0.42]];
  face(rib.map(([u, v]): V3 => F(S(u), y0 + v, f)), RIBBON, outOf(F));
  path(rib.map(([u, v]): V3 => F(S(u), y0 + v, f + 0.002)), 0.3);
  strokeText(F, '480', S(1.5), S(1.9), y0 + 0.14, 0.19, f + 0.003, 0.03, LIGHT, true);
  strokeText(F, 'ANI DE EXISTENTA', S(1.96), S(2.62), y0 + 0.28, 0.06, f + 0.003, 0.011, LIGHT);
  strokeText(F, 'JAHRE JUBILAUM', S(1.96), S(2.5), y0 + 0.17, 0.06, f + 0.003, 0.011, LIGHT);
  // the seal: a red ring and a light one, the emblem inside, the years below
  ringFace(F, S(3.93), y0 + 0.68, 0.38, 0.42, f, RIBBON);
  ringFace(F, S(3.93), y0 + 0.68, 0.33, 0.345, f, LIGHT);
  const emblem: Array<[number, number]> = [[0, 0.2], [0.09, 0.12], [0.14, 0.02], [0.08, -0.04], [0.13, -0.16], [0, -0.21], [-0.13, -0.16], [-0.08, -0.04], [-0.14, 0.02], [-0.09, 0.12]];
  face(emblem.map(([a, b]): V3 => F(S(3.93 + a), y0 + 0.68 + b, f)), LIGHT, outOf(F));
  if (LOD.rank >= 1) path(emblem.map(([a, b]): V3 => F(S(3.93 + a), y0 + 0.68 + b, f + 0.002)), 0.25);
  strokeText(F, '1541 – 2021', S(3.62), S(4.32), y0 + 0.08, 0.085, f, 0.014, LIGHT);
}

/** A white ox-eye dormer: a tall triangular gable with a round window, its two cheeks roofed into the slope. */
function oxEye(F: Frame, s: number, d: number, y: number, k: number, w = 1.3, h = 1.45) {
  const back = d + h / k;
  const L = F(s - w / 2, y, -d);
  const R = F(s + w / 2, y, -d);
  const T = F(s, y + h, -d);
  const Tb = F(s, y + h, -back);
  const under = F(s, y, -back);
  face([L, R, T], WALL, outOf(F));
  path([L, T, R], 0.4, false);
  faceRef([L, T, Tb], SCHOOL_ROOF, under);
  faceRef([R, T, Tb], SCHOOL_ROOF, under);
  line(T, Tb, 0.4);
  const ePts = LOD.rank >= 2 ? 10 : 6;
  const eye = Array.from({ length: ePts }, (_, i): V3 => F(s + Math.cos((i / ePts) * Math.PI * 2) * 0.15, y + h * 0.27 + Math.sin((i / ePts) * Math.PI * 2) * 0.19, -d + 0.01));
  face(eye, GLASS, outOf(F));
  path(eye, 0.4);
}

/** A plastered chimney with a cap, standing on a roof slope at depth d behind the wall of frame F. */
function chimney(F: Frame, s: number, d: number, y0: number, y1: number, col: V3 = WALL) {
  box(F, s - 0.3, s + 0.3, y0, y1, -d - 0.3, -d + 0.3, col, 0.34);
  box(F, s - 0.38, s + 0.38, y1, y1 + 0.12, -d - 0.38, -d + 0.38, col, 0.34);
}

/** The library's window: a white stucco band with ears at the corners, set off a hand's width from the reveal. */
function earedFrame(F: Frame, h: Hole, gap = 0.12, w = 0.1, d = 0.03) {
  const band: Hole = { s0: h.s0 - gap, s1: h.s1 + gap, y0: h.y0 - gap, y1: h.y1 + gap };
  surround(F, band, w, d, WALL, true, 0.3);
  if (LOD.rank < 2) return;
  const e = 0.16;
  for (const [s, y] of [[band.s0 - w, band.y1 + w - e], [band.s1 + w - e, band.y1 + w - e], [band.s0 - w, band.y0 - w], [band.s1 + w - e, band.y0 - w]] as const) {
    const dx = s < (h.s0 + h.s1) / 2 ? -0.12 : 0.12;
    box(F, Math.min(s, s + dx), Math.max(s + e, s + e + dx), y, y + e, 0.004, d, WALL, 0.26);
  }
}

/**
 * The old school library (Curtea Honterus nr. 8), the salmon-plastered L at the west end of the court: a two-storey
 * wing facing the court under a steep hipped roof, painted "HIC FUIT BIBLIOTHECA SCHOLA CORONENSIS · JOHANNES
 * HONTERUS · 1547" under the eaves, and a long wing down the lane towards the passage, lettered "…ECCLESIAE ·
 * PAROCHIALIS · CORONENSIS · ANNO · 1388–1547". Rose quoins at the corner, a white-and-rose string course,
 * eared window frames, white ox-eye dormers, white chimneys, a steep tiled roof.
 */
function bibliotheca() {
  const A: V2 = [-37.3, 16.5]; // corner on the lane
  const B: V2 = [-45.2, -4.2]; // north end of the court front
  const u: V2 = [-0.8724, 0.4889]; // down the lane, westwards
  const nl: V2 = [0.4889, 0.8724]; // out of the lane front, towards C
  const n: V2 = [0.934, -0.3565]; // out of the court front
  const LANE = 37.6;
  const DC = 9.4;
  const DL = 6.8;
  const add = (p: V2, v: V2, k: number): V2 => [p[0] + v[0] * k, p[1] + v[1] * k];
  const Wl = add(A, u, LANE);
  const Wb = add(Wl, nl, -DL);
  const Bb = add(B, n, -DC);
  const back = add(A, n, -DC);
  // the court wing's back wall meets the lane front (cSW) and the lane wing's back wall (I)
  const meet = (p: V2, v: V2, q: V2, w: V2): V2 => {
    const det = v[0] * -w[1] + w[0] * v[1];
    const k = ((q[0] - p[0]) * -w[1] + w[0] * (q[1] - p[1])) / det;
    return add(p, v, k);
  };
  const ab: V2 = [(B[0] - A[0]) / Math.hypot(B[0] - A[0], B[1] - A[1]), (B[1] - A[1]) / Math.hypot(B[0] - A[0], B[1] - A[1])];
  const cSW = meet(back, ab, A, u);
  const I = meet(back, ab, add(A, nl, -DL), u);
  const inside: V2 = add(add(A, n, -4), u, 3);

  const EAVE = 9.0;
  const PL = 1.2;
  const k = 1.45; // roof pitch, 55°
  const g1: [number, number] = [1.55, 3.8];
  const f1: [number, number] = [5.85, 7.7];
  const string = (G: Frame, len: number) => {
    on(G, -0.1, len + 0.1, 4.62, 4.72, 0.09, WALL, 0.26);
    on(G, -0.1, len + 0.1, 4.72, 4.96, 0.05, ROSE, 0.22);
    if (LOD.rank >= 3) {
      for (let x = 0.1; x < len; x += 0.35) line(G(x, 4.75, 0.052), G(x + 0.12, 4.93, 0.052), 0.06);
    }
    on(G, -0.1, len + 0.1, 4.96, 5.08, 0.1, WALL, 0.28);
  };
  const eaves = (G: Frame, len: number) => {
    on(G, -0.3, len + 0.3, EAVE - 0.55, EAVE - 0.3, 0.26, WALL, 0.28);
    on(G, -0.6, len + 0.6, EAVE - 0.3, EAVE, 0.6, WALL, 0.34);
    line(G(-0.6, EAVE + 0.02, 0.62), G(len + 0.6, EAVE + 0.02, 0.62), 0.4);
  };
  const plinth = (G: Frame, gaps: Array<[number, number]>, len: number) => {
    let x = -0.04;
    for (const [a, b] of [...gaps].sort((p, q) => p[0] - q[0])) {
      if (a > x) on(G, x, a, 0, PL, 0.06, ROSE, 0.26);
      x = b;
    }
    if (x < len) on(G, x, len + 0.04, 0, PL, 0.06, ROSE, 0.26);
  };
  const windowAt = (G: Frame, h: Hole) => {
    reveal(G, h, 0, -0.22, SALMON, 0.32);
    earedFrame(G, h);
    sash(G, h, -0.22, WALL, 0.7);
  };
  const doorAt = (G: Frame, h: Hole) => {
    reveal(G, h, 0, -0.2, SALMON, 0.34);
    earedFrame(G, h);
    face(outline(G, h, -0.19), WOOD, outOf(G));
    const sc = (h.s0 + h.s1) / 2;
    for (const [y0, y1] of [[h.y0 + 0.25, h.y0 + 1.2], [h.y0 + 1.4, h.y1 - 0.25]] as const) path(rect(G, sc, h.s1 - h.s0 - 0.3, y0, y1, -0.18), 0.28);
    box(G, h.s0 - 0.25, h.s1 + 0.25, 0, h.y0, 0.004, 0.35, GRANITE, 0.3);
  };

  // the court front: six even axes, the door under the fifth, a cellar light under the fourth
  {
    const [F, L] = wall(A, B, inside);
    const AX = [0, 1, 2, 3, 4, 5].map((i) => 3.24 + 3.16 * i);
    const door = hole(AX[4]!, 1.35, 0.15, 3.15);
    const holes: Hole[] = [door];
    for (const [i, a] of AX.entries()) {
      if (i !== 4) holes.push(hole(a, 1.3, ...g1));
      holes.push(hole(a, 1.25, ...f1));
    }
    holedWall(F, 0, L, 0, EAVE, holes, SALMON);
    plinth(F, [[door.s0 - 0.3, door.s1 + 0.3]], L);
    pebbleStrip(F, 0, L, 0.85, 71);
    for (const h of holes) (h === door ? doorAt : windowAt)(F, h);
    pane(F, rect(F, AX[3]!, 0.5, 0.35, 0.7, 0.062), 0.3, GLASS);
    string(F, L);
    eaves(F, L);
    lettering(F, 'HIC FUIT BIBLIOTHECA SCHOLA CORONENSIS · JOHANNES HONTERUS · 1547', 4.3, 13.4, 8.0, 0.22, 0.012);
    // plaques beside the door, a downpipe at each corner, lanterns on both corners
    on(F, AX[4]! + 1.05, AX[4]! + 1.55, 3.55, 3.95, 0.03, STONE, 0.3);
    pane(F, Array.from({ length: 10 }, (_, i): V3 => F(AX[4]! + 1.3 + Math.cos((i / 10) * Math.PI * 2) * 0.24, 2.45 + Math.sin((i / 10) * Math.PI * 2) * 0.3, 0.03)), 0.34, PANE);
    for (const s of [0.25, L - 0.25]) box(F, s - 0.05, s + 0.05, 0, EAVE - 0.1, 0.12, 0.22, WALL, 0.24);
    lantern(at(F, 0.4, 0.2), unit3to2(sub(F(0, 0, 1), F(0, 0, 0))), 4.5);
    lantern(at(F, L - 0.4, 0.2), unit3to2(sub(F(0, 0, 1), F(0, 0, 0))), 4.5);
    // rose quoins round the corner on the lane, long and short in turn
    if (LOD.rank >= 1) {
      const [Lf] = wall(A, Wl, inside);
      const rows = LOD.rank >= 2 ? 14 : 7;
      const rh = (EAVE - 0.55 - PL) / rows;
      for (let r = 0; r < rows; r++) {
        const y0 = PL + r * rh + 0.03;
        const y1 = PL + (r + 1) * rh - 0.03;
        box(F, -0.02, r % 2 ? 0.62 : 1.02, y0, y1, 0.004, 0.07, ROSE, 0.3);
        box(Lf, -0.02, r % 2 ? 1.02 : 0.62, y0, y1, 0.004, 0.07, ROSE, 0.3);
        box(F, L - (r % 2 ? 0.62 : 1.02), L + 0.02, y0, y1, 0.004, 0.07, ROSE, 0.3);
      }
    }
    // the court wing's steep hipped roof, three ox-eyes on the court slope, chimneys on the ridge
    const ridge = EAVE + (DC / 2 + 0.6) * k;
    const kk = (ridge - EAVE - 0.42) / (DC / 2 - 0.25);
    const onRoof = (d: number) => EAVE + 0.42 + (d - 0.25) * kk;
    roofKick([A, B, Bb, cSW], EAVE, ridge, DC / 2, SCHOOL_ROOF, SALMON, 0.78, 18, 1.03, 0.42);
    for (const s of [7.0, 10.3, 13.6]) oxEye(F, s, 1.6, onRoof(1.6), kk, 1.2, 1.75);
    for (const s of [6.6, 12.4]) chimney(F, s, DC / 2, ridge - 1.2, ridge + 1.0);
    const rod = F(DC / 2, ridge, -DC / 2);
    line(rod, [rod[0], rod[1] + 1.4, rod[2]], 0.45);
  }

  // the lane front: twelve axes from the corner, doors on the third and the eleventh
  {
    const [F, L] = wall(A, Wl, inside);
    const AX = Array.from({ length: 12 }, (_, i) => 2.2 + 3.0 * i);
    const doors = [AX[2]!, AX[10]!].map((a) => hole(a, 1.15, 0.22, 2.85));
    const holes: Hole[] = [...doors];
    for (const [i, a] of AX.entries()) {
      if (i !== 2 && i !== 10) holes.push(hole(a, 1.2, ...g1));
      holes.push(hole(a, 1.15, ...f1));
    }
    holedWall(F, 0, L, 0, EAVE, holes, SALMON);
    plinth(F, doors.map((d): [number, number] => [d.s0 - 0.3, d.s1 + 0.3]), L);
    pebbleStrip(F, 0, L, 0.85, 113);
    for (const h of holes) (doors.includes(h) ? doorAt : windowAt)(F, h);
    string(F, L);
    eaves(F, L);
    // the lettering reads west to east, so it runs back towards the corner
    lettering(F, 'ECCLESIAE · PAROCHIALIS · CORONENSIS · ANNO · 1388–1547', 9.6, 1.5, 8.0, 0.22, 0.012);
    lantern(at(F, 12.7, 0.1), unit3to2(sub(F(0, 0, 1), F(0, 0, 0))), 4.85, 0.75);
    for (const s of [AX[10]! + 1.3, L - 0.25]) box(F, s - 0.05, s + 0.05, 0, EAVE - 0.1, 0.12, 0.22, WALL, 0.24);
    // the lane wing's roof runs into the court roof's back slope; ox-eyes and a chimney
    const ridge = EAVE + (DL / 2 + 0.6) * k;
    const kk = (ridge - EAVE - 0.42) / (DL / 2 - 0.25);
    const onRoof = (d: number) => EAVE + 0.42 + (d - 0.25) * kk;
    roofKick([Wl, add(cSW, u, -3.2), add(I, u, -3.2), Wb], EAVE, ridge, DL / 2, SCHOOL_ROOF, SALMON, 0.78, 14, 1.03, 0.42);
    for (const s of [13.0, 18.6, 24.2, 29.8, 35.0]) oxEye(F, s, 1.2, onRoof(1.2), kk, 1.1, 1.55);
    chimney(F, 16.0, DL / 2, ridge - 1.2, ridge + 1.0);
  }

  // the back and end walls: plain closure for shadow volume (out of camera view)
  for (const [a, b] of [[Wl, Wb], [Wb, I], [I, Bb], [Bb, B]] as const) {
    const [G, L] = wall(a, b, inside);
    face([G(0, 0, 0), G(L, 0, 0), G(L, EAVE, 0), G(0, EAVE, 0)], SALMON, outOf(G));
    on(G, -0.6, L + 0.6, EAVE - 0.3, EAVE, 0.5, WALL, 0);
  }
}

/**
 * The little house closing the lane by C's west end (the one with "look" on its wall): two storeys of two axes,
 * a banded old ground floor with a barred window, a white sill course and framed windows upstairs, a hipped roof
 * with a capped chimney and a brick one; a lantern at the corner of the passage.
 */
function laneEndHouse() {
  const u: V2 = [-0.8724, 0.4889];
  const p: V2 = [-0.4889, -0.8724]; // northwards along the front
  // set back to the north so that C's west end hides its first metres from the court (it stands in the corner),
  // and wide enough to reach the corner where the back passage begins
  const F1: V2 = [-64.52, 46.22];
  const W = 8.7;
  const D = 8.5;
  const F2: V2 = [F1[0] + p[0] * W, F1[1] + p[1] * W];
  const B1: V2 = [F1[0] + u[0] * D, F1[1] + u[1] * D];
  const B2: V2 = [F2[0] + u[0] * D, F2[1] + u[1] * D];
  const Q: [V2, V2, V2, V2] = [F1, F2, B2, B1];
  const c = centroid(Q);
  const EAVE = 7.6;
  const [F0, L0] = wall(F1, F2, c);
  // the front is drawn from the first visible metres on: O metres stay hidden behind C
  const O = 2.2;
  const F: Frame = (s, y, t) => F0(s + O, y, t);
  const L = L0 - O;
  const holes = [hole(3.6, 1.05, 1.5, 3.1), hole(1.2, 1.0, 4.7, 6.4), hole(3.6, 1.0, 4.7, 6.4)];
  const boarded = hole(5.65, 1.05, 0.35, 2.4);
  holedWall(F, -O, L, 0, 3.9, [...holes, boarded], OLD_PLASTER);
  holedWall(F, -O, L, 3.9, EAVE, holes, STONE);
  for (let y = 0.8; y < 3.6; y += 0.45) joint(F, y, -O, L, [[2.85, 4.35, 1.35, 3.25], [4.95, 6.35, 0, 2.55], [4.45, 5.0, 2.6, 3.0]], 0.13);
  for (let y = 0.8, r = 0; y < 3.5; y += 0.45, r++) for (let x = (r % 2) * 0.55 + 0.4 - O; x < L; x += 1.1) if (free([[2.85, 4.35, 1.35, 3.25], [4.95, 6.35, 0, 2.55]], x, y, y + 0.45)) line(F(x, y, 0.012), F(x, y + 0.45, 0.012), 0.08);
  // a darker plinth, a boarded-up door by the corner, the bins under the window
  on(F, -O - 0.03, boarded.s0 - 0.12, 0, 0.35, 0.05, ROSE, 0.24);
  on(F, boarded.s1 + 0.12, L + 0.03, 0, 0.35, 0.05, ROSE, 0.24);
  reveal(F, boarded, 0.05, -0.12, OLD_PLASTER, 0.3);
  surround(F, boarded, 0.1, 0.05, STONE);
  face(outline(F, boarded, -0.11), WALL, outOf(F));
  for (let x = boarded.s0 + 0.18; x < boarded.s1; x += 0.18) line(F(x, boarded.y0, -0.1), F(x, boarded.y1, -0.1), 0.18);
  path([F(boarded.s0 + 0.15, 1.2, -0.1), F(boarded.s0 + 0.35, 1.45, -0.1), F(boarded.s0 + 0.55, 1.15, -0.1), F(boarded.s0 + 0.8, 1.5, -0.1)], 0.2, false);
  for (const [s, h] of [[3.2, 0.95], [3.85, 0.9]] as const) stack(at(F, s, 0.35), 0, 8, [[0, 0.22], [h, 0.25], [h + 0.06, 0.27]], STONE, 0.32);
  const [g, a, b] = holes as [Hole, Hole, Hole];
  reveal(F, g, 0.05, -0.2);
  surround(F, g, 0.12, 0.05, WALL, true);
  sash(F, g, -0.2, WALL, 0.7);
  for (let x = g.s0 + 0.15; x < g.s1; x += 0.17) line(F(x, g.y0, 0.07), F(x, g.y1, 0.07), 0.3);
  for (const h of [a, b]) {
    reveal(F, h, 0.05, -0.2);
    surround(F, h, 0.12, 0.05, WALL);
    pane(F, outline(F, { ...h, y0: h.y0 + 0.75 }, -0.19), 0.24, WALL);
    sash(F, { ...h, y1: h.y0 + 0.75 }, -0.2, WALL, 0.5, false);
    path(rect(F, (h.s0 + h.s1) / 2, 1.0, 4.05, 4.5, 0.012), 0.2);
  }
  on(F, -O - 0.05, L + 0.05, 3.9, 4.58, 0.06, WALL, 0.26);
  on(F, -O - 0.05, L + 0.05, 4.58, 4.68, 0.1, WALL, 0.26);
  on(F, -O - 0.4, L + 0.4, EAVE - 0.25, EAVE, 0.42, WALL, 0.3);
  on(F, 4.5, 4.95, 2.75, 2.88, 0.02, PANE, 0.3);
  box(F, 2.25, 2.33, 0, EAVE - 0.15, 0.1, 0.18, STONE, 0.22);
  for (const [s, e, side] of [[F2, B2, 1], [B2, B1, 0], [B1, F1, 0]] as const) {
    const [G, len] = wall(s, e, c);
    face([G(0, 0, 0), G(len, 0, 0), G(len, EAVE, 0), G(0, EAVE, 0)], OLD_PLASTER, outOf(G));
    on(G, -0.4, len + 0.4, EAVE - 0.25, EAVE, 0.42, WALL, 0.3);
    if (side) {
      casement(G, 3.0, 1.0, 4.9, 6.4);
      casement(G, 6.0, 1.0, 4.9, 6.4);
      lantern(at(G, 0.6, 0), unit3to2(sub(G(0, 0, 1), G(0, 0, 0))), 3.4);
    }
  }
  roofKick(Q, EAVE, EAVE + 3.4, 1.8, ROOF, STONE, 0.45, 10, 0.7, 0.3);
  chimney(F, 1.9, 3.6, EAVE + 2.2, EAVE + 3.9, STONE);
  const fs = sub(F(1, 0, 0), F(0, 0, 0));
  stack(at(F, 1.9, -3.6), Math.atan2(fs[2], fs[0]), 4, [[EAVE + 4.02, 0.46], [EAVE + 4.42, 0]], ROOF, 0.4);
  for (const [ds, dt] of [[-0.3, -0.3], [0.3, -0.3], [0.3, 0.3], [-0.3, 0.3]] as const) line(F(1.9 + ds, EAVE + 3.9, -3.6 + dt), F(1.9 + ds, EAVE + 4.02, -3.6 + dt), 0.3);
  chimney(F, 3.6, 4.4, EAVE + 2.5, EAVE + 4.0, ROSE);
}

/**
 * The narrow back passage of Curtea Honterus, from the end of the lane westwards: cobbles between the house above
 * and a long old house with banded plaster on the south side, a tiled garden wall on the north, and at its end a
 * two-storey house facing back down the passage with an arched timber door.
 */
function backPassage() {
  const u: V2 = [-0.8724, 0.4889];
  const nl: V2 = [0.4889, 0.8724];
  const P0: V2 = [-69.45, 36.74];
  const LEN = 26;
  const at2 = (s: number, t: number): V2 => [P0[0] + u[0] * s + nl[0] * t, P0[1] + u[1] * s + nl[1] * t];
  const ground = frame(P0, u, nl);
  // the passage is laid with the same gravel as the court and the lane
  gravel(ground, -0.4, LEN + 0.5, -2.8, 2.3, 3301);
  // the shadow along the foot of the south side (the house by the library, then the garden wall): the shadow map
  // lets a thin line of sun through at a wall's foot, which from the court shows as a white slit
  {
    const foot: Array<[number, number]> = [[-0.4, -2.2], [9.6, -2.78], [LEN, -2.0]];
    const SHADE: V3 = [GRAVEL[0] * 0.865, GRAVEL[1] * 0.825, GRAVEL[2] * 0.75];
    for (let i = 0; i < foot.length - 1; i++) {
      const [s0, t0] = foot[i]!;
      const [s1, t1] = foot[i + 1]!;
      face([ground(s0, 0.011, t0 - 0.1), ground(s1, 0.011, t1 - 0.1), ground(s1, 0.011, t1 + 0.4), ground(s0, 0.011, t0 + 0.4)], SHADE, [0, 1, 0]);
    }
    // and along the north side: the lane-end house, then the long old house
    const north: Array<[number, number]> = [[0.2, 1.98], [8.86, 1.98], [8.86, 2.3], [LEN, 2.3]];
    for (let i = 0; i < north.length - 1; i++) {
      const [s0, t0] = north[i]!;
      const [s1, t1] = north[i + 1]!;
      if (s1 - s0 < 0.01) continue;
      face([ground(s0, 0.011, t0 - 0.4), ground(s1, 0.011, t1 - 0.4), ground(s1, 0.011, t1 + 0.1), ground(s0, 0.011, t0 + 0.1)], SHADE, [0, 1, 0]);
    }
  }
  // the long old house on the south side, behind the lane-end house
  {
    const Q: [V2, V2, V2, V2] = [at2(8.9, 2.3), at2(LEN, 2.3), at2(LEN, 9.0), at2(8.9, 9.0)];
    const c = centroid(Q);
    const [F, L] = wall(Q[0], Q[1], c);
    face([F(0, 0, 0), F(L, 0, 0), F(L, 7.4, 0), F(0, 7.4, 0)], OLD_PLASTER, outOf(F));
    for (let y = 0.42; y < 3.6; y += 0.42) line(F(0, y, 0.012), F(L, y, 0.012), 0.12);
    on(F, -0.05, L + 0.05, 3.7, 3.9, 0.08, STONE, 0.24);
    for (const s of [2.2, 5.6, 9.0]) casement(F, s, 0.9, 4.6, 6.2);
    on(F, -0.4, L + 0.4, 7.15, 7.4, 0.4, STONE, 0.3);
    for (const [a, b] of [[Q[1], Q[2]], [Q[2], Q[3]], [Q[3], Q[0]]] as const) {
      const [G, len] = wall(a, b, c);
      face([G(0, 0, 0), G(len, 0, 0), G(len, 7.4, 0), G(0, 7.4, 0)], OLD_PLASTER, outOf(G));
    }
    roofKick(Q, 7.4, 10.6, 3.4, ROOF, STONE, 0.4, 8, 0.6, 0.25);
  }
  // the garden wall on the north side, coped with tiles, beyond the house next to the passage
  {
    // it starts against the north face of the house beside the library, so no slit of empty paper shows
    const [F, L] = wall(at2(9.6, -2.78), at2(LEN, -2.0), at2(15, -6));
    face([F(0, 0, 0), F(L, 0, 0), F(L, 3.2, 0), F(0, 3.2, 0)], STONE, outOf(F));
    for (const side of [-1, 1]) face([F(-0.1, 3.2, side * 0.28), F(L + 0.1, 3.2, side * 0.28), F(L + 0.1, 3.55, 0), F(-0.1, 3.55, 0)], ROOF, [0, 1, 0]);
    line(F(-0.1, 3.55, 0), F(L + 0.1, 3.55, 0), 0.36);
    line(F(-0.1, 3.2, 0.28), F(L + 0.1, 3.2, 0.28), 0.3);
  }
  // the house at the end, facing back down the passage
  {
    const p: V2 = [-nl[0], -nl[1]];
    const end = at2(LEN, 0);
    const F1: V2 = [end[0] - p[0] * 4, end[1] - p[1] * 4];
    const F2: V2 = [end[0] + p[0] * 4, end[1] + p[1] * 4];
    const Q: [V2, V2, V2, V2] = [F1, F2, [F2[0] + u[0] * 8, F2[1] + u[1] * 8], [F1[0] + u[0] * 8, F1[1] + u[1] * 8]];
    const c = centroid(Q);
    const [F, L] = wall(F1, F2, c);
    const H = 6.8;
    const door = hole(2.0, 1.2, 0.02, 2.6, true);
    const holes: Hole[] = [door, hole(4.0, 0.95, 1.3, 2.6), hole(6.0, 0.95, 1.3, 2.6)];
    for (const a of [2.0, 4.0, 6.0]) holes.push(hole(a, 0.95, 4.1, 5.6));
    holedWall(F, 0, L, 0, H, holes, OLD_PLASTER);
    for (const h of holes) {
      reveal(F, h, 0.04, -0.22);
      surround(F, h, 0.1, 0.04, STONE);
      if (h === door) {
        face(outline(F, h, -0.21), WOOD, outOf(F));
        line(F(2.0, 0.02, -0.2), F(2.0, 2.0, -0.2), 0.3);
      } else sash(F, h, -0.22, WALL, 0.7, false);
    }
    on(F, -0.05, L + 0.05, 3.5, 3.65, 0.07, STONE, 0.22);
    on(F, -0.4, L + 0.4, H - 0.25, H, 0.4, STONE, 0.3);
    for (const [a, b] of [[Q[1], Q[2]], [Q[2], Q[3]], [Q[3], Q[0]]] as const) {
      const [G, len] = wall(a, b, c);
      face([G(0, 0, 0), G(len, 0, 0), G(len, H, 0), G(0, H, 0)], OLD_PLASTER, outOf(G));
    }
    roofKick(Q, H, H + 3.2, 3.0, ROOF, STONE, 0.4, 10, 0.6, 0.25);
    box(F, 3.55, 4.45, H + 0.95, H + 1.75, -2.1, -1.3, STONE, 0.3);
    pane(F, rect(F, 4.0, 0.45, H + 1.08, H + 1.55, -1.298), 0.3, GLASS);
    wedge(F, 3.45, 4.55, H + 1.75, H + 1.98, -2.2, -1.2, ROOF, 0.3);
  }
}


// ───────────── the court's ground and furniture ─────────────

/** the court's fine pale gravel, a shade deeper than the paper */
const GRAVEL: V3 = PAPER.map((v, i) => v * 0.72 + GRANITE[i]! * 0.28) as V3;
/** the darker grains in it */
const PEBBLE_DARK: V3 = GRANITE.map((v) => v * 0.93) as V3;
/** the timber of the court's benches */
const TIMBER: V3 = WOOD.map((v) => v * 0.94) as V3;

/** Fine gravel over a frame's (s, t) rectangle: a pale ground face strewn with small pebbles in a darker and a
 * lighter tone, which close up read as stones and far off melt into the ground's colour. */
function gravel(G: Frame, s0: number, s1: number, t0: number, t1: number, seed: number, step = 0.26) {
  face([G(s0, 0.008, t0), G(s1, 0.008, t0), G(s1, 0.008, t1), G(s0, 0.008, t1)], GRAVEL, [0, 1, 0]);
  if (LOD.gravelKeep <= 0) return;
  let st = seed;
  const rnd = () => (st = (st * 16807) % 2147483647) / 2147483647;
  let keepSt = seed ^ 0x5a5a;
  const keepRnd = () => (keepSt = (keepSt * 16807) % 2147483647) / 2147483647;
  for (let s = s0; s < s1; s += step) {
    for (let t = t0; t < t1; t += step) {
      const x = s + rnd() * step;
      const z = t + rnd() * step;
      const r0 = 0.025 + rnd() * rnd() * 0.06;
      const a = rnd() * Math.PI * 2;
      const dark = rnd() < 0.6;
      const p = G(x, 0, z);
      const dist = Math.hypot(p[0] - CAM.eye[0], p[2] - CAM.eye[2]);
      if (rnd() > Math.min(1, (13 / dist) ** 2.5)) continue;
      const corners = rnd() < 0.5 ? 3 : 4;
      if (LOD.gravelKeep < 1 && keepRnd() > LOD.gravelKeep) {
        for (let i = 0; i < corners * 2; i++) rnd();
        continue;
      }
      const r = r0 * LOD.gravelSizeScale * Math.min(2.2, 1 + Math.max(0, dist - 14) / 16);
      const stretch = Math.min(3, 1 + Math.max(0, dist - 16) / 8);
      const fade = Math.min(0.15, Math.max(0, (dist - 18) / 60));
      const tone = (dark ? PEBBLE_DARK : WALL).map((v, i) => v * (1 - fade) + GRAVEL[i]! * fade) as V3;
      const ru = (p[0] - CAM.eye[0]) / dist;
      const rv = (p[2] - CAM.eye[2]) / dist;
      const P = Array.from({ length: corners }, (_, i): V3 => {
        const b = a + (i / corners) * Math.PI * 2 + (rnd() - 0.5) * 0.6;
        const q = r * (0.7 + rnd() * 0.5);
        const across = Math.cos(b) * q;
        const along = Math.sin(b) * q * 0.8 * stretch;
        return [p[0] - rv * across + ru * along, 0.013, p[2] + ru * across + rv * along];
      });
      if (z < -0.25 && x > -12.8 && x < -0.25) continue;
      face(P, tone, [0, 1, 0]);
      if (LOD.rank >= 3 && r > 0.06 && dist < 18) path(P, 0.12);
    }
  }
}

/** A strip of large white pebbles along the foot of a wall (t from 0 outwards). */
function pebbleStrip(G: Frame, s0: number, s1: number, width: number, seed: number) {
  let st = seed;
  const rnd = () => (st = (st * 16807) % 2147483647) / 2147483647;
  face([G(s0, 0.01, 0.02), G(s1, 0.01, 0.02), G(s1, 0.01, width), G(s0, 0.01, width)], PAPER, [0, 1, 0]);
  line(G(s0, 0.02, width), G(s1, 0.02, width), 0.16);
  if (!LOD.pebbleRings) return;
  for (let s = s0 + 0.08; s < s1 - 0.08; s += 0.17) {
    for (let t = 0.1; t < width - 0.06; t += 0.16) {
      const r = 0.04 + rnd() * 0.035;
      const cx = s + (rnd() - 0.5) * 0.06;
      const cz = t + (rnd() - 0.5) * 0.06;
      path(Array.from({ length: 6 }, (_, i): V3 => G(cx + Math.cos((i / 6) * Math.PI * 2 + st) * r, 0.022, cz + Math.sin((i / 6) * Math.PI * 2 + st) * r * 0.8)), 0.06);
    }
  }
}

/** A band of granite setts along a smooth path of ground points (x, z), `width` wide. */
function settPath(points: V2[], width: number) {
  const P: V2[] = [];
  const curveSteps = LOD.rank >= 2 ? 12 : 6;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;
    for (let k = 0; k < curveSteps; k++) {
      const t = k / curveSteps;
      const t2 = t * t;
      const t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      P.push([cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  P.push(points[points.length - 1]!);
  const side = (i: number, k: number): V3 => {
    const a = P[Math.max(0, i - 1)]!;
    const b = P[Math.min(P.length - 1, i + 1)]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [P[i]![0] - (dz / l) * k, 0.012, P[i]![1] + (dx / l) * k];
  };
  let run = 0;
  const jStep = LOD.settJointStep;
  for (let i = 0; i < P.length - 1; i++) {
    const q = [side(i, -width / 2), side(i + 1, -width / 2), side(i + 1, width / 2), side(i, width / 2)];
    face(q, GRANITE, [0, 1, 0]);
    line(q[0]!, q[1]!, 0.22);
    line(q[3]!, q[2]!, 0.22);
    if (jStep <= 0) continue;
    const seg = Math.hypot(P[i + 1]![0] - P[i]![0], P[i + 1]![1] - P[i]![1]);
    const before = run;
    run += seg;
    for (let m = Math.ceil(before / jStep); m * jStep < run; m++) {
      const f = (m * jStep - before) / seg;
      const lerp = (k: number): V3 => {
        const a = side(i, k);
        const b = side(i + 1, k);
        return [a[0] + (b[0] - a[0]) * f, 0.014, a[2] + (b[2] - a[2]) * f];
      };
      line(lerp(-width / 2), lerp(width / 2), 0.1);
      if (LOD.settStaggerTicks) {
        const off = m % 2 ? 0.25 : -0.25;
        line(lerp(off * width - 0.11), lerp(off * width + 0.11), 0.06);
      }
    }
  }
}

/** The court's timber bench: a low cube of stacked planks laid like a crib, boarded on top. */
function plankBench(G: Frame, s: number, t: number, w: number, d: number, h = 0.55) {
  const s0 = s - w / 2;
  const s1 = s + w / 2;
  const t0 = t - d / 2;
  const t1 = t + d / 2;
  box(G, s0, s1, 0, h, t0, t1, TIMBER, 0.42);
  if (LOD.benchDetail === 'box') return;
  const n = LOD.benchDetail === 'full' ? 5 : 3;
  for (let i = 1; i < n; i++) path([G(s0, (h * i) / n, t0), G(s1, (h * i) / n, t0), G(s1, (h * i) / n, t1), G(s0, (h * i) / n, t1)], 0.24);
  if (LOD.benchDetail === 'full') {
    for (let i = 0; i < n; i++) {
      const y0 = (h * i) / n;
      const y1 = (h * (i + 1)) / n;
      const e = 0.1;
      if (i % 2) for (const tt of [t0, t1]) for (const ss of [s0 + e, s1 - e]) line(G(ss, y0, tt), G(ss, y1, tt), 0.14);
      else for (const ss of [s0, s1]) for (const tt of [t0 + e, t1 - e]) line(G(ss, y0, tt), G(ss, y1, tt), 0.14);
    }
  }
  const boards = Math.round(d / (LOD.benchDetail === 'full' ? 0.2 : 0.4));
  for (let k = 1; k < boards; k++) line(G(s0, h, t0 + (d * k) / boards), G(s1, h, t0 + (d * k) / boards), 0.2);
}

/** A grey planter box with a clipped shrub. */
function planter(G: Frame, s: number, t: number, w = 1.0, d = 0.5) {
  box(G, s - w / 2, s + w / 2, 0, 0.45, t - d / 2, t + d / 2, PANE, 0.38);
  stack(at(G, s, t), 0.4, 7, [[0.42, 0.26], [0.6, 0.42], [0.84, 0.38], [1.02, 0.2], [1.08, 0]], LEAF_SHADE, 0.24);
}

/** The forecourt of the old library, as photographed: timber benches, planters along the wall, the exhibition's
 * A-board by the door, a low iron bench and a notice case under the last window, and the white pebble strip. */
function libraryForecourt() {
  const A: V2 = [-37.3, 16.5];
  const B: V2 = [-45.2, -4.2];
  const [F] = wall(A, B, [-42, 12]);
  for (const [s, t, w, d] of [[6.0, 3.8, 2.0, 1.4], [14.2, 3.8, 2.0, 1.4], [5.6, 19.4, 2.3, 1.6]] as const) plankBench(F, s, t, w, d);
  planter(F, 9.4, 1.15);
  planter(F, 12.0, 1.15);
  // the A-board by the door
  {
    const s = 14.95;
    const t = 0.95;
    const front = [F(s - 0.33, 0, t + 0.28), F(s + 0.33, 0, t + 0.28), F(s + 0.33, 1.3, t), F(s - 0.33, 1.3, t)];
    const back = [F(s - 0.33, 0, t - 0.28), F(s + 0.33, 0, t - 0.28), F(s + 0.33, 1.3, t), F(s - 0.33, 1.3, t)];
    face(front, PANE, outOf(F));
    face(back, PANE, sub(F(0, 0, 0), F(0, 0, 1)));
    path(front, 0.42);
    path(back, 0.3);
    path([F(s - 0.24, 0.4, t + 0.195), F(s + 0.24, 0.4, t + 0.195), F(s + 0.24, 1.15, t + 0.035), F(s - 0.24, 1.15, t + 0.035)], 0.3);
  }
  // the low iron bench against the wall and the notice case beside it
  {
    const s = 19.0;
    const seat = [F(s - 0.75, 0.45, 0.15), F(s + 0.75, 0.45, 0.15), F(s + 0.75, 0.45, 0.6), F(s - 0.75, 0.45, 0.6)];
    path(seat, 0.45);
    for (const [ss, tt] of [[s - 0.7, 0.18], [s + 0.7, 0.18], [s - 0.7, 0.57], [s + 0.7, 0.57]] as const) line(F(ss, 0, tt), F(ss, 0.45, tt), 0.42);
    for (const tt of [0.27, 0.38, 0.49]) line(F(s - 0.75, 0.45, tt), F(s + 0.75, 0.45, tt), 0.2);
    box(F, 20.15, 21.05, 0.75, 1.5, 0.06, 0.28, PANE, 0.36);
    for (const ss of [20.25, 20.95]) line(F(ss, 0, 0.17), F(ss, 0.75, 0.17), 0.4);
  }
}

function buildScene() {
  church();
  statue();
  statueSurround();
  buildingB();
  buildingC();
  // Building B south rear wing (shadow-closure volume behind Building B)
  prism([[-5.8, 34.9], [-4.1, 39.5], [-14.7, 43.6], [-16.5, 39.0]], 0, 12.6, WALL, 0);
  roof([[-16.5, 39.0], [-5.8, 34.9], [-4.1, 39.5], [-14.7, 43.6]], 12.6, 15.4, 3.2, SCHOOL_ROOF, WALL, 0.38, 0);

  // East end of Curtea Honterus: Evangelical Parish House (Curtea Johannes Honterus nr. 2, OSM way 270786618)
  {
    const P2: [V2, V2, V2, V2] = [[6.3, 10.7], [17.8, 7.6], [19.1, 21.0], [8.9, 27.1]];
    const c2 = centroid(P2);
    prism(P2, 0, 8.6, STONE, 0.45, false);
    roof([[6.3, 10.7], [17.8, 7.6], [19.1, 21.0], [8.9, 27.1]], 8.6, 12.8, 5.2, ROOF, STONE, 0.46, 12);
    const parishWalls: Array<[V2, V2]> = [
      [[6.3, 10.7], [17.8, 7.6]],
      [[8.9, 27.1], [6.3, 10.7]],
    ];
    for (const [a, b] of parishWalls) {
      const [Fp, Lp] = wall(a, b, c2);
      box(Fp, 0, Lp, 0, 0.55, 0, 0.08, GRANITE, 0.24);
      box(Fp, 0, Lp, 3.95, 4.22, 0, 0.16, WALL, 0.28);
      box(Fp, -0.06, Lp + 0.06, 8.28, 8.6, 0, 0.28, WALL, 0.34);
      for (const px of [0.35, Lp / 2, Lp - 0.35]) box(Fp, px - 0.22, px + 0.22, 0.55, 8.28, 0, 0.1, WALL, 0.2);
      const nb = Math.max(2, Math.floor(Lp / 3.6));
      for (let i = 0; i < nb; i++) {
        const sx = (Lp * (i + 0.5)) / nb;
        casement(Fp, sx, 1.08, 1.15, 3.25);
        casement(Fp, sx, 1.08, 4.95, 7.35);
        gablet(Fp, sx - 0.72, sx + 0.72, 7.5, 0.28, 0, 0.2, WALL, 0.28);
      }
    }
    // Strada Hans Benkner (Oberes Schulgässel, OSM way 24830855) & buildings receding south-east towards Tâmpa
    block([[9.2, 31.3], [15.0, 30.8], [15.4, 45.2], [9.2, 45.6]], 8.4, 3.4); // way 270786594
    block([[1.8, 39.0], [5.2, 72.1], [-2.3, 73.1], [-4.6, 46.5], [-13.4, 47.1], [-13.6, 43.2], [-4.1, 39.5]], 8.8, 3.6); // way 270786622
    block([[9.2, 45.6], [22.9, 44.6], [26.1, 52.1], [17.1, 83.6], [10.2, 68.4]], 8.2, 3.5); // way 270786579
    block([[6.4, 73.1], [12.7, 85.4], [4.6, 89.8], [-1.3, 78.1]], 7.8, 3.2); // way 270786607
    // Cobbled surface & bollards on Strada Hans Benkner between Building B and nr. 2
    const [benkner] = wall([-1.9, 18.4], [3.2, 31.5], [-10, 25]);
    for (let s = 0; s <= 26; s += 1.8) line(benkner(s, 0.022, 0.4), benkner(s, 0.022, 7.8), 0.07);
    for (const t of [0.45, 7.75]) line(benkner(-1, 0.025, t), benkner(28, 0.025, t), 0.18);
    for (const s of [0.6, 3.2, 5.8]) stack(((): V2 => { const p = benkner(s, 0, 1.15); return [p[0], p[2]]; })(), 0, 6, [[0, 0.11], [0.78, 0.09], [0.86, 0]], BRONZE, 0.45);
  }

  // the court is laid with fine pale gravel, from the church's fence to the school and back to the old library;
  // a band of granite setts sweeps from the library door to the church's west front
  const ax = Math.atan2(-12.9, 39.5);
  const U: V2 = [Math.cos(ax), Math.sin(ax)];
  const N: V2 = [-U[1], U[0]];
  const court = frame([-13.1, -3.0], U, N);
  gravel(court, -30.5, -0.2, -12, 25, 911);
  gravel(court, -0.2, 16, 2.4, 24, 577);
  settPath([[-42.0, 1.3], [-35.5, 0.9], [-29.4, -0.15], [-20.1, -3.14], [-16.1, -7.3]], 1.0);
  // the court's timber benches (with their placed offset [0.77, 0, 1.61])
  const benchCourt = frame([-13.1 + 0.77, -3.0 + 1.61], U, N);
  for (const [s0, s1, t0, t1] of [
    [-4.8, -2.1, 6.8, 7.65],
    [3.8, 6.5, 6.8, 7.65],
    [13.2, 15.9, 9.4, 10.25],
  ] as const) plankBench(benchCourt, (s0 + s1) / 2, (t0 + t1) / 2, 2.0, 1.45);
  libraryForecourt();
  // Wrought-iron railings along the visible south-west bays of the Black Church
  {
    const [S] = wall([-13.1, -3.0], [26.4, -15.9], [5, -25]);
    const IRON: V3 = [0.33, 0.33, 0.35];
    const bays: Array<[number, number, number]> = [
      [0.16, 2.13, 1.25],
      [4.07, 9.93, 1.3],
      [11.87, 17.73, 1.3],
    ];
    const spear = (x: number, t: number) => {
      const c = S(x, 1.37, t);
      const tip = S(x, 1.47, t);
      const foot = S(x, 1.31, t);
      const ring = [S(x - 0.03, 1.37, t), S(x, 1.37, t + 0.03), S(x + 0.03, 1.37, t), S(x, 1.37, t - 0.03)];
      for (let i = 0; i < 4; i++) {
        faceRef([ring[i]!, ring[(i + 1) % 4]!, tip], IRON, c);
        faceRef([ring[i]!, ring[(i + 1) % 4]!, foot], IRON, c);
      }
    };
    for (const [a, b, t] of bays) {
      bar(S(a, 0.12, t), S(b, 0.12, t), 0.045, IRON, 0.3);
      bar(S(a, 1.18, t), S(b, 1.18, t), 0.045, IRON, 0.3);
      for (const x of [a, b]) {
        bar(S(x, 0, t), S(x, 1.42, t), 0.06, IRON, 0.25);
        stack([S(x, 0, t)[0], S(x, 0, t)[2]], Math.atan2(-12.9, 39.5), 4, [[1.42, 0.045], [1.47, 0.045], [1.55, 0]], IRON, 0.2, false);
      }
      if (LOD.railingBarStep > 0) {
        for (let x = a + LOD.railingBarStep; x <= b - 0.1; x += LOD.railingBarStep) {
          bar(S(x, 0, t), S(x, 1.33, t), 0.022, IRON);
          if (LOD.railingSpears) spear(x, t);
        }
      }
      if (LOD.rank >= 1) {
        for (const x of [a + 0.6, b - 0.6]) bar(S(x, 1.18, t), S(x, 0, t - 0.7), 0.025, IRON);
      }
    }
  }
  bibliotheca();
  laneEndHouse();
  backPassage();
  block([[-82.5, 32.3], [-74.24, 27.5], [-70.25, 34.63], [-79.6, 39.2]], 8, 3.5); // up to the library's west gable
  // Shadow-only Piața Honterus / Strada Paul Richter burgher blocks west-north-west of Bibliotheca: they frame the
  // afternoon sunbeam through the open square between the Black Church Tower and Bibliotheca directly onto Building B's
  // central entrance, casting a realistic pitched-roof shadow across Building C, the lane, and the western court
  // without intruding into the paper sky above Bibliotheca's roof.
  EMIT_SHADOW_ONLY = true;
  block([[-44.2, -0.5], [-51.2, -12.7], [-76.0, 0.5], [-68.5, 12.5]], 31.5, 4.5, false);
  block([[-64.0, 8.0], [-74.0, -0.5], [-106.0, 16.5], [-95.0, 35.5]], 31.5, 4.5, false);
  block([[-54.5, -24.5], [-46.0, -3.5], [-52.0, 0.3], [-61.8, -18.7]], 18.0, 5.0, false);
  EMIT_SHADOW_ONLY = false;

  // the lane between the library and C is gravel like the court, to the house that closes it
  const [lane] = wall([-37.3, 16.5], [-67.1, 33.2], [-55, 20]);
  gravel(lane, 0.6, 38.5, 0.9, 11.8, 4243);

  // Subtle architectural maquette contour ridge of Mount Tâmpa rising south-south-east behind Building B & Strada Hans Benkner
  tampaBackdrop();

  // OpenStreetMap node/14125053803 ([15.9, -9.6]): the corner framing linden tree beside the Black Church
  const emitTreeFoliage = withPlacement(TREE_PLACE, () => cornerTree([15.9, -9.6]));
  CASTERS = TRI.length / 9;
  withPlacement(TREE_PLACE, emitTreeFoliage);
  if (HERO_CULL) {
    cullAndPartitionGeometry();
  } else {
    N_BOTH = CASTERS;
    N_MAIN = TRI.length / 9;
    for (let i = 0; i < SHADOW_ONLY_TRI.length; i++) TRI.push(SHADOW_ONLY_TRI[i]!);
    SHADOW_ONLY_TRI.length = 0;
    N_SHADOW_END = TRI.length / 9;
  }
}

export interface SceneBuildMetrics {
  tier: LodTier;
  heroCulled: boolean;
  buildMs: number;
  casterTris: number;
  foliageTris: number;
  visibleTris: number;
  shadowOnlyTris: number;
  totalTris: number;
  inkLines: number;
  vertexBufferBytes: number;
}

export function rebuildSceneForLod(tier: LodTier, heroCull: boolean): SceneBuildMetrics {
  LOD = LOD_SPECS[tier];
  HERO_CULL = heroCull;
  TRI.length = 0;
  SHADOW_ONLY_TRI.length = 0;
  LIN.length = 0;
  CASTERS = 0;
  N_BOTH = 0;
  N_MAIN = 0;
  N_SHADOW_END = 0;
  EMIT_SHADOW_ONLY = false;
  XFORM_P = null;
  XFORM_N = null;
  const t0 = performance.now();
  buildScene();
  const buildMs = performance.now() - t0;
  const casterTris = Math.round(N_BOTH / 3);
  const visibleTris = Math.round(N_MAIN / 3);
  const foliageTris = visibleTris - casterTris;
  const shadowOnlyTris = Math.round((N_SHADOW_END - N_MAIN) / 3);
  const totalTris = casterTris + foliageTris + shadowOnlyTris;
  const inkLines = Math.round(LIN.length / 8);
  const vertexBufferBytes = TRI.length * 4 + LIN.length * 4;
  return {
    tier,
    heroCulled: heroCull,
    buildMs,
    casterTris,
    foliageTris,
    visibleTris,
    shadowOnlyTris,
    totalTris,
    inkLines,
    vertexBufferBytes,
  };
}

/**
 * Strips out-of-frustum & completely fogged triangles/lines across the full camera parallax + scroll + aspect-ratio
 * envelope (with +22 % NDC safety margin), while keeping out-of-frustum shadow-casting triangles in a dedicated tail
 * slice [N_MAIN..N_SHADOW_END) so the main render pass never processes them.
 * Zero heap allocations per primitive — runs in ~3 ms at startup.
 */
function cullAndPartitionGeometry() {
  const fAx = Math.atan2(-12.9, 39.5);
  const fCos = Math.cos(fAx);
  const fSin = Math.sin(fAx);
  const isFogged = (x: number, z: number) => {
    const dx = x + 18;
    const dz = z - 22;
    const u = (dx * fCos + dz * fSin) / 92;
    const v = (-dx * fSin + dz * fCos) / 78;
    return u * u + v * v >= 2.12 * 2.12;
  };

  // Extract 5 world-space frustum half-planes [nx, ny, nz, d] (nx*x + ny*y + nz*z + d >= 0) per corner eye pose,
  // using a true superset lens that combines the tallest vertical FOV (aspect 1.2) AND widest horizontal FOV (aspect 3.8)
  // simultaneously, expanded by M = 1.22 (+22 % NDC safety margin) across px ∈ [-1.45, +1.45], oy ∈ [-0.85, +2.65].
  const M = 1.22;
  const NEAR = 0.3;
  const side = unit(cross(sub(CAM.look, CAM.eye), [0, 1, 0]));
  const fovyTall = 2 * Math.atan(Math.tan(CAM.hfov / 2) / 1.2);
  const fovyWide = 2 * Math.atan(Math.tan(CAM.hfov / 2) / FRAME);
  const aspSuper = (3.8 * Math.tan(fovyWide / 2)) / Math.tan(fovyTall / 2);
  const frustums: Float64Array[] = [];
  for (const [px, oy] of [
    [-1.45, -0.85],
    [1.45, -0.85],
    [-1.45, 2.65],
    [1.45, 2.65],
  ] as const) {
    const ox = px * 1.3;
    const eye: V3 = [CAM.eye[0] + side[0] * ox, CAM.eye[1] + oy, CAM.eye[2] + side[2] * ox];
    const look: V3 = [CAM.look[0], CAM.look[1] + oy, CAM.look[2]];
    const m = mul(persp(fovyTall, aspSuper, 0.35, 900, 0, CAM.horizon), lookAt(eye, look));
    // Rows of column-major m: r0=[m0,m4,m8,m12], r1=[m1,m5,m9,m13], r3=[m3,m7,m11,m15]
    const pl = new Float64Array(20);
    // 0: w - NEAR >= 0
    pl[0] = m[3]!; pl[1] = m[7]!; pl[2] = m[11]!; pl[3] = m[15]! - NEAR;
    // 1: x + M*w >= 0
    pl[4] = m[0]! + M * m[3]!; pl[5] = m[4]! + M * m[7]!; pl[6] = m[8]! + M * m[11]!; pl[7] = m[12]! + M * m[15]!;
    // 2: M*w - x >= 0
    pl[8] = M * m[3]! - m[0]!; pl[9] = M * m[7]! - m[4]!; pl[10] = M * m[11]! - m[8]!; pl[11] = M * m[15]! - m[12]!;
    // 3: y + M*w >= 0
    pl[12] = m[1]! + M * m[3]!; pl[13] = m[5]! + M * m[7]!; pl[14] = m[9]! + M * m[11]!; pl[15] = m[13]! + M * m[15]!;
    // 4: M*w - y >= 0
    pl[16] = M * m[3]! - m[1]!; pl[17] = M * m[7]! - m[5]!; pl[18] = M * m[11]! - m[9]!; pl[19] = M * m[15]! - m[13]!;
    frustums.push(pl);
  }

  const triInFrustums = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): boolean => {
    for (let f = 0; f < frustums.length; f++) {
      const pl = frustums[f]!;
      let out = false;
      for (let p = 0; p < 20; p += 4) {
        const nx = pl[p]!, ny = pl[p + 1]!, nz = pl[p + 2]!, d = pl[p + 3]!;
        if (nx * x0 + ny * y0 + nz * z0 + d < 0 && nx * x1 + ny * y1 + nz * z1 + d < 0 && nx * x2 + ny * y2 + nz * z2 + d < 0) {
          out = true;
          break;
        }
      }
      if (!out) return true;
    }
    return false;
  };

  const segInFrustums = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean => {
    for (let f = 0; f < frustums.length; f++) {
      const pl = frustums[f]!;
      let t0 = 0;
      let t1 = 1;
      let ok = true;
      for (let p = 0; p < 20; p += 4) {
        const nx = pl[p]!, ny = pl[p + 1]!, nz = pl[p + 2]!, d = pl[p + 3]!;
        const d0 = nx * x0 + ny * y0 + nz * z0 + d;
        const d1 = nx * x1 + ny * y1 + nz * z1 + d;
        if (d0 < 0 && d1 < 0) {
          ok = false;
          break;
        }
        if (d0 < 0 !== d1 < 0) {
          const t = d0 / (d0 - d1);
          if (d0 < 0) t0 = Math.max(t0, t);
          else t1 = Math.min(t1, t);
          if (t0 > t1) {
            ok = false;
            break;
          }
        }
      }
      if (ok) return true;
    }
    return false;
  };

  // Sun-ortho shadow beam bounds covering all visible courtyard receivers across ±4.5° sun shift
  const sunAz = SUN.az;
  const sunL = unit([Math.cos(SUN.el) * Math.cos(sunAz), Math.sin(SUN.el), Math.cos(SUN.el) * Math.sin(sunAz)]);
  const sunC: V3 = [-30, 15, 35];
  const sv = lookAt([sunC[0] + sunL[0] * 300, sunC[1] + sunL[1] * 300, sunC[2] + sunL[2] * 300], sunC);
  let sLoX = Infinity, sHiX = -Infinity, sLoY = Infinity, sHiY = -Infinity;
  for (let i = 0; i < 8; i++) {
    const p = xform(sv, [i & 1 ? 26 : -86, (i >> 1) & 1 ? 30 : 0, (i >> 2) & 1 ? 82 : -10]);
    sLoX = Math.min(sLoX, p[0]); sHiX = Math.max(sHiX, p[0]);
    sLoY = Math.min(sLoY, p[1]); sHiY = Math.max(sHiY, p[1]);
  }
  sLoX -= 6; sHiX += 6; sLoY -= 6; sHiY += 6;
  const inShadowBeam = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): boolean => {
    const ax0 = sv[0]! * x0 + sv[4]! * y0 + sv[8]! * z0 + sv[12]!;
    const bx0 = sv[0]! * x1 + sv[4]! * y1 + sv[8]! * z1 + sv[12]!;
    const cx0 = sv[0]! * x2 + sv[4]! * y2 + sv[8]! * z2 + sv[12]!;
    if (Math.max(ax0, bx0, cx0) < sLoX || Math.min(ax0, bx0, cx0) > sHiX) return false;
    const ay0 = sv[1]! * x0 + sv[5]! * y0 + sv[9]! * z0 + sv[13]!;
    const by0 = sv[1]! * x1 + sv[5]! * y1 + sv[9]! * z1 + sv[13]!;
    const cy0 = sv[1]! * x2 + sv[5]! * y2 + sv[9]! * z2 + sv[13]!;
    return Math.max(ay0, by0, cy0) >= sLoY && Math.min(ay0, by0, cy0) <= sHiY;
  };

  const bothTris: number[] = [];
  const foliageTris: number[] = [];
  const shadowOnlyTris: number[] = SHADOW_ONLY_TRI.slice();
  SHADOW_ONLY_TRI.length = 0;
  const totalTriVerts = TRI.length / 9;

  for (let v = 0; v < totalTriVerts; v += 3) {
    const r = v * 9;
    const x0 = TRI[r]!, y0 = TRI[r + 1]!, z0 = TRI[r + 2]!;
    const x1 = TRI[r + 9]!, y1 = TRI[r + 10]!, z1 = TRI[r + 11]!;
    const x2 = TRI[r + 18]!, y2 = TRI[r + 19]!, z2 = TRI[r + 20]!;
    const isCaster = v < CASTERS;
    const fogged = isFogged(x0, z0) && isFogged(x1, z1) && isFogged(x2, z2);
    const inView = !fogged && triInFrustums(x0, y0, z0, x1, y1, z1, x2, y2, z2);
    if (inView) {
      const dst = isCaster ? bothTris : foliageTris;
      for (let k = 0; k < 27; k++) dst.push(TRI[r + k]!);
    } else if (isCaster && inShadowBeam(x0, y0, z0, x1, y1, z1, x2, y2, z2)) {
      for (let k = 0; k < 27; k++) shadowOnlyTris.push(TRI[r + k]!);
    }
  }

  N_BOTH = bothTris.length / 9;
  N_MAIN = N_BOTH + foliageTris.length / 9;
  N_SHADOW_END = N_MAIN + shadowOnlyTris.length / 9;
  CASTERS = N_BOTH;

  TRI.length = N_SHADOW_END * 9;
  let tw = 0;
  for (let i = 0; i < bothTris.length; i++) TRI[tw++] = bothTris[i]!;
  for (let i = 0; i < foliageTris.length; i++) TRI[tw++] = foliageTris[i]!;
  for (let i = 0; i < shadowOnlyTris.length; i++) TRI[tw++] = shadowOnlyTris[i]!;

  // Filter ink lines against the same expanded camera frustum + fog boundary
  let lw = 0;
  for (let r = 0; r < LIN.length; r += 8) {
    const x0 = LIN[r]!, y0 = LIN[r + 1]!, z0 = LIN[r + 2]!;
    const x1 = LIN[r + 4]!, y1 = LIN[r + 5]!, z1 = LIN[r + 6]!;
    if (isFogged(x0, z0) && isFogged(x1, z1)) continue;
    if (!segInFrustums(x0, y0, z0, x1, y1, z1)) continue;
    for (let k = 0; k < 8; k++) LIN[lw + k] = LIN[r + k]!;
    lw += 8;
  }
  LIN.length = lw;
}

const DEG_L = Math.PI / 180;

/** A plain building from its footprint: walls, and a hip roof over the footprint's oriented bounding box. */
function block(P: V2[], h: number, rh: number, detail = true): V2 {
  prism(P, 0, h, STONE, detail ? 0.4 : 0, true);
  let best = 0;
  let u: V2 = [1, 0];
  P.forEach((a, i) => {
    const b = P[(i + 1) % P.length]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > best) {
      best = l;
      u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    }
  });
  const n: V2 = [-u[1], u[0]];
  let s0 = Infinity;
  let s1 = -Infinity;
  let t0 = Infinity;
  let t1 = -Infinity;
  for (const p of P) {
    const s = p[0] * u[0] + p[1] * u[1];
    const t = p[0] * n[0] + p[1] * n[1];
    s0 = Math.min(s0, s);
    s1 = Math.max(s1, s);
    t0 = Math.min(t0, t);
    t1 = Math.max(t1, t);
  }
  const at = (s: number, t: number): V2 => [u[0] * s + n[0] * t, u[1] * s + n[1] * t];
  const Q: [V2, V2, V2, V2] = s1 - s0 >= t1 - t0 ? [at(s0, t0), at(s1, t0), at(s1, t1), at(s0, t1)] : [at(s0, t1), at(s0, t0), at(s1, t0), at(s1, t1)];
  roof(Q, h, h + rh, Math.min(s1 - s0, t1 - t0) / 2, ROOF, STONE, 0.4, detail ? 11 : 0);
  const inside = centroid(P);
  if (!detail || !LOD.farBlockWindows) return inside;
  // Small-scale street elevations only on walls that can face the camera across parallax
  for (let edge = 0; edge < P.length; edge++) {
    const a2 = P[edge]!;
    const b2 = P[(edge + 1) % P.length]!;
    const [F, L] = wall(a2, b2, inside);
    if (L < 5) continue;
    const out = outOf(F);
    const dA = (CAM.eye[0] - a2[0]) * out[0] + (CAM.eye[2] - a2[1]) * out[2];
    const dB = (CAM.eye[0] - b2[0]) * out[0] + (CAM.eye[2] - b2[1]) * out[2];
    if (dA < -3 && dB < -3) continue;
    box(F, 0, L, h - 0.24, h, 0, 0.18, WALL, 0.25);
    const bays = Math.floor(L / 3);
    for (let i = 0; i < bays; i++) {
      const sc = (L * (i + 0.5)) / bays;
      casement(F, sc, 1.02, 1.1, 3.05);
      if (h > 6) casement(F, sc, 1.04, h - 3.1, h - 1.08);
    }
  }
  return inside;
}

/** Distant paper-relief silhouette & engraved contour lines of Mount Tâmpa behind Building B. */
function tampaBackdrop() {
  const ridge: V3[] = [
    [52, 22, 118],
    [36, 36, 122],
    [20, 47, 126],
    [6, 52, 130],
    [-10, 51, 134],
    [-26, 48, 138],
    [-44, 42, 142],
    [-64, 32, 146],
    [-86, 18, 150],
  ];
  const contourBands = [0.84, 0.68, 0.52].slice(0, LOD.tampaContours);
  for (let i = 0; i < ridge.length - 1; i++) {
    const a = ridge[i]!;
    const b = ridge[i + 1]!;
    face([[a[0], 0, a[2]], [b[0], 0, b[2]], b, a], PAPER, [0, 0.25, -1]);
    line(a, b, 0.34);
    // delicate woodcut slope contour bands echoing the courtyard frieze
    for (const f of contourBands) {
      line([a[0], a[1] * f, a[2] - (1 - f) * 4], [b[0], b[1] * f, b[2] - (1 - f) * 4], 0.15 * f);
    }
  }
}

/** Extrudes a tapered 3D woody limb along a polyline, with subtle bark-furrow ink lines. */
function limbTube(pts: V3[], r0: number, r1: number, sides = 6, col: V3 = BARK) {
  if (!LOD.treeFineTwigs && r0 < 0.02) return;
  if (LOD.rank === 0 && r0 < 0.036) return;
  const effSides = Math.max(3, Math.round(sides * LOD.treeLimbSidesScale));
  let prevRing: V3[] | null = null;
  let prevC: V3 | null = null;
  for (let i = 0; i < pts.length; i++) {
    const c = pts[i]!;
    const dir = unit(
      i === 0 ? sub(pts[1]!, c) : i === pts.length - 1 ? sub(c, pts[i - 1]!) : sub(pts[i + 1]!, pts[i - 1]!),
    );
    const refUp: V3 = Math.abs(dir[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
    const u = unit(cross(refUp, dir));
    const v = unit(cross(dir, u));
    const f = i / Math.max(1, pts.length - 1);
    const r = r0 + (r1 - r0) * Math.pow(f, 0.78);
    const ring = Array.from({ length: effSides }, (_, k): V3 => {
      const a = (k / effSides) * Math.PI * 2;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      return [c[0] + (u[0] * cs + v[0] * sn) * r, c[1] + (u[1] * cs + v[1] * sn) * r, c[2] + (u[2] * cs + v[2] * sn) * r];
    });
    if (prevRing && prevC) {
      const mid = avg3([prevC, c]);
      for (let k = 0; k < effSides; k++) {
        const k2 = (k + 1) % effSides;
        faceRef([prevRing[k]!, prevRing[k2]!, ring[k2]!, ring[k]!], col, mid);
        if (LOD.rank >= 1 && k % 2 === 0) line(prevRing[k]!, ring[k]!, 0.34 - f * 0.14);
      }
    }
    prevRing = ring;
    prevC = c;
  }
}

/**
 * A low-poly linden leaf: heart-shaped (4 tris on Ultra/High) or diamond-kite (2 tris on Medium/Low).
 */
function lindenLeaf(origin: V3, dir: V3, side: V3, len: number, col: V3, al: number, uneven: number) {
  const effLen = len * LOD.treeLeafScale;
  const up = unit(cross(side, dir));
  const n: V3 = up[1] >= 0 ? up : [-up[0], -up[1], -up[2]];
  const at = (x: number, y: number, z = 0): V3 => [
    origin[0] + dir[0] * x * effLen + side[0] * y * effLen + n[0] * z * effLen,
    origin[1] + dir[1] * x * effLen + side[1] * y * effLen + n[1] * z * effLen,
    origin[2] + dir[2] * x * effLen + side[2] * y * effLen + n[2] * z * effLen,
  ];
  const fold = 0.07;
  if (LOD.treeLeafKite) {
    const P = [at(1, 0, 0.02), at(0.46, 0.44 + uneven * 0.5, fold), at(0.05, 0, 0), at(0.46, -0.44, fold)];
    face(P, col, n);
    if (al) path(P, al);
    return;
  }
  const P = [at(1, 0, 0.02), at(0.55, 0.44, fold), at(0.06, 0.34 + uneven, fold * 0.6), at(0.12, 0, 0), at(0.06, -0.34, fold * 0.6), at(0.55, -0.44, fold)];
  for (let i = 1; i < P.length - 1; i++) face([P[0]!, P[i]!, P[i + 1]!], col, n);
  if (al) path(P, al);
}

/**
 * The great linden by the church's south side (Tilia; OpenStreetMap node/14125053803 at [15.9, -9.6]), as
 * photographed: three stems from one foot, leaning a little out from the wall, forking at 6-7 m into ascending limbs,
 * the lower limbs spreading and arching down at their ends; a tall, dense, gum-drop crown of about 12 m by 19 m,
 * its heart-shaped leaves in flat sprays along zigzag twigs. The editor's placement brings it next to the west portal.
 */
function cornerTree(base: V2): () => void {
  let seed = 29;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const jit = (k: number) => (rnd() - 0.5) * 2 * k;
  // the tree leans out from the church: in its own coordinates that is (-0.68, 0.73) (the editor turns it by -61 degrees)
  const L: V2 = [-0.681, 0.732];
  const add = (p: V3, d: V3, k: number): V3 => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];
  // where a point of the tree ends up in the scene, to keep the crown out of the church's walls and buttresses
  const place = TREE_PLACE;
  const world = (p: V3): V2 => {
    const a = place.rot * DEG_L;
    const dx = p[0] - place.pivot[0];
    const dz = p[2] - place.pivot[1];
    return [Math.cos(a) * dx - Math.sin(a) * dz + place.pivot[0] + place.move[0], Math.sin(a) * dx + Math.cos(a) * dz + place.pivot[1] + place.move[2]];
  };
  const SW: V2 = [-13.1, -3.0];
  const along: V2 = [0.9507, -0.3105];
  const out: V2 = [0.3105, 0.9507];
  const clearOfChurch = (p: V3) => {
    const [x, z] = world(p);
    const s = (x - SW[0]) * along[0] + (z - SW[1]) * along[1];
    const t = (x - SW[0]) * out[0] + (z - SW[1]) * out[1];
    if (s < -14 || s > 42) return true;
    if (t < 0.5 && p[1] < 21.5) return false;
    for (const b of [3.1, 10.9, 18.7, 26.5, 34.3]) if (Math.abs(s - b) < 1.1 && t < 3.0 && p[1] < 20) return false;
    return true;
  };

  // the skeleton: every limb as a polyline with its radii, kept for the twigs to grow from
  // a limb that was moved after it grew keeps its shift, so the picture's marks are still read where it grew
  const skeleton: Array<{ p: V3; r: number; s?: V3; gone?: boolean; late?: boolean }> = [];
  const limbs: Array<{ pts: V3[]; r0: number; r1: number; s?: V3 }> = [];
  const limb = (pts: V3[], r0: number, r1: number, sides: number, s?: V3) => {
    // a thin twig lying in the open part of the title's picture is left out; it stays in the skeleton, marked, so
    // every other twig and leaf keeps its place
    const gone = r0 <= 0.07 && pts.slice(1).filter(open).length >= (pts.length - 1) * 0.6;
    if (!gone) limbTube(pts, r0, r1, sides, BARK);
    limbs.push({ pts, r0, r1, s });
    pts.forEach((p, i) => skeleton.push({ p, r: r0 + (r1 - r0) * (i / Math.max(1, pts.length - 1)), s, gone }));
  };
  const grown = (p: V3, s?: V3): V3 => (s ? sub(p, s) : p);
  // a limb grown from p along d, bending by `bend` (per step, added to the direction) in n steps of `step` metres
  const grow = (p: V3, d: V3, steps: number, step: number, bend: V3): V3[] => {
    const pts: V3[] = [p];
    let dir = unit(d);
    let q = p;
    for (let i = 0; i < steps; i++) {
      dir = unit([dir[0] + bend[0] + jit(0.06), dir[1] + bend[1] + jit(0.05), dir[2] + bend[2] + jit(0.06)]);
      q = add(q, dir, step * (0.85 + rnd() * 0.3));
      pts.push(q);
    }
    return pts;
  };

  // three stems from one foot, with the root flare; stems still reach the ground after the 0.6 m lift
  const lift = place.move[1];
  // the marks on the title's picture were made with the tree lifted 0.35 m; read against that lift, they stay
  // on the same branches and leaves when the tree is lifted more, and the whole crown just moves up with it
  const seenLift = 0.35;
  // where a point is seen in the title's picture (its 1920 x 730 frame); the editor lifts the tree, so a point is
  // seen that much higher
  const fwd: V2 = unit([CAM.look[0] - CAM.eye[0], 0, CAM.look[2] - CAM.eye[2]]).filter((_, i) => i !== 1) as V2;
  const shot = (p: V3): [number, number, number] => {
    const [x, z] = world(p);
    const vx = x - CAM.eye[0];
    const vz = z - CAM.eye[2];
    const f = vx * fwd[0] + vz * fwd[1];
    const side = vx * -fwd[1] + vz * fwd[0];
    return [(side / f / 1.587 + 1) * 960, (1 - ((1.658 * (p[1] + seenLift - CAM.eye[1])) / f - 0.42)) * 365, f];
  };
  // the part of that picture under the lower branch over the court, which stays open: no leaves, no bare twigs
  const open = (p: V3) => {
    const [sx, sy, f] = shot(p);
    return f > 0.5 && ((sx - 1130) / 205) ** 2 + ((sy - 250) / 88) ** 2 < 1;
  };
  // and back: the point of the tree seen at (sx, sy) of that picture, f metres ahead of the camera
  const unshot = (sx: number, sy: number, f: number): V3 => {
    const side = (sx / 960 - 1) * 1.587 * f;
    const x = CAM.eye[0] + fwd[0] * f - fwd[1] * side;
    const y = CAM.eye[1] + ((1 - sy / 365 + 0.42) * f) / 1.658 - seenLift;
    const z = CAM.eye[2] + fwd[1] * f + fwd[0] * side;
    const a = -place.rot * DEG_L;
    const dx = x - place.pivot[0] - place.move[0];
    const dz = z - place.pivot[1] - place.move[2];
    return [Math.cos(a) * dx - Math.sin(a) * dz + place.pivot[0], y, Math.sin(a) * dx + Math.cos(a) * dz + place.pivot[1]];
  };
  // a smooth limb through three points of the picture (no random numbers, so nothing else in the tree changes)
  const bow = (p0: V3, p1: V3, p2: V3, n: number): V3[] =>
    Array.from({ length: n + 1 }, (_, i): V3 => {
      const t = i / n;
      const a = (1 - t) * (1 - t);
      const b = 2 * t * (1 - t);
      const c = t * t;
      return [p0[0] * a + p1[0] * b + p2[0] * c, p0[1] * a + p1[1] * b + p2[1] * c, p0[2] * a + p1[2] * b + p2[2] * c];
    });
  // limbs and leaves added at the very end, after every random choice, so the rest keeps its look; their leaves
  // spread out level from the branch rather than hang down from it
  const later: Array<() => void> = [];
  const level = (p: V3): V3 => {
    const cx = base[0] + L[0] * 2.2;
    const cz = base[1] + L[1] * 2.2;
    return unit([p[0] - cx, 0.35 * Math.hypot(p[0] - cx, p[2] - cz), p[2] - cz]);
  };
  const foot: V3 = [base[0], -lift, base[1]];
  stack(base, 0, 9, [[-lift, 0.78], [0.35 - lift, 0.55], [0.8 - lift, 0.42]], BARK, 0.3);
  const stems: Array<[V2, number, number, number]> = [
    // [direction in the ground plane, lean, radius, height of the fork]
    [[L[0], L[1]], 0.14, 0.34, 7.2],
    [[-L[1] * 0.8 + L[0] * 0.4, L[0] * 0.8 + L[1] * 0.4], 0.3, 0.29, 6.4],
    [[L[1] * 0.8 + L[0] * 0.4, -L[0] * 0.8 + L[1] * 0.4], 0.27, 0.27, 6.0],
  ];
  // the upper branch over the title (the second stem's upper limb) sits a little further right in that picture:
  // 12 cm toward the camera's right, turned into the tree's own coordinates
  const moveRight: V3 = (() => {
    const fx = CAM.look[0] - CAM.eye[0];
    const fz = CAM.look[2] - CAM.eye[2];
    const l = Math.hypot(fx, fz);
    const wx = -fz / l;
    const wz = fx / l;
    const a = -place.rot * DEG_L;
    return [(Math.cos(a) * wx - Math.sin(a) * wz) * 0.12, 0, (Math.sin(a) * wx + Math.cos(a) * wz) * 0.12];
  })();
  const forks: Array<{ p: V3; d: V3; r: number }> = [];
  let stemNo = -1;
  for (const [g, lean, r, h] of stems) {
    stemNo++;
    const gl = Math.hypot(g[0], g[1]);
    const d: V3 = unit([(g[0] / gl) * lean, 1, (g[1] / gl) * lean]);
    const start: V3 = add(foot, [g[0] / gl, 0, g[1] / gl], 0.26);
    const pts = grow([start[0], 0.4, start[2]], d, 6, h / 6, [(g[0] / gl) * 0.01, 0, (g[1] / gl) * 0.01]);
    limb([start, ...pts], r, r * 0.62, 9);
    // bark: long furrows up the stem
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + rnd();
      const off: V3 = [Math.cos(a) * r * 0.98, 0, Math.sin(a) * r * 0.98];
      const p0 = add(pts[0]!, off, 1);
      const p1 = add(pts[3]!, off, 0.8);
      if (LOD.treeBarkFurrows) line(p0, p1, 0.18);
    }
    forks.push({ p: pts[pts.length - 1]!, d: unit(sub(pts[pts.length - 1]!, pts[pts.length - 2]!)), r: r * 0.62 });
    // lower limbs from the stem: spreading, then arching down at the ends
    for (let k = 0; k < 2; k++) {
      const at = pts[3 + k]!;
      const az = Math.atan2(g[1], g[0]) + (k === 0 ? 0.9 : -0.7) + jit(0.4);
      const dd: V3 = [Math.cos(az) * 1.0, 0.75, Math.sin(az) * 1.0];
      const nudge = stemNo === 1 && k === 1 ? moveRight : undefined;
      // its foot moves only half as far, so it stays in the stem
      const lp = grow(at, dd, 6, 0.95, [0, -0.09, 0]).map((p, i) => (nudge ? add(p, nudge, i === 0 ? 0.5 : 1) : p));
      limb(lp, r * 0.42, 0.035, 6, nudge);
      for (let j = 2; j < lp.length; j += 2) {
        const az2 = az + (j % 4 === 0 ? 0.7 : -0.7);
        const sp = grow(lp[j]!, [Math.cos(az2), 0.35, Math.sin(az2)], 3, 0.7, [0, -0.12, 0]);
        if (!nudge || j !== 2) {
          limb(sp, 0.05, 0.015, 5, nudge);
          continue;
        }
        // the thin branch rising off the upper one goes on, out over building B, as marked on the title's picture
        const tip = sp[sp.length - 1]!;
        const ext = bow(tip, unshot(905, 20, 4.05), unshot(728, 30, 4.4), 5).slice(1);
        // and a little further, to the leaves at its far end, so every one of them hangs on it
        const more = bow(ext[ext.length - 1]!, unshot(690, 34, 4.75), unshot(626, 42, 5.15), 3).slice(1);
        limbTube([...sp, ...ext, ...more], 0.06, 0.01, 5, BARK);
        limbs.push({ pts: sp, r0: 0.05, r1: 0.015, s: nudge });
        sp.forEach((p, i) => skeleton.push({ p, r: 0.05 - 0.035 * (i / (sp.length - 1)), s: nudge }));
        later.push(() => {
          ext.forEach((p, i) => skeleton.push({ p, r: 0.025 - 0.013 * (i / (ext.length - 1)) }));
          more.forEach((p) => skeleton.push({ p, r: 0.011, late: true }));
          // two side twigs, one up, one hanging
          const tw1 = bow(ext[1]!, unshot(880, 2, 4.15), unshot(835, 4, 4.3), 3);
          const tw2 = bow(ext[3]!, unshot(790, 52, 4.3), unshot(760, 62, 4.4), 3);
          for (const tw of [tw1, tw2]) {
            limbTube(tw, 0.016, 0.007, 4, BARK);
            tw.slice(1).forEach((p) => skeleton.push({ p, r: 0.012 }));
          }
          const at = (p: V3, dy: number): V3 => [p[0], p[1] + dy, p[2]];
          for (const p of [at(ext[0]!, 0.1), at(ext[1]!, -0.12), at(ext[2]!, 0.12), at(ext[3]!, -0.1), at(ext[4]!, 0.08), tw1[2]!, tw1[3]!, tw2[3]!])
            sprays.push({ p, o: level(p), k: 0.8 });
        });
      }
    }
  }
  // the ascending limbs from each fork, and their branches
  for (const f of forks) {
    for (let k = 0; k < 4; k++) {
      const az = (k / 4) * Math.PI * 2 + rnd() * 1.2;
      const tilt = 0.55 + rnd() * 0.35;
      const d: V3 = unit([f.d[0] + Math.cos(az) * tilt, 1, f.d[2] + Math.sin(az) * tilt]);
      const lp = grow(f.p, d, 7, 1.0 + rnd() * 0.25, [Math.cos(az) * 0.03, -0.035, Math.sin(az) * 0.03]);
      limb(lp, f.r * 0.62, 0.04, 7);
      for (let j = 1; j < lp.length - 1; j++) {
        const az2 = az + (j % 2 ? 1 : -1) * (0.7 + rnd() * 0.5);
        const sp = grow(lp[j]!, [Math.cos(az2), 0.55, Math.sin(az2)], 4, 0.75, [0, -0.08, 0]);
        limb(sp, 0.07 * (1 - j / lp.length) + 0.03, 0.014, 5);
      }
    }
  }

  // the crown: a tall gum-drop round the forks, leaning with the tree
  const C: V3 = [base[0] + L[0] * 2.2, 12.2, base[1] + L[1] * 2.2];
  const RX = 6.2;
  const RUP = 7.4;
  const RDOWN = 6.4;
  const sprays: Array<{ p: V3; o: V3; k?: number; off?: boolean; keep?: boolean; twig?: [V3, V3] }> = [];
  let tries = 0;
  while (sprays.length < 150 && tries < 30000) {
    tries++;
    const u = rnd() * 2 - 1;
    const a = rnd() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    // denser towards the shell, some inside
    const k = 0.62 + Math.pow(rnd(), 0.45) * 0.4;
    const dy = u > 0 ? u * RUP : u * RDOWN;
    // the lower edge droops: points low and far out are pulled down a little
    const spread = s * RX * k * (1 + (u < -0.2 ? 0.12 : 0));
    const p: V3 = [C[0] + Math.cos(a) * spread, C[1] + dy * k - (u < -0.3 ? (s * 0.8) : 0), C[2] + Math.sin(a) * spread];
    if (p[1] < 4.3) continue;
    if (!clearOfChurch(p)) continue;
    const o = unit(sub(p, [C[0], C[1] - 2, C[2]]));
    sprays.push({ p, o });
  }
  // and many more where the title's camera sees the crown: its underside and the edge towards the court
  const seen = (p: V3) => {
    const [x, z] = world(p);
    const vx = x - CAM.eye[0];
    const vz = z - CAM.eye[2];
    const f = vx * fwd[0] + vz * fwd[1];
    const side = vx * -fwd[1] + vz * fwd[0];
    return f > 0.4 && Math.abs(side) < f * 1.75 && p[1] - CAM.eye[1] < f * 1.25;
  };
  let extra = 0;
  tries = 0;
  while (extra < 50 && tries < 60000) {
    tries++;
    const u = rnd() * 1.6 - 1;
    const a = rnd() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const k = 0.55 + Math.pow(rnd(), 0.5) * 0.47;
    const dy = u > 0 ? u * RUP : u * RDOWN;
    const spread = s * RX * k * (1 + (u < -0.2 ? 0.12 : 0));
    const p: V3 = [C[0] + Math.cos(a) * spread, C[1] + dy * k - (u < -0.3 ? s * 0.8 : 0), C[2] + Math.sin(a) * spread];
    if (p[1] < 4.3 || !clearOfChurch(p) || !seen(p)) continue;
    sprays.push({ p, o: unit(sub(p, [C[0], C[1] - 2, C[2]])) });
    extra++;
  }
  // the branch that crosses the title's picture above the other, from (1000, 125) to the trunk at (1560, 155): short
  // shoots rise from its top and arch over, each with a few leaves, so the leaves sit along it as marked on the
  // picture; over its outer end, where the sky was empty, a few longer ones
  {
    const ref: V2[] = [[1000, 125], [1090, 112], [1190, 107], [1340, 112], [1470, 132], [1560, 155]];
    const near = (x: number, y: number) => {
      let d = Infinity;
      for (let i = 0; i + 1 < ref.length; i++) {
        const [ax, ay] = ref[i]!;
        const [bx, by] = ref[i + 1]!;
        const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
        d = Math.min(d, Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t));
      }
      return d;
    };
    let branch = limbs[0]!;
    let most = 0;
    for (const lb of limbs) {
      const n = lb.pts.filter((p) => {
        const [sx, sy, f] = shot(grown(p, lb.s));
        return f > 1.5 && near(sx, sy) < 16;
      }).length;
      if (n > most) {
        most = n;
        branch = lb;
      }
    }
    const P = branch.pts;
    const up: V3 = [0, 1, 0];
    const shoot = (i: number, t: number, len: number, rise: number) => {
      const a = P[i]!;
      const b = P[i + 1]!;
      const c: V3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      const f = (i + t) / Math.max(1, P.length - 1);
      const r = branch.r0 + (branch.r1 - branch.r0) * Math.pow(f, 0.78);
      // toward the trunk, as drawn, then over and down at the end
      const back = unit(sub(a, b));
      const d: V3 = unit([back[0] * 0.45 + jit(0.35), rise, back[2] * 0.45 + jit(0.35)]);
      const pts = grow([c[0], c[1] + r * 0.85, c[2]], d, 3, len / 3, [back[0] * 0.12, -0.32, back[2] * 0.12]);
      limb(pts, Math.min(0.03, r * 0.45), 0.008, 4);
      return pts;
    };
    for (let i = 0; i + 1 < P.length; i++) {
      for (const t of [0.15, 0.6]) {
        const a = P[i]!;
        const b = P[i + 1]!;
        const [sx] = shot(grown([a[0] + (b[0] - a[0]) * t, a[1], a[2] + (b[2] - a[2]) * t], branch.s));
        if (sx < 880 || sx > 1480) continue;
        const outer = sx < 1080;
        const pts = shoot(i, t + jit(0.08), outer ? 0.75 + rnd() * 0.3 : 0.32 + rnd() * 0.16, outer ? 1.6 : 1.1);
        sprays.push({ p: pts[pts.length - 1]!, o: up, k: outer ? 0.75 : 0.5 });
        if (outer) sprays.push({ p: pts[1]!, o: up, k: 0.55 });
      }
    }
  }
  const gaps: Array<[number, number, number, number, number]> = [
    // [x0, x1, y0, y1, how many]
    [515, 910, 0, 263, 4],
    [1250, 1420, 13, 113, 14],
    [1000, 1175, 183, 253, 12],
    [1780, 1920, 83, 223, 12],
    [1540, 1690, 0, 138, 12],
  ];
  for (const [x0, x1, y0, y1, count] of gaps) {
    let added = 0;
    tries = 0;
    while (added < count && tries < 4000) {
      tries++;
      const q = skeleton[Math.floor(rnd() * skeleton.length)]!;
      if (q.r > 0.09) continue;
      const p: V3 = [q.p[0] + jit(0.12), q.p[1] + jit(0.08), q.p[2] + jit(0.12)];
      const [sx, sy, f] = shot(grown(p, q.s));
      if (f < 2.2 || sx < x0 || sx > x1 || sy < y0 || sy > y1 || !clearOfChurch(p)) continue;
      sprays.push({ p, o: unit(sub(p, [C[0], C[1] - 2, C[2]])) });
      added++;
    }
  }
  // a new branch under the lower one, drooping toward the court, as drawn on the title's picture
  {
    const P = limbs.find((lb) => lb.pts.length === 7 && lb.r0 > 0.13 && lb.pts.some((p) => {
      const [sx, sy] = shot(p);
      return Math.abs(sx - 1297) < 30 && Math.abs(sy - 188) < 30;
    }));
    if (P) {
      // between the 3rd and 4th points of that limb, under it
      const a = P.pts[2]!;
      const b = P.pts[3]!;
      const r = P.r0 + (P.r1 - P.r0) * Math.pow(2.35 / 6, 0.78);
      const c: V3 = [a[0] + (b[0] - a[0]) * 0.35, a[1] + (b[1] - a[1]) * 0.35 - r * 0.55, a[2] + (b[2] - a[2]) * 0.35];
      const f0 = shot(c)[2];
      const way = bow(c, unshot(1150, 214, f0 + 0.35), unshot(1045, 262, f0 + 0.75), 6);
      later.push(() => {
        limbTube(way, 0.05, 0.013, 5, BARK);
        way.forEach((p, i) => skeleton.push({ p, r: 0.05 - 0.037 * (i / 6) }));
        for (const i of [2, 4, 6]) {
          const p: V3 = [way[i]![0], way[i]![1] + 0.08, way[i]![2]];
          sprays.push({ p, o: level(p), k: i === 6 ? 0.55 : 0.7, keep: true });
        }
      });
    }
  }
  // the clumps placed so far keep the branches they had; only the new ones may sit on the very tip added last
  const before = sprays.length;
  for (const job of later) job();
  // each spray sits on a branch: a far one is drawn in to its branch, so no clump floats in the air
  for (const [si, s] of sprays.entries()) {
    let best = skeleton[0]!;
    let bd = Infinity;
    for (const q of skeleton) {
      if (q.late && si < before) continue;
      const d = Math.hypot(q.p[0] - s.p[0], q.p[1] - s.p[1], q.p[2] - s.p[2]) - q.r * 4;
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    if (best.gone && !s.keep) s.off = true;
    const v = sub(s.p, best.p);
    const len = Math.hypot(v[0], v[1], v[2]);
    if (len > 0.35) {
      const k = 0.35 / len;
      s.p = [best.p[0] + v[0] * k, best.p[1] + v[1] * k, best.p[2] + v[2] * k];
    }
    // a thin twig from the branch to the clump
    const reach = Math.min(len, 0.35);
    if (reach > best.r + 0.08) {
      const w = unit(v);
      const from = add(best.p, w, best.r * 0.8);
      const mid: V3 = [(from[0] + s.p[0]) / 2, (from[1] + s.p[1]) / 2 + reach * 0.15, (from[2] + s.p[2]) / 2];
      s.twig = [from, mid];
    }
  }
  // and none in the open part of the title's picture: a clump goes if it, or the place its leaves hang down to,
  // falls there, or if its twig was left out
  for (const s of sprays) {
    if (!s.keep && (s.off || open(s.p) || open([s.p[0], s.p[1] - 0.35, s.p[2]]))) s.off = true;
    else if (s.twig) limbTube([s.twig[0], s.twig[1], s.p], 0.014, 0.007, 4, BARK);
  }

  return () => {
    // Independent deterministic filter PRNG so `rnd()` stays 100% locked across all 4 LODs (zero branch/leaf position shift!)
    let keepSeed = 9187;
    const keepRnd = () => (keepSeed = (keepSeed * 16807) % 2147483647) / 2147483647;
    for (const s of sprays) {
      // a clump: two or three twigs, leaves turned every way round them, as on the photographed tree
      const twigs = 2 + Math.floor(rnd() * 2);
      const size = s.k ?? 1;
      // a cleared clump still draws its random numbers, so every other clump keeps its look
      const put = (origin: V3, dir: V3, side: V3, len: number, col: V3, al: number, uneven: number) => {
        if (s.off) return;
        if (LOD.treeLeafKeep < 1 && keepRnd() > LOD.treeLeafKeep) return;
        lindenLeaf(origin, dir, side, len, col, al, uneven);
      };
      for (let g = 0; g < twigs; g++) {
        const td = unit([s.o[0] * 0.8 + jit(0.8), s.o[1] * 0.35 - 0.15 + jit(0.45), s.o[2] * 0.8 + jit(0.8)]);
        const tl = (0.45 + rnd() * 0.4) * size;
        let prev = s.p;
        const leaves = size < 1 ? 3 + Math.floor(rnd() * 2) : 4 + Math.floor(rnd() * 3);
        for (let k = 1; k <= leaves; k++) {
          const f = k / leaves;
          const q: V3 = [s.p[0] + td[0] * tl * f + jit(0.06), s.p[1] + td[1] * tl * f - f * f * 0.1 + jit(0.05), s.p[2] + td[2] * tl * f + jit(0.06)];
          prev = q;
          // a few left out, so the light shows between them
          if (rnd() < 0.18) continue;
          // each leaf on its own stalk, pointing anywhere away from the twig, tilted at random
          const ld = unit([td[0] * 0.3 + jit(1), jit(0.7) - 0.25, td[2] * 0.3 + jit(1)]);
          const lside = unit(cross(ld, [jit(0.9), 1, jit(0.9)]));
          const high = s.o[1] > 0.25;
          const col = s.o[1] < -0.2 || (!high && rnd() < 0.45) ? LEAF_SHADE : LEAF;
          const leafLen = 0.18 + rnd() * 0.08;
          const inkDraw = rnd();
          const uneven = jit(0.06);
          put(add(q, ld, 0.03), ld, lside, leafLen, col, inkDraw < LOD.treeLeafInkProb ? 0.3 : 0, uneven);
        }
        const tipD = unit([td[0], td[1] - 0.2, td[2]]);
        const tipSide = unit(cross(tipD, [jit(0.5), 1, jit(0.5)]));
        const tipUneven = jit(0.05);
        put(prev, tipD, tipSide, 0.22, LEAF, LOD.treeLeafInkProb > 0 ? 0.3 : 0, tipUneven);
      }
    }
  };
}

// ───────────── matrices (column-major) ─────────────
type M4 = Float32Array;
function mul(a: M4, b: M4): M4 {
  const o = new Float32Array(16);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + j]! * b[i * 4 + k]!;
      o[i * 4 + j] = s;
    }
  return o;
}
function lookAt(e: V3, c: V3): M4 {
  const z = unit(sub(e, c));
  const x = unit(cross([0, 1, 0], z));
  const y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);
}
function persp(fovy: number, asp: number, n: number, f: number, sx: number, sy: number): M4 {
  const t = 1 / Math.tan(fovy / 2);
  return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, -sx, -sy, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]);
}
function ortho(l: number, r: number, b: number, t: number, n: number, f: number): M4 {
  return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]);
}
const xform = (m: M4, p: V3): V3 => [
  m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!,
  m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!,
  m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!,
];
// ───────────── shaders (WebGL2 GLSL ES 3.00 multi-tier + WebGL1 GLSL ES 1.00 fallback) ─────────────
const HP = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n';
/** elliptical fog around the courtyard, aligned with the church axis: can be toggled via uFogOn */
const FOG =
  'uniform vec4 F;uniform vec2 R;uniform float uFogOn;float fog(vec3 p){if(uFogOn<.5)return 0.;vec2 d=p.xz-F.xy;vec2 a=vec2(dot(d,F.zw),dot(d,vec2(-F.w,F.z)))/R;return smoothstep(1.20,2.12,length(a));}';

const VS_SHADOW_2 = '#version 300 es\nlayout(location=0) in vec3 p;uniform mat4 S;void main(){gl_Position=S*vec4(p,1.);}';
const FS_SHADOW_2 = '#version 300 es\nprecision highp float;void main(){}';
const VS_MAIN_2 = `#version 300 es
layout(location=0) in vec3 p;
layout(location=1) in vec3 n;
layout(location=2) in vec3 c;
uniform mat4 V,S;
out vec3 P,N,C;
out vec4 Q;
void main(){P=p;N=n;C=c;Q=S*vec4(p,1.);gl_Position=V*vec4(p,1.);}`;

function makeFsMain2(taps: 16 | 8 | 4 | 1): string {
  const radScale = taps === 16 ? '1.' : taps === 8 ? '.88' : '.70';
  const shadowBody =
    taps === 1
      ? '  return texture(T,vec3(s.xy,z));'
      : `  float r=0.;
  for(int i=0;i<${taps};i++){
    float fi=float(i);
    float rad=sqrt((fi+.5)/${taps}.)*X*${radScale};
    float ang=fi*2.39996323;
    r+=texture(T,vec3(s.xy+vec2(cos(ang),sin(ang))*rad,z));
  }
  return r*(1./${taps}.);`;
  return `#version 300 es
precision highp float;
uniform highp sampler2DShadow T;
uniform vec3 L,K;
uniform float X;
in vec3 P,N,C;
in vec4 Q;
out vec4 fragColor;
${FOG}
float sh(vec3 n){
  vec3 s=Q.xyz*.5+.5;
  if(s.x<0.||s.x>1.||s.y<0.||s.y>1.||s.z>1.)return 1.;
  float b=.00022+.00062*(1.-abs(dot(n,L)));
  float z=s.z-b;
${shadowBody}
}
void main(){
  vec3 n=normalize(N);
  float d=dot(n,L);
  float k=d>0.?clamp(d*1.7,0.,1.)*sh(n):0.;
  vec3 col=C*mix(vec3(.865,.825,.75),vec3(1.),k);
  col*=.955+.045*n.y;
  if(n.y<.9)col*=mix(.86,1.,smoothstep(0.,3.2,P.y));
  col=mix(col,K,.12);
  fragColor=vec4(mix(col,K,fog(P)),1.);
}`;
}

const VS_LINE_2 = `#version 300 es
layout(location=0) in vec3 aA;
layout(location=1) in vec3 aB;
layout(location=2) in float aAl;
uniform mat4 V;
uniform vec2 uRes;
uniform float uPx;
out float vA;
out vec3 vP;
out vec2 vEdge;
out vec2 vAlong;
void main(){
  vec4 cA=V*vec4(aA,1.);
  vec4 cB=V*vec4(aB,1.);
  const float NW=.36;
  if(cA.w<NW&&cB.w<NW){gl_Position=vec4(2.,2.,2.,1.);return;}
  vec3 wA=aA,wB=aB;
  if(cA.w<NW){float t=(NW-cA.w)/(cB.w-cA.w);cA=mix(cA,cB,t);wA=mix(wA,wB,t);}
  else if(cB.w<NW){float t=(NW-cB.w)/(cA.w-cB.w);cB=mix(cB,cA,t);wB=mix(wB,wA,t);}
  vec2 sA=(cA.xy/cA.w*.5+.5)*uRes;
  vec2 sB=(cB.xy/cB.w*.5+.5)*uRes;
  vec2 d=sB-sA;
  float len=length(d);
  vec2 dir=len>1e-3?d/len:vec2(1.,0.);
  vec2 nrm=vec2(-dir.y,dir.x);
  float end=float(gl_VertexID>>1);
  float side=(gl_VertexID&1)==0?-1.:1.;
  vec4 c=mix(cA,cB,end);
  vP=mix(wA,wB,end);
  float distScale=mix(1.,.74,clamp((c.w-14.)/55.,0.,1.));
  float targetW=.88*uPx*distScale;
  float effW=max(targetW,.95);
  vA=aAl*min(1.,targetW/effW);
  float aa=.90;
  float halfSpan=.5*effW+aa;
  float cap=.45;
  float ext=end==0.?-cap:cap;
  c.xy+=((dir*ext+nrm*(side*halfSpan))*2./uRes)*c.w;
  gl_Position=c;
  vEdge=vec2(side*halfSpan,.5*effW);
  vAlong=vec2(end==0.?-cap:len+cap,len);
}`;
const FS_LINE_2 = `#version 300 es
precision highp float;
uniform vec3 I;
in float vA;
in vec3 vP;
in vec2 vEdge;
in vec2 vAlong;
out vec4 fragColor;
${FOG}
void main(){
  float covY=1.-smoothstep(max(0.,vEdge.y-.52),vEdge.y+.58,abs(vEdge.x));
  float covX=smoothstep(-.42,.42,vAlong.x)*smoothstep(vAlong.y+.42,vAlong.y-.42,vAlong.x);
  float alpha=vA*covY*covX*(1.-fog(vP));
  if(alpha<.002)discard;
  fragColor=vec4(I,alpha);
}`;
const VS_BLIT_2 = `#version 300 es
out vec2 vUv;
void main(){
  vUv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(vUv*2.-1.,0.,1.);
}`;
const FS_BLIT_2 = `#version 300 es
precision highp float;
uniform sampler2D U;
uniform vec2 uStep;
in vec2 vUv;
out vec4 fragColor;
void main(){
  if(uStep.x==0.){fragColor=texture(U,vUv);return;}
  vec3 c=texture(U,vUv).rgb*.44;
  c+=texture(U,vUv+vec2(uStep.x,uStep.y)).rgb*.14;
  c+=texture(U,vUv+vec2(-uStep.x,uStep.y)).rgb*.14;
  c+=texture(U,vUv+vec2(uStep.x,-uStep.y)).rgb*.14;
  c+=texture(U,vUv+vec2(-uStep.x,-uStep.y)).rgb*.14;
  fragColor=vec4(c,1.);
}`;

// WebGL1 GLSL ES 1.00 fallback shaders
const VS_SHADOW = 'attribute vec3 p;uniform mat4 S;varying float D;void main(){gl_Position=S*vec4(p,1.);D=gl_Position.z*.5+.5;}';
const FS_SHADOW = `${HP}varying float D;void main(){vec4 e=fract(D*vec4(1.,255.,65025.,16581375.));e-=e.yzww*vec4(1./255.,1./255.,1./255.,0.);gl_FragColor=e;}`;
const VS_MAIN =
  'attribute vec3 p;attribute vec3 n;attribute vec3 c;uniform mat4 V,S;varying vec3 P,N,C;varying vec4 Q;void main(){P=p;N=n;C=c;Q=S*vec4(p,1.);gl_Position=V*vec4(p,1.);}';
function makeFsMain1(multiTap: boolean): string {
  const shLookup = multiTap
    ? 'float r=0.;for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)r+=step(s.z-b,un(texture2D(T,s.xy+vec2(float(i),float(j))*X)));return r/9.;'
    : 'return step(s.z-b,un(texture2D(T,s.xy)));';
  return `${HP}uniform sampler2D T;uniform vec3 L,K;uniform float X;varying vec3 P,N,C;varying vec4 Q;${FOG}
float un(vec4 c){return dot(c,vec4(1.,1./255.,1./65025.,1./16581375.));}
float sh(vec3 n){vec3 s=Q.xyz*.5+.5;if(s.x<0.||s.x>1.||s.y<0.||s.y>1.||s.z>1.)return 1.;float b=.0009+.0022*(1.-abs(dot(n,L)));${shLookup}}
void main(){vec3 n=normalize(N);float d=dot(n,L);float k=d>0.?clamp(d*1.7,0.,1.)*sh(n):0.;
vec3 col=C*mix(vec3(.865,.825,.75),vec3(1.),k);col*=.955+.045*n.y;
if(n.y<.9)col*=mix(.86,1.,smoothstep(0.,3.2,P.y));
col=mix(col,K,.12);
gl_FragColor=vec4(mix(col,K,fog(P)),1.);}`;
}
const VS_LINE = 'attribute vec3 p;attribute float a;uniform mat4 V;varying float A;varying vec3 P;void main(){P=p;A=a;gl_Position=V*vec4(p,1.);}';
const FS_LINE = `${HP}uniform vec3 I;varying float A;varying vec3 P;${FOG}void main(){gl_FragColor=vec4(I,A*(1.-fog(P)));}`;

// ───────────── camera & sun constants ─────────────
const DEG = Math.PI / 180;
export const CAM = { eye: [4.15, 3, -0.73] as V3, look: [-14.38, 3, 13.27] as V3, hfov: 94 * DEG, horizon: -0.42 };
const FRAME = 16 / 9;
export const SUN = { az: -120.5 * DEG, el: 22.5 * DEG };
const SHADOW_RECEIVERS_HERO: [V3, V3] = [
  [-95, 0, -10],
  [28, 30, 88],
];
const SHADOW_RECEIVERS_ORBIT: [V3, V3] = [
  [-98, 0, -32],
  [30, 46, 90],
];
const SHADOW_CASTERS: [V3, V3] = [
  [-110, 0, -42],
  [30, 66, 90],
];

// ───────────── hardware detector & auto-tier classifier ─────────────
export interface HardwareProbe {
  recommendedTier: LodTier | 'fallback';
  gpuRenderer: string;
  gpuVendor: string;
  webglVersion: 'WebGL 2' | 'WebGL 1';
  maxSamples: number;
  maxTextureSize: number;
  cpuCores: number;
  deviceMemoryGb: number | null;
  dpr: number;
  isMobile: boolean;
  isSoftware: boolean;
  saveData: boolean;
  reason: string;
}

export function detectHardware(gl: WebGLRenderingContext, gl2: WebGL2RenderingContext | null): HardwareProbe {
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuRenderer = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || 'Unknown GPU');
  const gpuVendor = String(dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR) || 'Unknown Vendor');
  const maxSamples = gl2 ? (gl2.getParameter(gl2.MAX_SAMPLES) as number) : 0;
  const maxTextureSize = Math.min(
    gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
  );
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  const cpuCores = nav.hardwareConcurrency || 4;
  const deviceMemoryGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const saveData = Boolean(nav.connection?.saveData);
  const dpr = window.devicePixelRatio || 1;
  const isMobile = matchMedia('(pointer: coarse)').matches || window.innerWidth < 768;
  const isSoftware = /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render/i.test(gpuRenderer);

  if (isSoftware) {
    return {
      recommendedTier: 'fallback',
      gpuRenderer,
      gpuVendor,
      webglVersion: gl2 ? 'WebGL 2' : 'WebGL 1',
      maxSamples,
      maxTextureSize,
      cpuCores,
      deviceMemoryGb,
      dpr,
      isMobile,
      isSoftware,
      saveData,
      reason: 'Software rasterizer pe CPU detectat (fără accelerare GPU hardware) → Fallback SVG 2D.',
    };
  }

  if (!gl2 || saveData || maxTextureSize < 2048 || (deviceMemoryGb !== null && deviceMemoryGb <= 2)) {
    return {
      recommendedTier: 'low',
      gpuRenderer,
      gpuVendor,
      webglVersion: gl2 ? 'WebGL 2' : 'WebGL 1',
      maxSamples,
      maxTextureSize,
      cpuCores,
      deviceMemoryGb,
      dpr,
      isMobile,
      isSoftware,
      saveData,
      reason: !gl2
        ? 'Doar WebGL 1 disponibil → Low / Eco.'
        : saveData
          ? 'Mod economisire date/baterie (Save-Data) activ → Low / Eco.'
          : 'Memorie RAM / textură limitată (≤ 2 GB) → Low / Eco.',
    };
  }

  if (/mali-4|mali-t[678]|adreno \(tm\) [345][0-9]{2}|powervr sgx|hd graphics [2345][0-9]{2}\b|geforce [89][0-9]{2}0|radeon hd [23456]/i.test(gpuRenderer)) {
    return {
      recommendedTier: 'low',
      gpuRenderer,
      gpuVendor,
      webglVersion: 'WebGL 2',
      maxSamples,
      maxTextureSize,
      cpuCores,
      deviceMemoryGb,
      dpr,
      isMobile,
      isSoftware,
      saveData,
      reason: 'GPU legacy / entry-level vechi detectat → Low / Eco.',
    };
  }

  const isDedicatedOrMSeries =
    /geforce rtx|geforce gtx (10[678]|16[56]|9[78]0)|quadro rtx|nvidia rtx|radeon rx [56789][0-9]{2,3}|radeon pro|apple m[1-9]/i.test(
      gpuRenderer,
    ) || (!isMobile && /nvidia/i.test(gpuRenderer) && !/gt [67][0-9]{2}|mx1[135]0/i.test(gpuRenderer));

  if (isDedicatedOrMSeries && !isMobile && maxTextureSize >= 4096 && maxSamples >= 4) {
    return {
      recommendedTier: 'ultra',
      gpuRenderer,
      gpuVendor,
      webglVersion: 'WebGL 2',
      maxSamples,
      maxTextureSize,
      cpuCores,
      deviceMemoryGb,
      dpr,
      isMobile,
      isSoftware,
      saveData,
      reason: 'GPU dedicat desktop/laptop sau Apple Silicon M-series detectat → Ultra (LOD 0).',
    };
  }

  const isStrongIntegratedOrFlagshipMobile =
    /iris\(r\) xe|intel\(r\) arc|radeon\(tm\) (7[468]0m|8[689]0m|680m|graphics)|apple gpu|adreno \(tm\) 7[2345][0-9]|immortalis|mali-g7[12][05]/i.test(
      gpuRenderer,
    );

  if (isStrongIntegratedOrFlagshipMobile && cpuCores >= 6 && (deviceMemoryGb === null || deviceMemoryGb >= 4)) {
    return {
      recommendedTier: 'high',
      gpuRenderer,
      gpuVendor,
      webglVersion: 'WebGL 2',
      maxSamples,
      maxTextureSize,
      cpuCores,
      deviceMemoryGb,
      dpr,
      isMobile,
      isSoftware,
      saveData,
      reason: 'GPU integrat modern (Iris Xe / Arc / RDNA) sau mobil flagship detectat → High (LOD 1).',
    };
  }

  if (/uhd graphics|hd graphics 6[0-9]{2}|iris plus|vega|adreno \(tm\) 6[0-9]{2}|mali-g[567]/i.test(gpuRenderer) || isMobile) {
    return {
      recommendedTier: 'medium',
      gpuRenderer,
      gpuVendor,
      webglVersion: 'WebGL 2',
      maxSamples,
      maxTextureSize,
      cpuCores,
      deviceMemoryGb,
      dpr,
      isMobile,
      isSoftware,
      saveData,
      reason: isMobile
        ? 'Dispozitiv mobil / tabletă mid-range → Medium (LOD 2).'
        : 'GPU integrat standard (Intel UHD / Vega) → Medium (LOD 2).',
    };
  }

  // Unknown desktop GPU with solid specs defaults to High (with live FPS governor fallback)
  if (!isMobile && cpuCores >= 8 && (deviceMemoryGb === null || deviceMemoryGb >= 8) && maxSamples >= 8) {
    return {
      recommendedTier: 'high',
      gpuRenderer,
      gpuVendor,
      webglVersion: 'WebGL 2',
      maxSamples,
      maxTextureSize,
      cpuCores,
      deviceMemoryGb,
      dpr,
      isMobile,
      isSoftware,
      saveData,
      reason: 'Desktop multi-core cu GPU WebGL2 capabil (MSAA ≥ 8×) → High (LOD 1).',
    };
  }

  return {
    recommendedTier: 'medium',
    gpuRenderer,
    gpuVendor,
    webglVersion: 'WebGL 2',
    maxSamples,
    maxTextureSize,
    cpuCores,
    deviceMemoryGb,
    dpr,
    isMobile,
    isSoftware,
    saveData,
    reason: 'Profil hardware echilibrat → Medium (LOD 2).',
  };
}

// ───────────── interactive 3D studio & LOD viewer controller ─────────────
export type CameraMode = 'orbit' | 'hero';
export type RenderMode = 'full' | 'solid' | 'ink';

export interface CameraPreset {
  id: string;
  label: string;
  mode: CameraMode;
  target: V3;
  yawDeg: number;
  pitchDeg: number;
  dist: number;
}

export const CAMERA_PRESETS: readonly CameraPreset[] = [
  { id: 'overview', label: 'Ansamblu Curte (3D)', mode: 'orbit', target: [-22, 6.2, 20], yawDeg: 136, pitchDeg: 24, dist: 58 },
  { id: 'hero', label: 'Cameră Homepage 1:1', mode: 'hero', target: [-14.38, 3, 13.27], yawDeg: 127, pitchDeg: 4, dist: 23.2 },
  { id: 'statue', label: 'Statuia Honterus', mode: 'orbit', target: [-16.4, 3.6, 1.5], yawDeg: 18, pitchDeg: 10, dist: 7.4 },
  { id: 'buildingB', label: 'Corpul B (Gimnaziu)', mode: 'orbit', target: [-15.6, 7.6, 23.7], yawDeg: -159, pitchDeg: 10, dist: 26 },
  { id: 'buildingC', label: 'Corpul C (Poarta)', mode: 'orbit', target: [-48.1, 7.2, 37.0], yawDeg: -157, pitchDeg: 10, dist: 31 },
  { id: 'bibliotheca', label: 'Bibliotheca (1547)', mode: 'orbit', target: [-41.2, 5.2, 7.2], yawDeg: 111, pitchDeg: 11, dist: 23 },
  { id: 'church', label: 'Biserica Neagră', mode: 'orbit', target: [-10.5, 12.0, -4.5], yawDeg: 18, pitchDeg: 11, dist: 33 },
  { id: 'tree', label: 'Teiul (Frunze LOD)', mode: 'orbit', target: [1.5, 11.2, 1.2], yawDeg: -135, pitchDeg: 8, dist: 21 },
];

export interface LiveTelemetry {
  tier: LodTier;
  pipelineTier: LodTier;
  cameraMode: CameraMode;
  renderMode: RenderMode;
  heroCulled: boolean;
  fogEnabled: boolean;
  paperFade: boolean;
  showShadowOnly: boolean;
  fps: number;
  frameMs: number;
  buildMs: number;
  visibleTris: number;
  casterTris: number;
  foliageTris: number;
  shadowOnlyTris: number;
  totalTris: number;
  inkLines: number;
  canvasW: number;
  canvasH: number;
  fboW: number;
  fboH: number;
  dpr: number;
  ssaaScale: number;
  msaaSamples: number;
  shadowSize: number;
  pcfTaps: number;
  vramMb: number;
  sunAzDeg: number;
  sunElDeg: number;
}

export interface BenchmarkRow extends SceneBuildMetrics {
  shadowSize: number;
  pcfTaps: number;
  msaa: number;
  estVramMb: number;
}

export interface StudioController {
  probe: HardwareProbe;
  setTier: (tier: LodTier) => void;
  setPipelineOverride: (tier: LodTier | null) => void;
  setCameraMode: (mode: CameraMode) => void;
  applyPreset: (presetId: string) => void;
  setHeroCull: (cull: boolean) => void;
  setRenderMode: (mode: RenderMode) => void;
  setFogEnabled: (on: boolean) => void;
  setPaperFade: (on: boolean) => void;
  setShowShadowOnly: (on: boolean) => void;
  setSunAngles: (azDeg: number, elDeg: number) => void;
  resetSun: () => void;
  runAllLodBenchmark: () => BenchmarkRow[];
  getTelemetry: () => LiveTelemetry;
}

export function createStudioViewer(
  canvas: HTMLCanvasElement,
  onTelemetry: (t: LiveTelemetry) => void,
): StudioController {
  const small = () => window.innerWidth < 768;

  // Allocate depth: true on backbuffer so Low (0-FBO mode) renders directly to null framebuffer without offscreen allocations
  const gl2 = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    depth: true,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  }) as WebGL2RenderingContext | null;
  const gl = (gl2 ??
    canvas.getContext('webgl', {
      antialias: true,
      alpha: false,
      depth: true,
      stencil: false,
      powerPreference: 'default',
      preserveDrawingBuffer: false,
    })) as WebGLRenderingContext | null;
  if (!gl) throw new Error('WebGL nu este suportat pe acest dispozitiv/browser.');

  const probe = detectHardware(gl, gl2);

  const prog = (vs: string, fs: string, attrs: string[]) => {
    const p = gl.createProgram()!;
    for (const [src, type] of [
      [vs, gl.VERTEX_SHADER],
      [fs, gl.FRAGMENT_SHADER],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(p, s);
    }
    attrs.forEach((a, i) => gl.bindAttribLocation(p, i, a));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    const u = (n: string) => gl.getUniformLocation(p, n);
    return { p, u };
  };

  const pS = gl2 ? prog(VS_SHADOW_2, FS_SHADOW_2, []) : prog(VS_SHADOW, FS_SHADOW, ['p']);
  const pMByTaps = gl2
    ? {
        16: prog(VS_MAIN_2, makeFsMain2(16), []),
        8: prog(VS_MAIN_2, makeFsMain2(8), []),
        4: prog(VS_MAIN_2, makeFsMain2(4), []),
        1: prog(VS_MAIN_2, makeFsMain2(1), []),
      }
    : {
        16: prog(VS_MAIN, makeFsMain1(true), ['p', 'n', 'c']),
        8: prog(VS_MAIN, makeFsMain1(true), ['p', 'n', 'c']),
        4: prog(VS_MAIN, makeFsMain1(false), ['p', 'n', 'c']),
        1: prog(VS_MAIN, makeFsMain1(false), ['p', 'n', 'c']),
      };
  const pL = gl2 ? prog(VS_LINE_2, FS_LINE_2, []) : prog(VS_LINE, FS_LINE, ['p', 'a']);
  const pB = gl2 ? prog(VS_BLIT_2, FS_BLIT_2, []) : null;

  const tb = gl.createBuffer();
  const lb = gl.createBuffer();
  const gb = gl.createBuffer();
  {
    const G = 1400;
    const gv: number[] = [];
    for (const [x, z] of [
      [-G, -G], [G, -G], [G, G], [-G, -G], [G, G], [-G, G],
    ] as const)
      gv.push(x, 0, z, 0, 1, 0, ...PAPER);
    gl.bindBuffer(gl.ARRAY_BUFFER, gb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(gv), gl.STATIC_DRAW);
  }

  const vaoShadow = gl2 ? gl2.createVertexArray() : null;
  const vaoGround = gl2 ? gl2.createVertexArray() : null;
  const vaoMain = gl2 ? gl2.createVertexArray() : null;
  const vaoLine = gl2 ? gl2.createVertexArray() : null;
  const vaoBlit = gl2 ? gl2.createVertexArray() : null;

  const setupVaos = () => {
    if (!gl2) return;
    gl2.bindVertexArray(vaoShadow);
    gl2.bindBuffer(gl2.ARRAY_BUFFER, tb);
    gl2.enableVertexAttribArray(0);
    gl2.vertexAttribPointer(0, 3, gl2.FLOAT, false, 36, 0);

    for (const [vao, buf] of [
      [vaoGround, gb],
      [vaoMain, tb],
    ] as const) {
      gl2.bindVertexArray(vao);
      gl2.bindBuffer(gl2.ARRAY_BUFFER, buf);
      gl2.enableVertexAttribArray(0);
      gl2.vertexAttribPointer(0, 3, gl2.FLOAT, false, 36, 0);
      gl2.enableVertexAttribArray(1);
      gl2.vertexAttribPointer(1, 3, gl2.FLOAT, false, 36, 12);
      gl2.enableVertexAttribArray(2);
      gl2.vertexAttribPointer(2, 3, gl2.FLOAT, false, 36, 24);
    }

    gl2.bindVertexArray(vaoLine);
    gl2.bindBuffer(gl2.ARRAY_BUFFER, lb);
    gl2.enableVertexAttribArray(0);
    gl2.vertexAttribPointer(0, 3, gl2.FLOAT, false, 32, 0);
    gl2.vertexAttribDivisor(0, 1);
    gl2.enableVertexAttribArray(1);
    gl2.vertexAttribPointer(1, 3, gl2.FLOAT, false, 32, 16);
    gl2.vertexAttribDivisor(1, 1);
    gl2.enableVertexAttribArray(2);
    gl2.vertexAttribPointer(2, 1, gl2.FLOAT, false, 32, 12);
    gl2.vertexAttribDivisor(2, 1);

    gl2.bindVertexArray(null);
  };

  const maxTex = Math.min(
    gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
  );
  const maxSamples = gl2 ? (gl2.getParameter(gl2.MAX_SAMPLES) as number) : 0;

  // Shadow FBO
  const st = gl.createTexture();
  const shadowFb = gl.createFramebuffer();
  const shadowRb1 = gl2 ? null : gl.createRenderbuffer();
  let curSM = 0;

  const allocShadowTarget = (wantSm: number) => {
    const sm = Math.min(wantSm, maxTex);
    if (sm === curSM) return;
    curSM = sm;
    gl.bindTexture(gl.TEXTURE_2D, st);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFb);
    if (gl2) {
      gl2.texImage2D(gl2.TEXTURE_2D, 0, gl2.DEPTH_COMPONENT24, sm, sm, 0, gl2.DEPTH_COMPONENT, gl2.UNSIGNED_INT, null);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MIN_FILTER, gl2.LINEAR);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MAG_FILTER, gl2.LINEAR);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_S, gl2.CLAMP_TO_EDGE);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_T, gl2.CLAMP_TO_EDGE);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_COMPARE_MODE, gl2.COMPARE_REF_TO_TEXTURE);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_COMPARE_FUNC, gl2.LEQUAL);
      gl2.framebufferTexture2D(gl2.FRAMEBUFFER, gl2.DEPTH_ATTACHMENT, gl2.TEXTURE_2D, st, 0);
      gl2.drawBuffers([gl2.NONE]);
      gl2.readBuffer(gl2.NONE);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sm, sm, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindRenderbuffer(gl.RENDERBUFFER, shadowRb1);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, sm, sm);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, st, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, shadowRb1);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  // Offscreen SSAA + MSAA FBOs (WebGL2)
  const msaaFb = gl2 ? gl2.createFramebuffer() : null;
  const msaaColorRb = gl2 ? gl2.createRenderbuffer() : null;
  const msaaDepthRb = gl2 ? gl2.createRenderbuffer() : null;
  const resolveFb = gl2 ? gl2.createFramebuffer() : null;
  const resolveTex = gl2 ? gl2.createTexture() : null;
  let ssW = 0;
  let ssH = 0;
  let activeMsaa = 0;
  let activeDpr = 1;
  let effPx = 1;

  // Viewer active state
  let activeTier: LodTier = probe.recommendedTier === 'fallback' ? 'low' : probe.recommendedTier;
  let pipelineOverride: LodTier | null = null;
  let cameraMode: CameraMode = 'orbit';
  let renderMode: RenderMode = 'full';
  let heroCull = false; // Default false in 3D Studio so user sees complete 360° maquette immediately!
  let fogEnabled = true;
  let paperFade = false;
  let showShadowOnly = false;
  let sunAzDeg = SUN.az / DEG;
  let sunElDeg = SUN.el / DEG;
  let shadowDirty = true;

  let buildMetrics: SceneBuildMetrics = {
    tier: activeTier,
    heroCulled: heroCull,
    buildMs: 0,
    casterTris: 0,
    foliageTris: 0,
    visibleTris: 0,
    shadowOnlyTris: 0,
    totalTris: 0,
    inkLines: 0,
    vertexBufferBytes: 0,
  };
  let nT = 0;
  let nL = 0;
  let nSegs = 0;

  const getPipeSpec = () => LOD_SPECS[pipelineOverride ?? activeTier];

  const uploadGeometry = (tier: LodTier, cull: boolean) => {
    buildMetrics = rebuildSceneForLod(tier, cull);
    gl.bindBuffer(gl.ARRAY_BUFFER, tb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(TRI), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, lb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(LIN), gl.STATIC_DRAW);
    nT = TRI.length / 9;
    nL = LIN.length / 4;
    nSegs = LIN.length / 8;
    setupVaos();
    shadowDirty = true;
  };

  const setupTargets = (force = false) => {
    const pSpec = getPipeSpec();
    const maxDpr = small() ? pSpec.maxDprMobile : pSpec.maxDprDesktop;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    activeDpr = dpr;
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    const sizeChanged = w !== canvas.width || h !== canvas.height;
    if (sizeChanged) {
      canvas.width = w;
      canvas.height = h;
    }

    const wantShadow = gl2
      ? small()
        ? pSpec.shadowSizeMobile
        : pSpec.shadowSizeDesktop
      : Math.min(2048, small() ? pSpec.shadowSizeMobile : pSpec.shadowSizeDesktop);
    if (wantShadow !== curSM) {
      allocShadowTarget(wantShadow);
      shadowDirty = true;
    }

    const basePx = small() ? dpr : Math.max(dpr, w / 1920);
    if (!gl2 || pSpec.msaaSamples <= 0) {
      // Direct backbuffer mode (0 offscreen FBOs!)
      if (ssW !== 0 || ssH !== 0) {
        gl2?.bindRenderbuffer(gl2.RENDERBUFFER, msaaColorRb);
        gl2?.renderbufferStorage(gl2.RENDERBUFFER, gl2.RGBA8, 1, 1);
        gl2?.bindRenderbuffer(gl2.RENDERBUFFER, msaaDepthRb);
        gl2?.renderbufferStorage(gl2.RENDERBUFFER, gl2.DEPTH_COMPONENT24, 1, 1);
        gl2?.bindTexture(gl2.TEXTURE_2D, resolveTex);
        gl2?.texImage2D(gl2.TEXTURE_2D, 0, gl2.RGBA8, 1, 1, 0, gl2.RGBA, gl2.UNSIGNED_BYTE, null);
      }
      ssW = 0;
      ssH = 0;
      activeMsaa = 0;
      effPx = basePx;
      return;
    }

    const rawWantSS = small() ? pSpec.ssaaMobile : pSpec.ssaaDesktop;
    const wantSS =
      rawWantSS <= 1.0
        ? 1.0
        : small()
          ? dpr < 1.8
            ? 1.5
            : 1.0
          : dpr < 1.35
            ? 2.0
            : dpr < 1.9
              ? 1.5
              : 1.25;
    const maxPixels = small() ? 4_200_000 : 12_500_000;
    const scale = Math.max(1, Math.min(wantSS, maxTex / w, maxTex / h, Math.sqrt(maxPixels / Math.max(1, w * h))));
    const nw = Math.max(1, Math.round(w * scale));
    const nh = Math.max(1, Math.round(h * scale));
    const prefSamples = Math.min(maxSamples, nw * nh > 7_500_000 ? Math.min(4, pSpec.msaaSamples) : pSpec.msaaSamples);
    effPx = basePx * (nw / w);

    if (!force && !sizeChanged && nw === ssW && nh === ssH && prefSamples === activeMsaa) return;

    const tryAlloc = (tw: number, th: number, samples: number): boolean => {
      gl2.bindRenderbuffer(gl2.RENDERBUFFER, msaaColorRb);
      if (samples > 1) gl2.renderbufferStorageMultisample(gl2.RENDERBUFFER, samples, gl2.RGBA8, tw, th);
      else gl2.renderbufferStorage(gl2.RENDERBUFFER, gl2.RGBA8, tw, th);
      gl2.bindRenderbuffer(gl2.RENDERBUFFER, msaaDepthRb);
      if (samples > 1) gl2.renderbufferStorageMultisample(gl2.RENDERBUFFER, samples, gl2.DEPTH_COMPONENT24, tw, th);
      else gl2.renderbufferStorage(gl2.RENDERBUFFER, gl2.DEPTH_COMPONENT24, tw, th);
      gl2.bindFramebuffer(gl2.FRAMEBUFFER, msaaFb);
      gl2.framebufferRenderbuffer(gl2.FRAMEBUFFER, gl2.COLOR_ATTACHMENT0, gl2.RENDERBUFFER, msaaColorRb);
      gl2.framebufferRenderbuffer(gl2.FRAMEBUFFER, gl2.DEPTH_ATTACHMENT, gl2.RENDERBUFFER, msaaDepthRb);
      if (gl2.checkFramebufferStatus(gl2.FRAMEBUFFER) !== gl2.FRAMEBUFFER_COMPLETE) return false;

      gl2.bindTexture(gl2.TEXTURE_2D, resolveTex);
      gl2.texImage2D(gl2.TEXTURE_2D, 0, gl2.RGBA8, tw, th, 0, gl2.RGBA, gl2.UNSIGNED_BYTE, null);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MIN_FILTER, gl2.LINEAR);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_MAG_FILTER, gl2.LINEAR);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_S, gl2.CLAMP_TO_EDGE);
      gl2.texParameteri(gl2.TEXTURE_2D, gl2.TEXTURE_WRAP_T, gl2.CLAMP_TO_EDGE);
      gl2.bindFramebuffer(gl2.FRAMEBUFFER, resolveFb);
      gl2.framebufferTexture2D(gl2.FRAMEBUFFER, gl2.COLOR_ATTACHMENT0, gl2.TEXTURE_2D, resolveTex, 0);
      return gl2.checkFramebufferStatus(gl2.FRAMEBUFFER) === gl2.FRAMEBUFFER_COMPLETE;
    };

    if (tryAlloc(nw, nh, prefSamples)) {
      ssW = nw;
      ssH = nh;
      activeMsaa = prefSamples;
    } else if (tryAlloc(w, h, Math.min(maxSamples, 2))) {
      ssW = w;
      ssH = h;
      activeMsaa = Math.min(maxSamples, 2);
      effPx = basePx;
    }
    gl2.bindFramebuffer(gl2.FRAMEBUFFER, null);
  };

  const bindTri1 = (buf: WebGLBuffer | null, full: boolean) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
    if (full) {
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 36, 24);
    } else {
      gl.disableVertexAttribArray(1);
      gl.disableVertexAttribArray(2);
    }
  };

  const ax = Math.atan2(-12.9, 39.5);
  const fogC = [-18, 22, Math.cos(ax), Math.sin(ax)];

  // Camera state: spherical orbit + hero parallax
  const initPreset = CAMERA_PRESETS[0]!;
  const orbitCur = {
    target: [...initPreset.target] as V3,
    yaw: initPreset.yawDeg * DEG,
    pitch: initPreset.pitchDeg * DEG,
    dist: initPreset.dist,
  };
  const orbitTgt = {
    target: [...initPreset.target] as V3,
    yaw: initPreset.yawDeg * DEG,
    pitch: initPreset.pitchDeg * DEG,
    dist: initPreset.dist,
  };
  const heroCur = { px: 0, py: 0, light: 0, lightEl: 0 };
  const heroTgt = { px: 0, py: 0, light: 0, lightEl: 0 };

  let lightMat: M4 | null = null;
  let L: V3 = [0, 1, 0];

  const shadowPass = () => {
    const pSpec = getPipeSpec();
    const dynAz = cameraMode === 'hero' && pSpec.dynamicSunOnSite ? heroCur.light : 0;
    const dynEl = cameraMode === 'hero' && pSpec.dynamicSunOnSite ? heroCur.lightEl : 0;
    const az = sunAzDeg * DEG + dynAz;
    const el = sunElDeg * DEG + dynEl;
    L = unit([Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)]);
    const c: V3 = [-30, 15, 35];
    const view = lookAt([c[0] + L[0] * 300, c[1] + L[1] * 300, c[2] + L[2] * 300], c);
    const recBounds = cameraMode === 'hero' ? SHADOW_RECEIVERS_HERO : SHADOW_RECEIVERS_ORBIT;
    const lo: V3 = [Infinity, Infinity, Infinity];
    const hi: V3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < 8; i++) {
      const pr = xform(view, [recBounds[i & 1]![0], recBounds[(i >> 1) & 1]![1], recBounds[(i >> 2) & 1]![2]]);
      lo[0] = Math.min(lo[0], pr[0]);
      hi[0] = Math.max(hi[0], pr[0]);
      lo[1] = Math.min(lo[1], pr[1]);
      hi[1] = Math.max(hi[1], pr[1]);
      lo[2] = Math.min(lo[2], pr[2]);
      hi[2] = Math.max(hi[2], pr[2]);
      const pc = xform(view, [SHADOW_CASTERS[i & 1]![0], SHADOW_CASTERS[(i >> 1) & 1]![1], SHADOW_CASTERS[(i >> 2) & 1]![2]]);
      lo[2] = Math.min(lo[2], pc[2]);
      hi[2] = Math.max(hi[2], pc[2]);
    }
    lightMat = mul(ortho(lo[0] - 1.5, hi[0] + 1.5, lo[1] - 1.5, hi[1] + 1.5, -hi[2] - 4, -lo[2] + 4), view);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFb);
    gl.viewport(0, 0, curSM, curSM);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    if (gl2) {
      gl2.clear(gl2.DEPTH_BUFFER_BIT);
      gl2.enable(gl2.POLYGON_OFFSET_FILL);
      gl2.polygonOffset(1.4, 2.5);
      gl2.useProgram(pS.p);
      gl2.uniformMatrix4fv(pS.u('S'), false, lightMat);
      gl2.bindVertexArray(vaoShadow);
      if (N_BOTH) gl2.drawArrays(gl2.TRIANGLES, 0, N_BOTH);
      if (N_SHADOW_END > N_MAIN) gl2.drawArrays(gl2.TRIANGLES, N_MAIN, N_SHADOW_END - N_MAIN);
      gl2.bindVertexArray(null);
      gl2.disable(gl2.POLYGON_OFFSET_FILL);
    } else {
      gl.clearColor(1, 1, 1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(pS.p);
      gl.uniformMatrix4fv(pS.u('S'), false, lightMat);
      bindTri1(tb, false);
      if (N_BOTH) gl.drawArrays(gl.TRIANGLES, 0, N_BOTH);
      if (N_SHADOW_END > N_MAIN) gl.drawArrays(gl.TRIANGLES, N_MAIN, N_SHADOW_END - N_MAIN);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    shadowDirty = false;
  };

  let fps = 60;
  let frameMs = 1.0;
  let lastTelemetryPush = 0;

  const estimateVramMb = (): number => {
    const geomBytes = buildMetrics.vertexBufferBytes;
    const shadowBytes = curSM * curSM * 4;
    const fboBytes = ssW && ssH ? ssW * ssH * (4 * Math.max(1, activeMsaa) + 4 * Math.max(1, activeMsaa) + 4) : 0;
    const backbufferBytes = canvas.width * canvas.height * 8;
    return (geomBytes + shadowBytes + fboBytes + backbufferBytes) / (1024 * 1024);
  };

  const getTelemetry = (): LiveTelemetry => {
    const pSpec = getPipeSpec();
    return {
      tier: activeTier,
      pipelineTier: pSpec.id,
      cameraMode,
      renderMode,
      heroCulled: heroCull,
      fogEnabled,
      paperFade,
      showShadowOnly,
      fps,
      frameMs,
      buildMs: buildMetrics.buildMs,
      visibleTris: buildMetrics.visibleTris,
      casterTris: buildMetrics.casterTris,
      foliageTris: buildMetrics.foliageTris,
      shadowOnlyTris: buildMetrics.shadowOnlyTris,
      totalTris: buildMetrics.totalTris,
      inkLines: buildMetrics.inkLines,
      canvasW: canvas.width,
      canvasH: canvas.height,
      fboW: ssW || canvas.width,
      fboH: ssH || canvas.height,
      dpr: activeDpr,
      ssaaScale: ssW && canvas.width ? ssW / canvas.width : 1,
      msaaSamples: activeMsaa,
      shadowSize: curSM,
      pcfTaps: gl2 ? pSpec.pcfTaps : pSpec.pcfTaps >= 8 ? 9 : 1,
      vramMb: estimateVramMb(),
      sunAzDeg,
      sunElDeg,
    };
  };

  const draw = () => {
    const tDraw0 = performance.now();
    const w = canvas.width;
    const h = canvas.height;
    if (!w || !h) return;
    const pSpec = getPipeSpec();
    if (shadowDirty || !lightMat) shadowPass();

    const asp = w / h;
    let vp: M4;
    if (cameraMode === 'hero') {
      const fovy = 2 * Math.atan(Math.tan(CAM.hfov / 2) / Math.min(asp, FRAME));
      const side = unit(cross(sub(CAM.look, CAM.eye), [0, 1, 0]));
      const ox = heroCur.px * 1.3;
      const oy = heroCur.py * 0.5;
      const eye: V3 = [CAM.eye[0] + side[0] * ox, CAM.eye[1] + oy, CAM.eye[2] + side[2] * ox];
      const look: V3 = [CAM.look[0], CAM.look[1] + oy, CAM.look[2]];
      vp = mul(persp(fovy, asp, 0.4, 900, 0, CAM.horizon), lookAt(eye, look));
    } else {
      const fovy = 48 * DEG;
      const cp = Math.cos(orbitCur.pitch);
      const eye: V3 = [
        orbitCur.target[0] + Math.sin(orbitCur.yaw) * cp * orbitCur.dist,
        orbitCur.target[1] + Math.sin(orbitCur.pitch) * orbitCur.dist,
        orbitCur.target[2] + Math.cos(orbitCur.yaw) * cp * orbitCur.dist,
      ];
      vp = mul(persp(fovy, asp, 0.35, 1100, 0, 0), lookAt(eye, orbitCur.target));
    }

    const pM = pMByTaps[pSpec.pcfTaps];
    const triCountToDraw = showShadowOnly ? N_SHADOW_END || nT : N_MAIN || nT;
    const fogFlag = fogEnabled ? 1 : 0;

    if (gl2) {
      const useOffscreen = ssW > 0 && ssH > 0;
      const rw = useOffscreen ? ssW : w;
      const rh = useOffscreen ? ssH : h;
      gl2.bindFramebuffer(gl2.FRAMEBUFFER, useOffscreen ? msaaFb : null);
      gl2.viewport(0, 0, rw, rh);
      gl2.clearColor(PAPER[0], PAPER[1], PAPER[2], 1);
      gl2.clear(gl2.COLOR_BUFFER_BIT | gl2.DEPTH_BUFFER_BIT);
      gl2.enable(gl2.DEPTH_TEST);
      gl2.depthMask(true);

      if (renderMode !== 'ink') {
        gl2.enable(gl2.POLYGON_OFFSET_FILL);
        gl2.polygonOffset(2.2, 3.5);
        gl2.useProgram(pM.p);
        gl2.uniformMatrix4fv(pM.u('V'), false, vp);
        gl2.uniformMatrix4fv(pM.u('S'), false, lightMat!);
        gl2.uniform3fv(pM.u('L'), L);
        gl2.uniform3fv(pM.u('K'), PAPER);
        gl2.uniform1f(pM.u('X'), 1.65 / curSM);
        gl2.uniform4fv(pM.u('F'), fogC);
        gl2.uniform2f(pM.u('R'), 92, 78);
        gl2.uniform1f(pM.u('uFogOn'), fogFlag);
        gl2.activeTexture(gl2.TEXTURE0);
        gl2.bindTexture(gl2.TEXTURE_2D, st);
        gl2.uniform1i(pM.u('T'), 0);

        gl2.bindVertexArray(vaoGround);
        gl2.drawArrays(gl2.TRIANGLES, 0, 6);
        gl2.bindVertexArray(vaoMain);
        gl2.drawArrays(gl2.TRIANGLES, 0, triCountToDraw);
        gl2.disable(gl2.POLYGON_OFFSET_FILL);
      }

      if (renderMode !== 'solid' && nSegs > 0) {
        gl2.useProgram(pL.p);
        gl2.uniformMatrix4fv(pL.u('V'), false, vp);
        gl2.uniform2f(pL.u('uRes'), rw, rh);
        gl2.uniform1f(pL.u('uPx'), effPx);
        gl2.uniform3fv(pL.u('I'), INK);
        gl2.uniform4fv(pL.u('F'), fogC);
        gl2.uniform2f(pL.u('R'), 92, 78);
        gl2.uniform1f(pL.u('uFogOn'), fogFlag);
        gl2.bindVertexArray(vaoLine);
        gl2.enable(gl2.BLEND);
        gl2.blendFunc(gl2.SRC_ALPHA, gl2.ONE_MINUS_SRC_ALPHA);
        if (renderMode === 'ink') gl2.disable(gl2.DEPTH_TEST);
        gl2.depthMask(false);
        gl2.drawArraysInstanced(gl2.TRIANGLE_STRIP, 0, 4, nSegs);
        gl2.depthMask(true);
        if (renderMode === 'ink') gl2.enable(gl2.DEPTH_TEST);
        gl2.disable(gl2.BLEND);
      }

      if (useOffscreen) {
        gl2.bindFramebuffer(gl2.READ_FRAMEBUFFER, msaaFb);
        gl2.bindFramebuffer(gl2.DRAW_FRAMEBUFFER, resolveFb);
        gl2.blitFramebuffer(0, 0, ssW, ssH, 0, 0, ssW, ssH, gl2.COLOR_BUFFER_BIT, gl2.NEAREST);

        gl2.bindFramebuffer(gl2.FRAMEBUFFER, null);
        gl2.viewport(0, 0, w, h);
        gl2.disable(gl2.DEPTH_TEST);
        gl2.useProgram(pB!.p);
        gl2.activeTexture(gl2.TEXTURE0);
        gl2.bindTexture(gl2.TEXTURE_2D, resolveTex);
        gl2.uniform1i(pB!.u('U'), 0);
        if (ssW === w && ssH === h) gl2.uniform2f(pB!.u('uStep'), 0, 0);
        else gl2.uniform2f(pB!.u('uStep'), 0.6 / ssW, 0.6 / ssH);
        gl2.bindVertexArray(vaoBlit);
        gl2.drawArrays(gl2.TRIANGLES, 0, 3);
      }
      gl2.bindVertexArray(null);
    } else {
      gl.viewport(0, 0, w, h);
      gl.clearColor(PAPER[0], PAPER[1], PAPER[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      if (renderMode !== 'ink') {
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1, 2);
        gl.useProgram(pM.p);
        gl.uniformMatrix4fv(pM.u('V'), false, vp);
        gl.uniformMatrix4fv(pM.u('S'), false, lightMat!);
        gl.uniform3fv(pM.u('L'), L);
        gl.uniform3fv(pM.u('K'), PAPER);
        gl.uniform1f(pM.u('X'), 1.25 / curSM);
        gl.uniform4fv(pM.u('F'), fogC);
        gl.uniform2f(pM.u('R'), 92, 78);
        gl.uniform1f(pM.u('uFogOn'), fogFlag);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, st);
        gl.uniform1i(pM.u('T'), 0);
        bindTri1(gb, true);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        bindTri1(tb, true);
        gl.drawArrays(gl.TRIANGLES, 0, triCountToDraw);
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }
      if (renderMode !== 'solid' && nL > 0) {
        gl.useProgram(pL.p);
        gl.uniformMatrix4fv(pL.u('V'), false, vp);
        gl.uniform3fv(pL.u('I'), INK);
        gl.uniform4fv(pL.u('F'), fogC);
        gl.uniform2f(pL.u('R'), 92, 78);
        gl.uniform1f(pL.u('uFogOn'), fogFlag);
        gl.bindBuffer(gl.ARRAY_BUFFER, lb);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
        gl.disableVertexAttribArray(2);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.drawArrays(gl.LINES, 0, nL);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
    }

    const elapsed = performance.now() - tDraw0;
    frameMs = frameMs * 0.85 + elapsed * 0.15;
    const now = performance.now();
    if (now - lastTelemetryPush > 140) {
      lastTelemetryPush = now;
      onTelemetry(getTelemetry());
    }
  };

  // Animation & interaction loop
  let raf = 0;
  let lastTick = 0;
  const tick = (now: number) => {
    raf = 0;
    const rawDt = (now - lastTick) / 1000;
    if (rawDt > 0.002 && rawDt < 0.25) {
      const instFps = 1 / rawDt;
      fps = fps * 0.88 + instFps * 0.12;
    }
    const dt = Math.min(0.05, rawDt || 0.016);
    lastTick = now;
    const a = 1 - Math.exp(-dt * 11);
    let moving = false;

    if (cameraMode === 'orbit') {
      for (let i = 0; i < 3; i++) {
        const d = orbitTgt.target[i]! - orbitCur.target[i]!;
        if (Math.abs(d) > 0.001) {
          orbitCur.target[i]! += d * a;
          moving = true;
        } else orbitCur.target[i] = orbitTgt.target[i]!;
      }
      for (const k of ['yaw', 'pitch', 'dist'] as const) {
        const d = orbitTgt[k] - orbitCur[k];
        if (Math.abs(d) > 0.0003) {
          orbitCur[k] += d * a;
          moving = true;
        } else orbitCur[k] = orbitTgt[k];
      }
    } else {
      const pSpec = getPipeSpec();
      for (const k of ['px', 'py', 'light', 'lightEl'] as const) {
        const d = heroTgt[k] - heroCur[k];
        if (Math.abs(d) > 0.0004) {
          heroCur[k] += d * a;
          if ((k === 'light' || k === 'lightEl') && pSpec.dynamicSunOnSite) shadowDirty = true;
          moving = true;
        } else heroCur[k] = heroTgt[k];
      }
    }

    draw();
    if (moving) kick();
    else onTelemetry(getTelemetry());
  };

  const kick = () => {
    if (raf) return;
    lastTick = performance.now();
    raf = requestAnimationFrame(tick);
  };

  // Mouse & Touch Orbit / Pan / Zoom controls
  let dragMode: 'none' | 'orbit' | 'pan' = 'none';
  let lastX = 0;
  let lastY = 0;
  const panByScreenDelta = (dx: number, dy: number) => {
    const cp = Math.cos(orbitTgt.pitch);
    const eye: V3 = [
      orbitTgt.target[0] + Math.sin(orbitTgt.yaw) * cp * orbitTgt.dist,
      orbitTgt.target[1] + Math.sin(orbitTgt.pitch) * orbitTgt.dist,
      orbitTgt.target[2] + Math.cos(orbitTgt.yaw) * cp * orbitTgt.dist,
    ];
    const fwd = unit(sub(orbitTgt.target, eye));
    const right = unit(cross(fwd, [0, 1, 0]));
    const up = unit(cross(right, fwd));
    const panScale = (orbitTgt.dist * 2 * Math.tan((48 * DEG) / 2)) / Math.max(200, canvas.clientHeight);
    for (let i = 0; i < 3; i++) {
      orbitTgt.target[i]! += (-dx * right[i]! + dy * up[i]!) * panScale;
    }
    orbitTgt.target[1] = Math.max(-2, Math.min(55, orbitTgt.target[1]));
  };

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('pointerdown', (e) => {
    if (cameraMode !== 'orbit') return;
    canvas.setPointerCapture(e.pointerId);
    dragMode = e.button === 2 || e.button === 1 || e.shiftKey ? 'pan' : 'orbit';
    lastX = e.clientX;
    lastY = e.clientY;
  });

  window.addEventListener(
    'pointermove',
    (e) => {
      if (cameraMode === 'hero') {
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
          const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
          heroTgt.px = nx;
          heroTgt.py = -ny;
          const pSpec = getPipeSpec();
          heroTgt.light = pSpec.dynamicSunOnSite ? nx * 3.8 * DEG : 0;
          heroTgt.lightEl = pSpec.dynamicSunOnSite ? -ny * 1.6 * DEG : 0;
          kick();
        }
        return;
      }
      if (dragMode === 'none') return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      if (dragMode === 'orbit') {
        orbitTgt.yaw -= dx * 0.0055;
        orbitTgt.pitch = Math.max(2 * DEG, Math.min(85 * DEG, orbitTgt.pitch + dy * 0.0055));
      } else {
        panByScreenDelta(dx, dy);
      }
      kick();
    },
    { passive: true },
  );

  const endDrag = () => {
    dragMode = 'none';
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  canvas.addEventListener(
    'wheel',
    (e) => {
      if (cameraMode !== 'orbit') return;
      e.preventDefault();
      const factor = Math.exp(e.deltaY * 0.0011);
      orbitTgt.dist = Math.max(2.6, Math.min(220, orbitTgt.dist * factor));
      kick();
    },
    { passive: false },
  );

  // Initial build & render
  uploadGeometry(activeTier, heroCull);
  setupTargets(true);
  new ResizeObserver(() => {
    setupTargets(false);
    draw();
    onTelemetry(getTelemetry());
  }).observe(canvas);
  draw();
  onTelemetry(getTelemetry());

  return {
    probe,
    setTier: (tier) => {
      activeTier = tier;
      uploadGeometry(activeTier, heroCull);
      setupTargets(true);
      draw();
      onTelemetry(getTelemetry());
    },
    setPipelineOverride: (tier) => {
      pipelineOverride = tier;
      setupTargets(true);
      shadowDirty = true;
      draw();
      onTelemetry(getTelemetry());
    },
    setCameraMode: (mode) => {
      cameraMode = mode;
      shadowDirty = true;
      draw();
      onTelemetry(getTelemetry());
    },
    applyPreset: (presetId) => {
      const p = CAMERA_PRESETS.find((x) => x.id === presetId);
      if (!p) return;
      cameraMode = p.mode;
      if (p.mode === 'orbit') {
        orbitTgt.target = [...p.target] as V3;
        // Shortest angular yaw path so camera doesn't spin 300 degrees the wrong way
        const wantYaw = p.yawDeg * DEG;
        const diff = ((wantYaw - orbitCur.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        orbitTgt.yaw = orbitCur.yaw + diff;
        orbitTgt.pitch = p.pitchDeg * DEG;
        orbitTgt.dist = p.dist;
      }
      shadowDirty = true;
      kick();
    },
    setHeroCull: (cull) => {
      heroCull = cull;
      uploadGeometry(activeTier, heroCull);
      draw();
      onTelemetry(getTelemetry());
    },
    setRenderMode: (mode) => {
      renderMode = mode;
      draw();
      onTelemetry(getTelemetry());
    },
    setFogEnabled: (on) => {
      fogEnabled = on;
      draw();
      onTelemetry(getTelemetry());
    },
    setPaperFade: (on) => {
      paperFade = on;
      onTelemetry(getTelemetry());
    },
    setShowShadowOnly: (on) => {
      showShadowOnly = on;
      draw();
      onTelemetry(getTelemetry());
    },
    setSunAngles: (azDeg, elDeg) => {
      sunAzDeg = azDeg;
      sunElDeg = elDeg;
      shadowDirty = true;
      draw();
      onTelemetry(getTelemetry());
    },
    resetSun: () => {
      sunAzDeg = SUN.az / DEG;
      sunElDeg = SUN.el / DEG;
      shadowDirty = true;
      draw();
      onTelemetry(getTelemetry());
    },
    runAllLodBenchmark: () => {
      const rows: BenchmarkRow[] = [];
      const w = canvas.width || 1920;
      const h = canvas.height || 1080;
      for (const t of LOD_ORDER) {
        const spec = LOD_SPECS[t];
        const m = rebuildSceneForLod(t, heroCull);
        const sm = Math.min(small() ? spec.shadowSizeMobile : spec.shadowSizeDesktop, maxTex);
        const msaa = spec.msaaSamples > 0 ? Math.min(maxSamples || 4, spec.msaaSamples) : 0;
        const dpr = Math.min(window.devicePixelRatio || 1, small() ? spec.maxDprMobile : spec.maxDprDesktop);
        const cw = Math.round((w / activeDpr) * dpr);
        const ch = Math.round((h / activeDpr) * dpr);
        const ssScale = spec.ssaaDesktop > 1 ? (dpr < 1.35 ? 2 : 1.5) : 1;
        const fw = Math.round(cw * ssScale);
        const fh = Math.round(ch * ssScale);
        const fboBytes = msaa > 0 ? fw * fh * (8 * msaa + 4) : 0;
        const estVramMb = (m.vertexBufferBytes + sm * sm * 4 + fboBytes + cw * ch * 8) / (1024 * 1024);
        rows.push({
          ...m,
          shadowSize: sm,
          pcfTaps: spec.pcfTaps,
          msaa,
          estVramMb,
        });
      }
      // Restore active tier geometry onto GPU
      uploadGeometry(activeTier, heroCull);
      draw();
      onTelemetry(getTelemetry());
      return rows;
    },
    getTelemetry,
  };
}
