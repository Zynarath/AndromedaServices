// The studio: approval gating, version invalidation, job states, topics and the schedule.
// Uses a stand-in renderer that writes a tiny real video with ffmpeg, so no voice or network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/server.js';
import { Studio, nextSlotTime, similarity, qualityCheck, contentVersion } from '../src/studio.js';
import { hasFfmpeg } from '../src/ffmpeg.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const example = JSON.parse(fs.readFileSync(path.join(root, 'stories', 'ww2-start.json'), 'utf8'));
const ffmpeg = hasFfmpeg();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'shorts-'));

let clip = null; // one small finished video, copied for each test
function fakeVideo(dir, story = example) {
  fs.mkdirSync(dir, { recursive: true });
  if (!clip) {
    clip = tmp();
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x4a82d9:s=1080x1920:d=6:r=10',
      '-f', 'lavfi', '-i', 'sine=d=6', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', path.join(clip, 'video.mp4')]);
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=1080x1920', '-frames:v', '1', path.join(clip, 'thumbnail.png')]);
  }
  fs.copyFileSync(path.join(clip, 'video.mp4'), path.join(dir, 'video.mp4'));
  fs.copyFileSync(path.join(clip, 'thumbnail.png'), path.join(dir, 'thumbnail.png'));
  fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify(story));
  const upload = { title: story.title, description: story.description, tags: story.tags, hashtags: story.hashtags, duration: 6, sources: story.sources, warnings: [] };
  fs.writeFileSync(path.join(dir, 'upload.json'), JSON.stringify(upload));
  return { dir, upload, warnings: [] };
}

async function withApp(opts, fn) {
  const output = tmp();
  const dataFile = path.join(tmp(), 'studio.json');
  const app = createApp({ output, dataFile, ...opts(output) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try { await fn({ call, app, output, dataFile }); } finally { app.close(); }
}

const until = async (check, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 40));
  }
};

const rendered = (output) => ({
  make: async (story, { onStep }) => {
    onStep({ step: 'video', detail: 'Drawing', progress: 0.5 });
    return fakeVideo(path.join(output, `v-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`), story);
  },
});

test('similar topics are found', () => {
  assert.ok(similarity('How World War 2 started', 'How World War II started') >= 0.5);
  assert.ok(similarity('Why Rome fell', 'The fall of Rome') >= 0.5);
  assert.ok(similarity('Why Rome fell', 'The Cuban Missile Crisis') < 0.2);
});

test('the next publishing slot skips taken times and the past', () => {
  const now = new Date(2026, 5, 1, 11, 55).getTime(); // 11:55 local
  const first = nextSlotTime(['12:00', '18:00'], [], now);
  assert.equal(new Date(first).getHours(), 18, '12:00 is under 10 minutes away');
  const second = nextSlotTime(['18:00', '12:00'], [first], now);
  assert.equal(new Date(second).getDate(), 2);
  assert.equal(new Date(second).getHours(), 12);
  assert.equal(nextSlotTime([], [], now), null);
});

test('a video that fails a check cannot be approved', () => {
  const out = tmp();
  const dir = path.join(out, 'broken');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'upload.json'), JSON.stringify({ title: 'Broken', description: 'x', hashtags: ['a'] }));
  fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify(example));
  const s = new Studio(path.join(tmp(), 's.json'), out);
  const qa = qualityCheck(dir);
  assert.equal(qa.checks.find((c) => c.id === 'render').status, 'fail');
  assert.throws(() => s.decide('broken', { action: 'approve', acknowledgeWarnings: true }, 'me'), /can't be approved/);
  assert.equal(s.canPublish('broken').ok, false);
});

test('interrupted jobs become failed and can be retried', () => {
  const file = path.join(tmp(), 's.json');
  fs.writeFileSync(file, JSON.stringify({ jobs: [{ id: 'aa', status: 'rendering' }, { id: 'bb', status: 'queued' }] }));
  const s = new Studio(file, tmp());
  assert.equal(s.data.jobs[0].status, 'failed');
  assert.equal(s.data.jobs[0].retryable, true);
  assert.equal(s.data.jobs[1].status, 'queued');
});

