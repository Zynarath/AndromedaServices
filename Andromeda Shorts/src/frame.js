// Draws one frame: the map (or a plain backdrop), then everything that moves on top.
import { cameraTransform, project, regionCentre, renderLabel, renderArrow, renderLine } from './map.js';
import { cameraAt, colorStateAt, beatAt } from './timeline.js';
import { EMOTIONS, NARRATOR } from './cast.js';
import { drawCharacter } from './characters.js';
import { fonts, wrap, outlinedText, measure, linePath } from './text.js';
import { palette, color as named, darker, lighter } from './palette.js';
import { makeMapRaster, sampleMap, rasterize, composite, svgDoc } from './raster.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

/** Where things go in a 1080x1920 (9:16) phone frame. */
export function layout(W, H) {
  return { W, H, feetY: 1610, charScale: 0.9, charX: { left: 285, right: W - 285, center: W / 2 }, capY: 1250, capYChars: 600, dateY: 255, titleY: 820, bubbleMax: 450 };
}

export class FrameRenderer {
  constructor(timeline, W, H) {
    this.tl = timeline; this.W = W; this.H = H; this.L = layout(W, H);
    this.cache = new Map(); // map rasters: `${scene}|${colourKey}`
    this.base = Buffer.alloc(W * H * 4);
  }

  raster(sc, state) {
    const key = `${sc.index}|${state.key}`;
    if (!this.cache.has(key)) {
      // only keep the rasters of this scene and the one before (memory on phones)
      for (const k of this.cache.keys()) if (+k.split('|')[0] < sc.index - 1) this.cache.delete(k);
      const cams = [sc.camView, sc.camTo, ...(sc.camFrom ? [sc.camFrom] : [])];
      this.cache.set(key, makeMapRaster(cams, state.resolved, this.W, this.H));
    }
    return this.cache.get(key);
  }

  sceneAt(t) {
    const s = this.tl.scenes;
    for (let i = s.length - 1; i >= 0; i--) if (t >= s[i].start) return s[i];
    return s[0];
  }

