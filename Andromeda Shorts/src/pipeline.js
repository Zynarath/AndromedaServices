// From a storyboard to a finished video folder:
//   video.mp4, thumbnail.png, voiceover.wav, upload.json, upload.txt,
//   storyboard.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkStoryboard } from './storyboard.js';
import { speak } from './voice.js';
import { snapshotCast, voiceFor, NARRATOR } from './cast.js';
import { buildTimeline, LEAD } from './timeline.js';
import { decode, mix, writeWav, sfx as makeSfx } from './audio.js';
import { renderVideo, renderThumbnails } from './video.js';
import { hasFfmpeg } from './ffmpeg.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.join(here, '..');
export const OUTPUT = process.env.SHORTS_OUTPUT || path.join(ROOT, 'output');
const CACHE = path.join(ROOT, 'data', 'voice-cache');

export function slug(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'video';
}

/**
 * story: storyboard object. onStep({step, detail, progress}) reports progress.
 * Returns the folder and its files.
 */
const TURN_GAP_MS = 140; // a breath between two different speakers

/**
 * Records one scene. A plain scene is one narrated clip; a dialogue scene records every line
 * in its speaker's voice and delivery and lays them end to end with their pauses.
 * Returns { duration, words, parts?: [{file, at, speaker}], beats?: [{start, end}] }.
 */
export async function speakScene(story, sc, { cacheDir = CACHE, speakFn = speak } = {}) {
  if (!sc.beats) {
    const v = voiceFor(story, story.narrator || NARRATOR, 'neutral');
    const r = await speakFn(sc.narration, { voice: v.voice, rate: v.rate, pitch: v.pitch, volume: v.volume, pronunciation: v.pronunciation, cacheDir });
    return { ...r, parts: [{ file: r.file, at: 0, speaker: story.narrator || NARRATOR }] };
  }
  let t = 0, last = null;
  const parts = [], words = [], beats = [];
  for (let k = 0; k < sc.beats.length; k++) {
    const b = sc.beats[k];
    const gap = b.pauseBeforeMs || (last != null && b.text && last !== b.speaker ? TURN_GAP_MS : 0);
    t += gap / 1000;
    const start = t;
    if (b.text) {
      const v = voiceFor(story, b.speaker, b.emotion);
      const r = await speakFn(b.text, { voice: v.voice, rate: v.rate, pitch: v.pitch, volume: v.volume, pronunciation: v.pronunciation, cacheDir });
      parts.push({ file: r.file, at: t, speaker: b.speaker, voice: v.voice, fallback: v.fallback });
      for (const w of r.words) words.push({ ...w, start: w.start + t, end: w.end + t, speaker: b.speaker, beat: k });
      t += r.duration;
      last = b.speaker;
    } else t += (b.holdMs || 900) / 1000;
    beats.push({ start, end: t });
    t += (b.pauseAfterMs || 0) / 1000;
  }
  return { duration: t, words, parts, beats };
}

/** Speech (start, end) ranges on the video's clock, to duck music and effects under. */
function speechRanges(timeline) {
  const out = [];
  for (const sc of timeline.scenes) {
    let cur = null;
    for (const w of sc.words) {
      if (cur && w.start - cur[1] < 0.35) cur[1] = w.end;
      else { if (cur) out.push(cur); cur = [w.start, w.end]; }
    }
    if (cur) out.push(cur);
  }
  return out;
}

