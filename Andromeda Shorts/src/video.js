// Renders the frames and hands them to ffmpeg, with the sound track, as an MP4 that YouTube
// Shorts and TikTok accept (1080x1920, H.264, AAC).
import { spawn } from 'node:child_process';
import { FFMPEG, run } from './ffmpeg.js';
import { FrameRenderer } from './frame.js';
import { fonts, wrap, outlinedText } from './text.js';
import { palette } from './palette.js';
import { drawCharacter } from './characters.js';

export const W = 1080, H = 1920;

export async function renderVideo(timeline, audioFile, outFile, { onProgress = () => {}, fps = timeline.fps } = {}) {
  const fr = new FrameRenderer(timeline, W, H);
  const frames = Math.ceil(timeline.duration * fps);
  const ff = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', 'pipe:0',
    '-i', audioFile,
    '-c:v', 'libx264', '-preset', process.env.SHORTS_PRESET || 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', outFile], { stdio: ['pipe', 'ignore', 'pipe'] });
  const err = [];
  ff.stderr.on('data', (d) => err.push(d));
  const done = new Promise((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', (code) => code === 0 ? resolve() : reject(new Error('ffmpeg: ' + Buffer.concat(err).toString().slice(-800))));
  });
  const started = Date.now();
  for (let f = 0; f < frames; f++) {
    const buf = fr.render(f / fps);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % 15 === 0) {
      const el = (Date.now() - started) / 1000;
      onProgress({ frame: f, frames, eta: f ? (el / f) * (frames - f) : null });
    }
  }
  ff.stdin.end();
  await done;
  onProgress({ frame: frames, frames, eta: 0 });
}

async function savePng(rgba, w, h, file) {
  await run(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-i', 'pipe:0', '-frames:v', '1', file], { input: rgba });
}

/**
 * Thumbnails: a tall one (cover for Shorts/TikTok) and a wide 1280x720 one, from the
 * storyboard's thumbnail scene with the animations finished and big text on top.
 */
export async function renderThumbnails(story, timeline, dir) {
  const th = story.thumbnail || {};
  let idx = Number.isInteger(th.scene) ? th.scene : -1;
  if (idx < 0 || idx >= timeline.scenes.length) {
    // the busiest map scene
    let best = -1;
    timeline.scenes.forEach((s, i) => { const score = (s.arrows?.length || 0) * 2 + s.characters.length + (s.src.map ? 1 : 0); if (score > best) { best = score; idx = i; } });
  }
  const sc = timeline.scenes[idx];
  const t = sc.end - 0.05;
  const text = String(th.text || story.title).toUpperCase();
  const out = {};
  for (const [name, w, h] of [['thumbnail.png', W, H], ['thumbnail-wide.png', 1280, 720]]) {
    const fr = new FrameRenderer(timeline, w, h);
    const wide = w > h;
    const size = wide ? 112 : 150;
    const lines = wrap(text, fonts.display, size, wide ? w * 0.62 : w - 100).slice(0, 3);
    const ty = wide ? 70 + lines.length * size * 0.5 : 560;
    const tx = wide ? w * 0.36 : w / 2;
    const fills = lines.map((_, i) => (i === lines.length - 1 ? palette.highlight : '#ffffff'));
    // people from `thumbnail.characters`, big, along the bottom
    let people = '';
    (th.characters || []).slice(0, 2).forEach((c, i, all) => {
      const scale = wide ? 0.6 : 0.95;
      const x = wide ? w - 150 - i * 330 : (all.length === 1 ? w - 280 : (i === 0 ? 270 : w - 270));
      const y = wide ? h + 90 : h - 150;
      const flip = c.flip ?? (wide ? i === 0 : i === 1 || all.length === 1);
      people += `<g transform="translate(${x},${y}) scale(${flip ? -scale : scale},${scale})">${drawCharacter(c.who, { mood: c.mood, pose: c.pose, look: 1, holding: c.holding })}</g>`;
    });
    const extra = people + `<g transform="rotate(-3 ${tx} ${ty})">` + outlinedText(lines, { size, x: tx, y: ty, fills, strokeWidth: size * 0.22, lineHeight: 1.0 }) + '</g>';
    const rgba = fr.render(t, { captions: false, date: false, extra });
    await savePng(rgba, w, h, `${dir}/${name}`);
    out[name] = `${dir}/${name}`;
  }
  return out;
}
