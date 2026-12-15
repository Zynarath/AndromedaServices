// Writes a storyboard from a topic with Claude. Needs an Anthropic API key in
// ANTHROPIC_API_KEY (or a saved `ant auth login`). The finished storyboard is checked by
// storyboard.js before a video is made, and you can edit it first.
import fs from 'node:fs';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { ROOT } from './pipeline.js';
import { vocabulary, checkStoryboard } from './storyboard.js';
import { regionNames } from './map.js';
import { castReport } from './cast.js';

export const MODEL = process.env.SHORTS_MODEL || 'claude-opus-5-5';

export function systemPrompt({ host } = {}) {
  const example = fs.readFileSync(path.join(ROOT, 'stories', 'munich-1938.json'), 'utf8');
  const v = vocabulary();
  const castList = v.cast.map((c) => `- ${c.id}: ${c.name} (${c.type}${c.hasVoice ? '' : ', no voice of their own'}). ${c.description}${c.speakingStyle ? ` Speaks: ${c.speakingStyle}` : ''}`).join('\n');
  return `You write storyboards for 45-65 second vertical history videos (YouTube Shorts, TikTok) in a cartoon style: flat-colour maps with countries that change colour, fat invasion arrows, and big-headed cartoon characters who talk to each other. Every line is read by a text-to-speech voice (each character has their own) and shown as captions.

${host ? `The channel's host is "${host}": set "narrator": "${host}". The host is the narrator only: a voice that tells the story, asks the audience questions and reacts in words. The host is never on screen: never put them in "characters", "reaction" or the thumbnail. The pictures are the maps and the historical people.` : ''}

Write cinematic history: a hook in the first line, one clear storyline, varied rhythm (short punchy lines between longer ones), distinct voices for each speaker, real emotion (wonder, suspense, concern, empathy, dry humour, reflection), pauses where a beat needs to land, and a payoff or question at the end. The whole video should be 130-170 spoken words in 8-12 scenes.

Honesty rules (these are checked; a video that breaks them is stopped):
- Never present invented words of a real person as a quote. A real person's line is either a documented quote, cited with "sourceRefs" to the research, or it is marked "isDramatized": true with a "dramatizationNote" saying what is reconstructed and why.
- Fictional characters' lines are always "isDramatized": true.
- Keep fact, inference and reconstruction apart: cite facts with "factRefs"; say "probably" or "historians think" for inference; never state a guess as fact.
- Use only the research you are given for facts, dates and quotes; if something is not in it, leave it out.

Reply with only the storyboard as JSON (no prose, no code fence), in exactly this format. Here is a complete example:

${example}

Dialogue beats ("beats" in a scene; use them instead of "narration"):
- Each beat: { "speaker": a character id or "narrator" (the host when one is set; the narrator is always off screen), "text": one line (spoken; write numbers as said), "emotion": ${v.emotions.join(' | ')}, optional "pauseBeforeMs"/"pauseAfterMs" (0-3000), "shot": ${v.shots.join(' | ')}, "pose": ${v.poses.join(' | ')}, "onScreen" (false for a voice-over), "sourceRefs"/"factRefs" (ids from the research), "isDramatized", "dramatizationNote", "kind": fact | inference | quote | dramatized }.
- A silent reaction beat: { "reaction": { "who", "emotion", "pose" }, "shot": "reaction", "holdMs": 500-1500 }. A speaker's line can also carry a listener's "reaction".
- People who speak on screen should be in the scene's "characters" (at most 3). Use the shots to direct: establishing/wide to open, two-shot for a conversation, close-up for a quote or a key line, reaction for a listener, over-the-shoulder between two people, insert/cutaway to show only the map.
- Characters you can use (from the character library):
${castList}

The rest of the format:
- Each scene needs "beats" (or "narration" for a plain voice-over). It is spoken, so write numbers and dates as they are said ("September 1st, 1939").
- A scene shows a map unless it has "background" (a colour), which shows a plain backdrop for characters.
- "map.view" is { "center": [longitude, latitude], "span": degrees of longitude across the screen }. Europe is about span 34; one country about 12-18. The screen is tall (9:16), so it shows more north-south than east-west. A map scene without "view" keeps the previous view. "toView" makes the camera drift there during the scene.
- "map.colors" colours places; colours carry on into later map scenes ("reset": true starts fresh). "map.changes" are land changing hands during the scene: { "on", "colors", optional "date" (the date tag flips to it, e.g. "15 March 1939"), optional "from": [lon, lat] (where the new colour sweeps out from; by default the matching arrow or the new owner), optional "duration" (seconds, default 1.5) }. The new colour spreads across the land with a glowing front line, so show territory changing step by step with dated changes (one per step) instead of all at once. The map should move in most map scenes: a change, an arrow or a line.
- Places you can colour or label: modern country names as in Natural Earth (e.g. "France", "Czechia", "United Kingdom", "Russia") plus these regions with historical borders: ${regionNames().join(', ')}. The map uses 1939 borders for Germany and Poland; everywhere else uses modern borders, so for other eras pick places whose modern shape is close enough, and say it simply.
- Colours: ${v.colors.join(', ')}, or "#rrggbb".
- "labels": { "text", "on", and either "at": [lon, lat] or a place name as "text"/"region" }, optional "size".
- "arrows": { "from": [lon, lat], "to": [lon, lat], "color", "on", optional "bend" (-0.4..0.4) }. Keep arrows inside the view.
- "lines": { "points": [[lon, lat], ...] or "poland partition", "on", optional "dashed", "color" }.
- "characters" (at most 3 per scene): { "who": a character id, "side": "left" | "right" | "center", "mood": ${v.moods.join(' | ')}, "pose", "on", "holding": "paper" | "flag" }. Put characters on a "background" scene, or on a map scene where the map's subject is in the upper half.
- "on" is a word from that scene's narration: the animation starts when it is spoken. Use a number for seconds into the scene.
- "date" shows a date tag at the top. "title" shows big text (first and last scene).
- "thumbnail": { "text": 2-4 punchy words, "scene": index of the most dramatic map scene }.
- "title" (under 70 characters, curiosity-driven), "description" (2-3 sentences; say if any dialogue is dramatized), "tags" (8-12), "hashtags" (4-6, without #).
- "research": copy the research you were given (summary, sources, facts) unchanged, so the citations resolve.`;
}

function extractJson(text) {
  const start = text.indexOf('{'), end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Claude did not return a storyboard.');
  return JSON.parse(text.slice(start, end + 1));
}

export async function writeStoryboard(topic, { notes = '', onText, host = '', research = null } = {}) {
  const client = new Anthropic();
  const evidence = research ? `\n\nResearch (cite its ids):\n${JSON.stringify(research, null, 1)}` : '\n\nNo research was collected: stick to well-established facts, keep quotes to famous, well-documented ones with a "sources" note, and mark everything else as dramatized.';
  const messages = [{ role: 'user', content: `Topic: ${topic}${notes ? `\n\nNotes from the channel owner: ${notes}` : ''}${evidence}` }];
  for (let attempt = 0; attempt < 2; attempt++) {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high' },
      system: systemPrompt({ host }),
      messages,
    });
    if (onText) stream.on('text', onText);
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new Error('Claude declined to write this topic.');
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    try {
      const story = extractJson(text);
      if (host && !story.narrator) story.narrator = host;
      if (research) story.research = research; // the checked research, not the writer's copy
      const { warnings, story: checked } = checkStoryboard(story);
      warnings.push(...castReport(checked).filter((r) => r.level === 'fail').map((r) => r.text));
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

const MAX_RESUMES = 6;

/**
 * Researches a topic on the web before it is written: { summary, sources: [{id, title, url}],
 * facts: [{id, claim, sourceIds, kind: 'fact' | 'inference'}], searchedAt }. Only pages that
 * the web search actually returned are kept as sources, so a citation always points at a page
 * that was found.
 */
export async function researchTopic(topic, { notes = '' } = {}) {
  const client = new Anthropic();
  const messages = [{ role: 'user', content: `Research this topic for a 60-second history video: ${topic}${notes ? `\nNotes: ${notes}` : ''}` }];
  const seen = new Map(); // url -> title, from search results
  let container, msg;
  for (let i = 0; i <= MAX_RESUMES; i++) {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 24000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 8 }],
      ...(container ? { container } : {}),
      system: `You are a careful history researcher. Search the web for reliable sources (encyclopedias, museums, archives, universities, reputable historians) on the topic. Find the key events with exact dates and places, the people involved, and any well-documented quotes with their exact wording, date and occasion. Note where historians disagree or a popular story is unverified.

Reply at the end with only JSON (no prose, no code fence): { "summary": 2-4 sentences, "sources": [{ "id": "s1", "title", "url" (a page you found) }], "facts": [{ "id": "f1", "claim": one checkable statement, "sourceIds": ["s1"], "kind": "fact" | "inference" }], "quotes": [{ "id": "q1", "who", "text": exact words, "when", "sourceIds" }] }. 6-14 facts. Only include quotes you found in a source.`,
      messages,
    });
    msg = await stream.finalMessage();
    if (msg.container?.id) container = msg.container.id;
    for (const b of msg.content) {
      if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
        for (const r of b.content) if (r.url) seen.set(r.url, r.title || r.url);
      }
    }
    if (msg.stop_reason === 'refusal') throw new Error('Claude declined to research this topic.');
    if (msg.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: msg.content });
  }
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const raw = extractJson(text);
  return cleanResearch(raw, seen);
}

/** Keeps only sources that were really found, and facts that cite one of them. */
export function cleanResearch(raw, seen) {
  const sources = (Array.isArray(raw.sources) ? raw.sources : [])
    .filter((x) => x && typeof x.url === 'string' && seen.has(x.url))
    .map((x, i) => ({ id: String(x.id || `s${i + 1}`), title: String(x.title || seen.get(x.url)).slice(0, 200), url: x.url }));
  const ids = new Set(sources.map((x) => x.id));
  const facts = (Array.isArray(raw.facts) ? raw.facts : [])
    .map((f, i) => ({ id: String(f.id || `f${i + 1}`), claim: String(f.claim || '').slice(0, 400), sourceIds: (f.sourceIds || []).map(String).filter((x) => ids.has(x)), kind: f.kind === 'inference' ? 'inference' : 'fact' }))
    .filter((f) => f.claim && f.sourceIds.length);
  const quotes = (Array.isArray(raw.quotes) ? raw.quotes : [])
    .map((q, i) => ({ id: String(q.id || `q${i + 1}`), who: String(q.who || ''), text: String(q.text || '').slice(0, 400), when: String(q.when || ''), sourceIds: (q.sourceIds || []).map(String).filter((x) => ids.has(x)) }))
    .filter((q) => q.text && q.sourceIds.length);
  if (!sources.length) throw new Error('The research found no usable sources.');
  return { summary: String(raw.summary || '').slice(0, 1200), sources, facts, quotes, searchedAt: new Date().toISOString() };
}
