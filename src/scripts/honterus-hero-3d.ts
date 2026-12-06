/**
 * Honterushof maquette — the home title page's 3D scene.
 *
 * A zero-dependency WebGL renderer (WebGL2 context when available, WebGL1 otherwise; GLSL ES 1.00 shaders run on
 * both) that draws a paper-and-ink architectural model of the Honterus courtyard: the Black Church (south-west
 * tower with clock and spire, buttressed hall nave, polygonal choir with pinnacles, sacristy), the Honterus statue
 * (Harro Magnussen, 1898) and the school's buildings B and C with their courtyard façades.
 *
 * Geometry is procedural, built at start-up from OpenStreetMap footprints in local metres: origin at the centre of
 * the courtyard (45.64080 N, 25.58805 E), +x east, +y up, +z south. Nothing is fetched: all code and data are local.
 *
 * Passes: (1) sun depth into an RGBA-packed shadow map; (2) the maquette (warm diffuse light, 3×3 PCF shadows,
 * analytic ground occlusion, elliptical fog into paper); (3) ink lines (gl.LINES, depth-tested, the triangles
 * pushed back with polygon offset so lines on façades never z-fight).
 *
 * Rendering is strictly on demand: a frame is drawn only while the damped camera/light state is still moving
 * towards its target, so the GPU and CPU idle at 0 % once the scene settles. Nothing renders while the title page
 * is off-screen or the tab is hidden. Reduced motion → one static frame and no motion listeners.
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
const LEAF = rgb(0xe6dfcf);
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

// ───────────── geometry buffers ─────────────
/** triangles: position, normal, albedo (9 floats per vertex) */
const TRI: number[] = [];
/** ink lines: position, opacity (4 floats per vertex) */
const LIN: number[] = [];
/** triangles before this index cast shadows (the foliage after it does not) */
let CASTERS = 0;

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
  for (let i = 1; i < P.length - 1; i++) for (const p of [P[0]!, P[i]!, P[i + 1]!]) TRI.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2]);
}
/** face whose outward side points away from an interior reference point */
const faceRef = (P: V3[], col: V3, ref: V3) => face(P, col, sub(avg3(P), ref));

function line(a: V3, b: V3, al: number) {
  LIN.push(a[0], a[1], a[2], al, b[0], b[1], b[2], al);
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

/** Box in a frame, s∈[s0,s1], y∈[y0,y1], t∈[t0,t1]. */
function box(F: Frame, s0: number, s1: number, y0: number, y1: number, t0: number, t1: number, col: V3, al = 0.3) {
  const v = (i: number): V3 => F(i & 1 ? s1 : s0, i & 2 ? y1 : y0, i & 4 ? t1 : t0);
  const ref = F((s0 + s1) / 2, (y0 + y1) / 2, (t0 + t1) / 2);
  for (const q of [
    [0, 1, 3, 2],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 3, 7, 6],
    [0, 2, 6, 4],
    [1, 3, 7, 5],
  ])
    faceRef(q.map(v), col, ref);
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
  for (let i = 1; i <= hatch; i++) {
    const f = i / (hatch + 1);
    for (const [p, q, rA, rB] of [[a, b, r1, r2], [cc, d, r2, r1]] as const) {
      const P1 = p.map((v, k) => v + (rA[k]! - v) * f) as V3;
      const P2 = q.map((v, k) => v + (rB[k]! - v) * f) as V3;
      line(P1, P2, 0.13);
    }
  }
}

/** Pointed (equilateral) Gothic arch outline in a frame, as a closed polygon. */
function pointed(F: Frame, sc: number, w: number, y0: number, ys: number, t: number): V3[] {
  const r = w;
  const P: V3[] = [F(sc - w / 2, y0, t)];
  for (let i = 0; i <= 5; i++) {
    const a = Math.PI - (i / 5) * (Math.PI / 3);
    P.push(F(sc + w / 2 + Math.cos(a) * r, ys + Math.sin(a) * r, t));
  }
  for (let i = 4; i >= 0; i--) {
    const a = (i / 5) * (Math.PI / 3);
    P.push(F(sc - w / 2 + Math.cos(a) * r, ys + Math.sin(a) * r, t));
  }
  P.push(F(sc + w / 2, y0, t));
  return P;
}
/** Round-headed opening. */
function rounded(F: Frame, sc: number, w: number, y0: number, ys: number, t: number): V3[] {
  const P: V3[] = [F(sc + w / 2, y0, t)];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    P.push(F(sc + (Math.cos(a) * w) / 2, ys + (Math.sin(a) * w) / 2, t));
  }
  P.push(F(sc - w / 2, y0, t));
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
  let row = 0;
  for (let y = y0 + h; y < y1; y += h, row++) {
    line(F(s0, y, 0.015), F(s1, y, 0.015), 0.085);
    for (let x = s0 + (row % 2 ? 0.55 : 1.35); x < s1; x += 1.6) line(F(x, y - h, 0.015), F(x, y, 0.015), 0.05);
  }
}

// ───────────── the model ─────────────
/** Dressed sandstone in the courtyard elevation. Each bed has its own bond;
 * the narrow joints expose the underlying stone-coloured mass. */
function churchAshlar(F: Frame, left: number, right: number, bottom: number, top: number, seed: number) {
  let state = seed;
  const random = () => (state = state * 16807 % 2147483647) / 2147483647;
  const normal = outOf(F);
  for (let y = bottom; y < top - 0.04;) {
    const next = Math.min(top, y + 0.38 + random() * 0.16);
    for (let x = left; x < right - 0.04;) {
      const end = Math.min(right, x + 0.48 + random() * 0.67);
      const tint = 0.94 + random() * 0.06;
      const colour: V3 = [STONE[0] * tint, STONE[1] * tint, STONE[2] * tint];
      face(rect(F, (x + end) / 2, end - x - 0.018, y + 0.012, next - 0.012, 0.018), colour, normal);
      line(F(x, y, 0.025), F(x, next, 0.025), 0.13);
      x = end;
    }
    line(F(left, next, 0.025), F(right, next, 0.025), 0.14);
    y = next;
  }
}

/** Stone moulding swept around the jambs and both arcs; each profile step
 * has a separate depth so its light and shadow follow the courtyard sun. */
function archMoulding(F: Frame, sc: number, width: number, sill: number, spring: number,
  profile: readonly V2[]) {
  let previous: V3[] | undefined;
  for (const [offset, depth] of profile) {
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
    const crown = pointed(F, x, pitch - 0.07, sill, spring, 0.10);
    path(crown.slice(1, -1), 0.55, false);
    if (i) box(F, x-pitch/2-0.045, x-pitch/2+0.045, sill, spring, 0.055, 0.205, STONE, 0.22);
  }
  for (let y = sill + 0.82; y < spring; y += 0.82)
    line(F(sc-width/2, y, 0.09), F(sc+width/2, y, 0.09), 0.34);
  // Foiled tracery above the lancets.
  const radius = width * 0.125;
  const cy = spring + width * 0.40;
  const foil = (r: number) => Array.from({length: 33}, (_, i) => {
    const a = i * Math.PI / 16;
    const d = r * (0.82 + 0.18 * Math.cos(4*a));
    return F(sc + Math.cos(a)*d, cy + Math.sin(a)*d, 0.15);
  });
  const inner = foil(radius), outer = foil(radius + 0.07);
  for (let i = 0; i < 32; i++) face([inner[i]!, outer[i]!, outer[i+1]!, inner[i+1]!], STONE, outOf(F));
  box(F, sc-width/2-0.27, sc+width/2+0.27, sill-0.16, sill, 0, 0.34, STONE, 0.32);
}

/** Two distinct southern entries: the divided doorway toward the tower and
 * the deeper porch toward the choir. The back door is visible through a
 * genuinely open front, with an intrados between the two planes. */
