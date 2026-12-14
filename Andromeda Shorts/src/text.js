// Text as SVG paths, using the fonts bundled in assets/fonts. Drawing text as paths
// (instead of <text>) means it looks the same on every machine, phone included, and lets
// us measure it to wrap lines and size speech bubbles.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fontDir = path.join(here, '..', 'assets', 'fonts');

function load(file) {
  const buf = fs.readFileSync(path.join(fontDir, file));
  return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

export const fonts = {
  display: load('LuckiestGuy-Regular.ttf'), // captions, titles
  label: load('LilitaOne-Regular.ttf'),     // map labels, bubbles, dates
};

export function measure(str, font, size) {
  return font.getAdvanceWidth(str, size, { kerning: true });
}

/** Path data for one line. anchor: 'start' | 'middle' | 'end'; y is the baseline. */
export function linePath(str, font, size, x, y, anchor = 'middle') {
  const w = measure(str, font, size);
  const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  return font.getPath(str, x0, y, size, { kerning: true }).toPathData(1);
}

/** Splits text into lines no wider than maxWidth. */
export function wrap(str, font, size, maxWidth) {
  const words = String(str).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? line + ' ' + w : w;
    if (line && measure(next, font, size) > maxWidth) { lines.push(line); line = w; }
    else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** Cap height-ish of a font at a size, for vertical centring. */
export function capHeight(font, size) {
  return (font.tables.os2?.sCapHeight || font.ascender * 0.7) / font.unitsPerEm * size;
}

/**
 * Outlined text block (cartoon style: thick dark outline under a coloured fill).
 * lines are centred on x; y is the vertical centre of the whole block.
 */
export function outlinedText(lines, { font = fonts.display, size = 80, x = 540, y = 960, fill = '#fff',
  stroke = '#1d1d1f', strokeWidth = size * 0.16, lineHeight = 1.05, anchor = 'middle', fills } = {}) {
  const lh = size * lineHeight;
  const ch = capHeight(font, size);
  const top = y - (lines.length * lh) / 2 + (lh + ch) / 2;
  let out = '';
  lines.forEach((ln, i) => {
    const d = linePath(ln, font, size, x, top + i * lh, anchor);
    const f = fills ? fills[i] : fill;
    out += `<path d="${d}" fill="${f}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round" paint-order="stroke"/>`;
  });
  return out;
}
