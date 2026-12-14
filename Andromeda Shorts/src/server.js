// The studio web app: open http://localhost:8093 on the phone or PC running this.
// Topics → production → review and approval → schedule. Nothing is published without an
// approval of the exact version (see studio.js).
//   PORT (default 8093), HOST (default 127.0.0.1: only this device).
//   To use it from other devices set HOST=0.0.0.0 and SHORTS_PASSWORD.
//   SHORTS_DATA: where the studio's records are kept (default data/studio.json).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { makeVideo as realMakeVideo, OUTPUT, ROOT } from './pipeline.js';
import { hasFfmpeg } from './ffmpeg.js';
import { voices, DEFAULT_VOICE } from './voice.js';
import { checkStoryboard } from './storyboard.js';
import { Studio, HttpError, qualityCheck, readJson, metadataOf, PLATFORMS, JOB_STATES } from './studio.js';

const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
export const DATA_FILE = process.env.SHORTS_DATA || path.join(ROOT, 'data', 'studio.json');

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.mp4': 'video/mp4', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.wav': 'audio/wav', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

function sendFile(req, res, file, download) {
  const stat = fs.statSync(file);
  const type = types[path.extname(file)] || 'application/octet-stream';
  const headers = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-cache' };
  if (download) headers['content-disposition'] = `attachment; filename="${path.basename(file)}"`;
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (range) {
    const start = range[1] ? +range[1] : 0;
    const end = range[2] ? Math.min(+range[2], stat.size - 1) : stat.size - 1;
    if (start > end || start >= stat.size) { res.writeHead(416, { 'content-range': `bytes */${stat.size}` }); return res.end(); }
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${stat.size}`, 'content-length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'content-length': stat.size });
  fs.createReadStream(file).pipe(res);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const parts = [];
    req.on('data', (d) => { size += d.length; if (size > 2e6) { reject(new HttpError(413, 'Too big')); req.destroy(); } else parts.push(d); });
    req.on('end', () => { try { resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString()) : {}); } catch { reject(new HttpError(400, 'Bad JSON')); } });
  });
}

const safe = (name) => /^[a-z0-9][a-z0-9._-]*$/i.test(name) && !name.includes('..');
const ACTIVE = ['queued', 'scripting', 'rendering', 'quality check'];

/**
 * The app, not yet listening. Options are for tests: other folders, and stand-ins for the
 * writer and the renderer.
 */
export function createApp({ output = OUTPUT, dataFile = DATA_FILE, password = '', make = realMakeVideo, writer = null, suggester = null, claude = null } = {}) {
  const studio = new Studio(dataFile, output);
  const jobs = studio.data.jobs; // newest first
  const controllers = new Map(); // job id -> AbortController
  let running = false;
  const hasClaude = () => (claude != null ? claude : !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN));
  const getWriter = async () => writer || (await import('./writer.js')).writeStoryboard;
  const getSuggester = async () => suggester || (await import('./writer.js')).suggestTopics;

  function examples() {
    const dir = path.join(ROOT, 'stories');
    return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => ({ file: f, title: readJson(path.join(dir, f), {}).title }));
  }

  function videoList() {
    if (!fs.existsSync(output)) return [];
    return fs.readdirSync(output, { withFileTypes: true }).filter((d) => d.isDirectory() && safe(d.name))
      .map((d) => {
        const f = path.join(output, d.name, 'upload.json');
        const up = readJson(f);
        if (!up) return null;
        const st = studio.reviewState(d.name);
        const story = readJson(path.join(output, d.name, 'storyboard.json'), {});
        return {
          folder: d.name, ...up, destinations: metadataOf(up, studio.channel).destinations, topic: story.topic || '',
          made: fs.statSync(f).mtimeMs, review: st.status, invalidated: st.invalidated, version: st.version.id,
          approvedBy: st.approval?.reviewer || null, approvedAt: st.approval?.at || null,
        };
      })
      .filter(Boolean).sort((a, b) => b.made - a.made);
  }

  // ----- production jobs -----

  function publicJob(j) {
    const { storyboard, ...rest } = j;
    let status = j.status;
    if (j.folder && j.status === 'awaiting review' && fs.existsSync(path.join(output, j.folder, 'upload.json'))) {
      const r = studio.reviewState(j.folder);
      status = r.status === 'approved' ? (studio.data.slots.some((s) => s.folder === j.folder && s.status !== 'published') ? 'scheduled' : 'approved') : r.status;
    }
    return {
      ...rest, status, hasScript: !!storyboard,
      canCancel: ACTIVE.includes(j.status) && !j.cancelling,
      canRetry: (j.status === 'failed' && j.retryable !== false) || j.status === 'cancelled',
    };
  }

  function newJob(fields) {
    const job = {
      id: crypto.randomBytes(6).toString('hex'), kind: 'video', topic: '', notes: '', voice: '', topicId: null,
      status: 'queued', detail: 'Waiting for its turn', progress: 0, created: Date.now(), attempts: 1, ...fields,
    };
    jobs.unshift(job);
    // keep the last 200 finished ones
    while (jobs.length > 200) {
      const i = jobs.map((j) => ACTIVE.includes(j.status)).lastIndexOf(false);
      if (i < 0) break;
      jobs.splice(i, 1);
    }
    studio.log('job', `Queued: ${job.topic || job.storyboard?.title || 'a video'}`, { job: job.id });
    studio.save();
    setImmediate(pump);
    return job;
  }

  function writerNotes(job) {
    const c = studio.channel;
    return [job.notes, c.notes, `Aim for about ${c.targetDuration} seconds.`].filter(Boolean).join('\n');
  }

  async function pump() {
    if (running) return;
    const job = [...jobs].reverse().find((j) => j.status === 'queued');
    if (!job) return;
    running = true;
    const ctrl = new AbortController();
    controllers.set(job.id, ctrl);
    job.started = Date.now(); job.error = null; job.cancelling = false;
    try {
      if (!job.storyboard) {
        job.status = 'scripting'; job.detail = 'Claude is writing the script'; job.progress = 0;
        studio.save();
        const write = await getWriter();
        job.storyboard = await write(job.topic, { notes: writerNotes(job) });
        if (ctrl.signal.aborted) throw new Error('Cancelled');
        if (job.kind === 'write') {
          Object.assign(job, { status: 'script ready', detail: 'The script is ready to read and edit', finished: Date.now() });
          studio.log('job', `Script written: ${job.storyboard.title}`, { job: job.id });
          return;
        }
      }
      const story = structuredClone(job.storyboard);
      const voice = job.voice || studio.channel.voice;
      if (voice && voices[voice]) story.voice = voice;
      job.status = 'rendering'; job.detail = 'Starting'; job.progress = 0;
      studio.save();
      const res = await make(story, {
        signal: ctrl.signal,
        onStep: (s) => { job.step = s.step; job.detail = s.detail; job.progress = s.progress; },
      });
      job.folder = path.basename(res.dir);
      job.warnings = res.warnings || [];
      job.status = 'quality check'; job.detail = 'Checking the result'; job.progress = 1;
      const qa = qualityCheck(res.dir, studio.channel);
      studio.review(job.folder);
      Object.assign(job, {
        status: 'awaiting review', finished: Date.now(), qa: { failures: qa.failures, warnings: qa.warnings },
        detail: qa.failures ? `Ready for review, ${qa.failures} check(s) failed` : `Ready for review${qa.warnings ? `, ${qa.warnings} warning(s)` : ''}`,
      });
      if (job.topicId) {
        const t = studio.data.topics.find((x) => x.id === job.topicId);
        if (t) { t.status = 'made'; t.folder = job.folder; }
      }
      studio.log('ready', `Ready for review: ${res.upload?.title || story.title}`, { folder: job.folder });
    } catch (e) {
      const cancelled = ctrl.signal.aborted || e.message === 'Cancelled';
      Object.assign(job, {
        status: cancelled ? 'cancelled' : 'failed', finished: Date.now(),
        error: cancelled ? null : e.message, detail: cancelled ? 'Cancelled' : e.message, retryable: true,
      });
      if (job.topicId && cancelled) {
        const t = studio.data.topics.find((x) => x.id === job.topicId);
        if (t && t.status === 'queued') t.status = 'idea';
      }
      studio.log(cancelled ? 'job' : 'failed', `${cancelled ? 'Cancelled' : 'Failed'}: ${job.topic || job.storyboard?.title || 'a video'}${cancelled ? '' : ` (${e.message})`}`, { job: job.id });
      if (!cancelled) console.error(e);
    } finally {
      controllers.delete(job.id);
      running = false;
      studio.save();
      setImmediate(pump);
    }
  }

  function findJob(jid) {
    const j = jobs.find((x) => x.id === jid);
    if (!j) throw new HttpError(404, 'No such job');
    return j;
  }

  // ----- overview -----

  function overview() {
    const videos = videoList();
    const t = studio.data.topics;
    const awaiting = videos.filter((v) => v.review === 'awaiting review');
    const approved = videos.filter((v) => v.review === 'approved');
    const week = Date.now() - 7 * 864e5;
    const slots = studio.data.slots.filter((s) => s.status !== 'published' && new Date(s.at).getTime() > Date.now() - 864e5)
      .slice(0, 6).map((s) => ({ ...s, ...studio.slotState(s), title: videos.find((v) => v.folder === s.folder)?.title || s.folder }));
    return {
      channel: { name: studio.channel.name },
      health: {
        ffmpeg: hasFfmpeg(), claude: hasClaude(),
        platforms: Object.fromEntries(Object.entries(PLATFORMS).map(([k, name]) => [k, { name, connected: false }])),
      },
      counts: {
        topics: t.filter((x) => x.status === 'idea').length,
        generating: jobs.filter((j) => ACTIVE.includes(j.status)).length,
        awaitingReview: awaiting.length,
        approved: approved.length,
        scheduled: studio.data.slots.filter((s) => s.status !== 'published').length,
        publishedThisWeek: studio.data.published.filter((p) => p.at > week).length,
      },
      pipeline: [
        { stage: 'Ideas', count: t.filter((x) => x.status === 'idea').length },
        { stage: 'Research', count: null, note: 'Not automated yet' },
        { stage: 'Script', count: jobs.filter((j) => j.status === 'queued' || j.status === 'scripting').length },
        { stage: 'Render', count: jobs.filter((j) => j.status === 'rendering' || j.status === 'quality check').length },
        { stage: 'Review', count: awaiting.length + videos.filter((v) => v.review === 'changes requested').length },
        { stage: 'Approved', count: approved.length },
        { stage: 'Published', count: studio.data.published.length },
      ],
      review: awaiting.slice(0, 5).map((v) => ({ folder: v.folder, title: v.title, duration: v.duration, made: v.made, invalidated: v.invalidated, qa: qualityCheck(path.join(output, v.folder), studio.channel) })),
      upcoming: slots,
      activity: studio.data.activity.slice(0, 15),
    };
  }

  function reviewPackage(folder) {
    const dir = path.join(output, folder);
    const upload = readJson(path.join(dir, 'upload.json'));
    if (!upload) throw new HttpError(404, 'No such video');
    const story = readJson(path.join(dir, 'storyboard.json'), {});
    const st = studio.reviewState(folder);
    return {
      folder, upload: { ...upload, destinations: metadataOf(upload, studio.channel).destinations },
      storyboard: story, qa: qualityCheck(dir, studio.channel), state: st,
      slots: studio.data.slots.filter((s) => s.folder === folder).map((s) => ({ ...s, ...studio.slotState(s) })),
      files: { video: `/files/${folder}/video.mp4`, thumbnail: `/files/${folder}/thumbnail.png` },
      job: jobs.find((j) => j.folder === folder)?.id || null,
    };
  }

  // ----- HTTP -----

  async function route(req, res, url, user) {
    const p = url.pathname;
    const m = (re) => re.exec(p);
    const GET = req.method === 'GET', POST = req.method === 'POST';
    const reviewer = user || studio.channel.reviewer || 'Owner';

    if (GET && (p === '/' || p === '/index.html')) return sendFile(req, res, path.join(ROOT, 'public', 'index.html'));
    if (GET && p.startsWith('/static/')) {
      const name = p.slice(8);
      const f = path.join(ROOT, 'public', name);
      return safe(name) && fs.existsSync(f) ? sendFile(req, res, f) : json(res, 404, { error: 'Not found' });
    }
    if (GET && p === '/api/status') {
      return json(res, 200, {
        version: VERSION, ffmpeg: hasFfmpeg(), claude: hasClaude(), voices, defaultVoice: DEFAULT_VOICE,
        examples: examples(), channel: studio.channel, platforms: PLATFORMS, jobStates: JOB_STATES, reviewer,
      });
    }
    if (GET && p === '/api/overview') return json(res, 200, overview());

    // channel
    if (GET && p === '/api/channel') return json(res, 200, studio.channel);
    if (req.method === 'PUT' && p === '/api/channel') return json(res, 200, studio.updateChannel(await readBody(req)));

    // topics
    if (GET && p === '/api/topics') return json(res, 200, studio.data.topics);
    if (GET && p === '/api/topics/check') return json(res, 200, { duplicates: studio.duplicates(url.searchParams.get('title') || '', { videos: videoList() }) });
    if (POST && p === '/api/topics') return json(res, 200, studio.addTopic(await readBody(req), { videos: videoList() }));
    if (POST && p === '/api/topics/discover') {
      if (!hasClaude()) throw new HttpError(503, 'Finding topics uses Claude: set ANTHROPIC_API_KEY on the device running this and restart.');
      const body = await readBody(req);
      const videos = videoList();
      const suggest = await getSuggester();
      const ideas = await suggest({
        niche: studio.channel.niche, count: Math.min(12, Math.max(1, +body.count || 8)),
        avoid: [...studio.data.topics.map((t) => t.title), ...videos.map((v) => v.title)],
      });
      const added = [], skipped = [];
      for (const idea of ideas) {
        try { added.push(studio.addTopic(idea, { videos, source: 'suggested' })); } catch (e) { if (e.code === 409) skipped.push(idea.title); else throw e; }
      }
      return json(res, 200, { added, skipped });
    }
    let r = m(/^\/api\/topics\/([a-f0-9]+)$/);
    if (r && req.method === 'PATCH') return json(res, 200, studio.updateTopic(r[1], await readBody(req)));
    if (r && req.method === 'DELETE') { studio.deleteTopic(r[1]); return json(res, 200, { ok: true }); }
    r = m(/^\/api\/topics\/([a-f0-9]+)\/queue$/);
    if (r && POST) {
      const t = studio.topic(r[1]);
      if (!['idea', 'deferred'].includes(t.status)) throw new HttpError(409, `This topic is ${t.status}`);
      if (!hasClaude()) throw new HttpError(503, 'Writing a script uses Claude: set ANTHROPIC_API_KEY on the device running this and restart.');
      const body = await readBody(req);
      t.status = 'queued';
      t.history.push({ at: Date.now(), action: 'queue' });
      const job = newJob({ kind: body.writeOnly ? 'write' : 'video', topic: t.title, notes: t.notes, topicId: t.id, voice: voices[body.voice] ? body.voice : '' });
      t.job = job.id;
      studio.save();
      return json(res, 200, { topic: t, job: publicJob(job) });
    }

    // jobs
    if (GET && p === '/api/jobs') return json(res, 200, jobs.map(publicJob));
    if (POST && p === '/api/jobs') {
      const body = await readBody(req);
      let storyboard = body.storyboard;
      if (body.example) {
        if (!safe(body.example) || !fs.existsSync(path.join(ROOT, 'stories', body.example))) throw new HttpError(400, 'Unknown example');
        storyboard = readJson(path.join(ROOT, 'stories', body.example));
      }
      if (storyboard) {
        if (typeof storyboard === 'string') storyboard = JSON.parse(storyboard);
        checkStoryboard(storyboard); // throws with a clear message
      } else if (!String(body.topic || '').trim()) {
        throw new HttpError(400, 'Type a topic');
      } else if (!hasClaude()) {
        throw new HttpError(503, 'Writing a script uses Claude: set ANTHROPIC_API_KEY on the device running this and restart. The examples and your own scripts still work.');
      }
      const job = newJob({
        kind: body.writeOnly && !storyboard ? 'write' : 'video',
        topic: String(body.topic || storyboard?.title || '').slice(0, 300), notes: String(body.notes || '').slice(0, 1000),
        storyboard: storyboard || undefined, voice: voices[body.voice] ? body.voice : '',
      });
      return json(res, 200, { id: job.id });
    }
    r = m(/^\/api\/jobs\/([a-f0-9]+)$/);
    if (r && GET) { const j = findJob(r[1]); return json(res, 200, { ...publicJob(j), storyboard: j.storyboard || null }); }
    r = m(/^\/api\/jobs\/([a-f0-9]+)\/cancel$/);
    if (r && POST) {
      const j = findJob(r[1]);
      if (!ACTIVE.includes(j.status)) throw new HttpError(409, 'It is not running');
      if (j.status === 'queued') {
        Object.assign(j, { status: 'cancelled', detail: 'Cancelled', finished: Date.now() });
        const t = j.topicId && studio.data.topics.find((x) => x.id === j.topicId);
        if (t && t.status === 'queued') t.status = 'idea';
        studio.log('job', `Cancelled: ${j.topic || j.storyboard?.title || 'a video'}`, { job: j.id });
        studio.save();
      } else {
        j.cancelling = true;
        j.detail = j.status === 'scripting' ? 'Cancelling once Claude finishes this script' : 'Cancelling';
        controllers.get(j.id)?.abort();
      }
      return json(res, 200, publicJob(j));
    }
    r = m(/^\/api\/jobs\/([a-f0-9]+)\/retry$/);
    if (r && POST) {
      const j = findJob(r[1]);
      if (!publicJob(j).canRetry) throw new HttpError(409, 'Only failed or cancelled jobs can be retried');
      if (!j.storyboard && !hasClaude()) throw new HttpError(503, 'Writing a script uses Claude: set ANTHROPIC_API_KEY and restart.');
      Object.assign(j, { status: 'queued', detail: 'Waiting for its turn', progress: 0, error: null, attempts: (j.attempts || 1) + 1, finished: null });
      const t = j.topicId && studio.data.topics.find((x) => x.id === j.topicId);
      if (t && t.status === 'idea') t.status = 'queued';
      studio.log('job', `Retrying (attempt ${j.attempts}): ${j.topic || j.storyboard?.title || 'a video'}`, { job: j.id });
      studio.save();
      setImmediate(pump);
      return json(res, 200, publicJob(j));
    }
    r = m(/^\/api\/jobs\/([a-f0-9]+)$/);
    if (r && req.method === 'DELETE') {
      const j = findJob(r[1]);
      if (ACTIVE.includes(j.status)) throw new HttpError(409, 'Cancel it first');
      jobs.splice(jobs.indexOf(j), 1);
      studio.save();
      return json(res, 200, { ok: true });
    }

    // videos and review
    if (GET && p === '/api/videos') return json(res, 200, videoList());
    r = m(/^\/api\/videos\/([^/]+)$/);
    if (r && safe(r[1])) {
      if (req.method === 'DELETE') {
        const title = readJson(path.join(output, r[1], 'upload.json'), {}).title || r[1];
        fs.rmSync(path.join(output, r[1]), { recursive: true, force: true });
        studio.data.slots = studio.data.slots.filter((s) => s.folder !== r[1] || s.status === 'published');
        studio.log('deleted', `Deleted: ${title}`);
        studio.save();
        return json(res, 200, { ok: true });
      }
      if (req.method === 'PATCH') return json(res, 200, studio.editMetadata(r[1], await readBody(req), reviewer));
    }
    r = m(/^\/api\/videos\/([^/]+)\/review$/);
    if (r && safe(r[1])) {
      if (GET) return json(res, 200, reviewPackage(r[1]));
      if (POST) return json(res, 200, studio.decide(r[1], await readBody(req), reviewer));
    }
    r = m(/^\/api\/videos\/([^/]+)\/regenerate$/);
    if (r && POST && safe(r[1])) {
      const dir = path.join(output, r[1]);
      const body = await readBody(req);
      let story = body.storyboard || readJson(path.join(dir, 'storyboard.json'));
      if (!story) throw new HttpError(404, 'No such video');
      if (typeof story === 'string') story = JSON.parse(story);
      const rewrite = !!body.rewrite;
      if (rewrite && !hasClaude()) throw new HttpError(503, 'Rewriting the script uses Claude: set ANTHROPIC_API_KEY and restart.');
      if (!rewrite) checkStoryboard(story);
      const rv = studio.review(r[1]);
      rv.status = 'changes requested';
      rv.approval = null;
      rv.history.push({ at: Date.now(), action: 'regenerate', reason: String(body.reason || (rewrite ? 'New script' : 'Remade')).slice(0, 500), reviewer });
      const job = newJob({
        kind: 'video', topic: story.topic || story.title, notes: String(body.notes || body.reason || '').slice(0, 1000),
        storyboard: rewrite ? undefined : story, regenerateOf: r[1], voice: voices[body.voice] ? body.voice : '',
      });
      return json(res, 200, { job: publicJob(job) });
    }

    // schedule and publishing
    if (GET && p === '/api/schedule') {
      const videos = videoList();
      return json(res, 200, {
        times: studio.channel.scheduleTimes,
        slots: studio.data.slots.map((s) => ({ ...s, ...studio.slotState(s), title: videos.find((v) => v.folder === s.folder)?.title || s.folder })),
      });
    }
    if (POST && p === '/api/schedule') return json(res, 200, studio.addSlot(await readBody(req)));
    r = m(/^\/api\/schedule\/([a-f0-9]+)$/);
    if (r && req.method === 'DELETE') { studio.removeSlot(r[1]); return json(res, 200, { ok: true }); }
    r = m(/^\/api\/schedule\/([a-f0-9]+)\/publish$/);
    if (r && POST) return json(res, 200, studio.publish(r[1]));
    if (GET && p === '/api/published') {
      return json(res, 200, { records: studio.data.published, connected: false, note: 'No platform is connected yet, so nothing has been published from here.' });
    }
    if (GET && p === '/api/analytics') {
      return json(res, 200, { available: false, updated: null, metrics: [], note: 'Analytics come from the YouTube and TikTok APIs once the channel is connected. Nothing is connected yet, so there are no numbers to show.' });
    }

    // files
    r = m(/^\/files\/([^/]+)\/([^/]+)$/);
    if (r && GET && safe(r[1]) && safe(r[2])) {
      const f = path.join(output, r[1], r[2]);
      if (fs.existsSync(f)) return sendFile(req, res, f, url.searchParams.has('download'));
    }
    json(res, 404, { error: 'Not found' });
  }

  const server = http.createServer(async (req, res) => {
    let user = '';
    try {
      if (password) {
        const auth = (req.headers.authorization || '').split(' ')[1] || '';
        const [name, ...rest] = Buffer.from(auth, 'base64').toString().split(':');
        const pass = rest.join(':');
        const ok = pass.length === password.length && crypto.timingSafeEqual(Buffer.from(pass), Buffer.from(password));
        if (!ok) { res.writeHead(401, { 'www-authenticate': 'Basic realm="Andromeda Shorts"' }); return res.end('Password needed'); }
        user = name.slice(0, 60);
      }
      await route(req, res, new URL(req.url, 'http://x'), user);
    } catch (e) {
      const code = e.code >= 400 && e.code < 600 ? e.code : 400;
      const { code: _c, ...extra } = e instanceof HttpError ? e : {};
      if (!res.headersSent) json(res, code, { error: e.message, ...extra });
      else res.end();
    }
  });
  server.studio = studio;
  server.jobs = jobs;
  return server;
}

// Run directly: start listening.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const PORT = +process.env.PORT || 8093;
  const HOST = process.env.HOST || '127.0.0.1';
  const PASSWORD = process.env.SHORTS_PASSWORD || '';
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
  if (!loopback && !PASSWORD) {
    console.error('HOST is not this device only: set SHORTS_PASSWORD too, so nobody else can use your API key.');
    process.exit(1);
  }
  createApp({ password: PASSWORD }).listen(PORT, HOST, () => {
    console.log(`Andromeda Shorts ${VERSION}: open http://${loopback ? 'localhost' : HOST}:${PORT}`);
    if (!hasFfmpeg()) console.log('ffmpeg is missing: on Termux run `pkg install ffmpeg`.');
  });
}
