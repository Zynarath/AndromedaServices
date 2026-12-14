// The web app: open http://localhost:8093 on the phone or PC running this, type a topic and
// get a finished video with its thumbnail, title and description.
//   PORT (default 8093), HOST (default 127.0.0.1: only this device).
//   To use it from other devices set HOST=0.0.0.0 and SHORTS_PASSWORD.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { makeVideo, OUTPUT, ROOT } from './pipeline.js';
import { hasFfmpeg } from './ffmpeg.js';
import { voices, DEFAULT_VOICE } from './voice.js';
import { checkStoryboard } from './storyboard.js';

const PORT = +process.env.PORT || 8093;
const HOST = process.env.HOST || '127.0.0.1';
const PASSWORD = process.env.SHORTS_PASSWORD || '';
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const loopback = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
if (!loopback && !PASSWORD) {
  console.error('HOST is not this device only: set SHORTS_PASSWORD too, so nobody else can use your API key.');
  process.exit(1);
}

const jobs = []; // newest first
let running = false;

function newJob(kind, params) {
  const job = { id: crypto.randomBytes(6).toString('hex'), kind, params, status: 'queued', step: '', detail: 'Waiting', progress: 0, created: Date.now(), log: [] };
  jobs.unshift(job);
  if (jobs.length > 50) jobs.pop();
  pump();
  return job;
}

async function pump() {
  if (running) return;
  const job = [...jobs].reverse().find((j) => j.status === 'queued');
  if (!job) return;
  running = true;
  job.status = 'running';
  try {
    let story = job.params.storyboard;
    if (!story) {
      job.step = 'write'; job.detail = 'Claude is writing the script';
      const { writeStoryboard } = await import('./writer.js');
      story = await writeStoryboard(job.params.topic, { notes: job.params.notes });
      job.storyboard = story;
      if (job.kind === 'write') { job.status = 'written'; job.detail = 'Script ready'; return; }
    }
    if (job.params.voice) story.voice = job.params.voice;
    job.storyboard = story;
    const res = await makeVideo(story, { onStep: (s) => { job.step = s.step; job.detail = s.detail; job.progress = s.progress; } });
    job.status = 'done';
    job.folder = path.basename(res.dir);
    job.warnings = res.warnings;
  } catch (e) {
    job.status = 'failed';
    job.detail = e.message;
    console.error(e);
  } finally {
    running = false;
    setImmediate(pump);
  }
}

function listVideos() {
  if (!fs.existsSync(OUTPUT)) return [];
  return fs.readdirSync(OUTPUT, { withFileTypes: true }).filter((d) => d.isDirectory())
    .map((d) => {
      const f = path.join(OUTPUT, d.name, 'upload.json');
      if (!fs.existsSync(f)) return null;
      try { return { folder: d.name, ...JSON.parse(fs.readFileSync(f, 'utf8')), made: fs.statSync(f).mtimeMs }; } catch { return null; }
    })
    .filter(Boolean).sort((a, b) => b.made - a.made);
}

function examples() {
  const dir = path.join(ROOT, 'stories');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
    const s = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    return { file: f, title: s.title };
  });
}

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.mp4': 'video/mp4', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.wav': 'audio/wav', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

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
    req.on('data', (d) => { size += d.length; if (size > 2e6) { reject(new Error('Too big')); req.destroy(); } else parts.push(d); });
    req.on('end', () => { try { resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString()) : {}); } catch { reject(new Error('Bad JSON')); } });
  });
}

const safe = (name) => /^[a-z0-9][a-z0-9._-]*$/i.test(name) && !name.includes('..');

const server = http.createServer(async (req, res) => {
  try {
    if (PASSWORD) {
      const auth = (req.headers.authorization || '').split(' ')[1] || '';
      const pass = Buffer.from(auth, 'base64').toString().split(':').slice(1).join(':');
      const ok = pass.length === PASSWORD.length && crypto.timingSafeEqual(Buffer.from(pass), Buffer.from(PASSWORD));
      if (!ok) { res.writeHead(401, { 'www-authenticate': 'Basic realm="Andromeda Shorts"' }); return res.end('Password needed'); }
    }
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) return sendFile(req, res, path.join(ROOT, 'public', 'index.html'));
    if (req.method === 'GET' && p.startsWith('/static/')) {
      const name = p.slice(8);
      if (!safe(name)) return json(res, 404, { error: 'Not found' });
      const f = path.join(ROOT, 'public', name);
      return fs.existsSync(f) ? sendFile(req, res, f) : json(res, 404, { error: 'Not found' });
    }
    if (req.method === 'GET' && p === '/api/status') {
      return json(res, 200, {
        version: VERSION, ffmpeg: hasFfmpeg(), claude: !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
        voices, defaultVoice: DEFAULT_VOICE, examples: examples(),
      });
    }
    if (req.method === 'GET' && p === '/api/jobs') return json(res, 200, jobs.map(({ log, params, ...j }) => ({ ...j, topic: params.topic || params.storyboard?.title })));
    if (req.method === 'POST' && p === '/api/jobs') {
      const body = await readBody(req);
      let storyboard = body.storyboard;
      if (body.example) {
        if (!safe(body.example)) return json(res, 400, { error: 'Unknown example' });
        storyboard = JSON.parse(fs.readFileSync(path.join(ROOT, 'stories', body.example), 'utf8'));
      }
      if (storyboard) {
        if (typeof storyboard === 'string') storyboard = JSON.parse(storyboard);
        checkStoryboard(storyboard); // throws with a clear message
      } else if (!String(body.topic || '').trim()) {
        return json(res, 400, { error: 'Type a topic' });
      }
      const job = newJob(body.writeOnly ? 'write' : 'video', { topic: String(body.topic || '').slice(0, 300), notes: String(body.notes || '').slice(0, 1000), storyboard, voice: voices[body.voice] ? body.voice : undefined });
      return json(res, 200, { id: job.id });
    }
    const jm = /^\/api\/jobs\/([a-f0-9]+)$/.exec(p);
    if (req.method === 'GET' && jm) {
      const job = jobs.find((j) => j.id === jm[1]);
      return job ? json(res, 200, job) : json(res, 404, { error: 'Not found' });
    }
    if (req.method === 'GET' && p === '/api/videos') return json(res, 200, listVideos());
    const fm = /^\/files\/([^/]+)\/([^/]+)$/.exec(p);
    if (req.method === 'GET' && fm && safe(fm[1]) && safe(fm[2])) {
      const f = path.join(OUTPUT, fm[1], fm[2]);
      if (fs.existsSync(f)) return sendFile(req, res, f, url.searchParams.has('download'));
    }
    const dm = /^\/api\/videos\/([^/]+)$/.exec(p);
    if (req.method === 'DELETE' && dm && safe(dm[1])) {
      fs.rmSync(path.join(OUTPUT, dm[1]), { recursive: true, force: true });
      return json(res, 200, { ok: true });
    }
    json(res, 404, { error: 'Not found' });
  } catch (e) {
    json(res, 400, { error: e.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Andromeda Shorts ${VERSION}: open http://${loopback ? 'localhost' : HOST}:${PORT}`);
  if (!hasFfmpeg()) console.log('ffmpeg is missing: on Termux run `pkg install ffmpeg`.');
});
