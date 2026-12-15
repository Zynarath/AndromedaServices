// Fast frames: each map look (one set of country colours) is drawn once, big, by resvg; every
// frame then pans and zooms over that picture here, and the parts that move (labels, arrows,
// people, captions) are drawn on a transparent layer and laid on top.
import { Resvg } from '@resvg/resvg-js';
import { renderMap, projection, PX_PER_DEG } from './map.js';
import { palette } from './palette.js';

const MAX_SIDE = 5200;

export function svgDoc(W, H, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;
}

/** Renders SVG to premultiplied RGBA. */
export function rasterize(svg) {
  const img = new Resvg(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false } }).render();
  return { width: img.width, height: img.height, data: img.pixels };
}

/**
 * A map picture covering every camera position in `cameras` at the sharpest zoom among them.
 */
export function makeMapRaster(cameras, colors, W, H) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, zMax = 0;
  for (const cam of cameras) {
    const [px, py] = projection(cam.center);
    const z = W / (cam.span * PX_PER_DEG);
    zMax = Math.max(zMax, z);
    x0 = Math.min(x0, px - W / 2 / z); x1 = Math.max(x1, px + W / 2 / z);
    y0 = Math.min(y0, py - H / 2 / z); y1 = Math.max(y1, py + H / 2 / z);
  }
  // a little margin for the camera's gentle drift
  const mx = (x1 - x0) * 0.04, my = (y1 - y0) * 0.04;
  x0 -= mx; x1 += mx; y0 -= my; y1 += my;
  let z = zMax;
  const longest = Math.max((x1 - x0) * z, (y1 - y0) * z);
  if (longest > MAX_SIDE) z *= MAX_SIDE / longest;
  const RW = Math.ceil((x1 - x0) * z), RH = Math.ceil((y1 - y0) * z);
  const ct = { px: (x0 + x1) / 2, py: (y0 + y1) / 2, z, cx: RW / 2, cy: RH / 2 };
  const { svg } = renderMap({ ct, colors, W: RW, H: RH });
  const img = rasterize(svgDoc(RW, RH, svg));
  return { ...img, ct };
}

const seaRGB = [1, 3, 5].map((i) => parseInt(palette.sea.slice(i, i + 2), 16));

/**
 * Where two rasters of the same scene differ (the land that changes hands), as distances from
 * `origin` (raster pixels): { min, max }. Sampled on a coarse grid; null if nothing differs.
 */
export function changeExtent(a, b, origin) {
  const A = a.data, B = b.data, RW = a.width, RH = a.height;
  const step = Math.max(2, Math.round(Math.max(RW, RH) / 700));
  let min = Infinity, max = -Infinity;
  for (let y = 0; y < RH; y += step) {
    for (let x = 0; x < RW; x += step) {
      const i = (y * RW + x) * 4;
      if (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) < 40) continue;
      const d = Math.hypot(x - origin[0], y - origin[1]);
      if (d < min) min = d;
      if (d > max) max = d;
    }
  }
  return max < 0 ? null : { min, max };
}

/**
 * Samples raster `r` (bilinear) for the screen camera transform `ct` into `out` (W*H*4).
 * With `blend` (another raster of the same scene) and `t` (0..1), changes to it: as a
 * cross-fade, or, with `spread` { origin: [x, y] in raster pixels, min, max }, as a front
 * that sweeps out from the origin over the land that changes, with a glowing edge.
 * `shade` (W*H, optional) darkens each pixel (a vignette) and adds grain.
 */