function southPortal(F: Frame, sc: number, porch: boolean) {
  const w = porch ? 3.25 : 3.04;
  const spring = porch ? 3.4 : 2.85;
  const front = porch ? 2.35 : 0.85;
  const half = w / 2 + 0.7;
  const top = spring + w * 0.8661 + 0.46;
  const back = 0.075;
  const opening = pointed(F, sc, w, 0.10, spring, front);
  const rear = pointed(F, sc, w, 0.10, spring, back);
  const normal = outOf(F);
  for (let i = 1; i < opening.length; i++) {
    const a = opening[i-1]!, b = opening[i]!;
    const surface = [a,b,rear[i]!,rear[i-1]!];
    face(surface, STONE, sub(F(sc, spring, front), avg3(surface)));
    if (i > 1 && i < opening.length-1)
      face([a,b,[b[0],top,b[2]],[a[0],top,a[2]]], STONE, normal);
  }
  for (const side of [-1, 1]) {
    const x = sc + side * (half + w/2) / 2;
    box(F, x-0.35, x+0.35, 0, top, 0, front, STONE, 0.26);
  }
  archMoulding(F, sc, w, 0.1, spring, [[0,front], [0.09,front+0.14], [0.15,front+0.06], [0.24,front+0.17], [0.37,front+0.14]]);
  pane(F, rear, 0.5, PANE);
  const wood: V3 = [0.53, 0.49, 0.43];
  for (const side of [-1,1]) {
    const x = sc + side*w*0.24;
    pane(F, rect(F,x,w*0.46,0.12,spring,back+0.03),0.52,wood);
    for (const y of [0.36, spring*0.53]) {
      const field = w * 0.33;
      const panelTop = y + spring * 0.34;
      path(rect(F,x,field,y,panelTop,back+0.047),0.48);
      path(rect(F,x,field-0.10,y+0.055,panelTop-0.055,back+0.048),0.27);
    }
    const latch = x - side*w*0.15;
    pane(F,rect(F,latch,0.055,1.14,1.30,back+0.056),0.38,BRONZE);
  }
  if (!porch) box(F, sc-0.085, sc+0.085, 0.1, spring+0.08, back, front-0.2, STONE, 0.38);
  box(F, sc-half, sc+half, 0, 0.11, 0, front+0.32, GRANITE,0.30);
  box(F, sc-half-0.09, sc+half+0.09, top-0.12, top+0.05, 0, front+0.16, STONE,0.28);
  gablet(F, sc-half-0.18, sc+half+0.18, top+0.05, porch ? 1.65 : 1.1, 0, front+0.20, porch ? ROOF : STONE,0.38);
}

