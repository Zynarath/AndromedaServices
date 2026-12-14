// The character library: recurring hosts, historical people, fictional characters, narrators
// and background roles, each with a look, a voice and a personality. One JSON file per
// character in characters/ (SHORTS_CHARACTERS to move it), so they travel with the repository
// and GitHub Actions uses the same ones. Every save is a new version; a video keeps a snapshot
// of the versions it was made with (story.cast), so later edits never change old videos.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { roster, knownCharacter, LOOK_OPTIONS } from './characters.js';
import { voices, DEFAULT_VOICE } from './voice.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CHAR_DIR = process.env.SHORTS_CHARACTERS || path.join(ROOT, 'characters');

export const TYPES = ['host', 'historical', 'fictional', 'narrator', 'crowd'];
export const NARRATOR = 'narrator';
const TYPE_ORDER = ['host', 'narrator', 'historical', 'fictional', 'crowd'];

// What a beat's `emotion` does to the face and the voice. The free Edge voices have no
// emotion styles, so delivery is pitch, speed and volume.
export const EMOTIONS = {
  neutral: { mood: 'default', prosody: {} },
  warm: { mood: 'happy', prosody: { rate: -2, pitch: 1 } },
  excited: { mood: 'excited', prosody: { rate: 8, pitch: 5, volume: 5 } },
  wonder: { mood: 'curious', prosody: { rate: -6, pitch: 3 } },
  curious: { mood: 'curious', prosody: { rate: -2, pitch: 3 } },
  suspense: { mood: 'serious', prosody: { rate: -12, pitch: -2, volume: -12 } },
  concern: { mood: 'worried', prosody: { rate: -6, pitch: -2 } },
  empathy: { mood: 'sad', prosody: { rate: -10, pitch: -2, volume: -10 } },
  humour: { mood: 'smug', prosody: { rate: 2, pitch: 1 } },
  reflective: { mood: 'thoughtful', prosody: { rate: -10, pitch: -3, volume: -6 } },
  serious: { mood: 'serious', prosody: { rate: -8, pitch: -4 } },
  angry: { mood: 'angry', prosody: { rate: 4, pitch: -2, volume: 12 } },
  proud: { mood: 'smug', prosody: { rate: -4, pitch: 2, volume: 6 } },
  sad: { mood: 'sad', prosody: { rate: -12, pitch: -4, volume: -8 } },
  shocked: { mood: 'shocked', prosody: { rate: 6, pitch: 6, volume: 8 } },
  whisper: { mood: 'worried', prosody: { rate: -10, volume: -40 } },
  happy: { mood: 'happy', prosody: { rate: 2, pitch: 2 } },
};
export const SHOTS = ['establishing', 'wide', 'two-shot', 'medium', 'close-up', 'over-the-shoulder', 'reaction', 'insert', 'cutaway'];

/** One spelling for a character id: lower case, dashes for spaces ("polish soldier" -> "polish-soldier"). */
export const canonId = (x) => String(x ?? '').trim().toLowerCase().replace(/\s+/g, '-');

const clean = (v, max = 2000) => String(v ?? '').trim().slice(0, max);
const isId = (id) => /^[a-z0-9][a-z0-9-]{0,40}$/.test(id);
export const slugId = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'character';

// ---------- reading ----------

let cache = null; // { key, map }
function dirKey() {
  if (!fs.existsSync(CHAR_DIR)) return 'none';
  return fs.readdirSync(CHAR_DIR).filter((f) => f.endsWith('.json'))
    .map((f) => `${f}:${fs.statSync(path.join(CHAR_DIR, f)).mtimeMs}`).join('|');
}

/** All characters (archived too), by id. */
export function library() {
  const key = dirKey();
  if (cache && cache.key === key) return cache.map;
  const map = new Map();
  if (fs.existsSync(CHAR_DIR)) {
    for (const f of fs.readdirSync(CHAR_DIR).filter((x) => x.endsWith('.json')).sort()) {
      try {
        const c = JSON.parse(fs.readFileSync(path.join(CHAR_DIR, f), 'utf8'));
        if (c && isId(c.id)) map.set(c.id, c);
      } catch { /* a broken file is skipped */ }
    }
  }
  cache = { key, map };
  return map;
}

