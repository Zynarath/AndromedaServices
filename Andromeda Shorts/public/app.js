// Andromeda Shorts studio: the browser side. Every number and state here comes from the
// server (src/server.js); anything that isn't built yet says so instead of showing made-up data.

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const main = $('#main');

async function api(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { 'content-type': 'application/json' }, body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error || r.statusText), body, { status: r.status });
  return body;
}

// ---------- small helpers ----------

const ICONS = {
  overview: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
  topics: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/>',
  queue: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  review: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  schedule: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 10h18M8 2v4M16 2v4"/>',
  published: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>',
  analytics: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  make: '<path d="M12 5v14M5 12h14"/>',
};
const icon = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;

const SECTIONS = [
  { id: 'overview', label: 'Overview' },
  { id: 'topics', label: 'Ideas & Topics', short: 'Topics' },
  { id: 'queue', label: 'Production Queue', short: 'Queue' },
  { id: 'review', label: 'Review & Approval', short: 'Review' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'published', label: 'Published' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'settings', label: 'Channel Settings', short: 'Settings' },
];
const TITLES = { ...Object.fromEntries(SECTIONS.map((s) => [s.id, s.label])), make: 'New video' };

const TONE = {
  queued: '', idea: '', deferred: '', cancelled: '', planned: '', 'script ready': '', 'not researched': '',
  researching: 'active', scripting: 'active', rendering: 'active', 'quality check': 'active', publishing: 'active',
  'awaiting review': 'review', 'changes requested': 'review', 'awaiting approval': 'review', warn: 'review',
  approved: 'good', scheduled: 'good', published: 'good', made: 'good', pass: 'good',
  failed: 'bad', rejected: 'bad', fail: 'bad', 'video deleted': 'bad',
};
const LABEL = { 'awaiting approval': 'Awaiting approval · blocked', approved: 'Approved', idea: 'Idea', made: 'Video made', queued: 'Queued' };
const pill = (s, text) => `<span class="pill ${TONE[s] ?? ''}">${esc(text || LABEL[s] || s[0].toUpperCase() + s.slice(1))}</span>`;

function when(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
function ago(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return when(ts);
}
const fileUrl = (folder, f) => `/files/${enc(folder)}/${f}`;

let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

/** A dialog: confirm (no fields) or ask for a reason. Resolves with the text, true, or null if cancelled. */
function ask({ title, text = '', field = null, required = false, ok = 'OK', danger = false }) {
  const dlg = $('#dialog'), form = $('#dialogForm');
  form.innerHTML = `<h2>${esc(title)}</h2>${text ? `<p class="muted">${esc(text)}</p>` : ''}
    ${field ? `<label for="dlgField">${esc(field)}</label><textarea id="dlgField" ${required ? 'required' : ''}></textarea>` : ''}
    <div class="row end" style="margin-top:16px"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" value="ok">${esc(ok)}</button></div>`;
  return new Promise((resolve) => {
    dlg.onclose = () => resolve(dlg.returnValue === 'ok' ? (field ? $('#dlgField').value.trim() : true) : null);
    dlg.showModal();
    (field ? $('#dlgField') : form.querySelector('[value=ok]')).focus();
  });
}

async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); } catch {
    const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
  }
  if (btn) { const old = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => (btn.textContent = old), 1200); }
}

const empty = (title, text, action = '') => `<div class="empty"><h3>${esc(title)}</h3><p>${text}</p>${action}</div>`;
const failBox = (e) => `<div class="notice bad" role="alert">${esc(e.message || e)}</div>`;

// ---------- shell ----------

let status = { channel: {}, voices: {}, examples: [] };
let counts = {};

