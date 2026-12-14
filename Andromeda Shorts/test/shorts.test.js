import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkStoryboard } from '../src/storyboard.js';
import { buildTimeline, findWord, chunkCaptions, withPunctuation, cameraAt, colorStateAt } from '../src/timeline.js';
import { FrameRenderer } from '../src/frame.js';
import { resolveColors, knownRegion } from '../src/map.js';
import { splitBoundary } from '../src/voice.js';
import { mix, sfx } from '../src/audio.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const stories = fs.readdirSync(path.join(root, 'stories')).filter((f) => f.endsWith('.json'));

// Fake voice-over: each word takes 0.3 s, so tests need no network.
function fakeVoice(story) {
  return story.scenes.map((sc) => {
    const words = sc.narration.split(/\s+/).map((w, i) => ({ text: w.replace(/[.,!?:;]/g, ''), start: i * 0.3, end: i * 0.3 + 0.28 }));
    return { duration: words.length * 0.3 + 0.2, words };
  });
}

test('package versions match', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8').split('\n')[2];
  assert.match(readme, new RegExp(`Version ${pkg.version.replace(/\./g, '\\.')}\\b`));
  const manifest = fs.readFileSync(path.join(root, 'android', 'AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /android:versionName="([^"]+)"/);
  assert.equal(manifest.match(/android:versionName="([^"]+)"/)[1], pkg.version, 'the Android app version');
});

for (const f of stories) {
  test(`example storyboard ${f} is clean`, () => {
    const s = JSON.parse(fs.readFileSync(path.join(root, 'stories', f), 'utf8'));
    const { story, warnings } = checkStoryboard(s);
    assert.deepEqual(warnings, []);
    assert.ok(story.title.length <= 100);
    // every "on" word is in its scene's narration
    story.scenes.forEach((sc, i) => {
      const words = fakeVoice({ scenes: [sc] })[0].words;
      const ons = [...(sc.map?.changes || []), ...(sc.map?.labels || []), ...(sc.map?.arrows || []), ...(sc.map?.lines || []),
        ...sc.characters].map((x) => x.on).concat(sc.characters.map((c) => c.sayOn)).filter((o) => typeof o === 'string');
      for (const on of ons) assert.notEqual(findWord(words, on), null, `scene ${i + 1}: "${on}" isn't in the narration`);
    });
  });
}

test('storyboard problems are reported, not fatal', () => {
  const { story, warnings } = checkStoryboard({
    title: 'T', scenes: [{ narration: 'Hello there.', map: { colors: { Atlantis: 'red', France: 'notacolour' }, arrows: [{ from: [1], to: [2, 3] }] }, characters: [{ who: 'nobody' }] }],
  });
  assert.equal(warnings.length, 4);
  assert.deepEqual(story.scenes[0].map.colors, { France: 'neutral' });
  assert.equal(story.scenes[0].characters.length, 0);
  assert.throws(() => checkStoryboard({ scenes: [] }), /no scenes/);
  assert.throws(() => checkStoryboard({ scenes: [{ narration: '' }] }), /no narration/);
});

test('map colours carry on between scenes', () => {
  const { story } = checkStoryboard({ scenes: [
    { narration: 'a', map: { colors: { Germany: 'germany' }, changes: [{ on: 'a', colors: { Austria: 'germany' } }] } },
    { narration: 'b', map: { colors: { France: 'france' } } },
    { narration: 'c', map: { reset: true, colors: { Italy: 'italy' } } },
  ] });
  assert.deepEqual(story.scenes[1].map.colors, { Germany: 'germany', Austria: 'germany', France: 'france' });
  assert.deepEqual(story.scenes[2].map.colors, { Italy: 'italy' });
});

test('regions resolve to countries and 1939 overlays', () => {
  assert.ok(knownRegion('Poland') && knownRegion('USSR') && knownRegion('Czechia') && !knownRegion('Narnia'));
  const c = resolveColors({ Germany: 'germany', USSR: '#ff0000' });
  assert.ok(c.country.get('germany') && c.overlay.get('germanEast'));
  assert.equal(c.country.get('belarus'), '#ff0000');
});

test('word matching, punctuation and caption chunks', () => {
  const words = [{ text: 'Germany', start: 1 }, { text: 'invades', start: 1.3 }, { text: "Poland's", start: 1.6 }];
  assert.equal(findWord(words, 'invades'), 1.3);
  assert.equal(findWord(words, 'Poland'), 1.6);
  assert.equal(findWord(words, 'Germany invades'), 1);
  assert.equal(findWord(words, 'France'), null);
  const w = withPunctuation('Draw a line: touch Poland, and war.', 'Draw a line touch Poland and war'.split(' ').map((t, i) => ({ text: t, start: i * 0.3, end: i * 0.3 + 0.28 })));
  assert.deepEqual(chunkCaptions([{ index: 0, words: w }]).map((c) => c.words.map((x) => x.text).join(' ')), ['Draw a line:', 'touch Poland,', 'and war.']);
  assert.deepEqual(splitBoundary('September 1st, 1939', 1, 1.8).map((x) => x.text), ['September', '1st,', '1939']);
});

test('timeline: animations follow the words, camera glides, colours fade', () => {
  const s = JSON.parse(fs.readFileSync(path.join(root, 'stories', 'ww2-start.json'), 'utf8'));
  const { story } = checkStoryboard(s);
  const tl = buildTimeline(story, fakeVoice(story));
  assert.equal(tl.scenes.length, story.scenes.length);
  for (let i = 1; i < tl.scenes.length; i++) assert.equal(tl.scenes[i].start, tl.scenes[i - 1].end);
  const inv = tl.scenes[9];
  const west = inv.words.find((x) => x.text.startsWith('west')).start;
  assert.equal(inv.arrows[0].at, west);
  const sc4 = tl.scenes[3];
  assert.equal(sc4.colorStates.length, 2);
  const [a, b, k] = colorStateAt(sc4, sc4.colorStates[1].at + 0.25);
  assert.deepEqual([a, b], [0, 1]); assert.ok(k > 0.4 && k < 0.6);
  // scene 4 follows a backdrop scene: no glide; scene 7 follows a map scene: glides in
  assert.equal(sc4.camFrom, null);
  const sc7 = tl.scenes[6];
  assert.ok(sc7.camFrom);
  assert.ok(Math.abs(cameraAt(sc7, sc7.start).span - sc7.camFrom.span) < 1e-6);
  assert.ok(Math.abs(cameraAt(sc7, sc7.start + 1).span - sc7.camView.span) < 0.5);
  assert.ok(tl.captions.length > 20);
});

test('frames render', () => {
  const s = JSON.parse(fs.readFileSync(path.join(root, 'stories', 'ww2-start.json'), 'utf8'));
  const { story } = checkStoryboard(s);
  const tl = buildTimeline(story, fakeVoice(story));
  for (const [W, H] of [[1080, 1920]]) {
    const fr = new FrameRenderer(tl, W, H);
    for (const i of [0, 2, 9]) {
      const sc = tl.scenes[i];
      const buf = fr.render(sc.start + sc.dur * 0.7);
      assert.equal(buf.length, W * H * 4);
      let sum = 0; for (let p = 0; p < buf.length; p += 4000) sum += buf[p];
      assert.ok(sum > 0, 'frame is not empty');
    }
  }
});

test('audio mix stays in range', () => {
  const out = mix([{ samples: sfx.pop(), at: 0, gain: 3 }, { samples: sfx.whoosh(), at: 0.01, gain: 3 }], 1);
  assert.ok(Math.max(...out.map(Math.abs)) <= 0.971);
});
