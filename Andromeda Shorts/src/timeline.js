// Turns a checked storyboard plus its voice-over timings into a timeline: when each scene
// starts, where the camera is, and when every arrow, label, colour change, bubble and caption
// appears. Animations are tied to words: `"on": "invades"` starts when "invades" is spoken.
import { resolveColors, easeInOut, lerpCamera } from './map.js';
import { resolveCast, NARRATOR } from './cast.js';

export const LEAD = 0.1;  // silence before each scene's voice
export const TAIL = 0.22;  // after it
export const GLIDE = 0.9;  // camera move between map scenes
export const FADE = 0.5;   // colour change

export const norm = (w) => String(w).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

/** Time of the word(s) `on` in words (absolute), searching from `from`; null if not found. */
export function findWord(words, on, from = -Infinity) {
  const toks = String(on).split(/\s+/).map(norm).filter(Boolean);
  if (!toks.length) return null;
  const match = (w, t) => { const n = norm(w); return n && (n === t || (t.length >= 3 && n.startsWith(t)) || (n.length >= 4 && t.startsWith(n))); };
  for (let i = 0; i < words.length; i++) {
    if (words[i].start < from - 1e-6) continue;
    if (toks.every((t, k) => words[i + k] && match(words[i + k].text, t))) return words[i].start;
  }
  return null;
}

function when(on, words, sceneStart, fallback) {
  if (typeof on === 'number') return sceneStart + on;
  if (on != null && on !== '') { const t = findWord(words, on); if (t != null) return t; }
  return sceneStart + fallback;
}

/**
 * voice: per scene { duration, words } from voice.js (times relative to that clip). A scene
 * with dialogue beats also has beats: [{ start, end }] and words carry their speaker.
 */
export function buildTimeline(story, voice, { fps = 30 } = {}) {
  const scenes = [];
  let t = 0;
  let prev = null;
  const sfx = [];
  story.scenes.forEach((src, i) => {
    const v = voice[i];
    const dur = Math.max(1.6, LEAD + v.duration + TAIL + (src.hold || 0));
    const start = t, end = t + dur;
    const words = withPunctuation(src.narration, v.words.map((w) => ({
      text: w.text, start: start + LEAD + w.start, end: start + LEAD + w.end,
      ...(w.speaker ? { speaker: w.speaker, beat: w.beat } : {}),
    })));
    const sc = { index: i, src, start, end, dur, words, voiceAt: start + LEAD };
    // dialogue beats on the video's clock, and the camera cues they carry
    sc.beats = (src.beats || []).map((b, k) => {
      const tb = v.beats?.[k] || { start: 0, end: v.duration };
      const r = b.speaker === NARRATOR ? null : resolveCast(story, b.speaker);
      // a name tag for anyone but the off-screen narrator
      const onScreen = (src.characters || []).some((c) => c.who === b.speaker);
      const tag = r && (b.speaker !== story.narrator || onScreen || b.onScreen) ? r.name : null;
      return { ...b, index: k, start: start + LEAD + tb.start, end: start + LEAD + tb.end, tag };
    });
    sc.shots = [];
    if (src.shot) sc.shots.push({ at: -Infinity, shot: src.shot, target: src.shotTarget || null });
    for (const b of sc.beats) {
      if (!b.shot) continue;
      const target = b.shotTarget || (b.shot === 'reaction' && b.reaction ? b.reaction.who : b.speaker !== NARRATOR ? b.speaker : b.reaction?.who) || null;
      sc.shots.push({ at: b.start - (b.pauseBeforeMs || 0) / 1000, shot: b.shot, target });
    }
    if (src.map) {
      const m = src.map;
      sc.camView = m.view;
      sc.camTo = m.toView || { center: m.view.center, span: m.view.span * 0.93 };
      const pm = prev?.src.map;
      const same = pm && Math.abs(prev.camTo.center[0] - m.view.center[0]) < 0.01 && Math.abs(prev.camTo.center[1] - m.view.center[1]) < 0.01 && Math.abs(prev.camTo.span - m.view.span) < 0.01;
      sc.camFrom = pm && !same ? prev.camTo : null;
      // colour states
      let colors = { ...m.colors };
      sc.colorStates = [{ at: -Infinity, colors: { ...colors } }];
      for (const ch of m.changes) {
        colors = { ...colors, ...ch.colors };
        const at = when(ch.on, words, start, 0.4);
        sc.colorStates.push({ at, colors: { ...colors } });
        sfx.push({ type: 'thud', at });
      }
      sc.colorStates.sort((a, b) => a.at - b.at);
      sc.colorStates.forEach((s) => { s.resolved = resolveColors(s.colors); s.key = JSON.stringify(Object.entries(s.colors).sort()); });
      sc.labels = m.labels.map((l) => ({ ...l, showAt: when(l.on, words, start, 0.25) }));
      sc.arrows = m.arrows.map((a) => {
        const at = when(a.on, words, start, 0.3);
        sfx.push({ type: 'whoosh', at });
        return { ...a, at, dur: a.duration || 0.9 };
      });
      sc.lines = m.lines.map((l) => ({ ...l, at: when(l.on, words, start, 0.3), dur: l.duration || 1.3 }));
    }
    sc.title = src.title ? { text: src.title, at: start } : null;
    if (sc.title) sfx.push({ type: 'thud', at: start + 0.05 });
    const prevChars = prev?.src.characters || [];
    sc.characters = src.characters.map((c, k) => {
      const continuing = prevChars.some((p) => p.who === c.who && p.side === c.side) && c.on == null;
      const at = continuing ? -Infinity : when(c.on, words, start, 0.05);
      const bubbleAt = c.says ? when(c.sayOn, words, start, Math.min(dur * 0.35, 0.8)) : null;
      if (!continuing && Number.isFinite(at)) sfx.push({ type: 'pop', at });
      if (bubbleAt != null) sfx.push({ type: 'pop', at: bubbleAt });
      // the look to draw: the character's snapshot or profile, so every episode matches
      const r = resolveCast(story, c.who);
      const look = { ...(r?.appearance || { base: c.who }), ...(c.look || {}) };
      // when this character is actually heard: their mouth moves only then (no fake lip-sync)
      const speaks = [];
      for (const w of words) if (w.speaker === c.who) speaks.push([w.start, w.end]);
      return { ...c, at, bubbleAt, seed: k * 1.7 + i * 0.37, look, name: r?.name || c.who, speaks };
    });
    sc.dateChanged = !!src.date && src.date !== prev?.src.date;
    if (sc.dateChanged) sfx.push({ type: 'ding', at: start + 0.05 });
    scenes.push(sc);
    prev = sc;
    t = end;
  });
  const duration = t + 0.2;
  return { fps, duration, scenes, captions: chunkCaptions(scenes), sfx };
}

