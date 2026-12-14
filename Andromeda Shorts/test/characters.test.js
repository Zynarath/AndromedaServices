// Characters and dialogue: the character library (versions, snapshots), voices per speaker,
// dialogue beats through the storyboard, the voice track, the timeline and the frame, the
// honesty checks, and the Characters API. No network: voices are stood in for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'shorts-chars-'));
// a copy of the real library, so the tests can change it freely
const LIB = tmp();
fs.cpSync(path.join(root, 'characters'), LIB, { recursive: true });
process.env.SHORTS_CHARACTERS = LIB;

const cast = await import('../src/cast.js');
const { checkStoryboard } = await import('../src/storyboard.js');
const { speakScene } = await import('../src/pipeline.js');
const { buildTimeline } = await import('../src/timeline.js');
const { FrameRenderer } = await import('../src/frame.js');
const { applyPronunciation, restoreWords } = await import('../src/voice.js');
const { mix, RATE } = await import('../src/audio.js');
const { createApp } = await import('../src/server.js');
const { qualityCheck } = await import('../src/studio.js');

const munich = JSON.parse(fs.readFileSync(path.join(root, 'stories', 'munich-1938.json'), 'utf8'));

// a stand-in for the voice: 0.3 s per word, word timings like the real one
const fakeSpeak = async (text, opts) => {
  const words = text.split(/\s+/).filter(Boolean).map((w, i) => ({ text: w.replace(/[.,!?;:]+$/, ''), start: i * 0.3, end: i * 0.3 + 0.25 }));
  return { file: `/fake/${opts.voice}.mp3`, duration: words.length * 0.3 + 0.1, words, opts };
};