export async function makeVideo(input, { outDir, onStep = () => {}, fps = 30, signal, refreshCast = false } = {}) {
  if (!hasFfmpeg()) throw new Error('ffmpeg is not installed. On a phone (Termux): pkg install ffmpeg. On Windows: winget install ffmpeg.');
  // freeze the character versions this video uses (a remake keeps them unless refreshCast)
  const cast = snapshotCast(input, { refresh: refreshCast });
  if (Object.keys(cast).length) input = { ...input, cast };
  const { story, warnings } = checkStoryboard(input);
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const dir = outDir || path.join(OUTPUT, `${stamp}-${slug(story.title)}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify(input, null, 2));

  onStep({ step: 'voice', detail: 'Recording the voice-over', progress: 0 });
  const voice = [];
  const stop = () => { if (signal?.aborted) throw new Error('Cancelled'); };
  for (let i = 0; i < story.scenes.length; i++) {
    stop();
    voice.push(await speakScene(story, story.scenes[i]));
    onStep({ step: 'voice', detail: `Voice-over ${i + 1}/${story.scenes.length}`, progress: (i + 1) / story.scenes.length });
  }

  const timeline = buildTimeline(story, voice, { fps });

  onStep({ step: 'audio', detail: 'Mixing the sound', progress: 0 });
  // dialogue, effects and music are separate layers; effects and music dip under speech
  const dialogue = [];
  for (let i = 0; i < voice.length; i++) {
    for (const part of voice[i].parts) dialogue.push({ samples: await decode(part.file), at: timeline.scenes[i].voiceAt + part.at, gain: 1 });
  }
  const duck = speechRanges(timeline);
  const effects = [];
  const fx = {};
  for (const e of timeline.sfx) {
    fx[e.type] ||= makeSfx[e.type]();
    effects.push({ samples: fx[e.type], at: Math.max(0, e.at), gain: 0.55, duck, duckGain: 0.6 });
  }
  const music = story.music && fs.existsSync(path.join(ROOT, 'assets', 'music', story.music)) ? path.join(ROOT, 'assets', 'music', story.music) : null;
  if (music) {
    const m = await decode(music);
    effects.push({ samples: m, at: 0, gain: 0.16, duck, duckGain: 0.45 });
  }
  const wav = path.join(dir, 'voiceover.wav');
  writeWav(wav, mix([...dialogue, ...effects], timeline.duration));

  onStep({ step: 'video', detail: 'Drawing the video', progress: 0 });
  const mp4 = path.join(dir, 'video.mp4');
  stop();
  await renderVideo(timeline, wav, mp4, {
    signal,
    onProgress: ({ frame, frames, eta }) => onStep({ step: 'video', detail: `Frame ${frame}/${frames}${eta != null ? `, about ${Math.ceil(eta)} s left` : ''}`, progress: frame / frames }),
  });

  onStep({ step: 'thumbnail', detail: 'Making the thumbnail', progress: 0 });
  await renderThumbnails(story, timeline, dir);

  const upload = {
    title: story.title,
    description: [story.description, story.hashtags.join(' ')].filter(Boolean).join('\n\n'),
    tags: story.tags,
    hashtags: story.hashtags,
    duration: Math.round(timeline.duration * 10) / 10,
    files: { video: 'video.mp4', thumbnail: 'thumbnail.png' },
    sources: story.sources || [],
    research: story.research ? { sources: story.research.sources || [], facts: (story.research.facts || []).length } : undefined,
    cast: Object.values(story.cast || {}).map((c) => ({ id: c.id, name: c.name, version: c.version, voice: c.voice?.id || null })),
    dramatized: story.scenes.some((sc) => (sc.beats || []).some((b) => b.isDramatized)),
    warnings,
  };
  if (upload.dramatized && !/dramati[sz]ed/i.test(upload.description)) {
    upload.description += '\n\nSome dialogue is dramatized and is labelled on screen; quotes and facts come from the sources below.';
  }
  const srcList = (story.research?.sources || []).filter((x) => x.url).slice(0, 8).map((x) => `${x.title || x.url}: ${x.url}`);
  if (srcList.length && !upload.description.includes(srcList[0])) upload.description += '\n\nSources:\n' + srcList.join('\n');
  fs.writeFileSync(path.join(dir, 'upload.json'), JSON.stringify(upload, null, 2));
  fs.writeFileSync(path.join(dir, 'upload.txt'),
    `TITLE\n${upload.title}\n\nDESCRIPTION\n${upload.description}\n\nTAGS\n${upload.tags.join(', ')}\n`);
  onStep({ step: 'done', detail: 'Done', progress: 1 });
  return { dir, upload, warnings, duration: timeline.duration };
}

export { LEAD };