  /** RGBA (premultiplied, opaque) for time t. opts: { captions: true, extra: svg } */
  render(t, opts = {}) {
    const sc = this.sceneAt(t);
    const { W, H } = this;
    let ct = null;
    if (sc.src.map) {
      const cam = cameraAt(sc, t);
      ct = cameraTransform(cam, W, H);
      const [a, b, k] = colorStateAt(sc, t);
      const ra = this.raster(sc, sc.colorStates[a]);
      const rb = b != null ? this.raster(sc, sc.colorStates[b]) : null;
      sampleMap(ra, ct, this.base, W, H, rb, k);
    } else {
      const c = named(sc.src.background, palette.paper);
      const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), bl = parseInt(c.slice(5, 7), 16);
      for (let i = 0; i < this.base.length; i += 4) { this.base[i] = r; this.base[i + 1] = g; this.base[i + 2] = bl; this.base[i + 3] = 255; }
    }
    const top = this.overlay(sc, t, ct, opts);
    if (top) composite(this.base, rasterize(svgDoc(W, H, top)).data);
    return this.base;
  }

  overlay(sc, t, ct, opts) {
    const { W, H, L } = this;
    let s = '';
    if (!sc.src.map) s += backdrop(sc, t, L);
    if (ct) {
      for (const l of sc.lines) s += renderLine(l.points, ct, clamp01((t - l.at) / l.dur), { stroke: named(l.color, palette.ink), dashed: l.dashed !== false });
      for (const a of sc.arrows) {
        const p = clamp01((t - a.at) / a.dur);
        s += renderArrow(project(a.from, ct), project(a.to, ct), easeOut(p), { fill: lighter(named(a.color, palette.germany), 0.05), width: 46, bend: a.bend ?? 0.18 });
      }
      for (const l of sc.labels) {
        const p = clamp01((t - l.showAt) / 0.3);
        if (p <= 0) continue;
        const pos = Array.isArray(l.at) ? l.at : regionCentre(l.region || l.text);
        if (!pos) continue;
        const xy = project(pos, ct);
        s += renderLabel(l.text || l.region, xy, { size: (l.size || 1) * 46, opacity: p, scale: easeOutBack(p) });
      }
    }
    if (sc.title) s += title(sc, t, L);
    const beat = beatAt(sc, t);
    const shot = shotAt(sc, t, L);
    let people = '';
    sc.characters.forEach((c) => { people += character(c, sc, t, L, beat); });
    sc.characters.forEach((c) => { people += bubble(c, sc, t, L); });
    if (people && shot.a > 0.01) {
      const m = shot.s !== 1 || shot.tx || shot.ty ? ` transform="matrix(${shot.s.toFixed(4)},0,0,${shot.s.toFixed(4)},${shot.tx.toFixed(1)},${shot.ty.toFixed(1)})"` : '';
      s += `<g${m}${shot.a < 1 ? ` opacity="${shot.a.toFixed(3)}"` : ''}>${people}</g>`;
    }
    if (sc.src.date && opts.date !== false) s += dateTag(sc, t, L);
    if (beat?.isDramatized && opts.captions !== false) s += dramatizedTag(beat, t, L);
    if (opts.captions !== false) s += this.caption(sc, t, beat);
    if (opts.extra) s += opts.extra;
    return s;
  }

  caption(sc, t, beat) {
    const { L } = this;
    const ch = this.tl.captions.find((c) => t >= c.start && t < c.end);
    if (!ch) return '';
    const y = sc.characters.length ? L.capYChars : (sc.title ? L.capY + 80 : L.capY);
    const b = ch.beat != null ? sc.beats[ch.beat] : null;
    const tag = b?.tag ? nameTag(b.tag, y - 112, clamp01((t - b.start + 0.1) / 0.2), L) : '';
    let size = 92;
    const words = ch.words.map((w) => w.text.toUpperCase().replace(/[,;:]$/, ''));
    const line = words.join(' ');
    while (measure(line, fonts.display, size) > L.W - 90 && size > 40) size -= 4;
    const pop = clamp01((t - ch.start) / 0.12);
    const scale = 1.12 - 0.12 * easeOut(pop);
    // each word its own colour: the one being said is yellow
    const total = measure(line, fonts.display, size);
    const space = measure(' ', fonts.display, size);
    let x = L.W / 2 - total / 2;
    let out = `<g transform="translate(${L.W / 2},${y}) scale(${scale.toFixed(3)}) translate(${-L.W / 2},${-y})">`;
    ch.words.forEach((w, i) => {
      const txt = words[i];
      const wW = measure(txt, fonts.display, size);
      const active = t >= w.start && (i === ch.words.length - 1 || t < ch.words[i + 1].start);
      const d = linePath(txt, fonts.display, size, x, y + size * 0.36, 'start');
      out += `<path d="${d}" fill="${active ? palette.highlight : '#ffffff'}" stroke="${palette.ink}" stroke-width="${size * 0.2}" stroke-linejoin="round" paint-order="stroke"/>`;
      x += wW + space;
    });
    return tag + out + '</g>';
  }
}

// ---------- shots: how the camera frames the people in a dialogue scene ----------

const SHOT_EASE = 0.35;
function shotParams(sc, shot, target, L) {
  const id = { s: 1, tx: 0, ty: 0, a: 1 };
  if (!shot || shot === 'medium' || shot === 'two-shot') return id;
  if (shot === 'insert' || shot === 'cutaway') return { ...id, a: 0 };
  if (shot === 'wide' || shot === 'establishing') { const s = 0.82; return { s, tx: L.W / 2 * (1 - s), ty: L.feetY * (1 - s), a: 1 }; }
  const chars = sc.characters;
  const c = chars.find((x) => x.who === target) || (chars.length === 1 ? chars[0] : null);
  if (!c) return id;
  const x = L.charX[c.side] ?? L.W / 2;
  const headY = L.feetY - 455 * L.charScale * (c.scale || 1);
  if (shot === 'over-the-shoulder') {
    const other = chars.find((o) => o !== c);
    const s = 1.4;
    const goal = other ? ((L.charX[other.side] ?? L.W / 2) < x ? L.W * 0.66 : L.W * 0.34) : L.W / 2;
    return { s, tx: goal - s * x, ty: 990 - s * headY, a: 1 };
  }
  const s = shot === 'close-up' ? 1.7 : 1.45; // close-up, reaction
  return { s, tx: L.W / 2 - s * x, ty: (shot === 'close-up' ? 1030 : 1000) - s * headY, a: 1 };
}