/** Black Church, nave + tower + choir + sacristy. */
function church() {
  // hall nave (OSM way 866090448), wall height 21 m, steep two-slope roof, ridge 42 m
  const SW: V2 = [-13.1, -3.0];
  const SE: V2 = [26.4, -15.9];
  const NE: V2 = [18.3, -40.3];
  const NW: V2 = [-21.2, -27.3];
  const nave: V2[] = [NW, [-16.3, -12.6], SW, SE, NE];
  const nc = centroid(nave);
  prism(nave, 0, 21, STONE, 0.6, false);
  roof([SW, SE, NE, NW], 21, 42, 0, ROOF, STONE, 0.6, 28);

  // south side (towards the courtyard): six stepped buttresses, five tall pointed windows, the south portal
  const [S, LS] = wall(SW, SE, nc);
  churchAshlar(S, 0, LS, 0, 21, 17);
  const bs = [1.2, 9.0, 16.8, 24.6, 32.4, 40.3];
  for (const b of bs) {
    for (const [low, high, half, depth, nextDepth] of [
      [0, 6.5, 0.79, 2.65, 2.08], [7.28, 13.4, 0.68, 2.08, 1.44], [14.18, 19.3, 0.57, 1.44, 0.86],
    ] as const) {
      box(S,b-half,b+half,low,high,0,depth,STONE,0.32);
      // The oblique view sees the long returns more clearly than the front.
      const nose: Frame = (s,y,t) => S(b+s,y,depth+t);
      churchAshlar(nose,-half,half,low,high,Math.round(171+b+high));
      for (const side of [-1,1]) {
        const flank: Frame = (s,y,t) => S(b+side*(half+t),y,s);
        churchAshlar(flank,0,depth,low,high,Math.round(505+b+side+high));
      }
      box(S,b-half-0.055,b+half+0.055,high-0.16,high,0,depth+0.10,STONE,0.3);
      // The offset is solid all the way back to the wall at its lower level.
      box(S,b-half,b+half,high,high+0.78,0,nextDepth,STONE,0.2);
      wedge(S,b-half,b+half,high,high+0.78,nextDepth,depth,STONE,0.32);
    }
    box(S,b-0.92,b+0.92,0,0.78,0,2.78,GRANITE,0.34);
    wedge(S,b-0.92,b+0.92,0.78,1.02,2.64,2.78,STONE,0.26);
    const pc = S(b,0,0.68);
    stack([pc[0],pc[2]],Math.atan2(-12.9,39.5),4,
      [[19.9,0.43],[21.0,0.43],[21.12,0.49],[21.28,0.49],[23.36,0.12],[23.45,0.18],[23.78,0]],STONE,0.39);
  }
  box(S,0,LS,19.94,20.15,0,0.26,STONE,0.36);
  box(S,0,LS,20.76,21.02,0,0.38,STONE,0.36);
  for (let i = 0; i < bs.length-1; i++) {
    const sc = (bs[i]! + bs[i+1]!) / 2;
    const entrance = i === 1 || i === 3;
    churchWindow(S,sc,3.8,entrance ? 9.3 : 4.65,15.85,i % 2 ? 4 : 3);
    if (entrance) southPortal(S,sc,i === 3);
    else box(S,bs[i]!,bs[i+1]!,0,0.65,0,0.13,GRANITE,0.27);
  }

  // west front north of the tower (faces the camera): corner buttress with pinnacle, portal, tall window, gable oculus
  const [W] = wall(NW, [-16.3, -12.6], nc);
  courses(W, 0, 15.5, 0, 20.25);
  box(W, 0, 1.5, 0, 18.5, 0, 2.2, STONE);
  gablet(W, 0, 1.5, 18.5, 1.8, 0, 2.2, STONE);
  const wp = W(0.75, 0, 1.1);
  stack([wp[0], wp[2]], Math.atan2(-12.9, 39.5), 4, [[20.3, 0.5], [21.6, 0.5], [24.0, 0]], STONE, 0.5);
  churchWindow(W, 8.2, 3.6, 10.5, 16.4, 3);
  box(W, 5.6, 10.8, 0, 7.4, 0, 1.0, STONE, 0.4);
  gablet(W, 5.6, 10.8, 7.4, 2.8, 0, 1.0, STONE, 0.5);
  pane(W, pointed(W, 8.2, 2.6, 0, 4.4, 1.06), 0.6);
  line(W(0, 20.25, 0.05), W(15.5, 20.25, 0.05), 0.45);
  pane(W, Array.from({ length: 16 }, (_, k): V3 => W(12.8 + Math.cos((k / 16) * Math.PI * 2) * 1.6, 33.2 + Math.sin((k / 16) * Math.PI * 2) * 1.6, 0.06)), 0.5);

  // tower (OSM way 1552524394): 10.1 m square, corner buttresses, string courses, belfry, clocks at 31 m
  const T: V2[] = [[-16.3, -12.6], [-13.1, -3.0], [-22.2, 0.1], [-25.4, -9.5]];
  const tc = centroid(T);
  const ang = Math.atan2(-12.9, 39.5); // the church's long axis, ≈ −18° from east
  prism(T, 0, 37.3, STONE, 0.44);
  stack(tc, ang, 4, [[37.3, 5.05], [37.6, 5.5], [38.3, 5.5]], STONE, 0.6);
  T.forEach((a, i) => {
    const b = T[(i + 1) % 4]!;
    const [F, L] = wall(a, b, tc);
    churchAshlar(F, 0, L, 0, 13.5, 43+i);
    courses(F, 0, L, 13.5, 37.3);
    for (const y of [3.8, 4.53, 17.8, 28.0])
      box(F,0,L,y-0.14,y,0,0.20,STONE,0.28);
    for (const [s0, s1] of [[0, 1.3], [L - 1.3, L]] as const) {
      box(F, s0, s1, 0, 14, 0, 1.5, STONE, 0.35);
      const towerPier: Frame = (s, y, t) => F(s, y, 1.5 + t);
      churchAshlar(towerPier, s0, s1, 0, 14, 907 + i);
      for (const [edge, direction] of [[s0, -1], [s1, 1]] as const) {
        const flank: Frame = (s, y, t) => F(edge + direction * t, y, s);
        churchAshlar(flank, 0, 1.5, 0, 14, 787 + i + direction);
      }
      box(F, s0-0.09, s1+0.09, 0, 0.72, 0, 1.61, GRANITE, 0.31);
      wedge(F, s0, s1, 14, 15.2, 0.8, 1.5, STONE);
      box(F, s0, s1, 15.2, 29, 0, 0.8, STONE, 0.35);
      wedge(F, s0, s1, 29, 30, 0, 0.8, STONE);
    }
    const m = L / 2;
    for (const d of [-1.35, 1.35]) pane(F, pointed(F, m + d, 1.25, 21, 25.6, 0.06), 0.5);
    // clock dial and hands
    const dial: V3[] = Array.from({ length: 20 }, (_, k) => {
      const a2 = (k / 20) * Math.PI * 2;
      return F(m + Math.cos(a2) * 1.75, 31.2 + Math.sin(a2) * 1.75, 0.07);
    });
    pane(F, dial, 0.7, WALL);
    for (let k = 0; k < 12; k++) {
      const a2 = (k / 12) * Math.PI * 2;
      line(F(m + Math.cos(a2) * 1.4, 31.2 + Math.sin(a2) * 1.4, 0.08), F(m + Math.cos(a2) * 1.7, 31.2 + Math.sin(a2) * 1.7, 0.08), 0.35);
    }
    line(F(m, 31.2, 0.09), F(m + 0.55, 32.25, 0.09), 0.85);
    line(F(m, 31.2, 0.09), F(m - 1.1, 31.05, 0.09), 0.85);
    // a narrow lancet below the belfry
    churchWindow(F, m, 0.94, 4.59, 7.12, 2);
  });
  // flared two-stage baroque roof with gallery and lantern, spire and cross to 65 m
  stack(
    tc,
    ang,
    4,
    [
      [38.3, 5.9], [40.2, 4.5], [44, 3.2], [44, 3.55], [44.7, 3.55], [44.7, 2.75], [47.4, 2.75], [47.4, 3.05], [49, 2.2],
      [52.6, 1.35], [52.6, 1.15], [54.9, 1.15], [54.9, 1.35], [56.5, 0.85], [63.4, 0],
    ],
    ROOF,
    0.6,
  );
  line([tc[0], 63.2, tc[1]], [tc[0], 65, tc[1]], 0.9);
  const cu = [Math.cos(ang) * 0.55, Math.sin(ang) * 0.55];
  line([tc[0] - cu[0]!, 64.3, tc[1] - cu[1]!], [tc[0] + cu[0]!, 64.3, tc[1] + cu[1]!], 0.9);
  // gallery balustrade
  for (let i = 0; i < 4; i++) {
    const a = ang + ((i + 0.5) * Math.PI) / 2;
    const b = ang + ((i + 1.5) * Math.PI) / 2;
    const r = 3.55 * Math.SQRT2;
    const p: V3 = [tc[0] + Math.cos(a) * r, 45.7, tc[1] + Math.sin(a) * r];
    const q: V3 = [tc[0] + Math.cos(b) * r, 45.7, tc[1] + Math.sin(b) * r];
    line(p, q, 0.45);
    for (let k = 1; k < 7; k++) {
      const f = k / 7;
      const x: V3 = [p[0] + (q[0] - p[0]) * f, 44.7, p[2] + (q[2] - p[2]) * f];
      line(x, [x[0], 45.7, x[2]], 0.25);
    }
  }

  // choir (ways 866090447 + 866090446): narrower, 9/16 exterior apse, buttresses with pinnacles, roof to 37 m
  const o: V2 = [22.55, -27.7];
  const u: V2 = [Math.cos(ang), Math.sin(ang)];
  const n: V2 = [-u[1], u[0]]; // south
  const C = frame(o, u, n);
  // Marcu Istrate's exterior plan: the two end facets are parallel to
  // the choir walls; the interior has a different polygonal closure.
  const hw = 8.25;
  const apseSides = 9;
  const facetAngle = Math.PI / 8;
  const apseAngle = (i: number) => (i - apseSides / 2) * facetAngle;
  const radius = hw / Math.cos(facetAngle / 2);
  const run = 28 - hw;
  const apse: V2[] = Array.from({ length: apseSides + 1 }, (_, i): V2 => {
    const a = apseAngle(i);
    return [run + Math.cos(a) * radius, Math.sin(a) * radius];
  });
  const choirST: V2[] = [[0, -hw], ...apse, [0, hw]];
  const choir = choirST.map(([s, t]): V2 => {
    const p = C(s, 0, t);
    return [p[0], p[2]];
  });
  prism(choir, 0, 21, STONE, 0.6, false);
  // roof: gable over the straight bay, fan over the apse
  const ov = 0.5;
  const eaveP = choirST.map(([s, t]): V3 => {
    const dx = s - (s > run ? run : s);
    const l = Math.hypot(dx, t) || 1;
    return C(s + (dx / l) * ov, 21, t + (t / l) * ov);
  });
  const rA = C(-0.5, 37, 0);
  const rB = C(run, 37, 0);
  const cref = C(run / 2, 21, 0);
  faceRef([eaveP[0]!, eaveP[1]!, rB, rA], ROOF, cref);
  faceRef([eaveP[eaveP.length - 1]!, eaveP[eaveP.length - 2]!, rB, rA], ROOF, cref);
  for (let i = 1; i < eaveP.length - 2; i++) faceRef([eaveP[i]!, eaveP[i + 1]!, rB], ROOF, cref);
  path(eaveP, 0.55, false);
  line(rA, rB, 0.6);
  for (let i = 1; i < eaveP.length - 1; i++) line(eaveP[i]!, rB, 0.45);
  for (let i = 1; i <= 4; i++) {
    const f = i / 5;
    const mix = (p: V3, q: V3): V3 => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f];
    path(eaveP.slice(1, -1).map((p) => mix(p, rB)), 0.12, false);
    line(mix(eaveP[eaveP.length - 1]!, rA), mix(eaveP[eaveP.length - 2]!, rB), 0.12);
  }
  // apse buttresses with pinnacles and windows
  apse.forEach(([s, t], i) => {
    const a = apseAngle(i);
    const rad: V2 = [Math.cos(a), Math.sin(a)];
    const pW = C(s, 0, t);
    const radW: V3 = sub(C(s + rad[0], 0, t + rad[1]), pW);
    const B = frame([pW[0], pW[2]], [-radW[2], radW[0]], [radW[0], radW[2]]);
    box(B, -0.6, 0.6, 0, 16.4, 0, 2.3, STONE);
    wedge(B, -0.6, 0.6, 16.4, 17.4, 1.2, 2.3, STONE);
    box(B, -0.5, 0.5, 17.4, 21, 0, 1.2, STONE);
    const pc = B(0, 0, 0.75);
    stack([pc[0], pc[2]], Math.atan2(radW[2], radW[0]), 4, [[21, 0.42], [22.2, 0.42], [24.2, 0.10], [24.4, 0.15], [24.7, 0]], STONE, 0.5);
    if (i < apseSides) {
      const [s2, t2] = apse[i + 1]!;
      const [Fw, Lw] = wall([pW[0], pW[2]], ((): V2 => {
        const q = C(s2, 0, t2);
        return [q[0], q[2]];
      })(), ((): V2 => {
        const q = C(run - 3, 0, 0);
        return [q[0], q[2]];
      })());
      churchAshlar(Fw, 0, Lw, 0, 20.7, 551 + i);
      box(Fw, 0, Lw, 3.92, 4.12, 0, 0.21, STONE, 0.32);
      box(Fw, 0, Lw, 20.35, 20.57, 0, 0.25, STONE, 0.32);
      if (i % 2 === 0) churchWindow(Fw, Lw / 2, 1.76, 4.15, 17.9, 2);
    }
  });
  // the sacristy against the choir's south side, one buttress east of it
  const sac = C;
  box(sac, 3.2, 14.2, 0, 10.4, hw, hw + 6, STONE, 0.5);
  roof(
    [
      ((): V2 => { const p = sac(3.2, 0, hw + 6); return [p[0], p[2]]; })(),
      ((): V2 => { const p = sac(14.2, 0, hw + 6); return [p[0], p[2]]; })(),
      ((): V2 => { const p = sac(14.2, 0, hw); return [p[0], p[2]]; })(),
      ((): V2 => { const p = sac(3.2, 0, hw); return [p[0], p[2]]; })(),
    ],
    10.4,
    14,
    2.6,
    ROOF,
    STONE,
    0.35,
  );
  for (const s of [6.2, 11.2]) pane(sac, pointed(sac, s, 1.1, 4, 7.2, hw + 6.06), 0.45);
  for (const s of [15.6]) {
    box(sac, s, s + 1.3, 0, 19.3, hw, hw + 2.2, STONE);
    gablet(sac, s, s + 1.3, 19.3, 1.6, hw, hw + 2.2, STONE);
  }
}

