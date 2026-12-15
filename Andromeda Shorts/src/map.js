// The cartoon map: modern countries from Natural Earth (world-atlas), 1939 borders drawn on
// top (data/history-shapes.js), a camera that pans and zooms, and labels and arrows drawn in
// screen space so they stay the same size at any zoom.
import { createRequire } from 'node:module';
import { geoMercator, geoPath, geoCentroid, geoBounds } from 'd3-geo';
import { feature } from 'topojson-client';
import { palette, color as named, mix, darker } from './palette.js';
import { overlays, regions, labelPoints } from './data/history-shapes.js';
import { fonts, outlinedText } from './text.js';

const require = createRequire(import.meta.url);
const topo = require('world-atlas/countries-50m.json');

const BASE = 1000; // projection scale; the camera zooms the projected paths with a transform
const projection = geoMercator().scale(BASE).translate([0, 0]);
const pathGen = geoPath(projection).digits(1);
const PX_PER_DEG = BASE * Math.PI / 180;

const countries = feature(topo, topo.objects.countries).features
  .filter((f) => f.properties.name !== 'Antarctica')
  .map((f) => {
    const d = pathGen(f) || '';
    const [[x0, y0], [x1, y1]] = pathGen.bounds(f);
    return { name: f.properties.name, d, box: [x0, y0, x1, y1], feature: f };
  });
const byName = new Map(countries.map((c) => [c.name.toLowerCase(), c]));