test('publishing needs an approval of the exact version', { skip: !ffmpeg && 'needs ffmpeg' }, async () => {
  await withApp(rendered, async ({ call, output }) => {
    const { body: job } = await call('POST', '/api/jobs', { example: 'ww2-start.json' });
    const done = await until(async () => { const j = (await call('GET', '/api/jobs/' + job.id)).body; return j.status === 'awaiting review' && j; });
    const folder = done.folder;
    assert.ok(fs.existsSync(path.join(output, folder, 'video.mp4')));

    const pkg = (await call('GET', `/api/videos/${folder}/review`)).body;
    assert.equal(pkg.state.status, 'awaiting review');
    assert.equal(pkg.qa.failures, 0, JSON.stringify(pkg.qa.checks.filter((c) => c.status === 'fail')));

    // a slot can be reserved, but publishing is blocked
    const slots = (await call('POST', '/api/schedule', { folder })).body;
    assert.equal(slots.length, 2, 'one slot per platform');
    let sched = (await call('GET', '/api/schedule')).body.slots;
    assert.ok(sched.every((s) => s.state === 'awaiting approval' && !s.publishable));
    let pub = await call('POST', `/api/schedule/${slots[0].id}/publish`);
    assert.equal(pub.status, 409);
    assert.match(pub.body.error, /Not approved/);

    // reject and request changes need a reason
    assert.equal((await call('POST', `/api/videos/${folder}/review`, { action: 'reject' })).status, 400);
    assert.equal((await call('POST', `/api/videos/${folder}/review`, { action: 'request_changes', reason: '' })).status, 400);

    // approving an old version is refused
    assert.equal((await call('POST', `/api/videos/${folder}/review`, { action: 'approve', version: 'deadbeefdeadbeef' })).status, 409);
    const ok = await call('POST', `/api/videos/${folder}/review`, { action: 'approve', version: pkg.state.version.id, acknowledgeWarnings: true });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.status, 'approved');
    assert.equal(ok.body.approval.version, pkg.state.version.id);
    assert.equal(ok.body.approval.reviewer, 'Owner');
    assert.ok(ok.body.approval.hashes.video && ok.body.approval.hashes.metadata);

    // approved: the gate opens; no platform is connected, so nothing is posted
    sched = (await call('GET', '/api/schedule')).body.slots;
    assert.ok(sched.every((s) => s.state === 'approved' && s.publishable));
    pub = await call('POST', `/api/schedule/${slots[0].id}/publish`);
    assert.equal(pub.status, 501);
    assert.equal((await call('GET', '/api/published')).body.records.length, 0);

    // editing the details withdraws the approval
    const edited = await call('PATCH', `/api/videos/${folder}`, { title: 'A different title' });
    assert.equal(edited.body.status, 'awaiting review');
    assert.equal(edited.body.invalidated, true);
    assert.notEqual(edited.body.version.id, pkg.state.version.id);
    pub = await call('POST', `/api/schedule/${slots[0].id}/publish`);
    assert.equal(pub.status, 409);
    assert.match(pub.body.error, /changed after it was approved/);

    // so does changing the destinations, after a fresh approval
    const v2 = edited.body.version.id;
    assert.equal((await call('POST', `/api/videos/${folder}/review`, { action: 'approve', version: v2, acknowledgeWarnings: true })).body.status, 'approved');
    assert.equal((await call('PATCH', `/api/videos/${folder}`, { destinations: ['tiktok'] })).body.status, 'awaiting review');

    // and so does changing the video file itself
    assert.equal((await call('POST', `/api/videos/${folder}/review`, { action: 'approve', acknowledgeWarnings: true })).body.status, 'approved');
    fs.appendFileSync(path.join(output, folder, 'video.mp4'), Buffer.from([0]));
    fs.utimesSync(path.join(output, folder, 'video.mp4'), new Date(), new Date(Date.now() + 5000));
    const after = (await call('GET', `/api/videos/${folder}/review`)).body.state;
    assert.equal(after.status, 'awaiting review');
    assert.equal(after.invalidated, true);

    // regenerating makes a new job and takes this one out of the approved state
    const regen = await call('POST', `/api/videos/${folder}/regenerate`, { reason: 'Redo the ending' });
    assert.equal(regen.status, 200);
    assert.equal((await call('GET', `/api/videos/${folder}/review`)).body.state.status, 'changes requested');

    // everything is recorded
    const ov = (await call('GET', '/api/overview')).body;
    assert.ok(ov.activity.some((a) => a.type === 'approved'));
    assert.ok(ov.activity.some((a) => /withdrawn/.test(a.text)));
    assert.equal(ov.health.platforms.youtube.connected, false);
  });
});