function navLink(s, { short = false } = {}) {
  const c = s.id === 'review' ? counts.awaitingReview : s.id === 'queue' ? counts.generating : 0;
  return `<li><a class="nav-link" href="#${s.id}" data-section="${s.id}">${icon(s.id)}<span>${esc(short ? s.short || s.label : s.label)}</span>${c ? `<span class="count ${s.id === 'review' ? 'attn' : ''}" aria-label="${c} ${s.id === 'review' ? 'awaiting review' : 'working'}">${c}</span>` : ''}</a></li>`;
}
function drawShell(active) {
  $('#railLinks').innerHTML = SECTIONS.map((s) => navLink(s)).join('');
  const bottom = ['overview', 'topics', 'queue', 'review'].map((id) => SECTIONS.find((s) => s.id === id));
  $('#bottomLinks').innerHTML = bottom.map((s) => navLink(s, { short: true })).join('')
    + `<li><button class="nav-link" type="button" id="moreBtn" style="background:none;border:0;width:100%;font-family:inherit;cursor:pointer" aria-haspopup="dialog">${icon('more')}<span>More</span></button></li>`;
  $('#drawerLinks').innerHTML = [{ id: 'make', label: 'New video' }, ...SECTIONS.filter((s) => !['overview', 'topics', 'queue', 'review'].includes(s.id))]
    .map((s) => `<li><a class="nav-link" href="#${s.id}" data-section="${s.id}">${icon(s.id)}<span>${esc(s.label)}</span></a></li>`).join('');
  document.querySelectorAll('.nav-link[data-section]').forEach((a) => {
    if (a.dataset.section === active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  if (['schedule', 'published', 'analytics', 'settings', 'make'].includes(active)) $('#moreBtn')?.setAttribute('aria-current', 'page');
  $('#moreBtn').onclick = () => { $('#drawer').hidden = false; $('#drawer a')?.focus(); };
  $('#channelPill').textContent = status.channel?.name ? `Channel: ${status.channel.name}` : '';
  const h = $('#healthPill');
  const problems = [!status.ffmpeg && 'ffmpeg missing', !status.claude && 'no Claude key'].filter(Boolean);
  h.className = `health ${!status.ffmpeg ? 'bad' : problems.length ? 'warn' : 'ok'}`;
  h.innerHTML = `<span class="htext">${esc(problems.length ? problems.join(', ') : 'Ready')}</span>`;
  h.setAttribute('aria-label', problems.length ? `Problems: ${problems.join(', ')}` : 'Ready');
  h.title = problems.length ? 'See Channel Settings' : 'ffmpeg and Claude are ready';
  $('#railFoot').textContent = `Version ${status.version || ''}`;
}
$('#drawerClose').onclick = () => { $('#drawer').hidden = true; };
$('#drawer').addEventListener('click', (e) => { if (e.target.id === 'drawer' || e.target.closest('a')) $('#drawer').hidden = true; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#drawer').hidden = true; });
document.addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g) location.hash = g.dataset.go; });

async function loadStatus() {
  status = await api('/api/status');
  try { counts = (await api('/api/overview')).counts; } catch { /* shown on the page */ }
}

// ---------- router ----------

let timer = null;
let renderId = 0;
function poll(fn, ms) { clearTimeout(timer); timer = setTimeout(fn, ms); }

async function route() {
  clearTimeout(timer);
  const [section, ...rest] = (location.hash.slice(1) || 'overview').split('/');
  const view = VIEWS[section] ? section : 'overview';
  const id = ++renderId;
  drawShell(view);
  $('#pageTitle').textContent = TITLES[view];
  document.title = `${TITLES[view]} · Andromeda Shorts`;
  main.innerHTML = '<p class="skeleton">Loading…</p>';
  try {
    await VIEWS[view](rest.map(decodeURIComponent), () => id === renderId);
  } catch (e) {
    if (id === renderId) main.innerHTML = failBox(e);
  }
}
window.addEventListener('hashchange', () => { route(); main.focus({ preventScroll: true }); window.scrollTo(0, 0); });

// ---------- views ----------

const VIEWS = {};

VIEWS.overview = async (_, current) => {
  const o = await api('/api/overview');
  if (!current()) return;
  counts = o.counts;
  drawShell('overview');
  const c = o.counts;
  const notices = [];
  if (!o.health.ffmpeg) notices.push('<div class="notice bad">ffmpeg is not installed on the device running this, so no videos can be made. Termux: <code>pkg install ffmpeg</code>; Windows: <code>winget install ffmpeg</code>. Then restart.</div>');
  if (!o.health.claude) notices.push('<div class="notice">No Anthropic API key: new topics can\'t be scripted or suggested. Set <code>ANTHROPIC_API_KEY</code> and restart. Example scripts and your own scripts still work.</div>');
  const stat = (n, l, href) => `<a class="stat" href="#${href}"><div class="n">${n}</div><div class="l">${l}</div></a>`;
  main.innerHTML = `<div class="stack">
    ${notices.join('')}
    <div class="stats">
      ${stat(c.topics, 'Topic ideas', 'topics')}
      ${stat(c.generating, 'Generating', 'queue')}
      ${stat(c.awaitingReview, 'Awaiting approval', 'review')}
      ${stat(`${c.approved}<span class="muted small"> / ${c.scheduled} slots</span>`, 'Approved / scheduled', 'schedule')}
      ${stat(c.publishedThisWeek, 'Published this week', 'published')}
    </div>
    <section class="card" aria-labelledby="pipeH">
      <div class="card-head"><h2 id="pipeH">Production pipeline</h2><span class="muted small">Idea → Research → Script → Render → Review → Approved → Published</span></div>
      <div class="pipeline">${o.pipeline.map((p) => `<div class="stage"><div class="l">${esc(p.stage)}</div><div class="n">${p.count ?? '—'}</div>${p.note ? `<div class="note">${esc(p.note)}</div>` : ''}</div>`).join('')}</div>
    </section>
    <div class="grid cols-2">
      <section class="card" aria-labelledby="revH">
        <div class="card-head"><h2 id="revH">Waiting for your review</h2><a href="#review" class="small">All reviews</a></div>
        ${o.review.length ? `<ul class="list">${o.review.map((v) => `<li class="media-row">
          <img class="thumb" src="${fileUrl(v.folder, 'thumbnail.png')}" alt="" loading="lazy">
          <div class="body"><div class="title-line">${esc(v.title)}</div>
            <div class="small muted">${v.duration} s · made ${ago(v.made)}</div>
            <div class="row" style="margin-top:6px">${v.invalidated ? pill('changes requested', 'Changed after approval') : ''}
              ${v.qa.failures ? pill('fail', `${v.qa.failures} failed check${v.qa.failures > 1 ? 's' : ''}`) : ''}
              ${v.qa.warnings ? pill('warn', `${v.qa.warnings} warning${v.qa.warnings > 1 ? 's' : ''}`) : ''}
              ${!v.qa.failures && !v.qa.warnings ? pill('pass', 'All checks pass') : ''}</div></div>
          <a class="btn small primary" href="#review/${enc(v.folder)}">Review</a></li>`).join('')}</ul>`
          : empty('Nothing to review', 'Finished videos land here. None of them can be published until you approve them.')}
      </section>
      <section class="card" aria-labelledby="upH">
        <div class="card-head"><h2 id="upH">Upcoming schedule</h2><a href="#schedule" class="small">Schedule</a></div>
        ${o.upcoming.length ? `<ul class="list">${o.upcoming.map((s) => `<li class="between"><div><div class="title-line">${esc(s.title)}</div>
          <div class="small muted">${when(s.at)} · ${esc(status.platforms?.[s.destination] || s.destination)}</div></div>${pill(s.state)}</li>`).join('')}</ul>`
          : empty('No slots yet', 'Put a reviewed video on the schedule from its review page. Only approved videos can be published.')}
      </section>
    </div>
    <div class="grid cols-2">
      <section class="card" aria-labelledby="actH">
        <div class="card-head"><h2 id="actH">Recent activity</h2></div>
        ${o.activity.length ? `<ul class="list">${o.activity.map((a) => `<li class="between small"><span>${esc(a.text)}</span><span class="faint">${ago(a.at)}</span></li>`).join('')}</ul>`
          : empty('No activity yet', 'Topics, production, approvals and publishing will be listed here.')}
      </section>
      <section class="card" aria-labelledby="hH">
        <div class="card-head"><h2 id="hH">Channel health</h2><a href="#settings" class="small">Settings</a></div>
        <ul class="list">
          <li class="between"><span>Video renderer (ffmpeg)</span>${o.health.ffmpeg ? pill('pass', 'Ready') : pill('fail', 'Missing')}</li>
          <li class="between"><span>Script writer (Claude API key)</span>${o.health.claude ? pill('pass', 'Ready') : pill('warn', 'No key')}</li>
          ${Object.values(o.health.platforms).map((p) => `<li class="between"><span>${esc(p.name)}</span>${pill('', 'Not connected')}</li>`).join('')}
        </ul>
        <p class="small faint" style="margin-bottom:0">Publishing through the official YouTube and TikTok APIs isn't built yet: post approved videos yourself (download them, or use the Android app).</p>
      </section>
    </div></div>`;
  poll(route, c.generating ? 4000 : 15000);
};

// ----- new video (the original make flow) -----

VIEWS.make = async ([jobId]) => {
  const ch = status.channel || {};
  const voiceOptions = Object.entries(status.voices).map(([k, v]) => `<option value="${k}" ${k === (ch.voice || status.defaultVoice) ? 'selected' : ''}>${esc(v)}</option>`).join('');
  main.innerHTML = `<div class="stack" style="max-width:820px">
    ${!status.claude ? '<div class="notice">No Anthropic API key, so new topics can\'t be scripted. The example scripts and your own scripts below still work.</div>' : ''}
    <section class="card" aria-labelledby="newH">
      <h2 id="newH">From a topic</h2>
      <label for="topic">Topic</label>
      <input type="text" id="topic" placeholder="e.g. Why Rome fell, The Cuban Missile Crisis" autocomplete="off">
      <div id="dupWarn"></div>
      <label for="notes">Notes for the writer (angle, jokes, things to include)</label>
      <textarea id="notes" placeholder="Optional"></textarea>
      <label for="voice">Voice</label>
      <select id="voice">${voiceOptions}</select>
      <div class="row" style="margin-top:14px">
        <button class="btn primary" id="make" type="button">Write and make</button>
        <button class="btn" id="writeOnly" type="button">Write the script only</button>
      </div>
      <p class="small faint">Writing uses Claude on the device running this (about 5–10 cents a script). Making the video is free: about 3–6 minutes on a PC. Every video goes to Review & Approval before it can be published.</p>
    </section>
    <section class="card" aria-labelledby="exH">
      <h2 id="exH">Ready-made scripts</h2>
      <div class="row" style="margin-top:10px">${status.examples.map((e) => `<button class="btn small" type="button" data-ex="${esc(e.file)}">Make: ${esc(e.title)}</button>`).join('')}</div>
    </section>
    <section class="card" aria-labelledby="edH">
      <h2 id="edH">Script editor</h2>
      <p class="small muted">Paste or edit a storyboard (narration, colours, arrows, speech bubbles), then make it. Scripts written with “Write the script only” open here.</p>
      <label for="editor" class="sr">Storyboard JSON</label>
      <textarea class="code" id="editor" spellcheck="false" placeholder="{ &quot;title&quot;: …, &quot;scenes&quot;: [ … ] }"></textarea>
      <div class="row" style="margin-top:10px"><button class="btn primary" id="makeEdited" type="button">Make this video</button></div>
    </section></div>`;
  if (jobId) {
    try { const j = await api('/api/jobs/' + enc(jobId)); if (j.storyboard) { $('#editor').value = JSON.stringify(j.storyboard, null, 2); $('#editor').focus(); } } catch (e) { toast(e.message); }
  }
  const start = async (body) => {
    try { await api('/api/jobs', { method: 'POST', body }); toast('Added to the production queue'); location.hash = 'queue'; } catch (e) { toast(e.message); }
  };
  $('#make').onclick = () => start({ topic: $('#topic').value, notes: $('#notes').value, voice: $('#voice').value });
  $('#writeOnly').onclick = () => start({ topic: $('#topic').value, notes: $('#notes').value, voice: $('#voice').value, writeOnly: true });
  main.querySelectorAll('[data-ex]').forEach((b) => (b.onclick = () => start({ example: b.dataset.ex, voice: $('#voice').value })));
  $('#makeEdited').onclick = () => {
    let sb; try { sb = JSON.parse($('#editor').value); } catch (e) { return toast('That isn\'t valid JSON: ' + e.message); }
    start({ storyboard: sb, voice: $('#voice').value });
  };
  dupCheck($('#topic'), $('#dupWarn'));
};

function dupCheck(input, out) {
  let t;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      const v = input.value.trim();
      if (v.length < 4) { out.innerHTML = ''; return; }
      const { duplicates } = await api('/api/topics/check?title=' + enc(v)).catch(() => ({ duplicates: [] }));
      out.innerHTML = duplicates.length ? `<div class="notice" style="margin-top:8px">Looks like something you already have: ${duplicates.slice(0, 3).map((d) => `<b>${esc(d.title)}</b> (${d.kind === 'video' ? 'video, ' + ago(d.made) : esc(d.status)})`).join(', ')}</div>` : '';
    }, 350);
  });
}

