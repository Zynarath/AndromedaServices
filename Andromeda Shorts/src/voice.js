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
  'en-GB-ThomasNeural': 'Thomas (UK)',
  'en-GB-OliverNeural': 'Oliver (UK, younger)',
  'en-GB-LibbyNeural': 'Libby (UK)',
  'en-AU-WilliamNeural': 'William (Australia)',
  'en-AU-WilliamMultilingualNeural': 'William (Australia, multilingual)',
  'en-AU-NatashaNeural': 'Natasha (Australia)',
  'en-NZ-MitchellNeural': 'Mitchell (New Zealand)',
  'en-NZ-MollyNeural': 'Molly (New Zealand)',
  'en-IE-ConnorNeural': 'Connor (Ireland)',
  'en-IE-EmilyNeural': 'Emily (Ireland)',
  'en-CA-LiamNeural': 'Liam (Canada)',
  'en-CA-ClaraNeural': 'Clara (Canada)',
  'en-ZA-LukeNeural': 'Luke (South Africa)',
  'en-ZA-LeahNeural': 'Leah (South Africa)',
  'en-IN-PrabhatNeural': 'Prabhat (India)',
  'en-US-EricNeural': 'Eric (US, firm)',
  'en-US-RogerNeural': 'Roger (US, older)',
  'en-US-SteffanNeural': 'Steffan (US)',
  'en-US-EmmaNeural': 'Emma (US)',
  'en-US-AvaNeural': 'Ava (US)',
};
export const DEFAULT_VOICE = 'en-US-AndrewNeural';

/** Splits boundary text like "September 1st, 1939" into words with shared-out times. */
export function splitBoundary(text, start, dur) {
  const parts = text.split(/\s+/).filter(Boolean);
  const total = parts.reduce((s, p) => s + p.length, 0) || 1;
  let t = start;
  return parts.map((p) => { const d = dur * p.length / total; const w = { text: p, start: t, end: t + d }; t += d; return w; });
}

/** Replaces words the voice says wrongly ([{word, say}]) with how to say them. */
export function applyPronunciation(text, pronunciation = []) {
  let out = text;
  for (const p of pronunciation) {
    if (!p.word || !p.say) continue;
    const re = new RegExp(`\\b${p.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
    out = out.replace(re, p.say);
  }
  return out;
}

const nrm = (w) => String(w).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

/** Puts the written word back where the voice said a respelling, so captions show the real word. */
export function restoreWords(words, pronunciation = []) {
  let out = words;
  for (const p of pronunciation) {
    const say = String(p.say || '').split(/\s+/).map(nrm).filter(Boolean);
    if (!say.length) continue;
    const next = [];
    for (let i = 0; i < out.length; i++) {
      if (say.every((t, k) => out[i + k] && nrm(out[i + k].text) === t)) {
        const last = out[i + say.length - 1];
        const tail = /[.!?,;:]+$/.exec(last.text);
        next.push({ ...out[i], text: p.word + (tail ? tail[0] : ''), end: last.end });
        i += say.length - 1;
      } else next.push(out[i]);
    }
    out = next;
  }
  return out;
}

/**
 * Speaks `text`; returns { file, duration, words: [{text, start, end}] } (seconds).
 * rate, pitch and volume are SSML prosody ('+8%'); pronunciation is [{word, say}].
 * Results are cached in cacheDir.
 */
export async function speak(text, { voice = DEFAULT_VOICE, rate = '+8%', pitch = '+0%', volume = '+0%', pronunciation = [], cacheDir }) {
  const plain = (!pitch || pitch === '+0%') && (!volume || volume === '+0%') && !pronunciation.length;
  const keyParts = plain ? [text, voice, rate] : [text, voice, rate, pitch, volume, pronunciation];
  const key = crypto.createHash('sha1').update(JSON.stringify(keyParts)).digest('hex').slice(0, 16);
  const dir = path.join(cacheDir, key);
  const meta = path.join(dir, 'voice.json');
  if (fs.existsSync(meta)) return JSON.parse(fs.readFileSync(meta, 'utf8'));
  fs.mkdirSync(dir, { recursive: true });
  const spoken = applyPronunciation(text, pronunciation);
  let lastErr;
  for (let attempt = 0; attempt < 5; attempt++) {
    const tts = new MsEdgeTTS();
    try {
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });
      const r = await tts.toFile(dir, escapeXml(spoken), plain ? { rate } : { rate, pitch: pitch || '+0%', volume: volume || '+0%' });
      const raw = JSON.parse(fs.readFileSync(r.metadataFilePath, 'utf8'));
      let words = [];
      for (const m of raw.Metadata || []) {
        if (m.Type !== 'WordBoundary') continue;
        const start = m.Data.Offset / 1e7, dur = m.Data.Duration / 1e7;
        words.push(...splitBoundary(unescapeXml(m.Data.text.Text), start, dur));
      }
      words = restoreWords(words, pronunciation);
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
