#!/usr/bin/env node
/**
 * Footer frieze: emits public/brand/courtyard-frieze.svg from the drawing in
 * src/components/svg/CourtyardElevation.astro (whose paths scripts/brand/draw-courtyard.py generates),
 * in the footer ink (--lapis-deep).
 *
 * Why a file: the frieze is decorative and identical on every page, so as an <img> it is fetched once
 * and cached instead of travelling inside every (uncached-by-the-browser) HTML response.
 *
 * Usage: node scripts/brand/build-frieze.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { minPath } from './path-min.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const src = fs.readFileSync(path.join(root, 'src/components/svg/CourtyardElevation.astro'), 'utf8');
const get = (k) => {
  const m = new RegExp(`const ${k} =\\s*'([^']*)'`).exec(src);
  if (!m || !m[1]) throw new Error(`frieze: ${k} not found`);
  return minPath(m[1], 1);
};
const INK = '#0b1b4d'; // --lapis-deep (src/styles/global.css)

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-400 -60 2400 320" preserveAspectRatio="xMidYMax slice" fill="none" stroke="${INK}" stroke-linecap="round" stroke-linejoin="round"><path d="${get('FAR')}" stroke-width=".6" opacity=".4"/><path d="${get('WOODS')}" stroke-width=".55" opacity=".62"/><path d="${get('RIDGE')}" stroke-width=".85" opacity=".7"/><path d="${get('HATCH')}" stroke-width=".6"/><path d="${get('DETAIL')}" stroke-width=".95"/><path d="${get('OUTLINE')}" stroke-width="1.5"/><path d="${get('FILL')}" fill="${INK}" stroke="none"/></svg>
`;
const out = path.join(root, 'public/brand/courtyard-frieze.svg');
fs.writeFileSync(out, svg);
console.log('public/brand/courtyard-frieze.svg', (svg.length / 1024).toFixed(1), 'KB');