// ----- ideas & topics -----

let topicFilter = 'idea';
VIEWS.topics = async () => {
  const topics = await api('/api/topics');
  const filters = [['idea', 'Ideas'], ['queued', 'In production'], ['made', 'Made'], ['deferred', 'Deferred'], ['rejected', 'Rejected'], ['all', 'All']];
  const shown = topics.filter((t) => topicFilter === 'all' || t.status === topicFilter).sort((a, b) => (topicFilter === 'idea' ? b.priority - a.priority : 0) || b.added - a.added);
  main.innerHTML = `<div class="stack">
    <section class="card" aria-labelledby="addH">
      <div class="card-head"><h2 id="addH">Add a topic</h2>
        <button class="btn" id="discover" type="button" ${status.claude ? '' : 'disabled aria-describedby="discNote"'}>Discover topics</button></div>
      ${status.claude ? '' : '<p class="small muted" id="discNote">Discover topics uses Claude: set ANTHROPIC_API_KEY on the device running this.</p>'}
      <form id="addForm">
        <label for="tTitle">Topic</label><input type="text" id="tTitle" required maxlength="200" placeholder="e.g. How Napoleon lost Russia" autocomplete="off">
        <div id="tDup"></div>
        <div class="grid cols-2" style="gap:12px">
          <div><label for="tWhy">Why it would work (optional)</label><input type="text" id="tWhy" maxlength="600"></div>
          <div><label for="tPri">Priority</label><select id="tPri"><option value="5">5 · highest</option><option value="4">4</option><option value="3" selected>3</option><option value="2">2</option><option value="1">1 · lowest</option></select></div>
        </div>
        <label for="tNotes">Notes for the writer (optional)</label><input type="text" id="tNotes" maxlength="1000">
        <div class="row" style="margin-top:12px"><button class="btn primary" type="submit">Add topic</button></div>
      </form>
    </section>
    <section class="card" aria-labelledby="listH">
      <h2 id="listH" class="sr">Topics</h2>
      <div class="tabs" role="group" aria-label="Show">${filters.map(([k, l]) => `<button class="tab" type="button" data-f="${k}" aria-pressed="${k === topicFilter}">${l} (${k === 'all' ? topics.length : topics.filter((t) => t.status === k).length})</button>`).join('')}</div>
      ${shown.length ? `<ul class="list">${shown.map(topicRow).join('')}</ul>` : empty('No topics here', topicFilter === 'idea' ? 'Add a topic above, or let Claude suggest some with Discover topics. Suggestions are ideas only: nothing is researched until a script is written with sources.' : 'Nothing in this list.')}
    </section></div>`;
  dupCheck($('#tTitle'), $('#tDup'));
  main.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { topicFilter = b.dataset.f; route(); }));
  $('#addForm').onsubmit = async (e) => {
    e.preventDefault();
    const body = { title: $('#tTitle').value, rationale: $('#tWhy').value, priority: $('#tPri').value, notes: $('#tNotes').value };
    try { await api('/api/topics', { method: 'POST', body }); }
    catch (err) {
      if (err.status !== 409) return toast(err.message);
      const reason = await ask({ title: 'Add it anyway?', text: `It looks like: ${err.duplicates.slice(0, 3).map((d) => d.title).join('; ')}`, field: 'Why is this one different?', required: true, ok: 'Add anyway' });
      if (!reason) return;
      try { await api('/api/topics', { method: 'POST', body: { ...body, overrideReason: reason } }); } catch (e2) { return toast(e2.message); }
    }
    toast('Topic added'); topicFilter = 'idea'; route();
  };
  $('#discover').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Asking Claude…';
    try {
      const r = await api('/api/topics/discover', { method: 'POST', body: {} });
      toast(`${r.added.length} topic(s) suggested${r.skipped.length ? `, ${r.skipped.length} skipped as duplicates` : ''}`);
      topicFilter = 'idea'; route();
    } catch (err) { toast(err.message); e.target.disabled = false; e.target.textContent = 'Discover topics'; }
  };
  main.querySelector('.list')?.addEventListener('click', topicAction);
};

