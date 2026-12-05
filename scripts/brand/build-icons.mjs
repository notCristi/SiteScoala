#!/usr/bin/env node
/**
 * Favicon, app icons and the default share image, derived from the seal (run after build-logo.mjs).
 *
 *   public/favicon.svg          red/blue rings around the simplified crest (legend and woodcut hatching
 *                               turn to noise at 16–32 px, see docs/00_LOGO_SPEC.md §4)
 *   public/favicon-32.png       raster fallback of favicon.svg
 *   public/apple-touch-icon.png 180 px, full colour seal on paper
 *   public/icon-192.png / icon-512.png   same, for the web manifest
 *   public/og-default.png       the existing 1200×630 share card with the seal replaced in place
 *
 * Usage: node scripts/brand/build-icons.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../../public');
const PAPER = '#F7F3EA';
const RED = '#C40817';
const BLUE = '#001F77';

// ---- favicon.svg: reuse the simplified crest group of the previous favicon (CrestMark geometry)
const prev = fs.readFileSync(path.join(pub, 'favicon.svg'), 'utf8');
const inner = prev.match(/<g transform="[^"]*">([\s\S]*)<\/g><\/svg>/)?.[1];
if (!inner) throw new Error('favicon.svg: crest group not found');
const s = 0.29; // crest design grid is 104 × 126 units, centre x = 50
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="31.5" fill="#fff"/><g fill="none"><circle cx="32" cy="32" r="29.25" stroke="${RED}" stroke-width="4.5"/><circle cx="32" cy="32" r="24.75" stroke="${BLUE}" stroke-width="4.5"/></g><g transform="translate(${32 - 50 * s} ${32 - 63 * s}) scale(${s})">${inner}</g></svg>\n`;
fs.writeFileSync(path.join(pub, 'favicon.svg'), favicon);
await sharp(Buffer.from(favicon), { density: 72 * 32 / 64 * 8 }).resize(32, 32).png().toFile(path.join(pub, 'favicon-32.png'));

// ---- app icons: full seal on a paper square
const seal = fs.readFileSync(path.join(pub, 'brand/honterus-seal.svg'));
async function icon(size, file, inset = 0.06) {
  const d = Math.round(size * (1 - 2 * inset));
  const img = await sharp(seal, { density: 72 * (d / 1000) * 4 }).resize(d, d).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: PAPER } })
    .composite([{ input: img, left: Math.round((size - d) / 2), top: Math.round((size - d) / 2) }])
    .png({ compressionLevel: 9 }).toFile(path.join(pub, file));
}
await icon(180, 'apple-touch-icon.png');
await icon(192, 'icon-192.png', 0.1); // maskable-safe margin
await icon(512, 'icon-512.png', 0.1);

// ---- og-default.png: the seal sits in a 358 px box at (84.5, 46.5) on the paper card
const og = path.join(pub, 'og-default.png');
const ogBuf = fs.readFileSync(og);
const box = { left: 84, top: 46, size: 360 };
const patch = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${box.size + 8}" height="${box.size + 8}"><circle cx="${(box.size + 8) / 2}" cy="${(box.size + 8) / 2}" r="${box.size / 2 + 3}" fill="#F7F3EA"/></svg>`);
const sealImg = await sharp(seal, { density: 72 * (box.size / 1000) * 4 }).resize(box.size, box.size).png().toBuffer();
const card = await sharp(ogBuf)
  .composite([
    { input: patch, left: box.left - 4, top: box.top - 4 },
    { input: sealImg, left: box.left, top: box.top },
  ])
  .png({ compressionLevel: 9 })
  .toBuffer();
fs.writeFileSync(og, card);
for (const f of ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'og-default.png'])
  console.log(f.padEnd(22), (fs.statSync(path.join(pub, f)).size / 1024).toFixed(1), 'KB');