/** Honterus statue (OSM node 3811038217): stepped octagonal base, granite pedestal, bronze figure pointing at the school. */
function statue() {
  const c: V2 = [-16.4, 1.5];
  stack(c, Math.PI / 8, 8, [[0, 2.15], [0.3, 2.15], [0.3, 1.7], [0.6, 1.7]], GRANITE, 0.5);
  stack(c, 0, 4, [[0.6, 1.0], [0.85, 1.0], [0.85, 0.82], [2.35, 0.82], [2.35, 0.95], [2.8, 0.95]], GRANITE, 0.55);
  // figure, facing SSE towards building B
  const d: V2 = [0.105, 0.994];
  const r: V2 = [-d[1], d[0]]; // his right hand side
  const F = frame(c, r, d);
  // Cross sections in the sculptor's frame: shoulders, elbows and wrists need
  // different widths in profile as well as from the front.
  type Section = [side: number, height: number, front: number, width: number, depth: number];
  const sculpt = (sections: Section[], folds = 0, colour = BRONZE) => {
    const sides = folds ? 24 : 12;
    let previous: V3[] = [];
    for (const [s, y, t, w, depth] of sections) {
      const centre = F(s, y, t);
      const ring = Array.from({ length: sides }, (_, i) => {
        const a = i * 2 * Math.PI / sides;
        const pleat = 1 + folds * Math.cos(8 * a);
        return F(s + w * Math.cos(a) * pleat, y, t + depth * Math.sin(a) * pleat);
      });
      if (previous.length) ring.forEach((v, i) => {
        const next = (i + 1) % sides;
        faceRef([previous[i]!, previous[next]!, ring[next]!, v], colour, centre);
      });
      previous = ring;
    }
    face(previous, colour, [0, 1, 0]);
  };
  for (const s of [-0.16, 0.16]) {
    sculpt([[s,2.8,0.07,0.13,0.23],[s,2.91,0.08,0.13,0.22],[s,3.18,0,0.09,0.10]]);
  }
  sculpt([[0,3.04,-0.05,0.46,0.31],[0,3.28,-0.03,0.45,0.30],[0,4.04,0,0.32,0.22],
    [0,4.52,0,0.42,0.25],[0,4.68,0,0.35,0.22],[0,4.76,0,0.16,0.14]],0.12);
  for (const s of [-1, 1]) {
    sculpt([[s*0.29,3.03,0.15,0.08,0.07],[s*0.23,3.68,0.20,0.08,0.08],
      [s*0.17,4.29,0.22,0.07,0.07],[s*0.23,4.61,0.16,0.10,0.09],[s*0.11,4.73,0.08,0.08,0.08]],0.09);
  }
  sculpt([[0,4.70,0,0.11,0.12],[0,4.84,0.02,0.17,0.16],[0,5.02,0.02,0.19,0.17],[0,5.11,0,0.16,0.14]]);
  sculpt([[0,4.67,0.17,0.035,0.04],[0,4.80,0.16,0.18,0.10],[0,4.96,0.14,0.15,0.065]],0.12);
  sculpt([[0,4.94,0.18,0.048,0.062],[0,5.02,0.16,0.031,0.043]]);
  sculpt([[0,5.05,0,0.195,0.17],[0,5.09,0,0.20,0.18],[0,5.23,-0.018,0.18,0.16]]);
  sculpt([[0.38,4.33,0.26,0.16,0.18],[0.44,4.49,0.35,0.22,0.30],
    [0.41,4.61,0.27,0.18,0.30],[0.35,4.65,0.12,0.15,0.15]]);
  sculpt([[0.46,4.50,0.44,0.20,0.20],[0.46,4.69,0.56,0.18,0.19],[0.43,4.85,0.73,0.14,0.15]],0.10);
  sculpt([[0.43,4.81,0.72,0.09,0.10],[0.42,4.90,0.79,0.075,0.12],[0.42,4.93,0.83,0.05,0.12],
    [0.42,4.99,1.03,0.024,0.035]]);
  sculpt([[-0.42,3.92,0.23,0.10,0.12],[-0.46,4.01,0.21,0.17,0.18],[-0.47,4.26,0.09,0.16,0.17],
    [-0.38,4.55,0,0.19,0.20],[-0.32,4.63,0,0.15,0.16]]);
  for (const side of [-1, 1]) {
    const book = [F(-0.43,3.97,0.38),F(-0.43+side*0.24,4.01,0.30),
      F(-0.43+side*0.24,3.68,0.33),F(-0.43,3.64,0.41)];
    face(book, rgb(0x474852), outOf(F));
    path(book,0.6);
  }
  // flagstone ring around the monument
  path(Array.from({ length: 24 }, (_, i): V3 => [c[0] + Math.cos((i / 24) * Math.PI * 2) * 4.2, 0.02, c[1] + Math.sin((i / 24) * Math.PI * 2) * 4.2]), 0.16);
}

/** Stepped plaster reveal, timber casements, transom and projecting sill. */
function casement(F: Frame, s: number, w: number, bottom: number, top: number) {
  pane(F, rect(F, s, w + 0.24, bottom - 0.1, top + 0.13, 0.06), 0.24, STONE);
  pane(F, rect(F, s, w, bottom, top, 0.08), 0.42);
  const transom = top - (top - bottom) * 0.32;
  pane(F, rect(F, s, 0.055, bottom, top, 0.10), 0.13, WALL);
  pane(F, rect(F, s, w, transom - 0.025, transom + 0.025, 0.105), 0.13, WALL);
  box(F, s-w/2-0.16, s+w/2+0.16, bottom-0.13, bottom-0.03, 0, 0.22, STONE, 0.22);
}