test('approval survives a restart, and still checks the version', { skip: !ffmpeg && 'needs ffmpeg' }, () => {
  const out = tmp();
  const file = path.join(tmp(), 's.json');
  fakeVideo(path.join(out, 'one'));
  const a = new Studio(file, out);
  const v = contentVersion(path.join(out, 'one'), a.channel).id;
  a.decide('one', { action: 'approve', version: v, acknowledgeWarnings: true }, 'Sam');
  const b = new Studio(file, out);
  assert.equal(b.canPublish('one').ok, true);
  assert.equal(b.reviewState('one').approval.reviewer, 'Sam');
  b.editMetadata('one', { description: 'changed' }, 'Sam');
  assert.equal(new Studio(file, out).canPublish('one').ok, false);
});

test('jobs: queue, cancel, fail and retry', async () => {
  let fail = true;
  let release;
  const gate = new Promise((r) => { release = r; });
  await withApp((output) => ({
    make: async (story, { signal }) => {
      if (story.title === 'slow') { await gate; if (signal.aborted) throw new Error('Cancelled'); }
      if (fail) { fail = false; throw new Error('ffmpeg: out of disk'); }
      if (!ffmpeg) throw new Error('no ffmpeg in this test run');
      return fakeVideo(path.join(output, 'retried'), story);
    },
  }), async ({ call }) => {
    const slow = (await call('POST', '/api/jobs', { storyboard: { ...example, title: 'slow' } })).body.id;
    const second = (await call('POST', '/api/jobs', { example: 'ww2-start.json' })).body.id;
    await until(async () => (await call('GET', '/api/jobs/' + slow)).body.status === 'rendering');
    // the second one waits; cancel it while queued
    let j = (await call('GET', '/api/jobs/' + second)).body;
    assert.equal(j.status, 'queued');
    assert.equal(j.canCancel, true);
    assert.equal((await call('POST', `/api/jobs/${second}/cancel`)).body.status, 'cancelled');
    // cancel the running one
    assert.equal((await call('POST', `/api/jobs/${slow}/cancel`)).status, 200);
    release();
    j = await until(async () => { const x = (await call('GET', '/api/jobs/' + slow)).body; return x.status === 'cancelled' && x; });
    assert.equal(j.canRetry, true);
    assert.equal(j.canCancel, false);
    // cancelling again is refused
    assert.equal((await call('POST', `/api/jobs/${slow}/cancel`)).status, 409);

    // run the second one again: the first attempt fails, the retry works
    assert.equal((await call('POST', `/api/jobs/${second}/retry`)).body.status, 'queued');
    j = await until(async () => { const x = (await call('GET', '/api/jobs/' + second)).body; return x.status === 'failed' && x; });
    assert.match(j.error, /out of disk/);
    assert.equal(j.canRetry, true);
    assert.equal((await call('POST', `/api/jobs/${second}/retry`)).body.attempts, 3);
    if (ffmpeg) {
      j = await until(async () => { const x = (await call('GET', '/api/jobs/' + second)).body; return x.status === 'awaiting review' && x; });
      assert.equal(j.folder, 'retried');
      assert.equal((await call('POST', `/api/jobs/${second}/retry`)).status, 409, 'finished jobs are not retried');
    }
  });
});

