// From a storyboard to a finished video folder:
//   video.mp4, thumbnail.png, voiceover.wav, upload.json, upload.txt,
//   storyboard.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkStoryboard } from './storyboard.js';
import { speak, DEFAULT_VOICE } from './voice.js';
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
export async function makeVideo(input, { outDir, onStep = () => {}, fps = 30, signal } = {}) {
  if (!hasFfmpeg()) throw new Error('ffmpeg is not installed. On a phone (Termux): pkg install ffmpeg. On Windows: winget install ffmpeg.');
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
    voice.push(await speak(story.scenes[i].narration, { voice: story.voice || DEFAULT_VOICE, rate: story.rate || '+8%', cacheDir: CACHE }));
    onStep({ step: 'voice', detail: `Voice-over ${i + 1}/${story.scenes.length}`, progress: (i + 1) / story.scenes.length });
  }

  const timeline = buildTimeline(story, voice, { fps });

  onStep({ step: 'audio', detail: 'Mixing the sound', progress: 0 });
  const clips = [];
  for (let i = 0; i < voice.length; i++) clips.push({ samples: await decode(voice[i].file), at: timeline.scenes[i].voiceAt, gain: 1 });
  const fx = {};
  for (const e of timeline.sfx) {
    fx[e.type] ||= makeSfx[e.type]();
    clips.push({ samples: fx[e.type], at: Math.max(0, e.at), gain: 0.55 });
  }
  const music = story.music && fs.existsSync(path.join(ROOT, 'assets', 'music', story.music)) ? path.join(ROOT, 'assets', 'music', story.music) : null;
  if (music) {
    const m = await decode(music);
    clips.push({ samples: m, at: 0, gain: 0.12 });
  }
  const wav = path.join(dir, 'voiceover.wav');
  writeWav(wav, mix(clips, timeline.duration));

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
    warnings,
  };
  fs.writeFileSync(path.join(dir, 'upload.json'), JSON.stringify(upload, null, 2));
  fs.writeFileSync(path.join(dir, 'upload.txt'),
    `TITLE\n${upload.title}\n\nDESCRIPTION\n${upload.description}\n\nTAGS\n${upload.tags.join(', ')}\n`);
  onStep({ step: 'done', detail: 'Done', progress: 1 });
  return { dir, upload, warnings, duration: timeline.duration };
}

export { LEAD };
