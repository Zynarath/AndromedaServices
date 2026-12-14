// Voice-over with Microsoft Edge's online text-to-speech (free, no key), which also says when
// each word is spoken: that drives the captions and the timing of the animations.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { decode, RATE } from './audio.js';

export const voices = {
  'en-US-AndrewNeural': 'Andrew (US, warm)',
  'en-US-GuyNeural': 'Guy (US, newsreader)',
  'en-US-ChristopherNeural': 'Christopher (US, deep)',
  'en-US-BrianNeural': 'Brian (US, casual)',
  'en-US-AriaNeural': 'Aria (US)',
  'en-US-JennyNeural': 'Jenny (US)',
  'en-GB-RyanNeural': 'Ryan (UK)',
  'en-GB-SoniaNeural': 'Sonia (UK)',
  'en-AU-WilliamNeural': 'William (Australia)',
};
export const DEFAULT_VOICE = 'en-US-AndrewNeural';

/** Splits boundary text like "September 1st, 1939" into words with shared-out times. */
export function splitBoundary(text, start, dur) {
  const parts = text.split(/\s+/).filter(Boolean);
  const total = parts.reduce((s, p) => s + p.length, 0) || 1;
  let t = start;
  return parts.map((p) => { const d = dur * p.length / total; const w = { text: p, start: t, end: t + d }; t += d; return w; });
}

/**
 * Speaks `text`; returns { file, duration, words: [{text, start, end}] } (seconds).
 * Results are cached in cacheDir by text, voice and rate.
 */
export async function speak(text, { voice = DEFAULT_VOICE, rate = '+8%', cacheDir }) {
  const key = crypto.createHash('sha1').update(JSON.stringify([text, voice, rate])).digest('hex').slice(0, 16);
  const dir = path.join(cacheDir, key);
  const meta = path.join(dir, 'voice.json');
  if (fs.existsSync(meta)) return JSON.parse(fs.readFileSync(meta, 'utf8'));
  fs.mkdirSync(dir, { recursive: true });
  let lastErr;
  for (let attempt = 0; attempt < 5; attempt++) {
    const tts = new MsEdgeTTS();
    try {
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });
      const r = await tts.toFile(dir, escapeXml(text), { rate });
      const raw = JSON.parse(fs.readFileSync(r.metadataFilePath, 'utf8'));
      const words = [];
      for (const m of raw.Metadata || []) {
        if (m.Type !== 'WordBoundary') continue;
        const start = m.Data.Offset / 1e7, dur = m.Data.Duration / 1e7;
        words.push(...splitBoundary(unescapeXml(m.Data.text.Text), start, dur));
      }
      const samples = await decode(r.audioFilePath);
      const result = { file: r.audioFilePath, duration: samples.length / RATE, words };
      fs.writeFileSync(meta, JSON.stringify(result));
      return result;
    } catch (e) {
      lastErr = e;
      await new Promise((res) => setTimeout(res, 2000 * (attempt + 1)));
    } finally {
      try { tts.close(); } catch { /* already closed */ }
    }
  }
  throw new Error(`Text-to-speech failed (is this device online?): ${lastErr?.message || lastErr}`);
}

function escapeXml(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function unescapeXml(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); }
