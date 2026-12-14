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
 * Samples raster `r` (bilinear) for the screen camera transform `ct` into `out` (W*H*4).
 * With `blend` (another raster) and `t`, cross-fades from r to blend.
 */
export function sampleMap(r, ct, out, W, H, blend = null, t = 0) {
  const k = r.ct.z / ct.z;
  // screen x -> raster x is affine and separable
  const ax = k, bx = (ct.px - ct.cx / ct.z - r.ct.px) * r.ct.z + r.ct.cx;
  const ay = k, by = (ct.py - ct.cy / ct.z - r.ct.py) * r.ct.z + r.ct.cy;
  const xs = new Int32Array(W), xf = new Float32Array(W);
  for (let x = 0; x < W; x++) { const v = (x + 0.5) * ax + bx - 0.5; xs[x] = Math.floor(v); xf[x] = v - xs[x]; }
  const src = r.data, RW = r.width, RH = r.height;
  const src2 = blend?.data;
  for (let y = 0; y < H; y++) {
    const vy = (y + 0.5) * ay + by - 0.5;
    const y0 = Math.floor(vy), fy = vy - y0;
    const rowOk0 = y0 >= 0 && y0 < RH, rowOk1 = y0 + 1 >= 0 && y0 + 1 < RH;
    const r0 = y0 * RW * 4, r1 = (y0 + 1) * RW * 4;
    let o = y * W * 4;
    for (let x = 0; x < W; x++, o += 4) {
      const x0 = xs[x], fx = xf[x];
      if (!rowOk0 || !rowOk1 || x0 < 0 || x0 + 1 >= RW) {
        out[o] = seaRGB[0]; out[o + 1] = seaRGB[1]; out[o + 2] = seaRGB[2]; out[o + 3] = 255; continue;
      }
      const i00 = r0 + x0 * 4, i01 = i00 + 4, i10 = r1 + x0 * 4, i11 = i10 + 4;
      const w00 = (1 - fx) * (1 - fy), w01 = fx * (1 - fy), w10 = (1 - fx) * fy, w11 = fx * fy;
      for (let c = 0; c < 3; c++) {
        let v = src[i00 + c] * w00 + src[i01 + c] * w01 + src[i10 + c] * w10 + src[i11 + c] * w11;
        if (src2) {
          const v2 = src2[i00 + c] * w00 + src2[i01 + c] * w01 + src2[i10 + c] * w10 + src2[i11 + c] * w11;
          v = v + (v2 - v) * t;
        }
        out[o + c] = v;
      }
      out[o + 3] = 255;
    }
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
