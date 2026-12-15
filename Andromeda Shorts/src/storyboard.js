// The storyboard: everything a video is made from, as JSON. Claude writes one from a topic
// (writer.js), or you write one by hand (see stories/). This file checks one and fills in
// what a scene inherits from the scene before it.
import { knownRegion } from './map.js';
import { roster, LOOK_OPTIONS } from './characters.js';
import { resolveCast, isVoiceOnly, canonId, NARRATOR, EMOTIONS, SHOTS, listCharacters } from './cast.js';
import { palette } from './palette.js';
import { partitionLine } from './data/history-shapes.js';

export const NAMED_LINES = { 'poland partition': partitionLine, partition: partitionLine };

const isLonLat = (p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n));
const isView = (v) => v && isLonLat(v.center) && typeof v.span === 'number' && v.span > 0.5 && v.span < 400;
const isColor = (c) => typeof c === 'string' && (/^#[0-9a-f]{6}$/i.test(c) || Object.prototype.hasOwnProperty.call(palette, c.toLowerCase()));

/**
 * Checks a storyboard. Returns { story, warnings }; throws on problems that stop a video.
 * Unknown countries, characters and colours are dropped with a warning instead of failing,
 * so a slightly-off storyboard from the writer still makes a video.
 */
export function checkStoryboard(input) {
  const warnings = [];
  const story = structuredClone(input);
  if (!story || typeof story !== 'object') throw new Error('The storyboard is not a JSON object.');
  if (!Array.isArray(story.scenes) || story.scenes.length === 0) throw new Error('The storyboard has no scenes.');
  if (story.scenes.length > 40) throw new Error('Too many scenes (40 at most).');
  story.title = String(story.title || story.topic || 'Untitled').slice(0, 100);
  story.description = String(story.description || '');
  story.tags = Array.isArray(story.tags) ? story.tags.map(String).slice(0, 30) : [];
  if (story.narrator != null && story.narrator !== '') {
    story.narrator = canonId(story.narrator);
    if (story.narrator !== NARRATOR && !resolveCast(story, story.narrator)) { warnings.push(`unknown narrator "${story.narrator}", used the plain narrator voice`); story.unknownNarrator = story.narrator; delete story.narrator; }
  } else delete story.narrator;
  story.hashtags = Array.isArray(story.hashtags) ? story.hashtags.map((h) => '#' + String(h).replace(/^#/, '').replace(/\s+/g, '')) : [];

  const cleanColors = (obj, where) => {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) {
      if (!knownRegion(k)) { warnings.push(`${where}: unknown country or region "${k}" left out`); continue; }
      if (!isColor(v)) { warnings.push(`${where}: unknown colour "${v}" for ${k}, used "neutral"`); out[k] = 'neutral'; continue; }
      out[k] = v;
    }
    return out;
  };

  let lastView = null;
  let lastColors = {};
  story.scenes.forEach((sc, i) => {
    const where = `scene ${i + 1}`;
    if (Array.isArray(sc.beats) && sc.beats.length) {
      sc.beats = checkBeats(story, sc, where, warnings);
      if (!sc.beats.length) throw new Error(`${where} has no lines that can be spoken.`);
      sc.narration = sc.beats.filter((b) => b.text).map((b) => b.text).join(' ');
      if (!sc.narration) throw new Error(`${where} has only silent beats; it needs at least one spoken line.`);
      if (sc.narration.length > 900) throw new Error(`${where}: the dialogue is too long (900 characters at most).`);
    } else {
      delete sc.beats;
      if (typeof sc.narration !== 'string' || !sc.narration.trim()) throw new Error(`${where} has no narration.`);
      sc.narration = sc.narration.trim();
      if (sc.narration.length > 400) throw new Error(`${where}: narration is too long (400 characters at most).`);
    }
    if (sc.map === false || sc.background) {
      sc.map = null;
    } else {
      const m = sc.map || {};
      if (m.view && !isView(m.view)) { warnings.push(`${where}: bad map view, kept the last one`); delete m.view; }
      if (m.toView && !isView(m.toView)) { warnings.push(`${where}: bad toView left out`); delete m.toView; }
      m.view = m.view || lastView || { center: [15, 50], span: 40 };
      // colours carry on from the last map unless `reset` is set
      m.colors = { ...(m.reset ? {} : lastColors), ...cleanColors(m.colors, where) };
      m.changes = (Array.isArray(m.changes) ? m.changes : []).map((c) => {
        const out = { ...c, colors: cleanColors(c.colors, where) };
        if (out.from != null && !isLonLat(out.from)) { warnings.push(`${where}: a map change has a bad "from", left out`); delete out.from; }
        if (out.duration != null) out.duration = Math.max(0, Math.min(6, Number(out.duration) || 0));
        if (out.date != null) out.date = String(out.date).slice(0, 40);
        return out;
      })
        .filter((c) => Object.keys(c.colors).length);
      m.labels = (Array.isArray(m.labels) ? m.labels : []).filter((l) => {
        if (l.at && !isLonLat(l.at)) { warnings.push(`${where}: label "${l.text}" has a bad position, left out`); return false; }
        if (!l.at && !(l.region && knownRegion(l.region)) && !knownRegion(l.text)) {
          warnings.push(`${where}: label "${l.text || l.region}" has no position, left out`); return false;
        }
        return true;
      });
      m.arrows = (Array.isArray(m.arrows) ? m.arrows : []).filter((a) => {
        const ok = isLonLat(a.from) && isLonLat(a.to);
        if (!ok) warnings.push(`${where}: arrow with bad from/to left out`);
        return ok;
      });
      m.lines = (Array.isArray(m.lines) ? m.lines : []).map((l) => (typeof l.points === 'string' ? { ...l, points: NAMED_LINES[l.points.toLowerCase()] } : l))
        .filter((l) => {
          const ok = Array.isArray(l.points) && l.points.length >= 2 && l.points.every(isLonLat);
          if (!ok) warnings.push(`${where}: line with bad points left out`);
          return ok;
        });
      sc.map = m;
      lastView = m.toView || m.view;
      lastColors = { ...m.colors };
      for (const c of m.changes) Object.assign(lastColors, c.colors);
    }
    const chars = (Array.isArray(sc.characters) ? sc.characters : []).filter((c) => {
      if (!resolveCast(story, c.who)) { warnings.push(`${where}: unknown character "${c.who}" left out`); return false; }
      return !isVoiceOnly(story, c.who); // the narrator is heard, never seen
    }).map((c) => ({ ...c, who: canonId(c.who) }));
    // people who speak on screen stand in the scene, even if the writer forgot to put them there
    for (const b of sc.beats || []) {
      for (const id of [b.onScreen !== false && !isVoiceOnly(story, b.speaker) ? b.speaker : null, b.reaction?.who]) {
        if (id && !chars.some((c) => c.who === id) && chars.length < 3) chars.push({ who: id });
      }
    }
    if (chars.length > 3) warnings.push(`${where}: only 3 characters fit on screen, the rest were left out`);
    sc.characters = chars.slice(0, 3).map((c, k, all) => ({
      ...c,
      side: ['left', 'right', 'center'].includes(c.side) ? c.side : (all.length === 1 ? 'center' : k === 0 ? 'left' : k === 1 ? 'right' : 'center'),
      mood: c.mood && !LOOK_OPTIONS.moods.includes(c.mood) && c.mood !== 'default' ? undefined : c.mood,
      says: c.says ? String(c.says).slice(0, 90) : undefined,
    }));
    if (sc.background && !isColor(sc.background)) sc.background = palette.paper;
  });
  return { story, warnings };
}

const ms = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));