const ringPath = (ring) => {
  const pts = ring.map((p) => projection(p));
  return 'M' + pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L') + 'Z';
};
const overlayShapes = overlays.map((o) => {
  const pts = o.ring.map((p) => projection(p));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { ...o, d: ringPath(o.ring) + (o.hole ? ringPath(o.hole) : ''), clipD: o.clip ? ringPath(o.clip) : null,
    box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
});

// Land under the 1939 overlays, used to keep their fill off the sea.
const overlayBox = overlayShapes.reduce((b, o) => [Math.min(b[0], o.box[0]), Math.min(b[1], o.box[1]),
  Math.max(b[2], o.box[2]), Math.max(b[3], o.box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
const overlayLand = countries.filter((c) => intersects(c.box, overlayBox)).map((c) => c.d).join('');

function intersects(a, b) { return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]; }

/** Every name a storyboard may colour or label. */
export function knownRegion(name) {
  const k = String(name).toLowerCase();
  return byName.has(k) || Object.keys(regions).some((r) => r.toLowerCase() === k);
}
export function regionNames() { return Object.keys(regions); }
export function countryNames() { return countries.map((c) => c.name); }

function regionDef(name) {
  const key = Object.keys(regions).find((r) => r.toLowerCase() === String(name).toLowerCase());
  if (!key) return null;
  const def = regions[key];
  return def.same ? regions[def.same] : def;
}

/** Resolves {regionName: colour} into colours for each modern country and each overlay. */
export function resolveColors(colors) {
  const country = new Map();
  const overlay = new Map();
  for (const [name, c] of Object.entries(colors || {})) {
    const hex = c.startsWith?.('#') ? c : named(c);
    const def = regionDef(name);
    if (def) {
      for (const n of def.countries || []) country.set(n.toLowerCase(), hex);
      for (const o of def.overlays || []) overlay.set(o, hex);
    } else if (byName.has(name.toLowerCase())) {
      country.set(name.toLowerCase(), hex);
    }
  }
  return { country, overlay };
}

/** Camera {center:[lon,lat], span: degrees of longitude across the screen}. */
export { projection, PX_PER_DEG };
export function cameraTransform(cam, W, H) {
  const [px, py] = projection(cam.center);
  const z = W / (cam.span * PX_PER_DEG);
  return { px, py, z, cx: W / 2, cy: H * 0.5 };
}

export function project(lonlat, ct) {
  const [x, y] = projection(lonlat);
  return [ct.cx + (x - ct.px) * ct.z, ct.cy + (y - ct.py) * ct.z];
}

export function regionCentre(name) {
  const lp = Object.keys(labelPoints).find((k) => k.toLowerCase() === String(name).toLowerCase());
  if (lp) return labelPoints[lp];
  const def = regionDef(name);
  const c = byName.get(String(name).toLowerCase()) || (def?.countries && byName.get(def.countries[0].toLowerCase()));
  if (c) return geoCentroid(c.feature);
  if (def?.overlays) {
    const o = overlayShapes.find((s) => s.id === def.overlays[0]);
    const pts = o.ring; return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  }
  return null;
}

export function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
export function lerpCamera(a, b, t) {
  // zoom in log space so it feels even
  const span = Math.exp(Math.log(a.span) + (Math.log(b.span) - Math.log(a.span)) * t);
  return { center: [a.center[0] + (b.center[0] - a.center[0]) * t, a.center[1] + (b.center[1] - a.center[1]) * t], span };
}

let clipCounter = 0;

/**
 * The map layer as SVG.
 * colors: resolved colours (from resolveColors, possibly blended for fades).
 */
export function renderMap({ camera, ct: given, colors, W, H }) {
  const ct = given || cameraTransform(camera, W, H);
  const view = [ct.px - ct.cx / ct.z, ct.py - ct.cy / ct.z, ct.px + (W - ct.cx) / ct.z, ct.py + (H - ct.cy) / ct.z];
  const visible = countries.filter((c) => intersects(c.box, view));
  const sw = (px) => (px / ct.z).toFixed(3);
  const fillOf = (c) => colors.country.get(c.name.toLowerCase()) || palette.land;
  const id = `m${clipCounter++}`;

  let s = `<rect width="${W}" height="${H}" fill="${palette.sea}"/>`;
  s += `<g transform="translate(${ct.cx},${ct.cy}) scale(${ct.z.toFixed(5)}) translate(${(-ct.px).toFixed(2)},${(-ct.py).toFixed(2)})">`;
  const all = visible.map((c) => `<path d="${c.d}"/>`).join('');
  // shallow water along the coasts, in two soft bands, and the shadow the land casts on the sea
  s += `<g fill="${palette.shallow}" stroke="${palette.shallow}" stroke-linejoin="round" opacity="0.32" stroke-width="${sw(44)}">${all}</g>`;
  s += `<g fill="${palette.shallow}" stroke="${palette.shallow}" stroke-linejoin="round" opacity="0.7" stroke-width="${sw(20)}">${all}</g>`;
  s += `<g fill="${palette.seaDeep}" opacity="0.55" transform="translate(${sw(7)},${sw(9)})">${all}</g>`;
  // coastline outline: every country stroked thick and dark underneath
  s += `<g fill="${palette.land}" stroke="${palette.ink}" stroke-width="${sw(8)}" stroke-linejoin="round">${all}</g>`;
  s += '<g stroke="none">';
  for (const c of visible) s += `<path d="${c.d}" fill="${fillOf(c)}"/>`;
  s += '</g>';
  // a soft light edge inside every border, so each country reads as a raised, painted shape
  s += `<g fill="none" stroke="#ffffff" stroke-opacity="0.14" stroke-width="${sw(8)}" stroke-linejoin="round">${all}</g>`;
  s += `<g fill="none" stroke="${palette.border}" stroke-width="${sw(2.2)}" stroke-linejoin="round">${all}</g>`;

  if (intersects(overlayBox, view)) {
    s += `<defs><clipPath id="${id}land"><path d="${overlayLand}"/></clipPath>`;
    overlayShapes.forEach((o, i) => {
      const cc = o.clipCountry && byName.get(o.clipCountry.toLowerCase());
      if (o.clipD || cc) s += `<clipPath id="${id}c${i}"><path d="${o.clipD || cc.d}"/></clipPath>`;
    });
    s += '</defs>';
    overlayShapes.forEach((o, i) => {
      let fill = colors.overlay.get(o.id);
      if (!fill) {
        if (o.optional) return;
        // the 1939 border is always drawn; uncoloured, it takes the colour of the land
        fill = o.id === 'germanEast' ? (colors.country.get('germany') || palette.land) : palette.land;
      }
      // a region carved out of one country (the Sudetenland) only shows when it differs from it
      if (o.clipCountry && fill === (colors.country.get(o.clipCountry.toLowerCase()) || palette.land)) return;
      const stroke = o.noStroke ? 'none' : palette.border;
      let shape = `<path d="${o.d}" fill="${fill}" fill-rule="evenodd" stroke="${stroke}" stroke-width="${sw(2.2)}" stroke-linejoin="round"/>`;
      if (!o.noStroke) shape += `<path d="${o.d}" fill="none" stroke="#ffffff" stroke-opacity="0.14" stroke-width="${sw(8)}" stroke-linejoin="round"/>` +
        `<path d="${o.d}" fill="none" stroke="${palette.border}" stroke-width="${sw(2.2)}" stroke-linejoin="round"/>`;
      if (o.clipD || o.clipCountry) shape = `<g clip-path="url(#${id}c${i})">${shape}</g>`;
      s += `<g clip-path="url(#${id}land)">${shape}</g>`;
      for (const n of o.redrawAfter || []) {
        const c = byName.get(n.toLowerCase());
        if (c && intersects(c.box, view)) s += `<path d="${c.d}" fill="${fillOf(c)}" stroke="${palette.border}" stroke-width="${sw(2.2)}"/>`;
      }
      for (const n of o.outlineAfter || []) {
        const c = byName.get(n.toLowerCase());
        if (c && intersects(c.box, view)) s += `<path d="${c.d}" fill="none" stroke="${palette.border}" stroke-width="${sw(2.2)}"/>`;
      }
    });
  }
  s += '</g>';
  return { svg: s, ct };
}

/** A map label in screen space. */
export function renderLabel(text, xy, { size = 46, opacity = 1, scale = 1, fill = '#ffffff' } = {}) {
  if (opacity <= 0) return '';
  const [x, y] = xy;
  return `<g opacity="${opacity.toFixed(3)}" transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${scale.toFixed(3)})">` +
    outlinedText([String(text).toUpperCase()], { font: fonts.label, size, x: 0, y: 0, fill, strokeWidth: size * 0.2 }) + '</g>';
}

const easeOutC = (u) => 1 - Math.pow(1 - u, 3);

function bezier(p0, p1, p2, t) {
  const u = 1 - t;
  return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]];
}

/**
 * A fat, curved invasion arrow from a to b (screen points), drawn up to `progress` (0..1).
 */
export function renderArrow(a, b, progress, { fill = '#7d8794', width = 46, bend = 0.18, since = -1 } = {}) {
  if (progress <= 0) return '';
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const ctrl = [(a[0] + b[0]) / 2 + nx * len * bend, (a[1] + b[1]) / 2 + ny * len * bend];
  const p = Math.min(1, progress);
  const grow = Math.min(1, p * 2.5);
  const headLen = Math.min(width * 1.5, len * 0.4) * grow;
  const steps = 24;
  const pts = [];
  for (let i = 0; i <= steps; i++) pts.push(bezier(a, ctrl, b, (i / steps) * p));
  // shorten the body so the head sits at the tip
  const tip = pts[pts.length - 1];
  let bodyEnd = pts.length - 1;
  while (bodyEnd > 1 && Math.hypot(pts[bodyEnd][0] - tip[0], pts[bodyEnd][1] - tip[1]) < headLen) bodyEnd--;
  const body = pts.slice(0, bodyEnd + 1);
  const left = [], right = [];
  body.forEach((pt, i) => {
    const q = body[Math.min(i + 1, body.length - 1)], r = body[Math.max(i - 1, 0)];
    const tx = q[0] - r[0], ty = q[1] - r[1], tl = Math.hypot(tx, ty) || 1;
    const w = (width / 2) * (0.55 + 0.45 * (i / Math.max(1, body.length - 1)));
    left.push([pt[0] - (ty / tl) * w, pt[1] + (tx / tl) * w]);
    right.push([pt[0] + (ty / tl) * w, pt[1] - (tx / tl) * w]);
  });
  const end = body[body.length - 1];
  const hx = tip[0] - end[0], hy = tip[1] - end[1], hl = Math.hypot(hx, hy) || 1;
  const hw = width * 1.05 * grow;
  const h1 = [end[0] - (hy / hl) * hw, end[1] + (hx / hl) * hw];
  const h2 = [end[0] + (hy / hl) * hw, end[1] - (hx / hl) * hw];
  const poly = [...left, h1, tip, h2, ...right.reverse()];
  const d = 'M' + poly.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join('L') + 'Z';
  // a drop shadow, the arrow, a light stripe flowing along it towards the tip, and a ring where it lands
  const mid = 'M' + body.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join('L');
  const flow = Math.max(0, since + 0.9) * 140;
  let out = `<path d="${d}" fill="#000" fill-opacity="0.22" transform="translate(8,11)"/>` +
    `<path d="${d}" fill="${fill}" stroke="${palette.ink}" stroke-width="7" stroke-linejoin="round"/>` +
    `<path d="${mid}" fill="none" stroke="#ffffff" stroke-opacity="0.32" stroke-width="${(width * 0.16).toFixed(1)}" stroke-linecap="round" stroke-dasharray="${(width * 0.5).toFixed(0)} ${(width * 0.9).toFixed(0)}" stroke-dashoffset="${(-flow).toFixed(1)}"/>` +
    `<path d="${d}" fill="none" stroke="#ffffff" stroke-opacity="0.25" stroke-width="3" transform="translate(-3,-3)"/>`;
  if (since >= 0 && since < 0.6) {
    const u = since / 0.6;
    out += `<circle cx="${tip[0].toFixed(1)}" cy="${tip[1].toFixed(1)}" r="${(width * 0.5 + width * 2.2 * easeOutC(u)).toFixed(1)}" fill="none" stroke="#ffffff" stroke-opacity="${(0.9 * (1 - u)).toFixed(3)}" stroke-width="${(10 * (1 - u) + 2).toFixed(1)}"/>`;
  }
  return out;
}

/** A dashed line through lon/lat points, drawn up to progress. */
export function renderLine(points, ct, progress, { stroke = palette.ink, width = 8, dashed = true } = {}) {
  if (progress <= 0) return '';
  const pts = points.map((p) => project(p, ct));
  let total = 0;
  const seg = pts.slice(1).map((p, i) => { const l = Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]); total += l; return l; });
  let left = total * Math.min(1, progress);
  const out = [pts[0]];
  for (let i = 0; i < seg.length && left > 0; i++) {
    const f = Math.min(1, left / seg[i]);
    out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]);
    left -= seg[i];
  }
  const d = 'M' + out.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join('L');
  return `<path d="${d}" fill="none" stroke="#ffffff" stroke-width="${width + 8}" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${dashed ? ` stroke-dasharray="${width * 2.5} ${width * 1.8}"` : ''}/>`;
}

export { mix, darker, geoBounds };
