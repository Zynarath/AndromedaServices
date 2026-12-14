// The production studio's records and rules: the channel, topics, production jobs, the review
// and approval of each finished video, the publishing schedule and recent activity.
// Saved in data/studio.json (SHORTS_DATA to move it), so they survive a restart.
//
// The approval gate lives here, on the server: a video can only be published when it has an
// approval for the exact version that would go out (the hashes of the video, thumbnail,
// storyboard and publishing details). Any change makes a new version, so the old approval no
// longer counts and the video is back in review.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { FFMPEG } from './ffmpeg.js';
import { checkStoryboard } from './storyboard.js';
import { castReport, getCharacter } from './cast.js';

export const PLATFORMS = { youtube: 'YouTube Shorts', tiktok: 'TikTok' };

// Production job states, in order. "researching" is when Claude searches the web for sources
// before writing (only for topics written by Claude).
export const JOB_STATES = ['queued', 'researching', 'scripting', 'rendering', 'quality check', 'awaiting review',
  'approved', 'scheduled', 'publishing', 'published', 'failed', 'cancelled'];

export const REVIEW_ACTIONS = ['approve', 'request_changes', 'reject', 'defer'];

export function defaultChannel() {
  return {
    name: 'History With Jake',
    // the preferred handle; whether it is free on each platform has to be checked by hand
    handle: '@HistoryWithJake',
    niche: 'Entertaining, research-backed history told through cinematic stories, hosted by Jake',
    host: 'jake',
    research: true,
    voice: '',
    notes: '',
    targetDuration: 60,
    scheduleTimes: ['12:00', '18:00'],
    destinations: ['youtube', 'tiktok'],
    reviewer: 'Owner',
    aiDisclosure: true,
  };
}

export class HttpError extends Error {
  constructor(code, message, extra = {}) { super(message); this.code = code; Object.assign(this, extra); }
}

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const id = () => crypto.randomBytes(6).toString('hex');

// ---------- content versions ----------

const fileHashes = new Map(); // path -> { key, hash }
function hashFile(file) {
  if (!fs.existsSync(file)) return null;
  const st = fs.statSync(file);
  const key = `${st.size}:${st.mtimeMs}`;
  const c = fileHashes.get(file);
  if (c && c.key === key) return c.hash;
  const hash = sha(fs.readFileSync(file));
  fileHashes.set(file, { key, hash });
  return hash;
}

export function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

/** The publishing details that are part of an approval. */
export function metadataOf(upload, channel = defaultChannel()) {
  return {
    title: String(upload?.title || ''),
    description: String(upload?.description || ''),
    tags: Array.isArray(upload?.tags) ? upload.tags.map(String) : [],
    hashtags: Array.isArray(upload?.hashtags) ? upload.hashtags.map(String) : [],
    destinations: Array.isArray(upload?.destinations) ? upload.destinations.filter((d) => PLATFORMS[d]) : [...channel.destinations],
  };
}

/** The exact version of a finished video: one id made from the hashes of everything that would be published. */
export function contentVersion(dir, channel) {
  const upload = readJson(path.join(dir, 'upload.json'), {});
  const hashes = {
    video: hashFile(path.join(dir, 'video.mp4')),
    thumbnail: hashFile(path.join(dir, 'thumbnail.png')),
    storyboard: hashFile(path.join(dir, 'storyboard.json')),
    metadata: sha(JSON.stringify(metadataOf(upload, channel))),
  };
  return { id: sha(JSON.stringify(hashes)).slice(0, 16), hashes };
}

// ---------- automated checks ----------