function topicRow(t) {
  const acts = [];
  if (t.status === 'idea' || t.status === 'deferred') acts.push(`<button class="btn small primary" data-t="queue" data-id="${t.id}" type="button" ${status.claude ? '' : 'disabled title="Needs ANTHROPIC_API_KEY"'}>Make video</button>`, `<button class="btn small" data-t="script" data-id="${t.id}" type="button" ${status.claude ? '' : 'disabled'}>Script only</button>`);
  if (t.status === 'idea') acts.push(`<button class="btn small" data-t="defer" data-id="${t.id}" type="button">Defer</button>`);
  if (t.status === 'idea' || t.status === 'deferred') acts.push(`<button class="btn small danger" data-t="reject" data-id="${t.id}" type="button">Reject</button>`);
  if (t.status === 'rejected' || t.status === 'deferred') acts.push(`<button class="btn small" data-t="restore" data-id="${t.id}" type="button">Back to ideas</button>`);
  if (t.folder) acts.push(`<a class="btn small" href="#review/${enc(t.folder)}">Open video</a>`);
  if (t.job && t.status === 'queued') acts.push('<a class="btn small" href="#queue">See progress</a>');
  acts.push(`<button class="btn small ghost" data-t="remove" data-id="${t.id}" type="button">Remove</button>`);
  return `<li>
    <div class="between"><div class="title-line">${esc(t.title)}</div>${pill(t.status)}</div>
    ${t.rationale ? `<div class="small muted">${esc(t.rationale)}</div>` : ''}
    <div class="row small faint" style="margin-top:4px">
      <span>Priority ${t.priority}</span><span>·</span><span>${t.source === 'suggested' ? 'Suggested by Claude' : 'Added by you'}</span><span>·</span>
      <span>${esc(t.research)}</span><span>·</span><span>Added ${ago(t.added)}</span></div>
    ${t.duplicateOverride ? `<div class="small muted">Kept despite looking like “${esc(t.duplicateOverride.of[0])}”: ${esc(t.duplicateOverride.reason)}</div>` : ''}
    ${t.history?.filter((h) => h.reason).slice(-1).map((h) => `<div class="small muted">${esc(h.action)}: ${esc(h.reason)}</div>`).join('') || ''}
    <details style="margin-top:6px"><summary>Details</summary>
      <label for="pri-${t.id}">Priority</label>
      <select id="pri-${t.id}" data-pri="${t.id}">${[5, 4, 3, 2, 1].map((n) => `<option ${n === t.priority ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <label for="notes-${t.id}">Notes for the writer</label><textarea id="notes-${t.id}" data-notes="${t.id}">${esc(t.notes)}</textarea>
      <div class="row" style="margin-top:8px"><button class="btn small" type="button" data-t="save" data-id="${t.id}">Save</button></div>
    </details>
    <div class="row" style="margin-top:8px">${acts.join('')}</div></li>`;
}

async function topicAction(e) {
  const b = e.target.closest('[data-t]');
  if (!b) return;
  const id = b.dataset.id, a = b.dataset.t;
  try {
    if (a === 'queue' || a === 'script') {
      await api(`/api/topics/${id}/queue`, { method: 'POST', body: { writeOnly: a === 'script', voice: status.channel?.voice } });
      toast('Added to the production queue'); return route();
    }
    if (a === 'reject') {
      const reason = await ask({ title: 'Reject this topic?', field: 'Reason', required: true, ok: 'Reject', danger: true });
      if (!reason) return;
      await api('/api/topics/' + id, { method: 'PATCH', body: { action: 'reject', reason } });
    } else if (a === 'defer' || a === 'restore') {
      await api('/api/topics/' + id, { method: 'PATCH', body: { action: a } });
    } else if (a === 'remove') {
      if (!(await ask({ title: 'Remove this topic?', text: 'It is deleted from the list. Videos already made from it stay.', ok: 'Remove', danger: true }))) return;
      await api('/api/topics/' + id, { method: 'DELETE' });
    } else if (a === 'save') {
      await api('/api/topics/' + id, { method: 'PATCH', body: { priority: $(`[data-pri="${id}"]`).value, notes: $(`[data-notes="${id}"]`).value } });
      toast('Saved');
    }
    route();
  } catch (err) { toast(err.message); }
}

// ----- production queue -----

let queueFilter = 'active';
const ACTIVE = ['queued', 'researching', 'scripting', 'rendering', 'quality check', 'publishing'];
VIEWS.queue = async (_, current) => {
  const jobs = await api('/api/jobs');
  if (!current()) return;
  const open = new Set([...main.querySelectorAll('details[open][data-job]')].map((d) => d.dataset.job));
  const shown = jobs.filter((j) => queueFilter === 'all' || (queueFilter === 'active' ? ACTIVE.includes(j.status) : !ACTIVE.includes(j.status)));
  const active = jobs.filter((j) => ACTIVE.includes(j.status)).length;
  main.innerHTML = `<section class="card">
    <div class="between" style="margin-bottom:12px">
      <div class="tabs" role="group" aria-label="Show" style="margin:0">${[['active', `Working (${active})`], ['done', `Finished (${jobs.length - active})`], ['all', 'All']].map(([k, l]) => `<button class="tab" type="button" data-f="${k}" aria-pressed="${k === queueFilter}">${l}</button>`).join('')}</div>
      <a class="btn small primary" href="#make">+ New video</a></div>
    ${shown.length ? `<ul class="list">${shown.map((j) => jobRow(j, open.has(j.id))).join('')}</ul>`
      : empty(queueFilter === 'active' ? 'Nothing is being made' : 'No finished jobs', queueFilter === 'active' ? 'Queue a topic from Ideas & Topics, or start a New video.' : 'Jobs appear here when they finish or fail.', '<a class="btn primary" href="#make">New video</a>')}
  </section>`;
  main.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { queueFilter = b.dataset.f; route(); }));
  main.querySelector('.list')?.addEventListener('click', jobAction);
  poll(() => current() && VIEWS.queue(_, current), active ? 2000 : 10000);
  if (active !== counts.generating) { counts.generating = active; drawShell('queue'); }
};

function jobRow(j, open) {
  const pct = Math.round((j.progress || 0) * 100);
  const links = [];
  if (j.folder) links.push(`<a class="btn small primary" href="#review/${enc(j.folder)}">Open review</a>`);
  if (j.status === 'script ready') links.push(`<a class="btn small primary" href="#make/${j.id}">Open the script</a>`);
  if (j.canCancel) links.push(`<button class="btn small danger" type="button" data-j="cancel" data-id="${j.id}">Cancel</button>`);
  if (j.canRetry) links.push(`<button class="btn small" type="button" data-j="retry" data-id="${j.id}">${j.status === 'cancelled' ? 'Run again' : 'Retry'}</button>`);
  if (!ACTIVE.includes(j.status)) links.push(`<button class="btn small ghost" type="button" data-j="remove" data-id="${j.id}">Remove from list</button>`);
  return `<li>
    <div class="between"><div class="title-line">${esc(j.topic || 'Video')}</div>${pill(j.status)}</div>
    <div class="small muted">${esc(j.detail || '')}</div>
    ${ACTIVE.includes(j.status) && j.status !== 'queued' ? `<div class="bar" role="progressbar" aria-label="Progress" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>` : ''}
    <div class="row small faint" style="margin-top:4px"><span>${j.kind === 'write' ? 'Script only' : 'Video'}</span><span>·</span><span>Created ${ago(j.created)}</span><span>·</span><span>Attempt ${j.attempts || 1}</span>${j.regenerateOf ? '<span>·</span><span>Remake</span>' : ''}</div>
    <details data-job="${j.id}" ${open ? 'open' : ''} style="margin-top:6px"><summary>Details</summary>
      <dl class="kv" style="margin-top:8px">
        <dt>Status</dt><dd>${esc(j.status)}</dd>
        ${j.step ? `<dt>Last step</dt><dd>${esc(j.step)}</dd>` : ''}
        ${j.started ? `<dt>Started</dt><dd>${when(j.started)}</dd>` : ''}
        ${j.finished ? `<dt>Finished</dt><dd>${when(j.finished)}</dd>` : ''}
        ${j.error ? `<dt>Error</dt><dd>${esc(j.error)}</dd>` : ''}
        ${(j.warnings || []).length ? `<dt>Script notes</dt><dd>${j.warnings.map(esc).join('<br>')}</dd>` : ''}
        ${j.qa ? `<dt>Checks</dt><dd>${j.qa.failures} failed, ${j.qa.warnings} warning(s)</dd>` : ''}
        ${j.folder ? `<dt>Files</dt><dd><a href="${fileUrl(j.folder, 'video.mp4')}?download">video.mp4</a> · <a href="${fileUrl(j.folder, 'thumbnail.png')}?download">thumbnail.png</a> · <a href="${fileUrl(j.folder, 'storyboard.json')}">storyboard.json</a> · <a href="${fileUrl(j.folder, 'upload.txt')}">upload.txt</a></dd>` : ''}
      </dl></details>
    <div class="row" style="margin-top:8px">${links.join('')}</div></li>`;
}

async function jobAction(e) {
  const b = e.target.closest('[data-j]');
  if (!b) return;
  const id = b.dataset.id;
  try {
    if (b.dataset.j === 'cancel') {
      if (!(await ask({ title: 'Cancel this job?', ok: 'Cancel job', danger: true }))) return;
      await api(`/api/jobs/${id}/cancel`, { method: 'POST' });
    } else if (b.dataset.j === 'retry') {
      await api(`/api/jobs/${id}/retry`, { method: 'POST' });
      queueFilter = 'active';
    } else if (b.dataset.j === 'remove') {
      await api(`/api/jobs/${id}`, { method: 'DELETE' });
    }
    route();
  } catch (err) { toast(err.message); }
}

// ----- review & approval -----

let reviewFilter = 'awaiting review';
VIEWS.review = async ([folder]) => {
  if (folder) return reviewDetail(folder);
  const videos = await api('/api/videos');
  const filters = [['awaiting review', 'Awaiting review'], ['changes requested', 'Changes requested'], ['approved', 'Approved'], ['deferred', 'Deferred'], ['rejected', 'Rejected'], ['all', 'All']];
  const shown = videos.filter((v) => reviewFilter === 'all' || v.review === reviewFilter);
  main.innerHTML = `<section class="card">
    <div class="notice info" style="margin-bottom:14px">Every finished video waits here. Nothing can be published until you approve the exact version, and any change afterwards sends it back for review.</div>
    <div class="tabs" role="group" aria-label="Show">${filters.map(([k, l]) => `<button class="tab" type="button" data-f="${k}" aria-pressed="${k === reviewFilter}">${l} (${k === 'all' ? videos.length : videos.filter((v) => v.review === k).length})</button>`).join('')}</div>
    ${shown.length ? `<div class="video-grid">${shown.map((v) => `<a class="vcard" href="#review/${enc(v.folder)}">
        <img src="${fileUrl(v.folder, 'thumbnail.png')}" alt="" loading="lazy">
        <div class="body"><div class="title-line">${esc(v.title)}</div>
          <div class="row">${pill(v.review)}${v.invalidated ? pill('changes requested', 'Changed after approval') : ''}</div>
          <div class="small muted">${v.duration} s · ${ago(v.made)}</div></div></a>`).join('')}</div>`
      : empty('Nothing here', reviewFilter === 'awaiting review' ? 'Videos appear here when they finish rendering.' : 'No videos with this status.')}
  </section>`;
  main.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { reviewFilter = b.dataset.f; route(); }));
};

async function reviewDetail(folder) {
  const pkg = await api(`/api/videos/${enc(folder)}/review`);
  const { upload: u, qa, state: st, storyboard: sb } = pkg;
  $('#pageTitle').textContent = 'Review: ' + u.title;
  const failures = qa.failures, warnings = qa.warnings;
  const destBoxes = Object.entries(status.platforms || {}).map(([k, name]) => `<label class="check"><input type="checkbox" name="dest" value="${k}" ${u.destinations.includes(k) ? 'checked' : ''}> ${esc(name)}</label>`).join('');
  const last = st.history?.length ? st.history[st.history.length - 1] : null;
  const banner = st.status === 'approved'
    ? `<div class="notice good">Approved by <b>${esc(st.approval.reviewer)}</b> ${when(st.approval.at)} for version <code>${esc(st.approval.version)}</code>. It may be published as it is now.</div>`
    : st.invalidated ? `<div class="notice">Approval withdrawn: this video changed after it was approved (version now <code>${esc(st.version.id)}</code>). Review it again.</div>`
      : st.status === 'awaiting review' ? '<div class="notice">Awaiting review. It can\'t be published until you approve it.</div>'
        : `<div class="notice ${st.status === 'rejected' ? 'bad' : ''}">${esc(st.status[0].toUpperCase() + st.status.slice(1))}${last?.reason ? `: ${esc(last.reason)}` : ''}. It can't be published.</div>`;
  main.innerHTML = `<p><a href="#review" class="small">← All reviews</a></p>
  <div class="review-layout">
    <div class="stack">
      <section class="card" aria-label="Preview">
        <video class="player" src="${pkg.files.video}" poster="${pkg.files.thumbnail}" controls playsinline preload="metadata"></video>
        <div class="row" style="margin-top:12px">
          <a class="btn small" href="${pkg.files.video}?download">Download video</a>
          <a class="btn small" href="${pkg.files.thumbnail}?download">Download thumbnail</a>
          <a class="btn small" href="${fileUrl(folder, 'upload.txt')}">upload.txt</a></div>
      </section>
      <section class="card" aria-labelledby="thH"><h2 id="thH">Thumbnail</h2>
        <img src="${pkg.files.thumbnail}" alt="Thumbnail for ${esc(u.title)}" style="width:160px;aspect-ratio:9/16;object-fit:cover;border-radius:10px;margin-top:10px;border:1px solid var(--line)"></section>
      <section class="card" aria-labelledby="scH"><div class="card-head"><h2 id="scH">Script · ${(sb.scenes || []).length} scenes</h2>
        <button class="btn small" type="button" id="copyScript">Copy narration</button></div>
        <ol class="scenes">${(sb.scenes || []).map((s) => `<li>${s.date ? `<span class="faint small">${esc(s.date)} · </span>` : ''}${esc(s.narration)}${s.characters?.some((c) => c.says) ? `<div class="small muted">${s.characters.filter((c) => c.says).map((c) => `${esc(c.who)}: “${esc(c.says)}”`).join(' · ')}</div>` : ''}</li>`).join('')}</ol></section>
      <section class="card" aria-labelledby="srcH"><h2 id="srcH">Sources</h2>
        ${(u.sources?.length ? u.sources : sb.sources || []).length ? `<ul class="small" style="padding-left:18px;margin:8px 0 0">${(u.sources?.length ? u.sources : sb.sources).map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`
          : '<p class="muted small">No sources were attached. Check the facts yourself before approving.</p>'}</section>
    </div>
    <div class="stack">
      ${banner}
      <section class="card" aria-labelledby="pkH">
        <div class="card-head"><h2 id="pkH">Publishing package</h2><span class="small muted">${u.duration} s · version <code>${esc(st.version.id)}</code></span></div>
        <form id="metaForm">
          <label for="mTitle">Title <span class="faint" id="tCount"></span></label><input type="text" id="mTitle" value="${esc(u.title)}" maxlength="150" required>
          <label for="mDesc">Description</label><textarea id="mDesc" rows="6">${esc(u.description)}</textarea>
          <label for="mHash">Hashtags (comma separated, without #)</label><input type="text" id="mHash" value="${esc((u.hashtags || []).map((h) => String(h).replace(/^#/, '')).join(', '))}">
          <label for="mTags">Tags (comma separated)</label><input type="text" id="mTags" value="${esc((u.tags || []).join(', '))}">
          <fieldset style="border:0;padding:0;margin:12px 0 0"><legend class="label">Destinations · channel ${esc(status.channel?.name || '')}</legend>${destBoxes}</fieldset>
          <div class="row" style="margin-top:10px">
            <button class="btn" type="submit" id="saveMeta" disabled>Save changes</button>
            <button class="btn small ghost" type="button" data-copy="title">Copy title</button>
            <button class="btn small ghost" type="button" data-copy="description">Copy description</button>
            <button class="btn small ghost" type="button" data-copy="tags">Copy tags</button></div>
          ${st.status === 'approved' ? '<p class="small faint">Saving changes withdraws the approval: you\'ll review the new version.</p>' : ''}
        </form>
      </section>
      <section class="card" aria-labelledby="qaH">
        <div class="card-head"><h2 id="qaH">Automated checks</h2><span class="small">${failures ? pill('fail', `${failures} failed`) : ''} ${warnings ? pill('warn', `${warnings} warning(s)`) : ''} ${!failures && !warnings ? pill('pass', 'All pass') : ''}</span></div>
        <ul class="qa">${qa.checks.map((c) => `<li class="${c.status}"><span class="ico" aria-hidden="true">${c.status === 'pass' ? '✓' : c.status === 'warn' ? '!' : '✕'}</span>
          <div><b>${esc(c.label)}</b> <span class="sr">${c.status === 'pass' ? 'passed' : c.status === 'warn' ? 'warning' : 'failed'}</span><div class="small muted">${esc(c.detail)}</div></div></li>`).join('')}</ul>
      </section>
      <section class="card" aria-labelledby="decH">
        <h2 id="decH">Decision</h2>
        <label for="reason">Reason or notes (needed to reject or request changes)</label>
        <textarea id="reason" rows="3"></textarea>
        ${warnings && st.status !== 'approved' ? `<label class="check"><input type="checkbox" id="ack"> I have looked at the ${warnings} warning(s) above</label>` : ''}
        ${failures ? '<p class="small" style="color:var(--red)">It can\'t be approved while a check fails. Regenerate it or fix the problem.</p>' : ''}
        <div class="row" style="margin-top:10px">
          <button class="btn good" type="button" data-act="approve" ${failures || st.status === 'approved' ? 'disabled' : ''}>${st.status === 'approved' ? 'Approved' : 'Approve'}</button>
          <button class="btn" type="button" data-act="request_changes">Request changes</button>
          <button class="btn danger" type="button" data-act="reject">Reject</button>
          <button class="btn ghost" type="button" data-act="defer">Defer</button></div>
        <details style="margin-top:12px"><summary>Regenerate</summary>
          <p class="small muted">Makes a new video in the production queue; this one stays here, marked “changes requested”.</p>
          <div class="row"><button class="btn small" type="button" id="remake">Remake from this script</button>
            <a class="btn small" href="#" id="editRemake">Edit the script and remake</a>
            <button class="btn small" type="button" id="rewrite" ${status.claude ? '' : 'disabled title="Needs ANTHROPIC_API_KEY"'}>New script from Claude</button></div>
        </details>
      </section>
      <section class="card" aria-labelledby="slH">
        <div class="card-head"><h2 id="slH">Schedule</h2></div>
        ${pkg.slots.length ? `<ul class="list">${pkg.slots.map((s) => `<li class="between"><span>${when(s.at)} · ${esc(status.platforms?.[s.destination] || s.destination)}</span>
          <span class="row">${pill(s.state)}<button class="btn small ghost" type="button" data-unslot="${s.id}">Remove</button></span></li>`).join('')}</ul>` : '<p class="small muted">Not scheduled.</p>'}
        <div class="row" style="margin-top:10px">
          <button class="btn small" type="button" id="slotNext">Next free slot</button>
          <label for="slotAt" class="sr">Date and time</label><input type="datetime-local" id="slotAt" style="width:auto">
          <button class="btn small" type="button" id="slotAdd">Schedule at this time</button></div>
        <p class="small faint">Any video can hold a slot, but only an approved one can be published from it. Publishing to the platforms isn't connected yet.</p>
      </section>
      <section class="card" aria-labelledby="hiH"><h2 id="hiH">History</h2>
        ${st.history?.length ? `<ul class="list small" style="margin-top:8px">${[...st.history].reverse().map((h) => `<li><b>${esc(h.action.replace('_', ' '))}</b> by ${esc(h.reviewer || '?')} · ${when(h.at)}${h.version ? ` · <code>${esc(h.version)}</code>` : ''}${h.reason ? `<div class="muted">${esc(h.reason)}</div>` : ''}</li>`).join('')}</ul>` : '<p class="small muted">No decisions yet.</p>'}
        <div class="row" style="margin-top:12px"><button class="btn small danger" type="button" id="delVideo">Delete this video</button></div>
      </section>
    </div>
  </div>`;

  // publishing package
  const form = $('#metaForm');
  const tCount = () => { $('#tCount').textContent = `${$('#mTitle').value.length}/100`; };
  tCount();
  form.addEventListener('input', () => { $('#saveMeta').disabled = false; tCount(); });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const destinations = [...form.querySelectorAll('[name=dest]:checked')].map((x) => x.value);
    try {
      const r = await api(`/api/videos/${enc(folder)}`, { method: 'PATCH', body: { title: $('#mTitle').value, description: $('#mDesc').value, hashtags: $('#mHash').value, tags: $('#mTags').value, destinations } });
      toast(st.status === 'approved' && r.status !== 'approved' ? 'Saved. The approval was withdrawn: review the new version.' : 'Saved');
      route();
    } catch (err) { toast(err.message); }
  };
  form.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = () => copy(b.dataset.copy === 'tags' ? (u.tags || []).join(', ') : u[b.dataset.copy], b)));
  $('#copyScript').onclick = (e) => copy((sb.scenes || []).map((s) => s.narration).join('\n'), e.target);

  // decisions
  main.querySelectorAll('[data-act]').forEach((b) => (b.onclick = async () => {
    const action = b.dataset.act;
    const reason = $('#reason').value.trim();
    if ((action === 'reject' || action === 'request_changes') && !reason) { $('#reason').focus(); return toast('Write a reason first'); }
    if (action === 'approve' && warnings && !$('#ack')?.checked) { $('#ack')?.focus(); return toast('Tick that you have looked at the warnings'); }
    if (action === 'reject' && !(await ask({ title: 'Reject this video?', text: 'It stays in the app but can\'t be published.', ok: 'Reject', danger: true }))) return;
    try {
      await api(`/api/videos/${enc(folder)}/review`, { method: 'POST', body: { action, reason, version: st.version.id, acknowledgeWarnings: !!$('#ack')?.checked } });
      toast({ approve: 'Approved', request_changes: 'Changes requested', reject: 'Rejected', defer: 'Deferred' }[action]);
      route();
    } catch (err) { toast(err.message); }
  }));
  const regen = async (body) => {
    try { await api(`/api/videos/${enc(folder)}/regenerate`, { method: 'POST', body: { ...body, reason: $('#reason').value.trim() } }); toast('Added to the production queue'); location.hash = 'queue'; } catch (err) { toast(err.message); }
  };
  $('#remake').onclick = () => regen({});
  $('#rewrite').onclick = () => regen({ rewrite: true, notes: $('#reason').value.trim() });
  $('#editRemake').onclick = (e) => { e.preventDefault(); editAndRemake(folder, sb); };

  // schedule
  const addSlot = async (at) => {
    try { await api('/api/schedule', { method: 'POST', body: { folder, at } }); toast('Scheduled'); route(); } catch (err) { toast(err.message); }
  };
  $('#slotNext').onclick = () => addSlot(null);
  $('#slotAdd').onclick = () => { const v = $('#slotAt').value; if (!v) return toast('Pick a date and time'); addSlot(new Date(v).toISOString()); };
  main.querySelectorAll('[data-unslot]').forEach((b) => (b.onclick = async () => {
    if (!(await ask({ title: 'Remove this slot?', ok: 'Remove', danger: true }))) return;
    try { await api('/api/schedule/' + b.dataset.unslot, { method: 'DELETE' }); route(); } catch (err) { toast(err.message); }
  }));
  $('#delVideo').onclick = async () => {
    if (!(await ask({ title: 'Delete this video?', text: 'The video, thumbnail and script are deleted from this device, and its schedule slots are removed.', ok: 'Delete', danger: true }))) return;
    try { await api(`/api/videos/${enc(folder)}`, { method: 'DELETE' }); toast('Deleted'); location.hash = 'review'; } catch (err) { toast(err.message); }
  };
}