/** One school building: walls, three storeys of window axes, string courses, hip roof with dormers. */
function school(o: {
  P: [V2, V2, V2, V2]; // NW, NE, SE, SW
  floors: [number, number, number]; // first floor, second floor, cornice heights
  ridge: number;
  axes: number[]; // window axis positions along the façade (central bay excluded)
  centre: number;
  door: 'portal' | 'gate';
  dormers: number[];
}) {
  const [NW, NE, SE, SW] = o.P;
  const c = centroid(o.P);
  const [g2, g3, top] = o.floors;
  const [F, L] = wall(NW, NE, c);
  const frontNormal = outOf(F);
  const isB = o.door === 'portal';
  const shadow: V3 = PANE.map((v, i) => v * 0.76 + INK[i]! * 0.24) as V3;
  const plaster = (left: number, right: number, low: number, high: number) => {
    if (high <= low || right <= left) return;
    face(rect(F, (left + right) / 2, right - left, low, high, 0), WALL, frontNormal);
    if (low < g2 && high > 1) {
      // Align joints across piers, including the short strips under the sills.
      for (let row = 2; row * 0.51 < Math.min(high, g2 - 0.3); row++) {
        const y = row * 0.51;
        if (y <= low) continue;
        line(F(left, y, 0.012), F(right, y, 0.012), 0.16);
        for (let x = (row % 2) * 0.58; x < right; x += 1.16) {
          if (x > left) line(F(x, Math.max(low, y - 0.51), 0.012), F(x, y, 0.012), 0.1);
        }
      }
    }
  };
  // Only solid piers and spandrels face the court. The glazing and door
  // leaves sit behind the wall plane, visible through the carved reveals.
  for (const [a, b] of [[NE, SE], [SE, SW], [SW, NW]] as const) {
    faceRef([[a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], top, b[1]], [a[0], top, a[1]]], WALL, [c[0], top / 2, c[1]]);
  }
  roof(o.P, top, o.ridge, 7, SCHOOL_ROOF, WALL, 0.55, 18);
  const reveal = (outline: V3[], back: V3[]) => {
    const centre = avg3(back);
    outline.forEach((v, i) => {
      const j = (i + 1) % outline.length;
      const surface = [v, outline[j]!, back[j]!, back[i]!];
      face(surface, STONE, sub(centre, avg3(surface)));
    });
    path(outline, 0.38);
  };
  const band = (left: number, right: number, y: number, height: number, depth: number) =>
    box(F, left, right, y, y + height, 0, depth, STONE, 0.25);
  const centres = [...o.axes, o.centre].sort((a, b) => a - b);
  for (const [i, sc] of centres.entries()) {
    const central = sc === o.centre;
    const left = i ? (centres[i - 1]! + sc) / 2 : 0;
    const right = i + 1 < centres.length ? (sc + centres[i + 1]!) / 2 : L;
    const sideDoor = !isB && (i === 2 || i === centres.length - 3);
    for (const [floor, low, high] of [[0, 0, g2], [1, g2, g3], [2, g3, top]] as const) {
      const entry = floor === 0 && (central || sideDoor);
      const arched = entry && central;
      const paired = isB && central && floor > 0;
      const w = arched ? (isB ? 2 : 2.85) : paired ? 2.55 : 1.32;
      const sill = entry ? (sideDoor ? 0.85 : 0) : low + (floor ? 0.84 : 1.18);
      const head = high - (floor === 0 ? 0.88 : 1.08);
      const spring = head - w / 2;
      const depth = arched ? 0.86 : entry ? 0.36 : 0.24;
      const outline = (t: number) => arched ? rounded(F, sc, w, sill, spring, t) : rect(F, sc, w, sill, head, t);
      const front = outline(0);
      const back = outline(-depth);
      plaster(left, sc - w / 2, low, high);
      plaster(sc + w / 2, right, low, high);
      plaster(sc - w / 2, sc + w / 2, low, sill);
      plaster(sc - w / 2, sc + w / 2, head, high);
      if (arched) {
        for (let j = 1; j < front.length - 2; j++) {
          const a = front[j]!, b = front[j + 1]!;
          face([a, b, [b[0], head, b[2]], [a[0], head, a[2]]], WALL, frontNormal);
        }
      }
      reveal(front, back);
      pane(F, back, 0.35, shadow);
      const frameDepth = -depth + 0.035;
      if (entry) {
        if (arched) {
          const outer = rounded(F, sc, w + 0.42, sill, spring, 0.14);
          const inner = outline(0.14);
          for (let j = 1; j < outer.length; j++) {
            face([inner[j-1]!, outer[j-1]!, outer[j]!, inner[j]!], STONE, frontNormal);
          }
          path(outer, 0.44, false);
          reveal(inner, front);
        }
        line(F(sc, sill, frameDepth), F(sc, head - 0.1, frameDepth), 0.65);
        for (const side of [-1, 1]) {
          path(rect(F, sc + side * w * 0.24, w * 0.34, sill + 0.17, arched ? spring : head - 0.15, frameDepth), 0.46);
        }
        const count = sideDoor ? 5 : isB ? 2 : 0;
        for (let n = 0; n < count; n++) {
          const extent = w / 2 + 0.26 + (count - n) * 0.13;
          box(F, sc - extent, sc + extent, n * 0.17, (n + 1) * 0.17, -depth, (count - n) * 0.29, GRANITE, 0.30);
        }
      } else {
        const crossbar = head - (head - sill) * 0.3;
        const bars = paired ? [-0.27, 0, 0.27] : [0];
        for (const offset of bars) {
          const half = paired && offset === 0 ? 0.085 : 0.038;
          box(F, sc + w * offset - half, sc + w * offset + half, sill, head, -depth, frameDepth, WALL, 0);
        }
        box(F, sc-w/2, sc+w/2, crossbar-0.037, crossbar+0.037, -depth, frameDepth + 0.012, WALL, 0);
        band(sc-w/2-0.15, sc+w/2+0.15, sill-0.12, 0.12, 0.25);
        band(sc-w/2-0.18, sc+w/2+0.18, head+0.07, 0.12, 0.19);
        if (floor === 1 && isB) {
          const half = w / 2 + 0.25;
          gablet(F, sc-half, sc+half, head+0.20, paired ? 0.51 : 0.34, 0, 0.28, WALL, 0.42);
          path([F(sc-half+0.15,head+0.25,0.29), F(sc,head+(paired ? 0.59 : 0.43),0.29), F(sc+half-0.15,head+0.25,0.29)],0.26,false);
        } else if (floor === 1) {
          path(rect(F, sc, w - 0.15, low + 0.22, sill - 0.22, 0.024), 0.23);
        }
      }
      if (!floor && !entry) {
        band(left, right, 0, 0.62, 0.07);
        if (!isB) pane(F, rect(F, sc, 0.76, 0.21, 0.48, 0.085), 0.28, PANE);
      }
    }
  }
  band(0, L, g2-0.28, 0.28, 0.23);
  band(0, L, g3-0.08, 0.13, 0.12);
  band(0, L, top-0.47, 0.24, 0.22);
  band(-0.08, L+0.08, top-0.23, 0.23, 0.38);
  for (const x of [0.34, (centres[1]! + centres[2]!) / 2, o.centre - 1.72, o.centre + 1.72,
    (centres.at(-2)! + centres.at(-3)!) / 2, L - 0.34]) {
    box(F, x-0.22, x+0.22, g2, top-0.46, 0, 0.13, STONE, 0.18);
    band(x-0.33, x+0.33, top-0.75, 0.22, 0.24);
    band(x-0.28, x+0.28, g2, 0.19, 0.20);
  }
  // Returns are visible along the passage and from the east end of the courtyard.
  for (const [start, end] of [[NE, SE], [SW, NW]] as const) {
    const [side, length] = wall(start, end, c);
    box(side, 0, length, top - 0.55, top, 0, 0.28, WALL, 0.33);
    box(side, 0, length, g2 - 0.28, g2, 0, 0.16, WALL, 0.25);
    for (let x = length / 6; x < length; x += length / 3) {
      casement(side, x, 1.05, 1.2, g2 - 1);
      casement(side, x, 1.05, g2 + 0.95, g3 - 1.05);
      casement(side, x, 1.05, g3 + 0.85, top - 1.1);
    }
  }
  // dormers on the courtyard slope
  const depth = Math.hypot(SW[0] - NW[0], SW[1] - NW[1]) / 2;
  for (const s of o.dormers) {
    const d0 = 2.1;
    const half = isB ? 0.65 : 1.8;
    const yb = top + ((o.ridge - top) * d0) / depth;
    box(F, s - half, s + half, yb - 0.6, yb + 0.8, -d0 - 1.6, -d0, WALL, 0.32);
    pane(F, rect(F, s, half * 1.63, yb, yb + 0.61, -d0 + 0.02), 0.32, shadow);
    wedge(F, s-half-0.12, s+half+0.12, yb+0.82, yb+1.52, -d0-1.6, -d0+0.18, SCHOOL_ROOF, 0.36);
  }
}