/** The framing at time t, eased from the shot before. */
export function shotAt(sc, t, L) {
  const shots = sc.shots || [];
  let k = -1;
  for (let i = 0; i < shots.length; i++) if (shots[i].at <= t) k = i;
  const cur = k >= 0 ? shotParams(sc, shots[k].shot, shots[k].target, L) : shotParams(sc, null, null, L);
  if (k < 0 || !Number.isFinite(shots[k].at)) return cur;
  const prev = k > 0 ? shotParams(sc, shots[k - 1].shot, shots[k - 1].target, L) : shotParams(sc, null, null, L);
  const u = easeInOutQ(clamp01((t - shots[k].at) / SHOT_EASE));
  const mix = (a, b) => a + (b - a) * u;
  return { s: mix(prev.s, cur.s), tx: mix(prev.tx, cur.tx), ty: mix(prev.ty, cur.ty), a: mix(prev.a, cur.a) };
}
const easeInOutQ = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);

function nameTag(name, y, p, L) {
  if (p <= 0) return '';
  const size = 44;
  const txt = String(name).toUpperCase();
  const w = measure(txt, fonts.label, size) + 48, h = size * 1.4;
  return `<g opacity="${p.toFixed(3)}" transform="translate(${L.W / 2},${y.toFixed(1)})">` +
    `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${h / 2}" fill="${palette.ink}" fill-opacity="0.82"/>` +
    `<path d="${linePath(txt, fonts.label, size, 0, size * 0.36, 'middle')}" fill="#ffffff"/></g>`;
}

/** A clear on-screen label while a dramatized (reconstructed) line is spoken. */
function dramatizedTag(beat, t, L) {
  const p = clamp01((t - beat.start + 0.15) / 0.2);
  if (p <= 0) return '';
  const size = 38, txt = 'DRAMATIZED';
  const w = measure(txt, fonts.label, size) + 44, h = size * 1.45;
  const x = L.W - 40 - w / 2, y = 370;
  return `<g opacity="${p.toFixed(3)}" transform="translate(${x},${y})">` +
    `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="10" fill="#b3342b" stroke="#ffffff" stroke-width="4"/>` +
    `<path d="${linePath(txt, fonts.label, size, 0, size * 0.36, 'middle')}" fill="#ffffff"/></g>`;
}

function backdrop(sc, t, L) {
  // slowly turning sun-rays behind the characters
  const c = named(sc.src.background, palette.paper);
  const cx = L.W / 2, cy = 1150;
  const R = Math.hypot(L.W, L.H);
  const rot = (t - sc.start) * 6;
  let s = `<g transform="translate(${cx},${cy}) rotate(${rot.toFixed(2)})" fill="${lighter(c, 0.18)}">`;
  for (let i = 0; i < 16; i++) {
    const a0 = (i / 16) * Math.PI * 2, a1 = a0 + Math.PI / 16;
    s += `<path d="M0,0 L${(Math.cos(a0) * R).toFixed(0)},${(Math.sin(a0) * R).toFixed(0)} L${(Math.cos(a1) * R).toFixed(0)},${(Math.sin(a1) * R).toFixed(0)} Z"/>`;
  }
  s += '</g>';
  s += `<path d="M0,${L.feetY - 30} Q${L.W / 2},${L.feetY - 70} ${L.W},${L.feetY - 30} L${L.W},${L.H} L0,${L.H} Z" fill="${darker(c, 0.12)}"/>`;
  return s;
}

function title(sc, t, L) {
  const p = clamp01((t - sc.title.at) / 0.45);
  const size = 128;
  const lines = wrap(String(sc.title.text).toUpperCase(), fonts.display, size, L.W - 120);
  const sc2 = easeOutBack(p);
  return `<rect width="${L.W}" height="${L.H}" fill="#000" fill-opacity="${(0.22 * p).toFixed(3)}"/>` +
    `<g transform="translate(${L.W / 2},${L.titleY}) scale(${sc2.toFixed(3)}) rotate(-3) translate(${-L.W / 2},${-L.titleY})">` +
    outlinedText(lines, { size, x: L.W / 2, y: L.titleY, fill: palette.highlight, strokeWidth: size * 0.2, lineHeight: 1.0 }) + '</g>';
}