function editAndRemake(folder, sb) {
  main.innerHTML = `<p><a href="#review/${enc(folder)}" class="small">← Back to the review</a></p>
    <section class="card" style="max-width:900px"><h2>Edit the script and remake</h2>
      <p class="small muted">The new video goes to the production queue and then to review. This one is marked “changes requested”.</p>
      <label for="ed" class="sr">Storyboard JSON</label><textarea class="code" id="ed" spellcheck="false">${esc(JSON.stringify(sb, null, 2))}</textarea>
      <div class="row" style="margin-top:10px"><button class="btn primary" type="button" id="go">Make the new version</button></div></section>`;
  $('#ed').focus();
  $('#go').onclick = async () => {
    let story; try { story = JSON.parse($('#ed').value); } catch (e) { return toast('That isn\'t valid JSON: ' + e.message); }
    try { await api(`/api/videos/${enc(folder)}/regenerate`, { method: 'POST', body: { storyboard: story, reason: 'Script edited' } }); toast('Added to the production queue'); location.hash = 'queue'; } catch (e) { toast(e.message); }
  };
}

// ----- schedule -----

let schedView = 'agenda';
let calMonth = null;
VIEWS.schedule = async () => {
  const [{ slots, times }, videos] = await Promise.all([api('/api/schedule'), api('/api/videos')]);
  const upcoming = slots.filter((s) => s.status !== 'published');
  const candidates = videos.filter((v) => ['approved', 'awaiting review'].includes(v.review));
  main.innerHTML = `<div class="stack">
    <div class="notice info">Slots can be reserved for any video, but only <b>approved</b> videos can be published from them; the rest are blocked and marked “Awaiting approval”. Publishing to YouTube and TikTok isn't connected yet, so nothing is posted from here.</div>
    <section class="card">
      <div class="between" style="margin-bottom:12px">
        <div class="tabs" role="group" aria-label="View" style="margin:0">${[['agenda', 'Agenda'], ['calendar', 'Calendar']].map(([k, l]) => `<button class="tab" type="button" data-v="${k}" aria-pressed="${k === schedView}">${l}</button>`).join('')}</div>
        <span class="small muted">Daily times: ${times.length ? times.map(esc).join(', ') : 'none'} · <a href="#settings">change</a></span></div>
      <div id="schedBody"></div>
    </section>
    <section class="card" aria-labelledby="addSlotH"><h2 id="addSlotH">Add to the schedule</h2>
      ${candidates.length ? `<div class="row" style="margin-top:10px"><label for="slotVid" class="sr">Video</label>
        <select id="slotVid" style="flex:1;min-width:200px">${candidates.map((v) => `<option value="${esc(v.folder)}">${esc(v.title)} (${esc(v.review)})</option>`).join('')}</select>
        <button class="btn" type="button" id="slotGo">Next free slot</button></div>`
        : '<p class="small muted">No reviewed or waiting videos to schedule.</p>'}
    </section></div>`;
  const body = $('#schedBody');
  if (schedView === 'agenda') {
    body.innerHTML = upcoming.length ? `<ul class="list">${upcoming.map((s) => `<li class="media-row">
        <img class="thumb" src="${fileUrl(s.folder, 'thumbnail.png')}" alt="" loading="lazy">
        <div class="body"><div class="title-line">${esc(s.title)}</div>
          <div class="small muted">${new Date(s.at).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${esc(status.channel?.name || '')} · ${esc(status.platforms?.[s.destination] || s.destination)}</div>
          <div class="row" style="margin-top:6px">${pill(s.state)}${s.reason && !s.publishable ? `<span class="small faint">${esc(s.reason)}</span>` : ''}</div></div>
        <div class="row acts">${s.state !== 'video deleted' ? `<a class="btn small" href="#review/${enc(s.folder)}">Review</a>` : ''}
          <button class="btn small" type="button" data-pub="${s.id}" ${s.publishable ? '' : 'disabled title="Only approved videos can be published"'}>Publish now</button>
          <button class="btn small ghost" type="button" data-rm="${s.id}">Remove</button></div></li>`).join('')}</ul>`
      : empty('Nothing scheduled', 'Add a video below or from its review page.');
  } else {
    const now = new Date();
    calMonth ||= new Date(now.getFullYear(), now.getMonth(), 1);
    const first = new Date(calMonth);
    const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const days = [];
    for (let i = 0; i < 42; i++) { const d = new Date(start); d.setDate(start.getDate() + i); days.push(d); }
    const key = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    body.innerHTML = `<div class="between" style="margin-bottom:8px"><button class="btn small" type="button" id="prevM" aria-label="Previous month">←</button>
      <b>${first.toLocaleString(undefined, { month: 'long', year: 'numeric' })}</b><button class="btn small" type="button" id="nextM" aria-label="Next month">→</button></div>
      <div class="cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="dow">${d}</div>`).join('')}
      ${days.map((d) => `<div class="day ${d.getMonth() !== first.getMonth() ? 'other' : ''} ${key(d) === key(now) ? 'today' : ''}"><div class="faint">${d.getDate()}</div>
        ${slots.filter((s) => key(new Date(s.at)) === key(d)).map((s) => `<a class="ev ${TONE[s.state] || 'neutral'}" href="#review/${enc(s.folder)}" title="${esc(`${s.title} · ${status.platforms?.[s.destination]} · ${s.state}`)}">${new Date(s.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} ${esc(s.destination === 'youtube' ? 'YT' : 'TT')} ${s.publishable ? '' : '⏸'}</a>`).join('')}</div>`).join('')}</div>
      <p class="small faint" style="margin-bottom:0">⏸ = awaiting approval, blocked from publishing. YT = YouTube Shorts, TT = TikTok.</p>`;
    $('#prevM').onclick = () => { calMonth.setMonth(calMonth.getMonth() - 1); route(); };
    $('#nextM').onclick = () => { calMonth.setMonth(calMonth.getMonth() + 1); route(); };
  }
  main.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => { schedView = b.dataset.v; route(); }));
  if ($('#slotGo')) $('#slotGo').onclick = async () => { try { await api('/api/schedule', { method: 'POST', body: { folder: $('#slotVid').value } }); toast('Scheduled'); route(); } catch (e) { toast(e.message); } };
  main.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = async () => {
    if (!(await ask({ title: 'Remove this slot?', ok: 'Remove', danger: true }))) return;
    try { await api('/api/schedule/' + b.dataset.rm, { method: 'DELETE' }); route(); } catch (e) { toast(e.message); }
  }));
  main.querySelectorAll('[data-pub]').forEach((b) => (b.onclick = async () => {
    try { await api(`/api/schedule/${b.dataset.pub}/publish`, { method: 'POST' }); toast('Published'); route(); } catch (e) { await ask({ title: e.status === 501 ? 'Not connected yet' : 'Can\'t publish', text: e.message, ok: 'OK' }); }
  }));
};

// ----- published and analytics -----

VIEWS.published = async () => {
  const p = await api('/api/published');
  main.innerHTML = `<section class="card">${p.records.length ? `<ul class="list">${p.records.map((r) => `<li class="between"><div><div class="title-line">${esc(r.title)}</div>
      <div class="small muted">${esc(status.platforms?.[r.destination] || r.destination)} · ${when(r.at)}</div></div>
      <div class="row">${pill(r.status || 'published')}${r.url ? `<a class="btn small" href="${esc(r.url)}" target="_blank" rel="noopener">Open post</a>` : ''}</div></li>`).join('')}</ul>`
    : empty('Nothing published from here yet', `${esc(p.note)} When the official YouTube and TikTok connections are built, every post will be listed here with its link, time and upload status.`)}</section>`;
};

VIEWS.analytics = async () => {
  const a = await api('/api/analytics');
  main.innerHTML = `<section class="card">${a.available ? '' : empty('No analytics yet', `${esc(a.note)} Views, retention, likes, comments, shares and follower changes will appear only where a platform provides them, with the time they were last updated. Missing numbers will be marked as unavailable, never shown as zero.`)}</section>`;
};

// ----- channel settings -----

VIEWS.settings = async () => {
  const ch = await api('/api/channel');
  main.innerHTML = `<div class="stack" style="max-width:820px">
    <section class="card" aria-labelledby="chH"><h2 id="chH">Channel profile</h2>
      <form id="chForm">
        <label for="cName">Channel name</label><input type="text" id="cName" value="${esc(ch.name)}" maxlength="60" required>
        <label for="cNiche">What the channel covers (used to suggest topics)</label><textarea id="cNiche" rows="2">${esc(ch.niche)}</textarea>
        <div class="grid cols-2" style="gap:12px">
          <div><label for="cVoice">Narrator voice</label><select id="cVoice"><option value="">Default (${esc(status.voices?.[status.defaultVoice] || status.defaultVoice)})</option>${Object.entries(status.voices).map(([k, v]) => `<option value="${k}" ${k === ch.voice ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
          <div><label for="cDur">Target duration (seconds)</label><input type="number" id="cDur" min="15" max="180" value="${ch.targetDuration}"></div>
        </div>
        <label for="cNotes">Style notes for every script</label><textarea id="cNotes" rows="3" placeholder="e.g. dry humour, end with a question">${esc(ch.notes)}</textarea>
        <label for="cTimes">Daily publishing times (24-hour, comma separated; the server's time zone)</label><input type="text" id="cTimes" value="${esc(ch.scheduleTimes.join(', '))}">
        <fieldset style="border:0;padding:0;margin:12px 0 0"><legend class="label">Default destinations</legend>
          ${Object.entries(status.platforms).map(([k, n]) => `<label class="check"><input type="checkbox" name="cDest" value="${k}" ${ch.destinations.includes(k) ? 'checked' : ''}> ${esc(n)}</label>`).join('')}</fieldset>
        <label for="cRev">Reviewer name (recorded with each approval${status.reviewer && status.reviewer !== ch.reviewer ? `; you are signed in as ${esc(status.reviewer)}` : ''})</label><input type="text" id="cRev" value="${esc(ch.reviewer)}" maxlength="60">
        <label class="check"><input type="checkbox" id="cAi" ${ch.aiDisclosure ? 'checked' : ''}> Label videos as AI-generated content when posting</label>
        <div class="row" style="margin-top:12px"><button class="btn primary" type="submit">Save settings</button></div>
      </form></section>
    <section class="card" aria-labelledby="plH"><h2 id="plH">Platform connections</h2>
      <ul class="list" style="margin-top:8px">${Object.values(status.platforms).map((n) => `<li class="between"><span>${esc(n)}</span>${pill('', 'Not connected')}</li>`).join('')}</ul>
      <p class="small muted">Posting will use only the official YouTube Data API and TikTok Content Posting API, with sign-in tokens kept on the server (never in the browser). That isn't built yet: for now download approved videos, or post them with the Android app.</p></section>
    <section class="card" aria-labelledby="safeH"><h2 id="safeH">Safety</h2>
      <ul class="list" style="margin-top:8px">
        <li class="between"><span>Approval before publishing</span>${pill('pass', 'Always on')}</li>
        <li class="between"><span>Changes after approval send the video back to review</span>${pill('pass', 'Always on')}</li>
        <li class="between"><span>Password for other devices (SHORTS_PASSWORD)</span><span class="small muted">Needed when HOST isn't this device</span></li>
      </ul></section>
    <section class="card" aria-labelledby="abH"><h2 id="abH">About</h2>
      <dl class="kv" style="margin-top:8px"><dt>Version</dt><dd>${esc(status.version)}</dd>
        <dt>Video renderer</dt><dd>${status.ffmpeg ? 'ffmpeg ready' : 'ffmpeg missing'}</dd>
        <dt>Script writer</dt><dd>${status.claude ? 'Claude API key set' : 'No ANTHROPIC_API_KEY'}</dd></dl></section>
  </div>`;
  $('#chForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/channel', { method: 'PUT', body: {
        name: $('#cName').value, niche: $('#cNiche').value, voice: $('#cVoice').value, targetDuration: $('#cDur').value,
        notes: $('#cNotes').value, scheduleTimes: $('#cTimes').value, reviewer: $('#cRev').value, aiDisclosure: $('#cAi').checked,
        destinations: [...main.querySelectorAll('[name=cDest]:checked')].map((x) => x.value),
      } });
      await loadStatus(); drawShell('settings'); toast('Saved');
    } catch (err) { toast(err.message); }
  };
};

loadStatus().catch((e) => { main.innerHTML = failBox(e); }).then(route);