export function getCharacter(id) { return library().get(canonId(id)) || null; }

export function listCharacters({ archived = false, q = '', type = '' } = {}) {
  const needle = q.toLowerCase();
  return [...library().values()]
    .filter((c) => (archived ? true : c.status !== 'archived'))
    .filter((c) => !type || c.type === type)
    .filter((c) => !needle || [c.id, c.name, c.description, c.type].join(' ').toLowerCase().includes(needle))
    .sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || a.name.localeCompare(b.name));
}

/** The part of a character a video needs, frozen as a snapshot. */
export function snapshotOf(c) {
  return {
    id: c.id, version: c.version, name: c.name, type: c.type,
    appearance: c.appearance, voice: c.voice, pronunciation: c.pronunciation || [],
  };
}

// ---------- validating and saving ----------

/** Checks and normalizes a character from the editor. Throws a clear message on bad input. */
export function validateCharacter(input, { existingId = null } = {}) {
  const c = {};
  c.name = clean(input.name, 80);
  if (!c.name) throw new Error('A character needs a name');
  c.id = existingId || clean(input.id, 41).toLowerCase() || slugId(c.name);
  if (!isId(c.id)) throw new Error('The id may use only a-z, 0-9 and dashes');
  if (c.id === NARRATOR) throw new Error('"narrator" is reserved for the plain narrator voice');
  c.type = TYPES.includes(input.type) ? input.type : 'fictional';
  c.status = input.status === 'archived' ? 'archived' : 'active';
  for (const k of ['description', 'continuity', 'personality', 'motivations', 'speakingStyle', 'performance', 'era']) c[k] = clean(input[k]);
  const a = input.appearance && typeof input.appearance === 'object' ? input.appearance : {};
  c.appearance = {};
  if (a.base && !knownCharacter(a.base)) throw new Error(`Unknown base figure "${a.base}"`);
  if (a.base) c.appearance.base = String(a.base).toLowerCase();
  for (const k of ['hair', 'mustache', 'helmet', 'hat']) {
    if (a[k] == null || a[k] === '') continue;
    const opts = LOOK_OPTIONS[k];
    if (!opts.includes(a[k])) throw new Error(`Unknown ${k} "${a[k]}" (one of: ${opts.filter(Boolean).join(', ')})`);
    c.appearance[k] = a[k];
  }
  for (const k of ['skin', 'hairColor', 'hairHighlight', 'eyeColor', 'outfit', 'shirt', 'trousers', 'buttons', 'strap', 'hatColor', 'helmetColor', 'mustacheColor']) {
    if (a[k] == null || a[k] === '' || a[k] === false) continue;
    if (k === 'strap' && a[k] === true) { c.appearance.strap = true; continue; }
    if (!/^#[0-9a-f]{6}$/i.test(a[k])) throw new Error(`${k} must be a colour like #a1b2c3`);
    c.appearance[k] = a[k].toLowerCase();
  }
  for (const k of ['suit', 'glasses', 'beard', 'crown', 'bowtie', 'cigar', 'round', 'jaw', 'star', 'armband']) if (a[k]) c.appearance[k] = true;
  if (a.defaultMood && LOOK_OPTIONS.moods.includes(a.defaultMood)) c.appearance.defaultMood = a.defaultMood;
  c.references = (Array.isArray(input.references) ? input.references : []).slice(0, 12).map((r) => ({
    file: clean(r.file, 200), caption: clean(r.caption, 200), note: clean(r.note, 400),
  })).filter((r) => r.file && !r.file.includes('..') && !path.isAbsolute(r.file));
  const v = input.voice && typeof input.voice === 'object' ? input.voice : {};
  c.voice = {
    provider: 'edge-tts',
    id: clean(v.id, 80),
    locale: clean(v.locale, 20),
    accent: clean(v.accent, 120),
    rate: /^[+-]?\d{1,2}%$/.test(v.rate || '') ? (v.rate.startsWith('-') || v.rate.startsWith('+') ? v.rate : '+' + v.rate) : '+0%',
    pitch: /^[+-]?\d{1,2}%$/.test(v.pitch || '') ? (v.pitch.startsWith('-') || v.pitch.startsWith('+') ? v.pitch : '+' + v.pitch) : '+0%',
  };
  if (c.voice.id && !/^[a-z]{2}-[A-Z]{2}-[A-Za-z]+Neural$/.test(c.voice.id)) throw new Error('The voice must be an Edge voice name like en-AU-WilliamNeural');
  if (c.voice.id && !c.voice.locale) c.voice.locale = c.voice.id.slice(0, 5);
  c.pronunciation = (Array.isArray(input.pronunciation) ? input.pronunciation : []).slice(0, 40)
    .map((p) => ({ word: clean(p.word, 60), say: clean(p.say, 80) })).filter((p) => p.word && p.say);
  c.relationships = (Array.isArray(input.relationships) ? input.relationships : []).slice(0, 30)
    .map((r) => ({ with: clean(r.with, 41).toLowerCase(), note: clean(r.note, 300) })).filter((r) => r.with);
  return c;
}

const FIELDS = ['name', 'type', 'status', 'description', 'era', 'appearance', 'references', 'continuity', 'voice', 'pronunciation',
  'personality', 'motivations', 'relationships', 'speakingStyle', 'performance'];
const data = (c) => Object.fromEntries(FIELDS.map((k) => [k, c[k]]));

function write(c) {
  fs.mkdirSync(CHAR_DIR, { recursive: true });
  const file = path.join(CHAR_DIR, `${c.id}.json`);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(c, null, 2) + '\n');
  fs.renameSync(tmp, file);
  cache = null;
}