function character(c, sc, t, L, beat) {
  if (t < c.at) return '';
  const p = Number.isFinite(c.at) ? clamp01((t - c.at) / 0.35) : 1;
  const x = L.charX[c.side] ?? L.W / 2;
  const scl = L.charScale * (c.scale || 1) * (p < 1 ? easeOutBack(p) : 1);
  const bob = Math.sin((t + c.seed) * Math.PI * 1.6) * 5;
  // the mouth moves only while this character's own recorded words are playing
  const w = (c.speaks || []).find(([a, b]) => t >= a && t < b);
  const talk = w ? Math.abs(Math.sin((t - w[0]) * 14 + 0.6)) : 0;
  const cyc = (t + c.seed * 2.3) % 3.4;
  const blink = cyc < 0.12 ? Math.sin((cyc / 0.12) * Math.PI) : 0;
  const flip = c.flip ?? (c.side === 'right');
  // expression and pose follow the line being spoken, or the reaction to it
  let mood = c.mood, pose = c.pose;
  if (beat && beat.speaker === c.who && t <= beat.end + 0.6) {
    const m = EMOTIONS[beat.emotion]?.mood;
    if (m && m !== 'default') mood = m;
    if (beat.pose) pose = beat.pose;
  } else if (beat?.reaction?.who === c.who && t <= beat.end + 0.8) {
    mood = EMOTIONS[beat.reaction.emotion]?.mood || mood;
    if (beat.reaction.pose) pose = beat.reaction.pose;
  }
  // eyes turn to whoever is talking
  let look = c.side === 'center' ? 0 : 1;
  const speaker = beat && beat.speaker !== NARRATOR && beat.speaker !== c.who ? sc.characters.find((o) => o.who === beat.speaker) : null;
  if (speaker && c.side === 'center') look = speaker.side === 'left' ? -1 : 1;
  const body = drawCharacter(c.look || c.who, { mood, pose, talk, blink, look, t, holding: c.holding });
  return `<g transform="translate(${x},${(L.feetY + bob).toFixed(1)}) scale(${(flip ? -scl : scl).toFixed(3)},${scl.toFixed(3)})">${body}</g>`;
}

function bubble(c, sc, t, L) {
  if (!c.says || c.bubbleAt == null || t < c.bubbleAt || t < c.at) return '';
  const p = clamp01((t - c.bubbleAt) / 0.25);
  const size = 52;
  const lines = wrap(c.says, fonts.label, size, L.bubbleMax);
  const w = Math.max(...lines.map((l) => measure(l, fonts.label, size))) + 64;
  const h = lines.length * size * 1.12 + 44;
  const cx0 = L.charX[c.side] ?? L.W / 2;
  const headTop = L.feetY - 640 * L.charScale * (c.scale || 1);
  const bx = Math.max(30 + w / 2, Math.min(L.W - 30 - w / 2, cx0 + (c.side === 'left' ? 60 : c.side === 'right' ? -60 : 0)));
  const by = headTop - 40 - h / 2;
  const tipX = cx0 + (c.side === 'left' ? 40 : c.side === 'right' ? -40 : 0), tipY = headTop + 10;
  const sc2 = easeOutBack(p);
  const baseX = Math.max(bx - w / 2 + 40, Math.min(bx + w / 2 - 80, tipX - 20));
  return `<g transform="translate(${bx},${by}) scale(${sc2.toFixed(3)}) translate(${-bx},${-by})">` +
    `<path d="M${baseX},${by + h / 2 - 4} L${tipX},${tipY} L${baseX + 46},${by + h / 2 - 4} Z" fill="#fff" stroke="${palette.ink}" stroke-width="7" stroke-linejoin="round"/>` +
    `<rect x="${bx - w / 2}" y="${by - h / 2}" width="${w}" height="${h}" rx="34" fill="#fff" stroke="${palette.ink}" stroke-width="7"/>` +
    `<path d="M${baseX + 4},${by + h / 2 - 4} L${baseX + 42},${by + h / 2 - 4}" stroke="#fff" stroke-width="9"/>` +
    lines.map((ln, i) => `<path d="${linePath(ln, fonts.label, size, bx, by - h / 2 + 22 + size * 0.92 + i * size * 1.12, 'middle')}" fill="${palette.ink}"/>`).join('') +
    '</g>';
}

function dateTag(sc, t, L) {
  const p = sc.dateChanged ? clamp01((t - sc.start) / 0.4) : 1;
  const size = 58;
  const txt = String(sc.src.date).toUpperCase();
  const w = measure(txt, fonts.label, size) + 70, h = size * 1.45;
  const y = L.dateY - (1 - easeOutBack(p)) * 200;
  const x = L.W / 2;
  return `<g transform="translate(${x},${y.toFixed(1)}) rotate(-2.5)">` +
    `<rect x="${-w / 2 + 8}" y="${-h / 2 + 10}" width="${w}" height="${h}" rx="12" fill="#000" fill-opacity="0.25"/>` +
    `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="12" fill="${palette.paper}" stroke="${palette.ink}" stroke-width="6"/>` +
    `<path d="${linePath(txt, fonts.label, size, 0, size * 0.36, 'middle')}" fill="#b3342b"/></g>`;
}