function buildScene() {
  church();
  statue();
  // building B — "old gymnasium", Curtea Honterus 3 (way 315441674)
  school({
    P: [[-29.4, 29], [-1.9, 18.4], [3.2, 31.5], [-24.4, 42.1]],
    floors: [4.7, 9.1, 13.5],
    ridge: 18.5,
    axes: [2.5, 5.6, 8.7, 11.8, 17.6, 20.7, 23.8, 26.9],
    centre: 14.73,
    door: 'portal',
    dormers: [8.7, 14.73, 20.7],
  });
  // building C — "old museum / library", Curtea Honterus 5 (way 270786585)
  school({
    P: [[-65.2, 44], [-31.1, 30], [-24.3, 47.9], [-60.2, 57.1]],
    floors: [4.5, 8.8, 13.0],
    ridge: 17.5,
    axes: [2.4, 5.6, 8.8, 12.0, 15.2, 21.6, 24.8, 28.0, 31.2, 34.4],
    centre: 18.43,
    door: 'gate',
    dormers: [6.2, 14.0, 22.8, 30.6],
  });
  // link over the passage between B and C
  prism([[-31.1, 30.0], [-29.4, 29.0], [-27.3, 34.6], [-29.0, 35.4]], 0, 12.2, WALL, 0.5);
  {
    const [F] = wall([-31.1, 30.0], [-29.4, 29.0], [-28, 33]);
    pane(F, rounded(F, 0.98, 1.6, 0, 2.6, 0.04), 0.6);
  }

  // courtyard: a paving grid (it carries the perspective), two low benches
  const ax = Math.atan2(-12.9, 39.5);
  const U: V2 = [Math.cos(ax), Math.sin(ax)];
  const N: V2 = [-U[1], U[0]];
  const court = frame([-13.1, -3.0], U, N);
  for (let t = 1.5; t <= 21; t += 2.5) line(court(-30, 0.02, t), court(22, 0.02, t), 0.07);
  for (let q = -30; q <= 22; q += 2.5) line(court(q, 0.02, 1.5), court(q, 0.02, 21), 0.05);
  box(court, 2, 4.4, 0, 0.45, 9.2, 9.8, GRANITE, 0.4);
  box(court, 11, 13.4, 0, 0.45, 9.2, 9.8, GRANITE, 0.4);

  // the west end of the courtyard: Piața Johannes Honterus 6–9 and the houses beyond (OSM footprints)
  const front = block([[-37.3, 16.5], [-45.2, -4.2], [-51.2, -0.3], [-53.3, 1.1], [-47.3, 14.6]], 9.5, 4.5); // nr. 8, closes the view
  {
    const [F, L] = wall([-37.3, 16.5], [-45.2, -4.2], front);
    for (let s2 = 2.2; s2 < L - 1; s2 += 2.9) {
      if (Math.abs(s2 - L / 2) > 1.2) casement(F, s2, 1.0, 1.2, 3.2);
      casement(F, s2, 1.0, 5.3, 7.5);
    }
    pane(F, rect(F, L / 2, 1.5, 0, 2.9, 0.06), 0.55);
    box(F, 0, L, 4.1, 4.4, 0, 0.12, STONE, 0.3);
  }
  block([[-47.3, 14.6], [-58.5, 20.6], [-55.0, 26.4], [-37.3, 16.5]], 9, 4); // nr. 7
  block([[-58.5, 20.6], [-70.2, 27.0], [-67.1, 33.2], [-55.0, 26.4]], 9, 4); // nr. 6
  block([[-53.7, -25.3], [-45.2, -4.2], [-51.2, -0.3], [-61.0, -19.4]], 4.5, 3.5); // nr. 9, one storey, pyramidal roof
  block([[-68.8, -14.6], [-61.0, -19.4], [-51.2, -0.3], [-53.3, 1.1], [-58.5, 3.9], [-62.4, -2.7]], 8, 4);
  block([[-79.3, -7.7], [-68.8, -14.6], [-62.4, -2.7], [-69.2, 0.9], [-70.4, -1.4], [-74.6, 0.9]], 8, 4);
  block([[-94.2, 1.7], [-91.5, 6.8], [-87.5, 5.8], [-79.2, 18.5], [-77.5, 17.7], [-87.3, -2.1]], 8, 4);
  block([[-82.5, 32.3], [-76.2, 28.6], [-71.8, 35.5], [-79.6, 39.2]], 8, 3.5);

  // The paved lane follows the south walls of nos. 7 and 6. Carry its
  // kerbs and staggered stone joints beyond the last corner of the court.
  const [lane] = wall([-37.3,16.5], [-67.1,33.2], [-55,20]);
  for (const offset of [0.32, 0.85, 5.75]) line(lane(0,0.025,offset), lane(49,0.025,offset),0.19);
  for (let i=0; i<70; i++) {
    const s = i * 0.7;
    line(lane(s,0.023,0.85), lane(s,0.023,5.75),0.075);
    for (let t=1.35+(i%2)*0.46; t<5.7; t+=0.92) line(lane(s,0.023,t), lane(s+0.7,0.023,t),0.065);
  }
  // Continue the street beyond the mapped courtyard. These distant masses
  // suggest the bend; their individual plots are schematic.
  const streetPoint = (s: number, t: number): V2 => {
    const p = lane(s, 0, t);
    return [p[0], p[2]];
  };
  const streetHouse = (start: number, end: number, front: number, back: number, eave: number) =>
    block([streetPoint(start, front), streetPoint(end, front), streetPoint(end, back), streetPoint(start, back)], eave, 3.2);
  streetHouse(52, 65, 1, -6, 7.8);
  streetHouse(65, 78, 1.4, -5, 6.8);
  streetHouse(49, 64, 10.1, 17, 7.1);
  streetHouse(64, 76, 9.6, 16, 8.2);
  streetHouse(80, 90, 12, -4, 7.4);
  for (const t of [1, 2, 8.6, 9.6]) line(lane(47, 0.02, t), lane(82, 0.02, t), 0.13);

  // foliage over the viewer's head: only the lower branches of a tree beside the camera enter the frame
  CASTERS = TRI.length / 9;
  tree([20, 9], 9.6);
}

/** A plain building from its footprint: walls, and a hip roof over the footprint's oriented bounding box. */
function block(P: V2[], h: number, rh: number): V2 {
  prism(P, 0, h, STONE, 0.4, true);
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
  roof(Q, h, h + rh, Math.min(s1 - s0, t1 - t0) / 2, ROOF, STONE, 0.4, 11);
  const inside = centroid(P);
  // Small-scale street elevations on the existing surveyed footprints.
  for (let edge=0; edge<P.length; edge++) {
    const [F,L] = wall(P[edge]!, P[(edge+1)%P.length]!, inside);
    if (L < 5 || (P[0]![0] === -37.3 && edge === 0)) continue;
    box(F, 0, L, h-0.24, h, 0, 0.18, WALL, 0.25);
    const bays = Math.floor(L/3);
    for (let i=0; i<bays; i++) {
      const sc = L*(i+0.5)/bays;
      casement(F,sc,1.02,1.1,3.05);
      if (h>6) casement(F,sc,1.04,h-3.1,h-1.08);
    }
  }
  return inside;
}