/** Creates or updates a character; every change is a new version. Returns the saved character. */
export function saveCharacter(input, { id = null, note = '' } = {}) {
  const prev = id ? getCharacter(id) : null;
  if (id && !prev) throw Object.assign(new Error('No such character'), { code: 404 });
  const c = validateCharacter(input, { existingId: prev?.id });
  if (!prev && getCharacter(c.id)) throw Object.assign(new Error(`There is already a character "${c.id}"`), { code: 409 });
  if (prev && JSON.stringify(data(prev)) === JSON.stringify(data({ ...c }))) return prev; // nothing changed
  const version = (prev?.version || 0) + 1;
  const out = {
    id: c.id, ...data(c), version, created: prev?.created || Date.now(), updated: Date.now(),
    versions: [...(prev?.versions || []), { version, at: Date.now(), note: clean(note, 300) || (prev ? 'Edited' : 'Created'), data: data(c) }],
  };
  write(out);
  return out;
}

export function duplicateCharacter(id, name) {
  const c = getCharacter(id);
  if (!c) throw Object.assign(new Error('No such character'), { code: 404 });
  const newName = clean(name, 80) || `${c.name} (copy)`;
  let nid = slugId(newName), n = 2;
  while (getCharacter(nid)) nid = `${slugId(newName).slice(0, 36)}-${n++}`;
  return saveCharacter({ ...data(c), id: nid, name: newName, status: 'active' }, { note: `Duplicated from ${c.id} v${c.version}` });
}

export function setStatus(id, status) {
  const c = getCharacter(id);
  if (!c) throw Object.assign(new Error('No such character'), { code: 404 });
  return saveCharacter({ ...data(c), status }, { id, note: status === 'archived' ? 'Archived' : 'Restored' });
}

// ---------- using characters in a storyboard ----------

