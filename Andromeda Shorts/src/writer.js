// Writes a storyboard from a topic with Claude. Needs an Anthropic API key in
// ANTHROPIC_API_KEY (or a saved `ant auth login`). The finished storyboard is checked by
// storyboard.js before a video is made, and you can edit it first.
import fs from 'node:fs';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { ROOT } from './pipeline.js';
import { vocabulary, checkStoryboard } from './storyboard.js';
import { regionNames } from './map.js';
import { voices } from './voice.js';

export const MODEL = process.env.SHORTS_MODEL || 'claude-opus-5-5';

function systemPrompt() {
  const example = fs.readFileSync(path.join(ROOT, 'stories', 'ww2-start.json'), 'utf8');
  const v = vocabulary();
  return `You write storyboards for 45-65 second vertical history videos (YouTube Shorts, TikTok) in a simple, funny cartoon style: flat-colour maps with countries that change colour, fat invasion arrows, and big-headed cartoon people with speech bubbles. The narration is read by a text-to-speech voice and shown as captions.

Write like a great history explainer: a hook in the first sentence, one clear storyline, short punchy sentences, a little dry humour, and a cliffhanger or payoff at the end. Be historically accurate: no invented quotes (a speech bubble is either a real, well-known quote or obviously a joke), correct dates and places. Prefer 11-15 scenes of 1-2 sentences each; the whole narration should be 130-170 words.

Reply with only the storyboard as JSON (no prose, no code fence), in exactly this format. Here is a complete example:

${example}

The rules of the format:
- Each scene needs "narration". It is spoken, so write numbers and dates as they are said ("September 1st, 1939").
- A scene shows a map unless it has "background" (a colour), which shows a plain backdrop for characters.
- "map.view" is { "center": [longitude, latitude], "span": degrees of longitude across the screen }. Europe is about span 34; one country about 12-18. The screen is tall (9:16), so it shows more north-south than east-west. A map scene without "view" keeps the previous view. "toView" makes the camera drift there during the scene.
- "map.colors" colours places; colours carry on into later map scenes ("reset": true starts fresh). "map.changes" are colour changes during the scene, each with "on".
- Places you can colour or label: modern country names as in Natural Earth (e.g. "France", "Czechia", "United Kingdom", "Russia") plus these regions with historical borders: ${regionNames().join(', ')}. The map uses 1939 borders for Germany and Poland; everywhere else uses modern borders, so for other eras pick places whose modern shape is close enough, and say it simply.
- Colours: ${v.colors.join(', ')}, or "#rrggbb".
- "labels": { "text", "on", and either "at": [lon, lat] or a place name as "text"/"region" }, optional "size".
- "arrows": { "from": [lon, lat], "to": [lon, lat], "color", "on", optional "bend" (-0.4..0.4) }. Keep arrows inside the view.
- "lines": { "points": [[lon, lat], ...] or "poland partition", "on", optional "dashed", "color" }.
- "characters" (at most 2 per scene): { "who", "side": "left" | "right" | "center", "mood": neutral | happy | angry | smug | worried | sad | shocked, "pose": idle | point | fist | wave | shrug | cheer | hips, "says" (short, at most 7 words), "sayOn", "on", "holding": "paper" | "flag" }. Characters you can use: ${v.characters.join('; ')}. Use "king", "queen", "peasant", "person" and the soldiers for anyone else. Put characters on a "background" scene, or on a map scene where the map's subject is in the upper half.
- "on" is a word from that scene's narration: the animation starts when it is spoken. Use a number for seconds into the scene.
- "date" shows a date tag at the top. "title" shows big text (first and last scene).
- "thumbnail": { "text": 2-4 punchy words, "scene": index of the most dramatic map scene }.
- "title" (under 70 characters, curiosity-driven), "description" (2-3 sentences), "tags" (8-12), "hashtags" (4-6, without #), "sources" (the facts you relied on, briefly).
- "voice" is one of: ${Object.keys(voices).join(', ')}.`;
}

function extractJson(text) {
  const start = text.indexOf('{'), end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Claude did not return a storyboard.');
  return JSON.parse(text.slice(start, end + 1));
}

export async function writeStoryboard(topic, { notes = '', onText } = {}) {
  const client = new Anthropic();
  const messages = [{ role: 'user', content: `Topic: ${topic}${notes ? `\n\nNotes from the channel owner: ${notes}` : ''}` }];
  for (let attempt = 0; attempt < 2; attempt++) {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high' },
      system: systemPrompt(),
      messages,
    });
    if (onText) stream.on('text', onText);
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new Error('Claude declined to write this topic.');
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    try {
      const story = extractJson(text);
      const { warnings } = checkStoryboard(story);
      story.topic ||= topic;
      if (warnings.length && attempt === 0) {
        // one round of fixes, so the video uses what the writer meant
        messages.push({ role: 'assistant', content: msg.content });
        messages.push({ role: 'user', content: `Fix these problems and send the whole storyboard again:\n- ${warnings.join('\n- ')}` });
        continue;
      }
      return story;
    } catch (e) {
      if (attempt === 1) throw new Error(`The storyboard Claude wrote could not be used: ${e.message}`);
      messages.push({ role: 'assistant', content: msg.content });
      messages.push({ role: 'user', content: `That could not be used (${e.message}). Send the whole storyboard again as valid JSON only.` });
    }
  }
  throw new Error('No storyboard.');
}

/**
 * Suggests new topics for the channel: [{ title, rationale }]. Ideas only: nothing here has been
 * researched or checked, and the studio shows them that way.
 */
export async function suggestTopics({ niche, avoid = [], count = 8 } = {}) {
  const client = new Anthropic();
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium' },
    system: `You suggest topics for a channel of 45-65 second cartoon history videos (YouTube Shorts, TikTok) told with flat-colour maps, arrows and big-headed cartoon characters. Good topics have one clear storyline, a hook, and a map that changes. Reply with only a JSON array of objects { "title": a short topic (under 70 characters), "rationale": one sentence on why it would work as a short }.`,
    messages: [{ role: 'user', content: `Channel: ${niche || 'history'}\nSuggest ${count} topics.${avoid.length ? `\nIt already has these, so avoid them and close variants:\n- ${avoid.slice(0, 80).join('\n- ')}` : ''}` }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('Claude declined to suggest topics.');
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const start = text.indexOf('['), end = text.lastIndexOf(']');
  if (start < 0 || end < start) throw new Error('Claude did not return a list of topics.');
  const list = JSON.parse(text.slice(start, end + 1));
  return list.filter((t) => t && typeof t.title === 'string')
    .map((t) => ({ title: t.title.trim().slice(0, 200), rationale: String(t.rationale || '').trim().slice(0, 600) }));
}