/** Drawn foliage: ink-outlined leaves gathered along drooping branches (seeded, so every visit draws the same tree). */
function tree(base: V2, h: number) {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const top: V3 = [base[0], h, base[1]];
  line([base[0], 0, base[1]], top, 0.6);
  for (const [dx, dz, rise, len] of [
    [-1, -0.3, 0.06, 22],
    [-1, 0.05, 0.03, 25],
    [-1, -0.6, 0.1, 18],
    [-1, 0.3, 0.08, 17],
    [-0.9, -0.95, 0.12, 15],
  ] as const) {
    const d = unit([dx, rise, dz]);
    let prev = top;
    for (let i = 1; i <= 6; i++) {
      const f = i / 6;
      const q: V3 = [top[0] + d[0] * len * f, top[1] + d[1] * len * f - f * f * 0.7, top[2] + d[2] * len * f];
      line(prev, q, 0.62 - i * 0.05);
      prev = q;
      if (i < 2) continue;
      // three clusters of leaves around each joint, hanging below twigs
      for (let g = 0; g < 4; g++) {
        const gc: V3 = [q[0] + (rnd() - 0.5) * 2.6, q[1] - rnd() * 1.0, q[2] + (rnd() - 0.5) * 2.6];
        line(q, gc, 0.3);
        for (let k = 0; k < 16; k++) {
        const c: V3 = [gc[0] + (rnd() - 0.5) * 1.1, gc[1] + (rnd() - 0.6) * 0.7, gc[2] + (rnd() - 0.5) * 1.1];
        const ld = unit([rnd() - 0.5, -0.4 - rnd() * 0.6, rnd() - 0.5]);
        const sd = unit(cross(ld, [rnd() - 0.5, 0.2, rnd() - 0.5]));
        const l = 0.2 + rnd() * 0.14;
        const w = l * 0.38;
        const lf: V3[] = [
          c,
          [c[0] + ld[0] * l * 0.5 + sd[0] * w, c[1] + ld[1] * l * 0.5 + sd[1] * w, c[2] + ld[2] * l * 0.5 + sd[2] * w],
          [c[0] + ld[0] * l, c[1] + ld[1] * l, c[2] + ld[2] * l],
          [c[0] + ld[0] * l * 0.5 - sd[0] * w, c[1] + ld[1] * l * 0.5 - sd[1] * w, c[2] + ld[2] * l * 0.5 - sd[2] * w],
        ];
        face(lf, LEAF, [0, 1, 0]);
        path(lf, 0.38);
        }
      }
    }
  }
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
// ───────────── shaders (GLSL ES 1.00: valid on WebGL1 and WebGL2) ─────────────
const HP = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n';
/** elliptical fog around the courtyard, aligned with the church axis: the town around the ensemble dissolves into paper */
const FOG = 'uniform vec4 F;uniform vec2 R;float fog(vec3 p){vec2 d=p.xz-F.xy;vec2 a=vec2(dot(d,F.zw),dot(d,vec2(-F.w,F.z)))/R;return smoothstep(1.20,2.12,length(a));}';
const VS_SHADOW = 'attribute vec3 p;uniform mat4 S;varying float D;void main(){gl_Position=S*vec4(p,1.);D=gl_Position.z*.5+.5;}';
const FS_SHADOW = `${HP}varying float D;void main(){vec4 e=fract(D*vec4(1.,255.,65025.,16581375.));e-=e.yzww*vec4(1./255.,1./255.,1./255.,0.);gl_FragColor=e;}`;
const VS_MAIN =
  'attribute vec3 p;attribute vec3 n;attribute vec3 c;uniform mat4 V,S;varying vec3 P,N,C;varying vec4 Q;void main(){P=p;N=n;C=c;Q=S*vec4(p,1.);gl_Position=V*vec4(p,1.);}';
const FS_MAIN = `${HP}uniform sampler2D T;uniform vec3 L,K;uniform float X;varying vec3 P,N,C;varying vec4 Q;${FOG}
float un(vec4 c){return dot(c,vec4(1.,1./255.,1./65025.,1./16581375.));}
float sh(vec3 n){vec3 s=Q.xyz*.5+.5;if(s.x<0.||s.x>1.||s.y<0.||s.y>1.||s.z>1.)return 1.;float b=.0009+.0022*(1.-abs(dot(n,L)));float r=0.;
for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)r+=step(s.z-b,un(texture2D(T,s.xy+vec2(float(i),float(j))*X)));return r/9.;}
void main(){vec3 n=normalize(N);float d=dot(n,L);float k=d>0.?clamp(d*1.7,0.,1.)*sh(n):0.;
vec3 col=C*mix(vec3(.865,.825,.75),vec3(1.),k);col*=.955+.045*n.y;
if(n.y<.9)col*=mix(.86,1.,smoothstep(0.,3.2,P.y));
gl_FragColor=vec4(mix(col,K,fog(P)),1.);}`;
const VS_LINE = 'attribute vec3 p;attribute float a;uniform mat4 V;varying float A;varying vec3 P;void main(){P=p;A=a;gl_Position=V*vec4(p,1.);}';
const FS_LINE = `${HP}uniform vec3 I;varying float A;varying vec3 P;${FOG}void main(){gl_FragColor=vec4(I,A*(1.-fog(P)));}`;

// ───────────── camera ─────────────
const DEG = Math.PI / 180;
/**
 * The canonical view, a panorama at first-floor height. Standing in the east of the courtyard, between building B
 * and the church, and looking west along the Honterushof: B's façade recedes on the left (behind the title), building C and the lane
 * beyond it follow, the houses at Piața Johannes Honterus 6–9 close the courtyard in the centre, and the Black
 * Church's buttressed south flank and tower rise on the right with the Honterus statue before them. The camera is
 * level, so verticals stay vertical as in an architectural drawing; a vertical lens shift sets the horizon low.
 * The horizontal field of view is fixed: every canvas shows the same panorama, with more or less sky and paving.
 */
export const CAM = { eye: [16, 4.5, 6.5] as V3, look: [-44, 4.5, 5] as V3, hfov: 80 * DEG, horizon: -0.4 };
/** late-morning sun from the south-south-east: it lights the church's south flank; B's shade falls across the court */
export const SUN = { az: 72 * DEG, el: 42 * DEG };
/** scene bounds for the shadow frustum */
const BOUNDS: [V3, V3] = [
  [-100, 0, -50],
  [60, 66, 66],
];

type State = { px: number; py: number; light: number; scroll: number };

export function mount() {
  const host = document.querySelector<HTMLElement>('[data-h3d]');
  const canvas = host?.querySelector<HTMLCanvasElement>('canvas[data-honterus-3d]');
  if (!host || !canvas) return;
  const section = host.closest<HTMLElement>('.title-page') ?? host;
  const fail = () => host.setAttribute('data-state', 'fallback');

  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    try {
      run(host, canvas, section, fail);
    } catch {
      fail();
    }
  };
  // defer the work until the scene is near the viewport and the main thread is idle
  const io = new IntersectionObserver(
    (es) => {
      if (es.some((e) => e.isIntersecting)) {
        io.disconnect();
        const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
        if (ric) ric(start, { timeout: 600 });
        else setTimeout(start, 50);
      }
    },
    { rootMargin: '200px' },
  );
  io.observe(host);
}