/** The characters a storyboard uses: speakers, people on screen, the narrator. */
export function usedIds(story) {
  const ids = new Set();
  const add = (x) => { const k = canonId(x); if (k && k !== NARRATOR) ids.add(k); };
  add(story.narrator);
  for (const sc of story.scenes || []) {
    for (const c of sc.characters || []) add(c.who);
    for (const b of sc.beats || []) { add(b.speaker ?? b.speakerCharacterId); if (b.reaction) add(b.reaction.who); }
  }
  return [...ids];
}

/**
 * Freezes the current version of every library character the story uses into story.cast,
 * keeping any snapshot it already has (a remake looks and sounds like the original).
 */
export function snapshotCast(story, { refresh = false } = {}) {
  const cast = refresh ? {} : { ...(story.cast || {}) };
  for (const id of usedIds(story)) {
    if (cast[id]) continue;
    const c = getCharacter(id);
    if (c) cast[id] = snapshotOf(c);
  }
  return cast;
}

/** A character for this story: its snapshot, else the library, else a plain roster figure. */
export function resolveCast(story, id) {
  const k = canonId(id);
  if (!k || k === NARRATOR) return null;
  if (story.cast?.[k]) return { ...story.cast[k], source: 'snapshot' };
  const c = getCharacter(k) || getCharacter(k.replace(/\s+/g, '-'));
  if (c) return { ...snapshotOf(c), source: 'library', status: c.status };
  const rk = knownCharacter(k) ? k : k.replace(/-/g, ' ');
  if (knownCharacter(rk)) return { id: k, name: roster[rk].name, type: 'crowd', appearance: { base: rk }, voice: {}, source: 'roster' };
  return null;
}

/**
 * The narrator is a voice only: the story's narrator character and any host (Jake) are never
 * drawn in a scene, a reaction or the thumbnail. They tell the story off screen.
 */
export function isVoiceOnly(story, id) {
  const k = canonId(id);
  if (!k || k === NARRATOR) return true;
  return k === canonId(story.narrator) || resolveCast(story, k)?.type === 'host';
}

export const knownSpeaker = (story, id) => canonId(id) === NARRATOR || !!resolveCast(story, id);

function pct(s) { const m = /^([+-]?\d+)%$/.exec(s || ''); return m ? +m[1] : 0; }
const fmtPct = (n) => `${n >= 0 ? '+' : ''}${Math.round(n)}%`;

/**
 * Who speaks a line and how: { voice, rate, pitch, volume, fallback }. The narrator is the
 * story's narrator character (story.narrator), or story.voice; a speaker with no voice of its
 * own falls back to the narrator voice (fallback: true).
 */
export function voiceFor(story, speaker, emotion = 'neutral') {
  const e = EMOTIONS[emotion] || EMOTIONS.neutral;
  const baseRate = pct(story.rate || '+8%');
  const narr = resolveCast(story, story.narrator);
  const narratorVoice = story.narratorVoice || narr?.voice?.id || story.voice || DEFAULT_VOICE;
  const k = canonId(speaker || NARRATOR);
  const isNarrator = k === NARRATOR || k === canonId(story.narrator);
  const who = isNarrator ? narr : resolveCast(story, k);
  let voice = isNarrator ? narratorVoice : who?.voice?.id;
  const fallback = !voice;
  if (!voice) voice = narratorVoice;
  if (!voices[voice] && !/^[a-z]{2}-[A-Z]{2}-[A-Za-z]+Neural$/.test(voice)) voice = DEFAULT_VOICE;
  const v = (isNarrator && story.narratorVoice) ? {} : (who?.voice || {});
  return {
    voice, fallback,
    rate: fmtPct(baseRate + pct(v.rate) + (e.prosody.rate || 0)),
    pitch: fmtPct(pct(v.pitch) + (e.prosody.pitch || 0)),
    volume: fmtPct(e.prosody.volume || 0),
    pronunciation: who?.pronunciation || [],
  };
}

/**
 * The problems a storyboard's cast and dialogue have, for the checker and the quality checks:
 * [{ level: 'fail' | 'warn', check, text }].
 */