/** Gives spoken words back the punctuation of the script ("line" -> "line:"), so captions break there. */
export function withPunctuation(narration, words) {
  const tokens = narration.split(/\s+/).filter(Boolean);
  let k = 0;
  return words.map((w) => {
    const n = norm(w.text);
    for (let j = k; j < Math.min(tokens.length, k + 4); j++) {
      const tn = norm(tokens[j]);
      if (tn && (tn === n || tn.startsWith(n) || n.startsWith(tn))) {
        k = j + 1;
        const tail = /[.!?,;:]+$/.exec(tokens[j]);
        return tail && !/[.!?,;:]$/.test(w.text) ? { ...w, text: w.text + tail[0] } : w;
      }
    }
    return w;
  });
}

/** Groups spoken words into short caption chunks (up to 3 words / 18 letters). */
export function chunkCaptions(scenes) {
  const chunks = [];
  for (const sc of scenes) {
    let cur = null;
    const flush = () => { if (cur) { chunks.push(cur); cur = null; } };
    sc.words.forEach((w, i) => {
      const prevW = sc.words[i - 1];
      const gap = prevW ? w.start - prevW.end : 0;
      const letters = cur ? cur.words.reduce((s, x) => s + x.text.length + 1, 0) + w.text.length : w.text.length;
      const turn = prevW && (prevW.speaker || '') !== (w.speaker || '');
      if (cur && (turn || cur.words.length >= 3 || letters > 18 || gap > 0.3 || /[.!?,;:]$/.test(prevW.text))) flush();
      if (!cur) cur = { scene: sc.index, words: [], start: w.start, ...(w.speaker ? { speaker: w.speaker, beat: w.beat } : {}) };
      cur.words.push(w);
    });
    flush();
  }
  chunks.forEach((c, i) => {
    const next = chunks[i + 1];
    const last = c.words[c.words.length - 1].end;
    if (!next || next.scene !== c.scene) c.end = last + 0.35;
    else c.end = (next.speaker || '') === (c.speaker || '') ? next.start : Math.min(next.start, last + 0.35);
  });
  return chunks;
}

export function cameraAt(sc, t) {
  const local = t - sc.start;
  if (sc.camFrom && local < GLIDE) return lerpCamera(sc.camFrom, sc.camView, easeInOut(Math.max(0, local / GLIDE)));
  const begin = sc.camFrom ? GLIDE : 0;
  const u = Math.min(1, Math.max(0, (local - begin) / Math.max(0.1, sc.dur - begin)));
  return lerpCamera(sc.camView, sc.camTo, easeInOut(u));
}

/** [stateIndex, nextIndex|null, blend 0..1] for the map colours at time t. */
export function colorStateAt(sc, t) {
  let k = 0;
  for (let i = 0; i < sc.colorStates.length; i++) if (sc.colorStates[i].at <= t) k = i;
  const s = sc.colorStates[k];
  if (k > 0 && t < s.at + FADE) return [k - 1, k, (t - s.at) / FADE];
  return [k, null, 0];
}

/** The beat being spoken (or held) at time t, or the last one that started; null before the first. */
export function beatAt(sc, t) {
  let cur = null;
  for (const b of sc.beats || []) if (t >= b.start - (b.pauseBeforeMs || 0) / 1000) cur = b;
  return cur;
}