export function sampleMap(r, ct, out, W, H, blend = null, t = 0, spread = null, shade = null) {
  const k = r.ct.z / ct.z;
  // screen x -> raster x is affine and separable
  const ax = k, bx = (ct.px - ct.cx / ct.z - r.ct.px) * r.ct.z + r.ct.cx;
  const ay = k, by = (ct.py - ct.cy / ct.z - r.ct.py) * r.ct.z + r.ct.cy;
  const xs = new Int32Array(W), xf = new Float32Array(W);
  for (let x = 0; x < W; x++) { const v = (x + 0.5) * ax + bx - 0.5; xs[x] = Math.floor(v); xf[x] = v - xs[x]; }
  const src = r.data, RW = r.width, RH = r.height;
  const src2 = blend?.data;
  // the spreading front: its distance from the origin, how soft it is, and the glow around it
  const feather = spread ? Math.max(6, (spread.max - spread.min) * 0.06) : 0;
  const front = spread ? spread.min - feather + t * (spread.max - spread.min + 2.5 * feather) : 0;
  const band = Math.max(6, feather * 1.5);
  const glow = spread ? Math.min(1, Math.sin(Math.min(1, t) * Math.PI) * 1.6) * 0.95 : 0;
  const [fr, fg, fb] = [1, 3, 5].map((i) => parseInt(palette.front.slice(i, i + 2), 16));
  const v = [0, 0, 0], v2 = [0, 0, 0];
  for (let y = 0; y < H; y++) {
    const vy = (y + 0.5) * ay + by - 0.5;
    const y0 = Math.floor(vy), fy = vy - y0;
    const rowOk0 = y0 >= 0 && y0 < RH, rowOk1 = y0 + 1 >= 0 && y0 + 1 < RH;
    const r0 = y0 * RW * 4, r1 = (y0 + 1) * RW * 4;
    let o = y * W * 4;
    for (let x = 0; x < W; x++, o += 4) {
      const x0 = xs[x], fx = xf[x];
      if (!rowOk0 || !rowOk1 || x0 < 0 || x0 + 1 >= RW) {
        v[0] = seaRGB[0]; v[1] = seaRGB[1]; v[2] = seaRGB[2];
      } else {
        const i00 = r0 + x0 * 4, i01 = i00 + 4, i10 = r1 + x0 * 4, i11 = i10 + 4;
        const w00 = (1 - fx) * (1 - fy), w01 = fx * (1 - fy), w10 = (1 - fx) * fy, w11 = fx * fy;
        for (let c = 0; c < 3; c++) v[c] = src[i00 + c] * w00 + src[i01 + c] * w01 + src[i10 + c] * w10 + src[i11 + c] * w11;
        if (src2) {
          for (let c = 0; c < 3; c++) v2[c] = src2[i00 + c] * w00 + src2[i01 + c] * w01 + src2[i10 + c] * w10 + src2[i11 + c] * w11;
          if (spread) {
            const diff = Math.abs(v[0] - v2[0]) + Math.abs(v[1] - v2[1]) + Math.abs(v[2] - v2[2]);
            if (diff > 6) {
              const d = Math.hypot(x0 + fx - spread.origin[0], y0 + fy - spread.origin[1]);
              let m = (front - d) / feather + 0.5;
              m = m < 0 ? 0 : m > 1 ? 1 : m * m * (3 - 2 * m);
              const e = (d - front) / band;
              const g = glow * Math.exp(-e * e) * Math.min(1, diff / 40);
              for (let c = 0; c < 3; c++) v[c] += (v2[c] - v[c]) * m;
              v[0] += (fr - v[0]) * g; v[1] += (fg - v[1]) * g; v[2] += (fb - v[2]) * g;
            }
          } else {
            for (let c = 0; c < 3; c++) v[c] += (v2[c] - v[c]) * t;
          }
        }
      }
      if (shade) {
        const s = shade[y * W + x];
        out[o] = Math.min(255, v[0] * s); out[o + 1] = Math.min(255, v[1] * s); out[o + 2] = Math.min(255, v[2] * s);
      } else { out[o] = v[0]; out[o + 1] = v[1]; out[o + 2] = v[2]; }
      out[o + 3] = 255;
    }
  }
}

/**
 * A vignette with a little film grain, as one multiplier per pixel (W*H), so the picture feels
 * finished rather than flat. Made once per size.
 */
export function makeShade(W, H) {
  const s = new Float32Array(W * H);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (x - W / 2) / (W / 2), dy = (y - H / 2) / (H / 2);
      const r2 = dx * dx * 0.9 + dy * dy * 0.75;
      const vig = 1 - 0.28 * Math.pow(Math.min(1.6, r2), 1.6) / Math.pow(1.6, 1.6) * 1.6;
      s[y * W + x] = Math.max(0.7, Math.min(1, vig)) * (1 + (rnd() - 0.5) * 0.035);
    }
  }
  return s;
}

/** Applies a shade (from makeShade) to an opaque RGBA buffer in place. */
export function applyShade(buf, shade) {
  for (let i = 0, p = 0; p < shade.length; i += 4, p++) {
    const s = shade[p];
    buf[i] = Math.min(255, buf[i] * s); buf[i + 1] = Math.min(255, buf[i + 1] * s); buf[i + 2] = Math.min(255, buf[i + 2] * s);
  }
}

/** Lays premultiplied RGBA `top` over opaque `base`, in place. */
export function composite(base, top) {
  for (let i = 0; i < base.length; i += 4) {
    const a = top[i + 3];
    if (a === 0) continue;
    if (a === 255) { base[i] = top[i]; base[i + 1] = top[i + 1]; base[i + 2] = top[i + 2]; continue; }
    const k = (255 - a) / 255;
    base[i] = top[i] + base[i] * k; base[i + 1] = top[i + 1] + base[i + 1] * k; base[i + 2] = top[i + 2] + base[i + 2] * k;
  }
}