function run(host: HTMLElement, canvas: HTMLCanvasElement, section: HTMLElement, fail: () => void) {
  const opts: WebGLContextAttributes = { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'low-power', preserveDrawingBuffer: false };
  const gl = (canvas.getContext('webgl2', opts) ?? canvas.getContext('webgl', opts)) as WebGLRenderingContext | null;
  if (!gl) return fail();
  let lost = false;
  canvas.addEventListener('webglcontextlost', () => {
    lost = true;
    fail();
  });

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = () => window.innerWidth < 768;

  // ── programs
  const prog = (vs: string, fs: string, attrs: string[]) => {
    const p = gl.createProgram()!;
    for (const [src, type] of [
      [vs, gl.VERTEX_SHADER],
      [fs, gl.FRAGMENT_SHADER],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    attrs.forEach((a, i) => gl.bindAttribLocation(p, i, a));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link');
    const u = (n: string) => gl.getUniformLocation(p, n);
    return { p, u };
  };
  const pS = prog(VS_SHADOW, FS_SHADOW, ['p']);
  const pM = prog(VS_MAIN, FS_MAIN, ['p', 'n', 'c']);
  const pL = prog(VS_LINE, FS_LINE, ['p', 'a']);

  // ── geometry
  if (!TRI.length) buildScene();
  const tb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, tb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(TRI), gl.STATIC_DRAW);
  const lb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, lb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(LIN), gl.STATIC_DRAW);
  const nT = TRI.length / 9;
  const nL = LIN.length / 4;
  // the ground: a large paper plane receiving the shadows
  const gb = gl.createBuffer();
  const G = 1400;
  const gv: number[] = [];
  for (const [x, z] of [
    [-G, -G], [G, -G], [G, G], [-G, -G], [G, G], [-G, G],
  ] as const)
    gv.push(x, 0, z, 0, 1, 0, ...PAPER);
  gl.bindBuffer(gl.ARRAY_BUFFER, gb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(gv), gl.STATIC_DRAW);

  // ── shadow target (RGBA-packed depth: works on every WebGL1 device)
  const maxTex = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number);
  const SM = Math.min(small() ? 1024 : 2048, maxTex);
  const st = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, st);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SM, SM, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  for (const [k, v] of [
    [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
    [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ])
    gl.texParameteri(gl.TEXTURE_2D, k!, v!);
  const fb = gl.createFramebuffer();
  const rb = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, SM, SM);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, st, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('fbo');
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  const bindTri = (buf: WebGLBuffer | null, full: boolean) => {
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

  // fog ellipse: centre of the ensemble, oriented along the church axis
  const ax = Math.atan2(-12.9, 39.5);
  const fogC = [-30, 12, Math.cos(ax), Math.sin(ax)];

  // ── state
  const cur: State = { px: 0, py: 0, light: 0, scroll: 0 };
  const tgt: State = { ...cur };
  let lightMat: M4 | null = null;
  let lightAt = NaN;
  let L: V3 = [0, 1, 0];

  const shadowPass = () => {
    const az = SUN.az + cur.light;
    L = unit([Math.cos(SUN.el) * Math.cos(az), Math.sin(SUN.el), Math.cos(SUN.el) * Math.sin(az)]);
    const c: V3 = [(BOUNDS[0][0] + BOUNDS[1][0]) / 2, 20, (BOUNDS[0][2] + BOUNDS[1][2]) / 2];
    const view = lookAt([c[0] + L[0] * 300, c[1] + L[1] * 300, c[2] + L[2] * 300], c);
    const lo: V3 = [Infinity, Infinity, Infinity];
    const hi: V3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < 8; i++) {
      const p = xform(view, [BOUNDS[i & 1]![0], BOUNDS[(i >> 1) & 1]![1], BOUNDS[(i >> 2) & 1]![2]]);
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k]!, p[k]!);
        hi[k] = Math.max(hi[k]!, p[k]!);
      }
    }
    lightMat = mul(ortho(lo[0] - 1, hi[0] + 1, lo[1] - 1, hi[1] + 1, -hi[2] - 2, -lo[2] + 2), view);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, SM, SM);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(pS.p);
    gl.uniformMatrix4fv(pS.u('S'), false, lightMat);
    bindTri(tb, false);
    gl.drawArrays(gl.TRIANGLES, 0, CASTERS || nT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    lightAt = cur.light;
  };

  const draw = () => {
    if (lost) return;
    const w = canvas.width;
    const h = canvas.height;
    if (!w || !h) return;
    if (lightAt !== cur.light || !lightMat) shadowPass();
    const asp = w / h;
    const fovy = 2 * Math.atan(Math.tan(CAM.hfov / 2) / asp);
    // parallax: the eye slides sideways and up while the gaze stays level on the courtyard's end, so the leaves
    // overhead move more than the church, and the church more than the far houses
    const side = unit(cross(sub(CAM.look, CAM.eye), [0, 1, 0]));
    const ox = cur.px * 1.3;
    const oy = cur.py * 0.5 + cur.scroll * 1.5;
    const eye: V3 = [CAM.eye[0] + side[0] * ox, CAM.eye[1] + oy, CAM.eye[2] + side[2] * ox];
    const look: V3 = [CAM.look[0], CAM.look[1] + oy, CAM.look[2]];
    const vp = mul(persp(fovy, asp, 0.4, 900, 0, CAM.horizon), lookAt(eye, look));

    gl.viewport(0, 0, w, h);
    gl.clearColor(PAPER[0], PAPER[1], PAPER[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 2);
    gl.useProgram(pM.p);
    gl.uniformMatrix4fv(pM.u('V'), false, vp);
    gl.uniformMatrix4fv(pM.u('S'), false, lightMat!);
    gl.uniform3fv(pM.u('L'), L);
    gl.uniform3fv(pM.u('K'), PAPER);
    gl.uniform1f(pM.u('X'), 1.25 / SM);
    gl.uniform4fv(pM.u('F'), fogC);
    gl.uniform2f(pM.u('R'), 72, 56);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, st);
    gl.uniform1i(pM.u('T'), 0);
    bindTri(gb, true);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    bindTri(tb, true);
    gl.drawArrays(gl.TRIANGLES, 0, nT);
    gl.disable(gl.POLYGON_OFFSET_FILL);

    gl.useProgram(pL.p);
    gl.uniformMatrix4fv(pL.u('V'), false, vp);
    gl.uniform3fv(pL.u('I'), INK);
    gl.uniform4fv(pL.u('F'), fogC);
    gl.uniform2f(pL.u('R'), 72, 56);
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

    if (!host.hasAttribute('data-ready')) host.setAttribute('data-ready', '');
  };

  // ── size: device pixels, capped (1.5× on phones, 2× elsewhere)
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, small() ? 1.5 : 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (w !== canvas.width || h !== canvas.height) {
      canvas.width = w;
      canvas.height = h;
      draw(); // same task as the resize: the canvas never shows a cleared frame
    }
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  if (!canvas.width) draw();
  if (reduce) return;

  // ── on-demand loop: frames only while the damped state is moving
  let raf = 0;
  let last = 0;
  let onScreen = true;
  const keys = ['px', 'py', 'light', 'scroll'] as const;
  const scrollTarget = () => {
    const r = section.getBoundingClientRect();
    tgt.scroll = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height)));
  };
  const tick = (now: number) => {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    scrollTarget();
    const a = 1 - Math.exp(-dt * 6);
    let moving = false;
    for (const k of keys) {
      const d = tgt[k] - cur[k];
      if (Math.abs(d) > 0.0004) {
        cur[k] += d * a;
        moving = true;
      } else cur[k] = tgt[k];
    }
    draw();
    if (moving) kick();
  };
  const kick = () => {
    if (raf || !onScreen || document.hidden || lost) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  new IntersectionObserver((es) => {
    onScreen = es.some((e) => e.isIntersecting);
    if (onScreen) kick();
    else stop();
  }).observe(section);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : kick()));
  if (matchMedia('(hover: hover) and (pointer: fine)').matches)
    window.addEventListener(
      'pointermove',
      (e) => {
        const nx = (e.clientX / window.innerWidth) * 2 - 1;
        const ny = (e.clientY / window.innerHeight) * 2 - 1;
        tgt.px = nx;
        tgt.py = -ny;
        tgt.light = nx * 3 * DEG;
        kick();
      },
      { passive: true },
    );
  window.addEventListener('scroll', kick, { passive: true });
}
