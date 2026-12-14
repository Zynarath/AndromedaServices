#!/usr/bin/env node
// Command line:
//   node src/cli.js stories/ww2-start.json        make a video from a storyboard
//   node src/cli.js "The fall of Rome"            write a storyboard with Claude, then make it
//   node src/cli.js --write "The fall of Rome"    only write the storyboard
// New topics are researched on the web first (RESEARCH=0 to skip) and hosted by Jake
// (HOST_CHARACTER=<id> for another character from characters/, or empty for a plain narrator).
import fs from 'node:fs';
import path from 'node:path';
import { makeVideo, OUTPUT, slug } from './pipeline.js';

const args = process.argv.slice(2);
const writeOnly = args.includes('--write');
const what = args.filter((a) => !a.startsWith('--')).join(' ').trim();
if (!what) {
  console.log('Usage: node src/cli.js <storyboard.json | "topic">   [--write]');
  process.exit(1);
}

let story;
if (what.endsWith('.json') && fs.existsSync(what)) {
  story = JSON.parse(fs.readFileSync(what, 'utf8'));
} else {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    console.error('Error: no ANTHROPIC_API_KEY, so Claude can\'t write a script for a new topic. On GitHub, add it as a repository secret (Settings → Secrets and variables → Actions).');
    process.exit(1);
  }
  const { writeStoryboard, researchTopic } = await import('./writer.js');
  const { getCharacter } = await import('./cast.js');
  // HOST_CHARACTER: the character who hosts and narrates (default jake); RESEARCH=0 skips the web research
  const host = process.env.HOST_CHARACTER ?? 'jake';
  let research = null;
  if (process.env.RESEARCH !== '0') {
    console.log(`Researching "${what}"...`);
    try { research = await researchTopic(what, { notes: process.env.NOTES || '' }); console.log(`Found ${research.sources.length} sources.`); } catch (e) { console.warn(`Research failed, writing without it: ${e.message}`); }
  }
  console.log(`Writing a storyboard for "${what}"...`);
  story = await writeStoryboard(what, { notes: process.env.NOTES || '', host: host && getCharacter(host) ? host : '', research });
  fs.mkdirSync(OUTPUT, { recursive: true });
  const file = path.join(OUTPUT, `${slug(what)}.storyboard.json`);
  fs.writeFileSync(file, JSON.stringify(story, null, 2));
  console.log(`Storyboard saved: ${file}`);
  if (writeOnly) process.exit(0);
}

// VOICE overrides the narrator's voice (the Android app and GitHub Actions use it); characters keep theirs
if (process.env.VOICE) story.narratorVoice = process.env.VOICE;

let last = '';
const res = await makeVideo(story, {
  onStep: ({ step, detail, progress }) => {
    const line = `[${step}] ${detail}`;
    if (step !== 'video' || progress === 1 || Math.round(progress * 100) % 10 === 0) { if (line !== last) console.log(line); last = line; }
  },
});
for (const w of res.warnings) console.log('warning:', w);
console.log(`\nDone: ${res.dir}\n  ${res.upload.title} (${res.duration.toFixed(1)} s)`);