test('topics: duplicates, override, reject needs a reason, queueing', async () => {
  await withApp(() => ({
    claude: true,
    writer: async (topic) => ({ ...example, title: topic }),
    suggester: async () => [{ title: 'Why Rome fell', rationale: 'dup' }, { title: 'The Cuban Missile Crisis', rationale: 'Two superpowers, one island' }],
  }), async ({ call }) => {
    const rome = (await call('POST', '/api/topics', { title: 'Why Rome fell', priority: 5 })).body;
    assert.equal(rome.status, 'idea');
    assert.equal(rome.research, 'not researched');
    const dup = await call('POST', '/api/topics', { title: 'The fall of Rome' });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.duplicates[0].title, 'Why Rome fell');
    const kept = await call('POST', '/api/topics', { title: 'The fall of Rome', overrideReason: 'The eastern half' });
    assert.equal(kept.status, 200);
    assert.equal(kept.body.duplicateOverride.reason, 'The eastern half');

    assert.equal((await call('PATCH', `/api/topics/${rome.id}`, { action: 'reject' })).status, 400);
    assert.equal((await call('PATCH', `/api/topics/${rome.id}`, { action: 'defer' })).body.status, 'deferred');

    // discovering skips the near-duplicate and marks the rest as suggestions
    const found = (await call('POST', '/api/topics/discover', {})).body;
    assert.deepEqual(found.skipped, ['Why Rome fell']);
    assert.equal(found.added[0].source, 'suggested');

    // queueing writes the script (write only here)
    const q = await call('POST', `/api/topics/${found.added[0].id}/queue`, { writeOnly: true });
    assert.equal(q.body.topic.status, 'queued');
    const j = await until(async () => { const x = (await call('GET', '/api/jobs/' + q.body.job.id)).body; return x.status === 'script ready' && x; });
    assert.equal(j.storyboard.title, 'The Cuban Missile Crisis');
    assert.equal((await call('POST', `/api/topics/${found.added[0].id}/queue`)).status, 409, 'already queued');
  });
});

test('no Claude key: clear errors, examples still work; nothing fake is reported', async () => {
  await withApp(() => ({ claude: false, make: async () => { throw new Error('not in this test'); } }), async ({ call }) => {
    const r = await call('POST', '/api/jobs', { topic: 'Why Rome fell' });
    assert.equal(r.status, 503);
    assert.match(r.body.error, /ANTHROPIC_API_KEY/);
    assert.equal((await call('POST', '/api/topics/discover', {})).status, 503);
    assert.equal((await call('POST', '/api/jobs', { example: 'ww2-start.json' })).status, 200);
    const a = (await call('GET', '/api/analytics')).body;
    assert.equal(a.available, false);
    assert.deepEqual(a.metrics, []);
    const status = (await call('GET', '/api/status')).body;
    assert.equal(JSON.stringify(status).match(/sk-ant|token/i), null, 'no secrets in the status');
  });
});

test('the studio page and its scripts are served, with every section', async () => {
  await withApp(() => ({}), async ({ app }) => {
    const base = `http://127.0.0.1:${app.address().port}`;
    const html = await (await fetch(base + '/')).text();
    assert.match(html, /\/static\/app\.js/);
    const js = await (await fetch(base + '/static/app.js')).text();
    for (const s of ['Overview', 'Ideas & Topics', 'Production Queue', 'Review & Approval', 'Schedule', 'Published', 'Analytics', 'Channel Settings']) assert.ok(js.includes(`'${s}'`), s);
    assert.equal((await fetch(base + '/static/app.css')).status, 200);
    assert.equal((await fetch(base + '/static/..%2Fpackage.json')).status, 404);
    assert.equal((await fetch(base + '/files/x/..%2F..%2Fpackage.json')).status, 404);
  });
});