test('Jake is in the library with his look, his Australian voice and his reference picture', () => {
  const jake = cast.getCharacter('jake');
  assert.equal(jake.type, 'host');
  assert.equal(jake.voice.id, 'en-AU-WilliamNeural');
  assert.equal(jake.voice.locale, 'en-AU');
  assert.equal(jake.appearance.hair, 'wavy-long');
  assert.match(jake.appearance.eyeColor, /^#/);
  assert.ok(jake.references.some((r) => r.file === 'jake/reference.png' && /logo/i.test(r.note)), 'the reference says not to use the logo');
  assert.ok(fs.existsSync(path.join(LIB, 'jake', 'reference.png')));
  assert.ok(jake.versions.length >= 1 && jake.versions.at(-1).version === jake.version);
});

test('saving makes versions; no change is not a version; duplicate and archive', () => {
  const c = cast.saveCharacter({ name: 'Mary Test', type: 'fictional', appearance: { base: 'queen', hairColor: '#112233' }, voice: { id: 'en-IE-EmilyNeural', rate: '-4%' } });
  assert.equal(c.id, 'mary-test');
  assert.equal(c.version, 1);
  assert.equal(c.voice.locale, 'en-IE');
  assert.equal(cast.saveCharacter({ ...c }, { id: c.id }).version, 1, 'unchanged');
  const c2 = cast.saveCharacter({ ...c, appearance: { ...c.appearance, hairColor: '#445566' } }, { id: c.id, note: 'new hair' });
  assert.equal(c2.version, 2);
  assert.equal(c2.versions[1].note, 'new hair');
  assert.equal(c2.versions[0].data.appearance.hairColor, '#112233', 'the old version is kept');
  assert.throws(() => cast.saveCharacter({ name: 'Mary Test' }), /already/);
  assert.throws(() => cast.saveCharacter({ name: 'X', appearance: { hair: 'mohawk' } }), /Unknown hair/);
  assert.throws(() => cast.saveCharacter({ name: 'X', voice: { id: 'robot' } }), /Edge voice/);
  assert.throws(() => cast.saveCharacter({ name: 'Narrator', id: 'narrator' }), /reserved/);
  const d = cast.duplicateCharacter('mary-test', 'Mary Two');
  assert.equal(d.id, 'mary-two');
  assert.equal(d.appearance.hairColor, '#445566');
  assert.equal(cast.setStatus('mary-two', 'archived').status, 'archived');
  assert.ok(!cast.listCharacters().some((x) => x.id === 'mary-two'));
  assert.ok(cast.listCharacters({ archived: true }).some((x) => x.id === 'mary-two'));
  assert.equal(cast.listCharacters()[0].type, 'host', 'hosts first');
});

test('a video keeps the character versions it was made with', () => {
  const story = { narrator: 'jake', scenes: [{ beats: [{ speaker: 'mary-test', text: 'Hi.' }] }] };
  const snap = cast.snapshotCast(story);
  assert.equal(snap['mary-test'].version, 2);
  assert.equal(snap.jake.voice.id, 'en-AU-WilliamNeural');
  cast.saveCharacter({ ...cast.getCharacter('mary-test'), voice: { id: 'en-GB-LibbyNeural' } }, { id: 'mary-test' });
  const again = cast.snapshotCast({ ...story, cast: snap });
  assert.equal(again['mary-test'].version, 2, 'remake keeps the snapshot');
  assert.equal(cast.voiceFor({ ...story, cast: snap }, 'mary-test').voice, 'en-IE-EmilyNeural');
  assert.equal(cast.snapshotCast({ ...story, cast: snap }, { refresh: true })['mary-test'].version, 3);
});

test('voices: each speaker has their own, emotions change the delivery, no voice falls back to the narrator', () => {
  const story = { narrator: 'jake', rate: '+8%', scenes: [] };
  const j = cast.voiceFor(story, 'narrator', 'neutral');
  assert.equal(j.voice, 'en-AU-WilliamNeural');
  assert.equal(cast.voiceFor(story, 'jake').voice, 'en-AU-WilliamNeural');
  assert.equal(cast.voiceFor(story, 'chamberlain').voice, 'en-GB-RyanNeural');
  const crowd = cast.voiceFor(story, 'peasant');
  assert.equal(crowd.fallback, true);
  assert.equal(crowd.voice, 'en-AU-WilliamNeural');
  const sad = cast.voiceFor(story, 'jake', 'sad');
  assert.notEqual(sad.rate, j.rate);
  assert.match(sad.pitch, /^-/);
  // a narrator-only story without a host still uses story.voice, as before
  assert.equal(cast.voiceFor({ voice: 'en-US-GuyNeural', scenes: [] }, 'narrator').voice, 'en-US-GuyNeural');
  assert.equal(cast.voiceFor({ voice: 'en-US-GuyNeural', scenes: [] }, 'narrator').rate, '+8%');
  // an explicit narrator voice (VOICE, the app's picker) replaces only the narrator
  const over = { ...story, narratorVoice: 'en-US-GuyNeural' };
  assert.equal(cast.voiceFor(over, 'narrator').voice, 'en-US-GuyNeural');
  assert.equal(cast.voiceFor(over, 'chamberlain').voice, 'en-GB-RyanNeural');
});

test('pronunciation: the voice hears the respelling, the captions show the real word', () => {
  const p = [{ word: 'Daladier', say: 'Dalla dee ay' }];
  assert.equal(applyPronunciation('Daladier flew home.', p), 'Dalla dee ay flew home.');
  const words = [{ text: 'Dalla', start: 0, end: 0.2 }, { text: 'dee', start: 0.2, end: 0.3 }, { text: 'ay', start: 0.3, end: 0.5 }, { text: 'flew', start: 0.5, end: 0.7 }];
  assert.deepEqual(restoreWords(words, p).map((w) => [w.text, w.end]), [['Daladier', 0.5], ['flew', 0.7]]);
});

test('beats: narration comes from the lines, speakers join the scene, the narrator stays off screen, unknown speakers are caught', () => {
  const { story, warnings } = checkStoryboard({
    narrator: 'jake',
    scenes: [{
      background: '#eeeeee', characters: [{ who: 'jake' }],
      beats: [
        { speaker: 'jake', text: 'Who signed it?', emotion: 'curious', shot: 'two-shot' },
        { speakerCharacterId: 'chamberlain', text: 'I did.', emotion: 'proud', shot: 'close-up please', sourceRefs: ['s1'] },
        { reaction: { who: 'jake', emotion: 'shocked' } },
        { reaction: { who: 'chamberlain', emotion: 'proud' } },
        { speaker: 'ghost', text: 'Boo.' },
        { speaker: 'jake', text: '', emotion: 'nope' },
      ],
    }],
  });
  const sc = story.scenes[0];
  assert.equal(sc.narration, 'Who signed it? I did. Boo.');
  assert.deepEqual(sc.characters.map((c) => c.who), ['chamberlain'], 'Jake narrates; he is never drawn');
  assert.equal(sc.beats[0].onScreen, false);
  assert.ok(sc.beats.every((b) => b.reaction?.who !== 'jake'), 'the narrator has no reactions');
  assert.equal(sc.beats[2].reaction.who, 'chamberlain');
  assert.equal(sc.beats[1].speaker, 'chamberlain');
  assert.equal(sc.beats[1].shot, 'close-up');
  assert.equal(sc.beats[2].holdMs, 900);
  assert.equal(sc.beats[3].speaker, 'narrator');
  assert.equal(sc.beats[3].unknownSpeaker, 'ghost');
  assert.equal(sc.beats.length, 4, 'the empty line is left out');
  assert.ok(warnings.some((w) => /unknown speaker "ghost"/.test(w)));
  const report = cast.castReport(story);
  assert.ok(report.some((r) => r.level === 'fail' && r.check === 'speakers' && /ghost/.test(r.text)));
  // the old narration-only format is unchanged
  const old = checkStoryboard(JSON.parse(fs.readFileSync(path.join(root, 'stories', 'ww2-start.json'), 'utf8')));
  assert.ok(old.story.scenes.every((s) => !s.beats && s.narration));
  assert.deepEqual(old.warnings, []);
});

test('dramatization: real people need a source or a dramatized label; fiction is always labelled', () => {
  const base = { narrator: 'jake', research: { sources: [{ id: 's1', title: 'x', url: 'https://example.org' }], facts: [{ id: 'f1', claim: 'c', sourceIds: ['s1'] }] } };
  const run = (beat) => cast.castReport(checkStoryboard({ ...base, scenes: [{ background: '#eeeeee', beats: [beat] }] }).story);
  assert.ok(run({ speaker: 'churchill', text: 'Never surrender.' }).some((r) => r.level === 'fail' && r.check === 'dramatization'));
  assert.ok(!run({ speaker: 'churchill', text: 'Never surrender.', sourceRefs: ['s1'] }).some((r) => r.level === 'fail'));
  assert.ok(run({ speaker: 'alf', text: 'Blimey.' }).some((r) => r.level === 'fail' && r.check === 'dramatization'));
  const dn = run({ speaker: 'alf', text: 'Blimey.', isDramatized: true });
  assert.ok(dn.some((r) => r.level === 'warn' && /no note/.test(r.text)));
  assert.ok(!run({ speaker: 'alf', text: 'Blimey.', isDramatized: true, dramatizationNote: 'Invented' }).some((r) => r.level === 'fail'));
  assert.ok(run({ speaker: 'jake', text: 'Fact.', factRefs: ['f9'] }).some((r) => r.check === 'sources' && /f9/.test(r.text)));
  // the example video passes every honesty check
  assert.deepEqual(cast.castReport(checkStoryboard(munich).story), []);
});

test('a dialogue scene: each line in its own voice, in order, with pauses; mouths move only on real words', async () => {
  const input = { ...munich, cast: cast.snapshotCast(munich) };
  const { story } = checkStoryboard(input);
  const sc = story.scenes[2]; // Jake (voice), Chamberlain's quote, Jake again
  const v = await speakScene(story, sc, { speakFn: fakeSpeak });
  assert.deepEqual(v.parts.map((p) => p.voice), ['en-AU-WilliamNeural', 'en-GB-RyanNeural', 'en-AU-WilliamNeural']);
  assert.equal(v.beats.length, 3);
  assert.ok(v.beats[1].start >= v.beats[0].end + 0.2 - 1e-9, 'pauseBeforeMs');
  assert.ok(v.beats[2].start >= v.beats[1].end + 0.5 - 1e-9, 'a pause lets the quote land');
  assert.ok(v.words.every((w) => w.speaker));
  // the whole video's timeline
  const voice = [];
  for (const s of story.scenes) voice.push(await speakScene(story, s, { speakFn: fakeSpeak }));
  const tl = buildTimeline(story, voice);
  const t3 = tl.scenes[2];
  const ch = t3.characters.find((c) => c.who === 'chamberlain');
  assert.ok(ch.speaks.length > 0 && ch.speaks.every(([a]) => a >= t3.beats[1].start - 1e-9 && a < t3.beats[1].end));
  assert.ok(tl.scenes.every((s) => !s.characters.some((c) => c.who === 'jake')), 'Jake is only the narrator, never on screen');
  assert.equal(t3.beats[0].tag, null, 'no name tag for the off-screen narrator');
  assert.equal(t3.beats[1].tag, 'Neville Chamberlain');
  // captions never run two speakers together
  for (const c of tl.captions) assert.equal(new Set(c.words.map((w) => w.speaker || '')).size, 1);
  // a frame mid-quote: a close-up on Chamberlain, his name tag; a dramatized line shows the label
  const fr = new FrameRenderer(tl, 1080, 1920);
  const mid = (t3.beats[1].start + t3.beats[1].end) / 2;
  const svg = fr.overlay(t3, mid, null, {});
  assert.match(svg, /matrix\(1\.7/);
  const t5 = tl.scenes[4];
  const alf = t5.beats.find((b) => b.speaker === 'alf');
  const svg5 = fr.overlay(t5, (alf.start + alf.end) / 2, null, {});
  const svg5b = fr.overlay(t5, t5.beats[0].start + 0.3, null, {});
  assert.ok(svg5.length > svg5b.length, 'the dramatized label is drawn only on the dramatized line');
  const insert = buildTimeline(checkStoryboard({ scenes: [{ background: '#eeeeee', characters: [{ who: 'churchill' }], beats: [{ text: 'Look at the map.', shot: 'insert' }] }] }).story,
    [await speakScene({}, { beats: [{ speaker: 'narrator', text: 'Look at the map.' }] }, { speakFn: fakeSpeak })]);
  const fi = new FrameRenderer(insert, 1080, 1920);
  assert.ok(fi.overlay(insert.scenes[0], 0.09, null, {}).length > fi.overlay(insert.scenes[0], 1.0, null, {}).length + 500, 'an insert shot hides the people');
  // the plain narration path is one clip in the narrator voice, as before
  const plain = await speakScene({ voice: 'en-US-GuyNeural' }, { narration: 'Hello there.' }, { speakFn: fakeSpeak });
  assert.equal(plain.parts.length, 1);
  assert.equal(plain.parts[0].voice || plain.opts.voice, 'en-US-GuyNeural');
});

test('music and effects dip under speech', () => {
  const tone = new Float32Array(RATE).fill(0.5);
  const out = mix([{ samples: tone, at: 0, gain: 1, duck: [[0.4, 0.6]], duckGain: 0.4 }], 1);
  assert.ok(Math.abs(out[Math.round(0.1 * RATE)] - 0.5) < 1e-6);
  assert.ok(Math.abs(out[Math.round(0.5 * RATE)] - 0.2) < 1e-3);
});

test('the Characters API: list, search, create, edit as a new version, duplicate, archive, previews', async () => {
  const output = tmp();
  const said = [];
  const app = createApp({ output, dataFile: path.join(tmp(), 'studio.json'), speaker: async (text, opts) => { said.push([text, opts.voice]); const f = path.join(output, 'v.mp3'); fs.writeFileSync(f, 'ID3'); return { file: f }; } });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const type = r.headers.get('content-type') || '';
    return { status: r.status, type, body: type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  try {
    const list = await call('GET', '/api/characters');
    assert.equal(list.status, 200);
    assert.equal(list.body[0].id, 'jake');
    assert.ok((await call('GET', '/api/characters?q=churchill')).body.every((c) => /churchill/i.test(c.name)));
    const made = await call('POST', '/api/characters', { name: 'Ada Lovelace', type: 'historical', appearance: { base: 'queen', crown: false }, voice: { id: 'en-GB-LibbyNeural' } });
    assert.equal(made.status, 200);
    assert.equal(made.body.version, 1);
    assert.equal((await call('POST', '/api/characters', { name: 'Ada Lovelace' })).status, 409);
    assert.equal((await call('POST', '/api/characters', { name: 'Bad', appearance: { hair: 'nope' } })).status, 400);
    const edited = await call('PUT', '/api/characters/ada-lovelace', { ...made.body, era: '1815-1852', note: 'Added era' });
    assert.equal(edited.body.version, 2);
    const got = await call('GET', '/api/characters/ada-lovelace');
    assert.deepEqual(got.body.versions.map((v) => v.note), ['Created', 'Added era']);
    assert.deepEqual(got.body.appearances, []);
    assert.equal((await call('GET', '/api/characters/nobody')).status, 404);
    const dup = await call('POST', '/api/characters/ada-lovelace/duplicate', { name: 'Ada (older)' });
    assert.equal(dup.body.id, 'ada-older');
    assert.equal((await call('POST', '/api/characters/ada-older/archive', {})).body.status, 'archived');
    assert.ok(!(await call('GET', '/api/characters')).body.some((c) => c.id === 'ada-older'));
    assert.ok((await call('GET', '/api/characters?archived=1')).body.some((c) => c.id === 'ada-older'));
    assert.equal((await call('POST', '/api/characters/ada-older/restore', {})).body.status, 'active');
    const png = await call('GET', '/api/characters/jake/preview.png?mood=excited&pose=wave');
    assert.equal(png.type, 'image/png');
    assert.equal(png.body.subarray(1, 4).toString(), 'PNG');
    const live = await call('POST', '/api/characters/preview', { appearance: { base: 'person', hair: 'wavy-long' } });
    assert.equal(live.type, 'image/png');
    const ref = await call('GET', '/api/characters/jake/ref/reference.png');
    assert.equal(ref.type, 'image/png');
    assert.equal((await call('GET', '/api/characters/jake/ref/..%2F..%2Fpackage.json')).status, 404);
    const voice = await call('GET', '/api/characters/jake/voice?emotion=excited&text=G%27day');
    assert.equal(voice.status, 200);
    assert.deepEqual(said.at(-1), ["G'day", 'en-AU-WilliamNeural']);
    const upload = await call('POST', '/api/characters/ada-lovelace/references', { data: 'data:image/png;base64,' + fs.readFileSync(path.join(LIB, 'jake', 'reference.png')).subarray(0, 2000).toString('base64'), caption: 'Portrait' });
    assert.equal(upload.body.references.length, 1);
    assert.equal(upload.body.version, 3);
    assert.equal((await call('POST', '/api/characters/ada-lovelace/references', { data: 'data:text/html;base64,PGI+' })).status, 400);
    const opts = await call('GET', '/api/characters/options');
    assert.ok(opts.body.emotions.includes('suspense') && opts.body.shots.includes('over-the-shoulder'));
    // the channel's host must be a real character
    assert.equal((await call('PUT', '/api/channel', { host: 'nobody' })).status, 400);
    assert.equal((await call('PUT', '/api/channel', { host: 'jake', handle: 'HistoryWithJake' })).body.handle, '@HistoryWithJake');
  } finally { app.close(); }
});

test('quality checks stop a video whose dialogue breaks the rules', () => {
  const dir = tmp();
  const bad = { ...munich, scenes: [...munich.scenes, { background: '#eeeeee', beats: [{ speaker: 'churchill', text: 'Words I never said.' }, { speaker: 'ghost', text: 'Hello.' }] }] };
  fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify(bad));
  fs.writeFileSync(path.join(dir, 'upload.json'), JSON.stringify({ title: 'x', description: 'y', hashtags: ['#a'], tags: [], warnings: [] }));
  const qa = qualityCheck(dir);
  const get = (id) => qa.checks.find((c) => c.id === id);
  assert.equal(get('dramatization').status, 'fail');
  assert.equal(get('speakers').status, 'fail');
  assert.match(get('speakers').detail, /ghost/);
  assert.equal(get('sources').status, 'warn', 'the new scene cites nothing');
  fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify(munich));
  const ok = qualityCheck(dir);
  for (const id of ['captions', 'speakers', 'voices', 'continuity', 'dramatization']) assert.equal(ok.checks.find((c) => c.id === id).status, 'pass', id);
});