export function castReport(story) {
  const out = [];
  const add = (level, check, text) => out.push({ level, check, text });
  const research = story.research && Array.isArray(story.research.sources) ? story.research : null;
  const refIds = new Set([...(research?.sources || []).map((s) => s.id), ...(research?.facts || []).map((f) => f.id)].filter(Boolean));
  if (story.narrator && !resolveCast(story, story.narrator)) add('fail', 'speakers', `The narrator "${story.narrator}" is not a known character`);
  let unsourced = 0, factualScenes = 0;
  (story.scenes || []).forEach((sc, i) => {
    const where = `scene ${i + 1}`;
    for (const c of sc.characters || []) {
      const r = resolveCast(story, c.who);
      if (!r) add('fail', 'speakers', `${where}: unknown character "${c.who}"`);
      else if (r.status === 'archived') add('warn', 'continuity', `${where}: ${r.name} is archived`);
      if (c.look) add('warn', 'continuity', `${where}: ${r?.name || c.who} has a one-off look that differs from the character profile`);
    }
    const beats = Array.isArray(sc.beats) ? sc.beats : [];
    let sceneSourced = (sc.sourceRefs || []).length > 0;
    beats.forEach((b, k) => {
      const at = `${where}, line ${k + 1}`;
      if (b.unknownSpeaker) add('fail', 'speakers', `${at}: unknown speaker "${b.unknownSpeaker}" (the narrator voice was used)`);
      const sp = canonId(b.speaker ?? b.speakerCharacterId ?? NARRATOR);
      const r = sp === NARRATOR ? null : resolveCast(story, sp);
      if (sp !== NARRATOR && !r) { add('fail', 'speakers', `${at}: unknown speaker "${sp}"`); return; }
      if (b.text && r && sp !== canonId(story.narrator) && !r.voice?.id) add('warn', 'voices', `${at}: ${r.name} has no voice of their own, so the narrator voice is used`);
      if (b.reaction && !resolveCast(story, b.reaction.who)) add('fail', 'speakers', `${at}: unknown reacting character "${b.reaction.who}"`);
      const refs = [...(b.sourceRefs || []), ...(b.factRefs || [])];
      if (refs.length) sceneSourced = true;
      if (research) for (const ref of refs) if (!refIds.has(ref)) add('warn', 'sources', `${at}: unknown source or fact "${ref}"`);
      // real people and fictional characters speaking: a documented quote needs a source,
      // anything else must be labelled as dramatized
      if (b.text && r && (r.type === 'historical' || r.type === 'fictional') && !b.isDramatized && !refs.length) {
        add('fail', 'dramatization', `${at}: ${r.name}'s line is neither sourced as a real quote nor marked as dramatized`);
      }
      if (b.isDramatized && !String(b.dramatizationNote || '').trim()) add('warn', 'dramatization', `${at}: dramatized, but with no note saying what is reconstructed`);
    });
    const factual = beats.length ? beats.some((b) => b.text && !b.isDramatized) : true;
    if (factual) { factualScenes++; if (!sceneSourced) unsourced++; }
  });
  if (research && unsourced) add('warn', 'sources', `${unsourced} of ${factualScenes} factual scene(s) cite no source or fact`);
  if (!research && !(story.sources || []).length) add('warn', 'sources', 'No research or sources attached');
  return out;
}

/** Videos (output folders) that used each character, from their storyboard snapshots. */
export function appearances(outputDir) {
  const map = {};
  if (!fs.existsSync(outputDir)) return map;
  for (const d of fs.readdirSync(outputDir, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    try {
      const sb = JSON.parse(fs.readFileSync(path.join(outputDir, d.name, 'storyboard.json'), 'utf8'));
      for (const id of usedIds(sb)) (map[id] ||= []).push({ folder: d.name, title: sb.title, version: sb.cast?.[id]?.version ?? null });
    } catch { /* no storyboard */ }
  }
  return map;
}