/**
 * Dialogue beats: one line (or one silent reaction) each, spoken by the narrator or a
 * character, with its delivery, pauses, camera and sources. Unknown speakers are spoken by the
 * narrator and flagged (b.unknownSpeaker) so the quality checks stop the video.
 */
function checkBeats(story, sc, where, warnings) {
  const out = [];
  sc.beats.forEach((raw, k) => {
    if (!raw || typeof raw !== 'object') return;
    const at = `${where}, line ${k + 1}`;
    const b = {};
    let sp = canonId(raw.speakerCharacterId ?? raw.speaker ?? NARRATOR) || NARRATOR;
    if (sp !== NARRATOR && !resolveCast(story, sp)) {
      warnings.push(`${at}: unknown speaker "${sp}", the narrator voice was used`);
      b.unknownSpeaker = sp; sp = NARRATOR;
    }
    b.speaker = sp;
    b.text = String(raw.text ?? '').replace(/\s+/g, ' ').trim();
    if (b.text.length > 300) throw new Error(`${at} is too long (300 characters at most).`);
    const emo = String(raw.emotion || raw.delivery || 'neutral').toLowerCase();
    b.emotion = EMOTIONS[emo] ? emo : 'neutral';
    if (!EMOTIONS[emo]) warnings.push(`${at}: unknown emotion "${emo}", used "neutral"`);
    if (raw.delivery && raw.delivery !== raw.emotion) b.delivery = String(raw.delivery).slice(0, 120);
    b.pauseBeforeMs = ms(raw.pauseBeforeMs, 3000);
    b.pauseAfterMs = ms(raw.pauseAfterMs, 3000);
    const shot = String(raw.shot || raw.shotOrCameraCue || '').toLowerCase().trim();
    if (shot) {
      if (SHOTS.includes(shot)) b.shot = shot;
      else { b.cameraNote = shot.slice(0, 160); const s2 = SHOTS.find((x) => shot.includes(x)); if (s2) b.shot = s2; }
    }
    if (raw.shotTarget) b.shotTarget = canonId(raw.shotTarget);
    if (typeof raw.onScreen === 'boolean') b.onScreen = raw.onScreen;
    if (raw.pose && LOOK_OPTIONS.poses.includes(raw.pose)) b.pose = raw.pose;
    b.sourceRefs = (Array.isArray(raw.sourceRefs) ? raw.sourceRefs : []).map(String).slice(0, 10);
    b.factRefs = (Array.isArray(raw.factRefs) ? raw.factRefs : []).map(String).slice(0, 10);
    b.isDramatized = !!raw.isDramatized;
    if (raw.dramatizationNote) b.dramatizationNote = String(raw.dramatizationNote).slice(0, 300);
    if (raw.kind && ['fact', 'inference', 'dramatized', 'quote'].includes(raw.kind)) b.kind = raw.kind;
    if (raw.reaction && typeof raw.reaction === 'object' && raw.reaction.who) {
      const who = canonId(raw.reaction.who);
      if (resolveCast(story, who)) {
        const re = String(raw.reaction.emotion || 'shocked').toLowerCase();
        b.reaction = { who, emotion: EMOTIONS[re] ? re : 'shocked' };
        if (raw.reaction.pose && LOOK_OPTIONS.poses.includes(raw.reaction.pose)) b.reaction.pose = raw.reaction.pose;
      } else warnings.push(`${at}: unknown reacting character "${raw.reaction.who}" left out`);
    }
    // the narrator is a voice only: no on-screen lines, reactions or shots of them
    if (isVoiceOnly(story, b.speaker)) b.onScreen = false;
    if (b.shotTarget && isVoiceOnly(story, b.shotTarget)) delete b.shotTarget;
    if (b.reaction && isVoiceOnly(story, b.reaction.who)) {
      delete b.reaction;
      if (!b.text) return; // a silent reaction of the narrator: nothing left to show
      if (b.shot === 'reaction') delete b.shot;
    }
    if (!b.text) {
      if (!b.reaction && !b.shot) { warnings.push(`${at} is empty, left out`); return; }
      b.holdMs = ms(raw.holdMs ?? 900, 4000) || 900;
    }
    out.push(b);
  });
  return out.slice(0, 24);
}

/** What the writer (and people writing by hand) may use. */
export function vocabulary() {
  return {
    characters: Object.entries(roster).map(([k, v]) => `${k} (${v.name})`),
    cast: listCharacters().map((c) => ({ id: c.id, name: c.name, type: c.type, description: c.description, speakingStyle: c.speakingStyle, hasVoice: !!c.voice?.id })),
    emotions: Object.keys(EMOTIONS),
    shots: SHOTS,
    moods: LOOK_OPTIONS.moods,
    poses: LOOK_OPTIONS.poses,
    colors: Object.keys(palette).filter((k) => !['sea', 'seaDeep', 'land', 'border', 'ink', 'paper', 'highlight'].includes(k)),
  };
}