function probe(file) {
  const ffprobe = process.env.FFPROBE || (FFMPEG === 'ffmpeg' ? 'ffprobe' : FFMPEG.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1'));
  try {
    const r = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height:format=duration', '-of', 'json', file], { encoding: 'utf8' });
    if (r.status !== 0) return r.error ? null : { error: (r.stderr || 'unreadable').trim().slice(0, 200) };
    return JSON.parse(r.stdout);
  } catch { return null; }
}

function pngSize(file) {
  try {
    const b = fs.readFileSync(file).subarray(0, 24);
    if (b.toString('latin1', 1, 4) !== 'PNG') return null;
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  } catch { return null; }
}

/** Checks a finished video. Each check: { id, label, status: pass | warn | fail, detail }. */
export function qualityCheck(dir, channel = defaultChannel()) {
  const checks = [];
  const add = (cid, label, status, detail) => checks.push({ id: cid, label, status, detail });
  const upload = readJson(path.join(dir, 'upload.json'));
  const story = readJson(path.join(dir, 'storyboard.json'));
  const video = path.join(dir, 'video.mp4');

  if (!fs.existsSync(video) || !fs.statSync(video).size) {
    add('render', 'Render complete', 'fail', 'video.mp4 is missing');
  } else {
    const info = probe(video);
    if (!info) {
      add('render', 'Render complete', 'warn', 'The video exists, but ffprobe is not installed to inspect it');
      add('audio', 'Audio present', 'warn', 'Not inspected (no ffprobe)');
      add('format', 'Duration and format', upload?.duration ? 'warn' : 'fail', upload?.duration ? `${upload.duration} s by the render log; size not inspected` : 'Unknown');
    } else if (info.error) {
      add('render', 'Render complete', 'fail', `The video can't be read: ${info.error}`);
    } else {
      const v = info.streams?.find((s) => s.codec_type === 'video');
      const a = info.streams?.find((s) => s.codec_type === 'audio');
      add('render', 'Render complete', v ? 'pass' : 'fail', v ? `${v.codec_name}, ${v.width}×${v.height}` : 'No video stream');
      add('audio', 'Audio present', a ? 'pass' : 'fail', a ? a.codec_name : 'No sound track');
      const dur = +info.format?.duration || 0;
      const tall = v && v.width === 1080 && v.height === 1920;
      const target = +channel.targetDuration || 60;
      if (!tall || dur < 5 || dur > 180) add('format', 'Duration and format', 'fail', `${dur.toFixed(1)} s, ${v ? `${v.width}×${v.height}` : '?'}: Shorts need 9:16 and at most 3 minutes`);
      else if (Math.abs(dur - target) > target * 0.5) add('format', 'Duration and format', 'warn', `${dur.toFixed(1)} s, far from the channel's ${target} s target`);
      else add('format', 'Duration and format', 'pass', `${dur.toFixed(1)} s, 1080×1920`);
    }
  }

  const scenes = Array.isArray(story?.scenes) ? story.scenes : [];
  // a dialogue scene's captions come from its spoken lines
  const narrated = scenes.filter((s) => String(s.narration || '').trim() || (Array.isArray(s.beats) && s.beats.some((b) => String(b.text || '').trim()))).length;
  add('captions', 'Captions present', scenes.length && narrated === scenes.length ? 'pass' : 'fail',
    scenes.length ? `Burned in from the spoken words of ${narrated}/${scenes.length} scenes` : 'No storyboard');

  const th = pngSize(path.join(dir, 'thumbnail.png'));
  add('thumbnail', 'Thumbnail', th ? (th.width * 16 === th.height * 9 ? 'pass' : 'warn') : 'fail', th ? `${th.width}×${th.height}` : 'thumbnail.png is missing');

  const meta = metadataOf(upload || {}, channel);
  const metaProblems = [];
  if (!meta.title) metaProblems.push('no title');
  else if (meta.title.length > 100) metaProblems.push('title over 100 characters (YouTube limit)');
  if (!meta.description) metaProblems.push('no description');
  else if (meta.description.length > 2200) metaProblems.push('description over 2200 characters (TikTok limit)');
  if (!meta.hashtags.length) metaProblems.push('no hashtags');
  add('metadata', 'Metadata complete', !upload ? 'fail' : metaProblems.length ? (meta.title ? 'warn' : 'fail') : 'pass',
    !upload ? 'upload.json is missing' : metaProblems.length ? metaProblems.join(', ') : `${meta.tags.length} tags, ${meta.hashtags.length} hashtags`);

  const sources = (upload?.sources?.length ? upload.sources : story?.sources) || [];
  const researched = Array.isArray(story?.research?.sources) ? story.research.sources.length : 0;
  add('sources', 'Sources attached', sources.length || researched ? 'pass' : 'warn',
    sources.length || researched ? [researched ? `${researched} researched source(s)` : '', sources.length ? `${sources.length} source note(s)` : ''].filter(Boolean).join(', ') : 'No sources: check the facts yourself');

  add('destinations', 'Destination chosen', meta.destinations.length ? 'pass' : 'fail',
    meta.destinations.length ? meta.destinations.map((d) => PLATFORMS[d]).join(', ') : 'Pick at least one platform');

  add('disclosure', 'AI-content disclosure', channel.aiDisclosure ? 'pass' : 'warn',
    channel.aiDisclosure ? 'The AI-generated content label will be set when posting' : 'Turned off in channel settings: check each platform\'s rules');

  // characters, voices and dialogue (see cast.js): unknown speakers, missing voices, looks that
  // drift from the profile, unsourced facts and dramatized lines that are not labelled
  let report = [], dialogue = 0;
  try {
    const checked = checkStoryboard(story || {}).story;
    report = castReport(checked);
    dialogue = checked.scenes.reduce((n, sc) => n + (sc.beats || []).filter((b) => b.text).length, 0);
  } catch (e) { report = [{ level: 'fail', check: 'speakers', text: `The storyboard can't be read: ${e.message}` }]; }
  const group = (check, label, okText) => {
    const items = report.filter((r) => r.check === check);
    const status = items.some((r) => r.level === 'fail') ? 'fail' : items.length ? 'warn' : 'pass';
    add(check, label, status, items.length ? items.map((r) => r.text).slice(0, 8).join('; ') + (items.length > 8 ? ` (+${items.length - 8} more)` : '') : okText);
  };
  group('speakers', 'Speakers known', dialogue ? `${dialogue} line(s), every speaker is in the character library` : 'Narration only');
  group('voices', 'Voices mapped', dialogue ? 'Every speaker has a voice' : 'The narrator voice');
  group('continuity', 'Character continuity', 'Characters drawn from their profiles');
  group('dramatization', 'Dramatized lines labelled', dialogue ? 'Quotes are sourced and reconstructions are labelled' : 'No character dialogue');
  const srcIssues = report.filter((r) => r.check === 'sources' && !/^No research or sources/.test(r.text));
  if (srcIssues.length) {
    const c = checks.find((x) => x.id === 'sources');
    if (c) { c.status = c.status === 'pass' ? 'warn' : c.status; c.detail += `; ${srcIssues.map((r) => r.text).join('; ')}`; }
  }

  const notes = upload?.warnings || [];
  add('storyboard', 'Storyboard problems', notes.length ? 'warn' : 'pass', notes.length ? notes.join('; ') : 'None');

  return {
    checks,
    failures: checks.filter((c) => c.status === 'fail').length,
    warnings: checks.filter((c) => c.status === 'warn').length,
  };
}

// ---------- topics ----------

const STOP = new Set('the a an of and in on to how why what was were did is it its for from with by at as who when'.split(' '));
const IRREGULAR = { fell: 'fall', fallen: 'fall', lost: 'lose', won: 'win', began: 'begin', begun: 'begin', rose: 'rise', risen: 'rise',
  i: '1', ii: '2', iii: '3', one: '1', two: '2', three: '3', first: '1', second: '2' };
export function topicWords(s) {
  return new Set(String(s).toLowerCase().normalize('NFKD').replace(/\bww ?([12])\b/g, 'world war $1').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/)
    .filter((w) => w && !STOP.has(w)).map((w) => IRREGULAR[w] || (w.length > 4 ? w.replace(/(ing|ed)$/, '') : w).replace(/ies$/, 'y').replace(/(?<!s)s$/, '')));
}
export function similarity(a, b) {
  const x = topicWords(a), y = topicWords(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}

// ---------- schedule ----------

/** The next free publishing time from the channel's daily times (server's local time), at least 10 minutes away. */
export function nextSlotTime(times, taken, now = Date.now()) {
  const list = [...times].filter((t) => /^\d{1,2}:\d{2}$/.test(t)).sort();
  if (!list.length) return null;
  const busy = new Set(taken.map((t) => new Date(t).getTime()));
  for (let day = 0; day < 60; day++) {
    for (const t of list) {
      const [h, m] = t.split(':').map(Number);
      const d = new Date(now);
      d.setDate(d.getDate() + day);
      d.setHours(h, m, 0, 0);
      if (d.getTime() > now + 10 * 60e3 && !busy.has(d.getTime())) return d.toISOString();
    }
  }
  return null;
}

// ---------- the store ----------

export class Studio {
  constructor(file, outputDir) {
    this.file = file;
    this.output = outputDir;
    const d = readJson(file, {}) || {};
    this.data = {
      channel: { ...defaultChannel(), ...(d.channel || {}) },
      topics: d.topics || [],
      jobs: d.jobs || [],
      reviews: d.reviews || {},
      slots: d.slots || [],
      published: d.published || [],
      activity: d.activity || [],
    };
    // jobs that were running when the server stopped can't continue
    for (const j of this.data.jobs) {
      if (['scripting', 'researching', 'rendering', 'quality check'].includes(j.status)) {
        Object.assign(j, { status: 'failed', error: 'Interrupted: the server stopped while this was running', retryable: true, finished: Date.now() });
      }
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    fs.renameSync(tmp, this.file);
  }

  log(type, text, ref = null) {
    this.data.activity.unshift({ at: Date.now(), type, text, ref });
    this.data.activity.length = Math.min(this.data.activity.length, 300);
  }

  get channel() { return this.data.channel; }

  updateChannel(body) {
    const c = { ...this.data.channel };
    const str = (k, max) => { if (body[k] !== undefined) c[k] = String(body[k]).slice(0, max).trim(); };
    str('name', 60); str('niche', 300); str('voice', 60); str('notes', 1000); str('reviewer', 60); str('handle', 40); str('host', 41);
    if (!c.name) throw new HttpError(400, 'The channel needs a name');
    if (c.handle && !/^@?[A-Za-z0-9._]{2,30}$/.test(c.handle)) throw new HttpError(400, 'A handle uses letters, numbers, dots and underscores');
    if (c.handle && !c.handle.startsWith('@')) c.handle = '@' + c.handle;
    if (c.host && !getCharacter(c.host)) throw new HttpError(400, `No character "${c.host}" in the library`);
    if (body.research !== undefined) c.research = !!body.research;
    if (body.targetDuration !== undefined) {
      const n = Math.round(+body.targetDuration);
      if (!(n >= 15 && n <= 180)) throw new HttpError(400, 'Target duration: 15 to 180 seconds');
      c.targetDuration = n;
    }
    if (body.scheduleTimes !== undefined) {
      const times = (Array.isArray(body.scheduleTimes) ? body.scheduleTimes : String(body.scheduleTimes).split(/[,\s]+/))
        .map((t) => String(t).trim()).filter(Boolean);
      for (const t of times) if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(t)) throw new HttpError(400, `Not a time: ${t} (use 24-hour HH:MM)`);
      c.scheduleTimes = [...new Set(times.map((t) => t.padStart(5, '0')))].sort();
    }
    if (body.destinations !== undefined) {
      const d = (body.destinations || []).filter((x) => PLATFORMS[x]);
      if (!d.length) throw new HttpError(400, 'Pick at least one platform');
      c.destinations = d;
    }
    if (body.aiDisclosure !== undefined) c.aiDisclosure = !!body.aiDisclosure;
    this.data.channel = c;
    this.log('settings', 'Channel settings changed');
    this.save();
    return c;
  }

  // ----- topics -----

  /** Topics and recent videos that look like the same subject. */
  duplicates(title, { videos = [], except = null } = {}) {
    const found = [];
    for (const t of this.data.topics) {
      if (t.id === except || t.status === 'rejected') continue;
      const s = similarity(title, t.title);
      if (s >= 0.5) found.push({ kind: 'topic', id: t.id, title: t.title, status: t.status, score: +s.toFixed(2) });
    }
    const since = Date.now() - 120 * 864e5;
    for (const v of videos) {
      if ((v.made || 0) < since) continue;
      const s = Math.max(similarity(title, v.title), similarity(title, v.topic || ''));
      if (s >= 0.5) found.push({ kind: 'video', folder: v.folder, title: v.title, made: v.made, score: +s.toFixed(2) });
    }
    return found.sort((a, b) => b.score - a.score);
  }

  addTopic(body, { videos = [], source = 'manual' } = {}) {
    const title = String(body.title || '').trim().slice(0, 200);
    if (!title) throw new HttpError(400, 'Type a topic');
    const dups = this.duplicates(title, { videos });
    const override = String(body.overrideReason || '').trim().slice(0, 300);
    if (dups.length && !override) throw new HttpError(409, 'This looks like a topic you already have', { duplicates: dups });
    const t = {
      id: id(), title,
      rationale: String(body.rationale || '').trim().slice(0, 600),
      notes: String(body.notes || '').trim().slice(0, 1000),
      priority: Math.min(5, Math.max(1, Math.round(+body.priority || 3))),
      source, research: 'not researched', status: 'idea', added: Date.now(),
      duplicateOverride: dups.length ? { reason: override, of: dups.map((d) => d.title) } : null,
      history: [],
    };
    this.data.topics.unshift(t);
    this.log('topic', `Topic added: ${title}${source === 'suggested' ? ' (suggested)' : ''}`, { topic: t.id });
    this.save();
    return t;
  }

  topic(tid) {
    const t = this.data.topics.find((x) => x.id === tid);
    if (!t) throw new HttpError(404, 'No such topic');
    return t;
  }

  updateTopic(tid, body) {
    const t = this.topic(tid);
    if (body.priority !== undefined) t.priority = Math.min(5, Math.max(1, Math.round(+body.priority || 3)));
    if (body.notes !== undefined) t.notes = String(body.notes).slice(0, 1000);
    if (body.rationale !== undefined) t.rationale = String(body.rationale).slice(0, 600);
    const action = body.action;
    if (action) {
      const to = { defer: 'deferred', reject: 'rejected', restore: 'idea' }[action];
      if (!to) throw new HttpError(400, 'Unknown action');
      if (action === 'reject' && !String(body.reason || '').trim()) throw new HttpError(400, 'Say why it is rejected');
      t.status = to;
      t.history.push({ at: Date.now(), action, reason: String(body.reason || '').slice(0, 300) });
      this.log('topic', `Topic ${to === 'idea' ? 'restored' : to}: ${t.title}`, { topic: t.id });
    }
    this.save();
    return t;
  }

  deleteTopic(tid) {
    const t = this.topic(tid);
    this.data.topics = this.data.topics.filter((x) => x !== t);
    this.log('topic', `Topic removed: ${t.title}`);
    this.save();
  }

  // ----- reviews -----

  dirOf(folder) { return path.join(this.output, folder); }

  review(folder) {
    return this.data.reviews[folder] ||= { status: 'awaiting review', history: [], approval: null, created: Date.now() };
  }

  /** The review state of a finished video now, with the approval checked against its current version. */
  reviewState(folder) {
    const r = this.data.reviews[folder] || { status: 'awaiting review', history: [], approval: null };
    const version = contentVersion(this.dirOf(folder), this.channel);
    let status = r.status;
    let invalidated = false;
    if (status === 'approved' && r.approval?.version !== version.id) { status = 'awaiting review'; invalidated = true; }
    if (r.withdrawn && status === 'awaiting review') invalidated = true;
    return { status, invalidated, version, approval: status === 'approved' ? r.approval : null, history: r.history, lastApproval: r.approval };
  }

  decide(folder, body, reviewer) {
    const dir = this.dirOf(folder);
    if (!fs.existsSync(path.join(dir, 'upload.json'))) throw new HttpError(404, 'No such video');
    const action = body.action;
    if (!REVIEW_ACTIONS.includes(action)) throw new HttpError(400, 'Unknown review action');
    const reason = String(body.reason || '').trim().slice(0, 1000);
    const r = this.review(folder);
    const version = contentVersion(dir, this.channel);
    // approve only what the reviewer saw: the page sends the version it showed
    if (body.version && body.version !== version.id) throw new HttpError(409, 'The video changed since you opened it. Reload and review it again.');
    if (action === 'approve') {
      const qa = qualityCheck(dir, this.channel);
      if (qa.failures) throw new HttpError(409, `It can't be approved: ${qa.failures} check(s) failed`, { qa });
      if (qa.warnings && !body.acknowledgeWarnings) throw new HttpError(409, 'Tick that you have looked at the warnings first', { qa });
      r.status = 'approved';
      r.withdrawn = false;
      r.approval = { version: version.id, hashes: version.hashes, reviewer, at: Date.now(), warnings: qa.warnings };
    } else {
      if ((action === 'reject' || action === 'request_changes') && !reason) throw new HttpError(400, 'Write a reason');
      r.withdrawn = false;
      r.status = { request_changes: 'changes requested', reject: 'rejected', defer: 'deferred' }[action];
      r.approval = null;
    }
    r.history.push({ at: Date.now(), action, reason, reviewer, version: version.id });
    const title = readJson(path.join(dir, 'upload.json'), {}).title || folder;
    this.log(action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'review',
      `${{ approve: 'Approved', request_changes: 'Changes requested', reject: 'Rejected', defer: 'Deferred' }[action]}: ${title}${reason ? ` (${reason})` : ''}`, { folder });
    this.save();
    return this.reviewState(folder);
  }

  /** Edits the publishing details. Changes the version, so an earlier approval stops counting. */
  editMetadata(folder, body, reviewer) {
    const dir = this.dirOf(folder);
    const file = path.join(dir, 'upload.json');
    const upload = readJson(file);
    if (!upload) throw new HttpError(404, 'No such video');
    const before = this.reviewState(folder);
    if (body.title !== undefined) {
      upload.title = String(body.title).trim().slice(0, 150);
      if (!upload.title) throw new HttpError(400, 'The title can\'t be empty');
    }
    if (body.description !== undefined) upload.description = String(body.description).slice(0, 5000);
    const list = (v) => (Array.isArray(v) ? v : String(v).split(',')).map((x) => String(x).trim().replace(/^#/, '')).filter(Boolean).slice(0, 30);
    if (body.tags !== undefined) upload.tags = list(body.tags);
    if (body.hashtags !== undefined) upload.hashtags = list(body.hashtags);
    if (body.destinations !== undefined) upload.destinations = (body.destinations || []).filter((d) => PLATFORMS[d]);
    fs.writeFileSync(file, JSON.stringify(upload, null, 2));
    fs.writeFileSync(path.join(dir, 'upload.txt'),
      `TITLE\n${upload.title}\n\nDESCRIPTION\n${upload.description}\n\nTAGS\n${(upload.tags || []).join(', ')}\n`);
    const after = this.reviewState(folder);
    if (after.version.id !== before.version.id) {
      const r = this.review(folder);
      r.history.push({ at: Date.now(), action: 'edited', reason: 'Publishing details changed', reviewer, version: after.version.id });
      if (before.status === 'approved') {
        r.status = 'awaiting review';
        r.withdrawn = true;
        this.log('review', `Approval withdrawn, details changed: ${upload.title}`, { folder });
      }
      this.save();
    }
    return this.reviewState(folder);
  }

  /** Whether this exact video may be published now. The publishing worker must call this. */
  canPublish(folder) {
    const dir = this.dirOf(folder);
    if (!fs.existsSync(path.join(dir, 'video.mp4'))) return { ok: false, reason: 'The video is missing' };
    const st = this.reviewState(folder);
    if (st.status !== 'approved') {
      return { ok: false, reason: st.invalidated ? 'It changed after it was approved: review it again' : `Not approved (${st.status})`, state: st };
    }
    const qa = qualityCheck(dir, this.channel);
    if (qa.failures) return { ok: false, reason: 'A quality check fails now', state: st };
    return { ok: true, version: st.version.id, approval: st.approval };
  }

  // ----- schedule -----

  slotState(slot) {
    if (slot.status === 'published') return { state: 'published', publishable: false };
    if (!fs.existsSync(path.join(this.dirOf(slot.folder), 'upload.json'))) return { state: 'video deleted', publishable: false };
    const gate = this.canPublish(slot.folder);
    if (gate.ok) return { state: 'approved', publishable: true, version: gate.version };
    const st = this.reviewState(slot.folder).status;
    return { state: st === 'rejected' ? 'rejected' : 'awaiting approval', publishable: false, reason: gate.reason };
  }

  addSlot(body, now = Date.now()) {
    const folder = String(body.folder || '');
    const dir = this.dirOf(folder);
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(folder) || !fs.existsSync(path.join(dir, 'upload.json'))) throw new HttpError(404, 'No such video');
    const meta = metadataOf(readJson(path.join(dir, 'upload.json'), {}), this.channel);
    const destinations = (body.destination ? [body.destination] : meta.destinations).filter((d) => PLATFORMS[d]);
    if (!destinations.length) throw new HttpError(400, 'Pick a platform');
    let at = body.at ? new Date(body.at) : null;
    if (at && isNaN(at)) throw new HttpError(400, 'Not a date');
    if (at && at.getTime() < now) throw new HttpError(400, 'That time has passed');
    const made = [];
    for (const d of destinations) {
      if (this.data.slots.some((s) => s.folder === folder && s.destination === d && s.status !== 'published')) continue;
      const when = at ? at.toISOString() : nextSlotTime(this.channel.scheduleTimes, this.data.slots.filter((s) => s.destination === d).map((s) => s.at), now);
      if (!when) throw new HttpError(400, 'Set publishing times in the channel settings first');
      const slot = { id: id(), folder, destination: d, at: when, created: Date.now(), status: 'planned' };
      this.data.slots.push(slot);
      made.push(slot);
    }
    if (!made.length) throw new HttpError(409, 'It is already on the schedule');
    this.data.slots.sort((a, b) => a.at.localeCompare(b.at));
    this.log('schedule', `Scheduled: ${meta.title} → ${made.map((s) => `${PLATFORMS[s.destination]} ${new Date(s.at).toLocaleString()}`).join(', ')}`, { folder });
    this.save();
    return made;
  }

  removeSlot(sid) {
    const s = this.data.slots.find((x) => x.id === sid);
    if (!s) throw new HttpError(404, 'No such slot');
    this.data.slots = this.data.slots.filter((x) => x !== s);
    this.log('schedule', `Removed from the schedule: ${s.folder} (${PLATFORMS[s.destination]})`);
    this.save();
  }

  /**
   * Publishes a scheduled slot. Checks the approval first, every time; a slot that was already
   * published for this exact version is returned as it is (never posted twice). No platform is
   * connected yet, so an approved slot gets a clear "not connected" answer instead of a post.
   */
  publish(sid, adapters = {}) {
    const s = this.data.slots.find((x) => x.id === sid);
    if (!s) throw new HttpError(404, 'No such slot');
    const gate = this.canPublish(s.folder);
    const key = `${s.id}:${gate.version || ''}`;
    const done = this.data.published.find((p) => p.key === key);
    if (done) return done;
    if (!gate.ok) throw new HttpError(409, `Blocked: ${gate.reason}`);
    const adapter = adapters[s.destination];
    if (!adapter) throw new HttpError(501, `${PLATFORMS[s.destination]} is not connected: publishing through its official API isn't built yet. Post it yourself for now (download it, or use the Android app).`);
    throw new HttpError(501, 'Publishing adapters are not built yet');
  }
}
