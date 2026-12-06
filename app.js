'use strict';
// Version: raise the middle number with every change to the app.
const APP_VERSION = '1.3.0';
// Reminders: a small Cloudflare Worker (push-server folder, not part of this repo) sends the notifications.
// If PUSH_URL is empty, Settings shows reminders as "coming soon".
const PUSH_URL = 'https://markdown-reminders.spookly11.workers.dev';
const VAPID_PUBLIC = 'BBJU8ruYtUHQsuHQAn5JwqIwA7cUKGLUXmCtTtiSiM88Iyhu5-e3ogfu4DMX2Q8XsXNPMtx9HmS48e9q06YGJMA';
// Markdown for iPhone: a home screen web app for to-do lists. Tasks live on the phone (localStorage);
// the background picture lives in IndexedDB because it is too big for localStorage.

// ---------- small helpers ----------
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const dayKey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- portrait only (same as Groove) ----------
// iOS does not let home screen web apps lock rotation, so when the phone turns sideways the whole app is
// turned back the other way: it stays upright to the phone like a portrait-only app, and taps still line up.
const ROT = { mode: 0, W: 0, H: 0 };
function lockPortrait() {
  const root = $('root'); if (!root) return;
  const W = window.innerWidth, H = window.innerHeight;
  let ang = 0;
  if (W > H) {
    ang = screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : (typeof window.orientation === 'number' ? window.orientation : 90);
    ang = ((ang % 360) + 360) % 360 === 270 ? -90 : 90;
  }
  ROT.mode = ang; ROT.W = W; ROT.H = H;
  if (!ang) { root.style.cssText = ''; root.style.setProperty('--app-h', H + 'px'); return; }
  root.style.cssText = 'inset:auto;left:0;top:0;width:' + H + 'px;height:' + W + 'px;transform:' +
    (ang === 90 ? 'translateY(' + H + 'px) rotate(-90deg)' : 'translateX(' + W + 'px) rotate(90deg)');
  root.style.setProperty('--app-h', W + 'px');
  root.style.setProperty('--safe-t', ang === 90 ? 'env(safe-area-inset-left, 0px)' : 'env(safe-area-inset-right, 0px)');
  root.style.setProperty('--safe-b', '12px');
}
function toLocal(X, Y) {
  if (ROT.mode === 90) return { x: ROT.H - Y, y: X };
  if (ROT.mode === -90) return { x: Y, y: ROT.W - X };
  return { x: X, y: Y };
}
function localRect(el) {
  const r = el.getBoundingClientRect(); const a = toLocal(r.left, r.top), b = toLocal(r.right, r.bottom);
  const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x);
  return { left, right, width: right - left };
}
const localX = (e) => toLocal(e.clientX, e.clientY).x;
const localY = (e) => toLocal(e.clientX, e.clientY).y;
lockPortrait();
function settleRotation() {
  lockPortrait();
  // while typing, iOS scrolls the page to show the text box; leave that alone
  if (!isTyping()) { window.scrollTo(0, 0); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; }
}
function onTurn() { settleRotation(); [80, 250, 500, 900].forEach((t) => setTimeout(settleRotation, t)); }
window.addEventListener('resize', onTurn);
window.addEventListener('orientationchange', onTurn);
if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', onTurn);
const isTyping = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && a.type !== 'file' && a.type !== 'color'; };
// keep the add/edit sheet above the keyboard
function onViewport() {
  const vv = window.visualViewport; if (!vv) return;
  const kb = ROT.mode ? 0 : Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
  document.documentElement.style.setProperty('--kb', (kb > 60 ? kb : 0) + 'px');
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', () => { onViewport(); if (!isTyping()) onTurn(); });
  window.visualViewport.addEventListener('scroll', onViewport);
}

const I = {
  plus: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  cal: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  pencil: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
  trash: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  image: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>',
};

// ---------- data ----------
// D.daily: [{ id, name, note, days: [weekday numbers, 0 = Sunday], doneOn: 'YYYY-MM-DD' or '', createdAt, updatedAt }]
// D.other (the Schoolwork tab): [{ id, name, note, doneAt: 0 or when it was checked, createdAt, updatedAt }]
// A daily task counts as done when doneOn is the current "task day", so tasks uncheck themselves at the reset time.
const KEY = 'markdown-data';
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const DEFAULT_ACCENT = '#6f1ddb';
const MAX_DONE = 6; // completed Schoolwork tasks kept at the bottom
const emptyData = () => ({ version: 1, daily: [], other: [], settings: { resetTime: '04:00', accent: DEFAULT_ACCENT, remind: { on: false, time: '20:00' } }, appVersion: '', versionSince: 0 });
let D = emptyData();
function load() {
  try { const s = localStorage.getItem(KEY); if (s) D = normalize(JSON.parse(s)); } catch (e) { D = emptyData(); }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { toast('Could not save on this phone'); }
  syncReminderSoon();
}
function normalize(x) {
  const d = emptyData();
  if (!x || typeof x !== 'object') return d;
  const str = (v, max) => String(v == null ? '' : v).slice(0, max);
  d.daily = (Array.isArray(x.daily) ? x.daily : []).filter((t) => t && t.name).map((t) => ({
    id: str(t.id || uid(), 40), name: str(t.name, 200), note: str(t.note, 2000),
    days: Array.isArray(t.days) && t.days.length ? ALL_DAYS.filter((n) => t.days.includes(n)) : ALL_DAYS.slice(),
    doneOn: str(t.doneOn, 10), createdAt: +t.createdAt || Date.now(), updatedAt: +t.updatedAt || Date.now(),
  }));
  d.other = (Array.isArray(x.other) ? x.other : []).filter((t) => t && t.name).map((t) => ({
    id: str(t.id || uid(), 40), name: str(t.name, 200), note: str(t.note, 2000), doneAt: +t.doneAt || 0,
    createdAt: +t.createdAt || Date.now(), updatedAt: +t.updatedAt || Date.now(),
  }));
  const s = x.settings || {};
  if (/^\d{2}:\d{2}$/.test(s.resetTime || '')) d.settings.resetTime = s.resetTime;
  if (/^#[0-9a-f]{6}$/i.test(s.accent || '')) d.settings.accent = s.accent.toLowerCase();
  const r = s.remind || {};
  d.settings.remind = { on: !!r.on, time: /^\d{2}:\d{2}$/.test(r.time || '') ? r.time : '20:00' };
  d.appVersion = str(x.appVersion, 20); d.versionSince = +x.versionSince || 0;
  return d;
}
// the "task day": the date, but it only changes at the reset time (e.g. 4:00 AM) instead of midnight
function taskDate() {
  const [h, m] = D.settings.resetTime.split(':').map(Number);
  return new Date(Date.now() - (h * 60 + m) * 60000);
}
const taskDay = () => dayKey(taskDate());
const todaysDaily = () => { const wd = taskDate().getDay(); return D.daily.filter((t) => t.days.includes(wd)); };
const offDaily = () => { const wd = taskDate().getDay(); return D.daily.filter((t) => !t.days.includes(wd)); };
const isDone = (t) => t.doneOn === taskDay();
const schoolTodo = () => D.other.filter((t) => !t.doneAt);
const schoolDone = () => D.other.filter((t) => t.doneAt).sort((a, b) => b.doneAt - a.doneAt);
// only the newest few completed tasks are kept
function pruneDone() {
  const keep = new Set(schoolDone().slice(0, MAX_DONE).map((t) => t.id));
  D.other = D.other.filter((t) => !t.doneAt || keep.has(t.id));
}
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function daysLabel(days) {
  const s = days.slice().sort().join('');
  if (s === '0123456') return '';
  if (s === '12345') return 'Weekdays';
  if (s === '06') return 'Weekends';
  return [1, 2, 3, 4, 5, 6, 0].filter((n) => days.includes(n)).map((n) => DAY_SHORT[n]).join(' · ');
}
function fmtTime12(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM');
}

// ---------- background picture (IndexedDB) ----------
const IDB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('markdown', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  run(mode, fn) {
    return new Promise((res, rej) => {
      if (!this.db) { rej(new Error('Storage is not open')); return; }
      const tx = this.db.transaction('files', mode); const req = fn(tx.objectStore('files'));
      tx.oncomplete = () => res(req && req.result); tx.onerror = () => rej(tx.error);
    });
  },
  get(k) { return this.run('readonly', (s) => s.get(k)); },
  put(k, v) { return this.run('readwrite', (s) => s.put(v, k)); },
  del(k) { return this.run('readwrite', (s) => s.delete(k)); },
};
let bgUrl = '';
function showBg(blob) {
  if (bgUrl) URL.revokeObjectURL(bgUrl);
  bgUrl = blob ? URL.createObjectURL(blob) : '';
  $('bg').style.backgroundImage = bgUrl ? "url('" + bgUrl + "')" : '';
  $('bg').classList.toggle('img', !!bgUrl);
}
// shrink big photos so they load fast and don't fill up the phone's storage
async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('That picture could not be opened.')); img.src = url; });
    const max = 1800, s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
    if (!blob) throw new Error('That picture could not be saved.');
    return blob;
  } finally { URL.revokeObjectURL(url); }
}
function pickBackground() {
  const el = $('f-image'); el.value = '';
  el.onchange = async () => {
    const file = el.files[0]; if (!file) return;
    try {
      const blob = await shrinkImage(file);
      await IDB.put('bg', blob);
      showBg(blob); drawSettings(); toast('Background set');
    } catch (err) { await confirmDlg('Could not set background', (err && err.message) || String(err), 'OK'); }
  };
  el.click();
}
async function removeBackground() {
  try { await IDB.del('bg'); } catch (e) {}
  showBg(null); drawSettings();
}

// ---------- accent color ----------
const ACCENTS = [
  ['Purple', '#6f1ddb'], ['Blue', '#2563eb'], ['Teal', '#0d9488'], ['Green', '#16a34a'],
  ['Orange', '#ea580c'], ['Red', '#dc2626'], ['Pink', '#db2777'],
];
function applyAccent() {
  const a = D.settings.accent || DEFAULT_ACCENT;
  document.documentElement.style.setProperty('--accent', a);
  // dark text on light accent colours, white on dark ones (same as Groove)
  const n = parseInt(a.slice(1), 16);
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  document.documentElement.style.setProperty('--on-accent', lum > 0.6 ? '#0b0b10' : '#ffffff');
}
function setAccent(a) {
  if (!/^#[0-9a-f]{6}$/i.test(a)) return;
  D.settings.accent = a.toLowerCase(); save(); applyAccent();
  document.querySelectorAll('.swatch').forEach((b) => b.classList.toggle('on', b.dataset.accent === D.settings.accent));
  const c = document.querySelector('.swatch.custom'); if (c) c.classList.toggle('on', !ACCENTS.some((x) => x[1] === D.settings.accent));
}

// ---------- tabs ----------
const TABS = ['daily', 'other', 'settings'];
const V = { tab: 'daily', offOpen: false, lastDay: '' };
function selectTab(tab) {
  if (!TABS.includes(tab)) return;
  closeSwipe();
  if (tab === V.tab) { const p = $('p-' + tab); p.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  V.tab = tab;
  TABS.forEach((t) => { $('p-' + t).hidden = t !== tab; });
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  moveHighlight();
  draw();
}
let hlPlaced = false;
function moveHighlight() {
  const hl = $('nav-hl'); const i = Math.max(0, TABS.indexOf(V.tab));
  if (!hlPlaced) { hl.style.transition = 'none'; hl.style.transform = 'translateX(' + (i * 100) + '%)'; void hl.offsetWidth; hl.style.transition = ''; hlPlaced = true; return; }
  hl.style.transform = 'translateX(' + (i * 100) + '%)';
}
// press and slide across the tab bar: a glass lens follows your finger; let go to open that tab
(() => {
  const nav = $('nav'), lens = $('nav-lens'), btns = Array.from(nav.querySelectorAll('button')), N = TABS.length;
  let down = false, startX = 0, moved = false;
  const idxAt = (x) => { const r = localRect(nav); const w = (r.width - 10) / N; return Math.min(N - 1, Math.max(0, Math.floor((x - r.left - 5) / w))); };
  const place = (x) => {
    const r = localRect(nav); const w = (r.width - 10) / N + 18;
    lens.style.width = w + 'px';
    lens.style.left = Math.min(r.width - w + 9, Math.max(-9, x - r.left - w / 2)) + 'px';
    const hot = idxAt(x); btns.forEach((b, i) => b.classList.toggle('hot', i === hot));
  };
  nav.addEventListener('pointerdown', (e) => {
    down = true; moved = false; startX = localX(e);
    try { nav.setPointerCapture(e.pointerId); } catch (err) {}
    const r = localRect(nav); const w = (r.width - 10) / N;
    place(r.left + 5 + w * (idxAt(localX(e)) + 0.5));
    nav.classList.add('drag');
  });
  nav.addEventListener('pointermove', (e) => { if (!down) return; if (Math.abs(localX(e) - startX) > 4) moved = true; if (moved) place(localX(e)); });
  const end = (e, cancel) => {
    if (!down) return; down = false;
    nav.classList.remove('drag'); btns.forEach((b) => b.classList.remove('hot'));
    if (!cancel) selectTab(TABS[idxAt(localX(e))]);
  };
  nav.addEventListener('pointerup', (e) => end(e, false));
  nav.addEventListener('pointercancel', (e) => end(e, true));
  btns.forEach((b) => b.addEventListener('click', (e) => { if (e.detail === 0) selectTab(b.dataset.tab); }));
})();

// ---------- drawing ----------
function draw() {
  if (V.tab === 'daily') drawDaily();
  else if (V.tab === 'other') drawSchool();
  else drawSettings();
}
function taskRow(t, list, opts = {}) {
  const dl = list === 'daily' ? daysLabel(t.days) : '';
  return '<div class="item" data-id="' + esc(t.id) + '" data-list="' + list + '">' +
    '<div class="edit" aria-hidden="true">' + I.pencil + '<span>Edit</span></div>' +
    '<button class="del" data-del tabindex="-1">' + I.trash + '<span>Delete</span></button>' +
    '<div class="tk' + (opts.done ? ' done' : '') + (opts.off ? ' off' : '') + '"' + (opts.off ? '' : ' role="button" tabindex="0" aria-pressed="' + !!opts.done + '"') + '>' +
    (opts.off ? '<div class="ck-off">' + I.cal + '</div>' : '<span class="ck">' + I.check + '</span>') +
    '<div class="m"><div class="n"><span>' + esc(t.name) + '</span></div>' +
    (t.note ? '<div class="no">' + esc(t.note) + '</div>' : '') +
    (dl ? '<div class="dy">' + esc(dl) + '</div>' : '') + '</div></div></div>';
}
function dailySub() {
  const list = todaysDaily(); const done = list.filter(isDone).length;
  const date = taskDate().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  return { text: list.length ? date + ' · ' + done + ' of ' + list.length + ' done' : date, pct: list.length ? done / list.length * 100 : 0 };
}
function schoolSub() {
  const left = schoolTodo().length, done = schoolDone().length, tot = left + done;
  const text = !tot ? 'Nothing to do' : !left ? 'All done' : left + ' left' + (done ? ' · ' + done + ' done' : '');
  return { text, pct: tot ? done / tot * 100 : 0 };
}
function drawDaily() {
  V.lastDay = taskDay();
  const list = todaysDaily(), off = offDaily(), sub = dailySub();
  let h = '<div class="head"><div><h1>Daily</h1><div class="sub" id="d-sub">' + esc(sub.text) + '</div></div>' +
    '<button class="addb" data-add="daily" aria-label="Add a daily task">' + I.plus + '</button></div>' +
    '<div class="bar"><div id="d-bar" style="width:' + sub.pct + '%"></div></div>';
  if (!D.daily.length) {
    h += '<div class="empty"><div class="big">No daily tasks yet</div>Tap + to add things you do every day (or on certain days). They uncheck themselves each morning at ' + esc(fmtTime12(D.settings.resetTime)) + '.</div>';
  } else {
    h += list.length ? '<div class="grp semi" data-grp="daily">' + list.map((t) => taskRow(t, 'daily', { done: isDone(t) })).join('') + '</div>'
      : '<div class="empty"><div class="big">Nothing scheduled today</div>Enjoy the day off.</div>';
    if (off.length) {
      h += '<button class="off-btn' + (V.offOpen ? ' open' : '') + '" data-offtoggle>' + I.chev + 'Not today (' + off.length + ')</button>' +
        (V.offOpen ? '<div class="grp semi offday" data-grp="offday">' + off.map((t) => taskRow(t, 'daily', { off: true })).join('') + '</div>' : '');
    }
  }
  $('p-daily').innerHTML = h;
}
function drawSchool() {
  const todo = schoolTodo(), done = schoolDone(), sub = schoolSub();
  let h = '<div class="head"><div><h1>Schoolwork</h1><div class="sub" id="s-sub">' + esc(sub.text) + '</div></div>' +
    '<button class="addb" data-add="other" aria-label="Add a schoolwork task">' + I.plus + '</button></div>' +
    '<div class="bar"><div id="s-bar" style="width:' + sub.pct + '%"></div></div>';
  if (!todo.length && !done.length) h += '<div class="empty"><div class="big">All clear</div>Tap + to add schoolwork.</div>';
  else if (todo.length) h += '<div class="grp semi" data-grp="other">' + todo.map((t) => taskRow(t, 'other')).join('') + '</div>';
  else h += '<div class="empty small">Everything is done.</div>';
  if (done.length) h += '<div class="section-label">Completed</div><div class="grp semi donegrp" data-grp="done">' + done.map((t) => taskRow(t, 'other', { done: true })).join('') + '</div>';
  $('p-other').innerHTML = h;
  clipDone();
}
// the 6th completed task is cut off partway and fades out at the bottom
function clipDone() {
  const g = document.querySelector('[data-grp="done"]'); if (!g) return;
  const items = g.children;
  g.classList.toggle('fade', items.length >= MAX_DONE);
  g.style.maxHeight = items.length >= MAX_DONE ? Math.round(items[MAX_DONE - 1].offsetTop + items[MAX_DONE - 1].offsetHeight * 0.55) + 'px' : '';
}
function drawSettings() {
  const since = D.versionSince ? new Date(D.versionSince).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '';
  const a = D.settings.accent, custom = !ACCENTS.some((x) => x[1] === a);
  $('p-settings').innerHTML = '<div class="head"><h1>Settings</h1></div>' +
    '<div class="section-label">Theme</div>' +
    '<div class="card semi"><div class="row col"><span class="lbl">Accent color</span><div class="swatches">' +
    ACCENTS.map(([n, c]) => '<button class="swatch' + (c === a ? ' on' : '') + '" data-accent="' + c + '" style="--c:' + c + '" aria-label="' + n + '"></button>').join('') +
    '<label class="swatch custom' + (custom ? ' on' : '') + '" style="--c:' + (custom ? a : '#888') + '" aria-label="Custom color"><input type="color" id="s-accent" value="' + esc(a) + '"></label>' +
    '</div></div>' +
    '<div class="row"><div class="thumb"' + (bgUrl ? ' style="background-image:url(\'' + bgUrl + '\')"' : '') + '>' + (bgUrl ? '' : I.image) + '</div>' +
    '<span class="lbl">Background picture<small>' + (bgUrl ? 'Shown darkened behind everything' : 'None (the default glow)') + '</small></span>' +
    '<div class="bg-btns"><button class="mini-btn accent" data-act="bg-pick">' + (bgUrl ? 'Change' : 'Choose') + '</button>' +
    (bgUrl ? '<button class="mini-btn" data-act="bg-remove">Remove</button>' : '') + '</div></div></div>' +
    '<div class="section-label">Daily tasks</div>' +
    '<div class="card semi"><label class="row"><span class="lbl">New day starts at<small>Daily tasks uncheck themselves at this time</small></span>' +
    '<input type="time" class="time-in" id="s-reset" value="' + esc(D.settings.resetTime) + '"></label></div>' +
    '<div class="section-label">Notifications</div>' +
    remindCard() +
    '<div class="section-label">Backup</div>' +
    '<div class="card semi"><button class="row" data-act="export"><span class="lbl">Export tasks<small>Save a backup file (to Files, for example)</small></span><span class="chev">' + I.chev + '</span></button>' +
    '<button class="row" data-act="import"><span class="lbl">Import tasks<small>Replace everything with a backup file</small></span><span class="chev">' + I.chev + '</span></button></div>' +
    '<div class="version">Markdown ' + APP_VERSION + (since ? '<br>Updated ' + esc(since) : '') + '</div>';
}
function updateProgress() {
  const d = dailySub(), s = schoolSub();
  if ($('d-sub')) $('d-sub').textContent = d.text;
  if ($('d-bar')) $('d-bar').style.width = d.pct + '%';
  if ($('s-sub')) $('s-sub').textContent = s.text;
  if ($('s-bar')) $('s-bar').style.width = s.pct + '%';
}
// redraw, sliding tasks from their old spots to their new ones
const pageY = (el) => { let y = 0; while (el && !el.classList.contains('page')) { y += el.offsetTop; el = el.offsetParent; } return y; };
function drawSliding(pageId, drawFn) {
  const before = new Map();
  $(pageId).querySelectorAll('.item').forEach((el) => before.set(el.dataset.id, pageY(el)));
  drawFn();
  $(pageId).querySelectorAll('.item').forEach((el) => {
    const y0 = before.get(el.dataset.id); if (y0 == null) { el.classList.add('pop'); return; }
    const dy = y0 - pageY(el); if (!dy) return;
    el.style.transition = 'none'; el.style.transform = 'translateY(' + dy + 'px)'; el.style.zIndex = '2';
    void el.offsetHeight;
    el.style.transition = 'transform .4s cubic-bezier(.2,.8,.2,1)'; el.style.transform = '';
    setTimeout(() => { el.style.transition = ''; el.style.zIndex = ''; }, 420);
  });
}

// ---------- checking off (tap anywhere on a task) ----------
let schoolTimer = 0;
function toggleCheck(item) {
  const id = item.dataset.id, list = item.dataset.list, tk = item.querySelector('.tk');
  if (list === 'daily') {
    const t = D.daily.find((x) => x.id === id); if (!t) return;
    t.doneOn = isDone(t) ? '' : taskDay();
    save();
    tk.classList.toggle('done', isDone(t)); tk.setAttribute('aria-pressed', isDone(t));
    updateProgress();
    return;
  }
  // Schoolwork: the line draws across, then the task slides down to Completed (or back up when unchecked)
  const t = D.other.find((x) => x.id === id); if (!t) return;
  if (t.doneAt) {
    t.doneAt = 0;
    D.other = D.other.filter((x) => x !== t); D.other.push(t); // back to the end of the to-do list
  } else t.doneAt = Date.now();
  save();
  tk.classList.toggle('done', !!t.doneAt);
  updateProgress();
  clearTimeout(schoolTimer);
  schoolTimer = setTimeout(() => { pruneDone(); save(); if (V.tab === 'other') drawSliding('p-other', drawSchool); }, 550);
}

// ---------- swipes and press-and-hold ----------
// swipe right: edit. swipe left: shows Delete (asks first). swipe all the way left: deletes right away.
const G = { item: null, mode: '', x0: 0, y0: 0, base: 0, tx: 0, timer: 0, dy: 0, tops: [], hs: [], items: [], from: 0, to: 0, pid: null };
const EDIT_AT = 72, OPEN_AT = 42, OPEN_W = 84;
const fullAt = (w) => w * 0.55;
let openItem = null;
function closeSwipe() {
  if (!openItem) return;
  const it = openItem; openItem = null;
  it.querySelector('.tk').style.transform = '';
  setTimeout(() => { if (openItem !== it) { it.classList.remove('open'); it.querySelector('.del').style.width = ''; } }, 260);
}
document.getElementById('app').addEventListener('pointerdown', (e) => {
  if (e.button > 0) return;
  const tk = e.target.closest('.tk'); if (!tk) return;
  const item = tk.parentElement;
  if (openItem && openItem !== item) { closeSwipe(); G.mode = 'eaten'; G.item = null; return; }
  G.item = item; G.mode = ''; G.pid = e.pointerId;
  G.x0 = localX(e); G.y0 = localY(e);
  G.base = item === openItem ? -OPEN_W : 0; G.tx = G.base;
  clearTimeout(G.timer);
  G.timer = setTimeout(() => { if (G.item === item && !G.mode) startDrag(); }, 380);
});
function gestureMove(x, y) {
  if (!G.item) return;
  const dx = x - G.x0, dy = y - G.y0;
  if (!G.mode) {
    if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) { G.mode = 'swipe'; clearTimeout(G.timer); G.item.classList.add('swiping'); }
    else if (Math.abs(dy) > 8) { G.mode = 'scroll'; clearTimeout(G.timer); return; }
    else return;
  }
  if (G.mode === 'swipe') {
    const w = G.item.offsetWidth;
    let tx = G.base + dx;
    if (tx > EDIT_AT) tx = EDIT_AT + (tx - EDIT_AT) / 3; // stretchy past the edit point
    tx = Math.max(-w, Math.min(w * 0.6, tx));
    G.tx = tx;
    G.item.querySelector('.tk').style.transform = 'translateX(' + tx + 'px)';
    G.item.querySelector('.edit').style.width = Math.max(0, tx) + 'px';
    G.item.querySelector('.del').style.width = Math.max(0, -tx) + 'px';
    // only the side being uncovered is shown
    G.item.classList.toggle('swipe-r', tx > 0);
    G.item.classList.toggle('swipe-l', tx < 0);
    G.item.classList.toggle('arm-edit', tx >= EDIT_AT);
    G.item.classList.toggle('arm-del', tx <= -fullAt(w));
  } else if (G.mode === 'drag') {
    G.dy = dy; dragUpdate();
  }
}
document.addEventListener('pointermove', (e) => { if (G.item && e.pointerId === G.pid) gestureMove(localX(e), localY(e)); });
// while swiping or dragging, stop the page from scrolling (and keep following the finger even if iOS stops pointer events)
document.addEventListener('touchmove', (e) => {
  if (!G.item || (G.mode !== 'swipe' && G.mode !== 'drag')) return;
  e.preventDefault();
  const t = e.touches[0]; if (t) { const p = toLocal(t.clientX, t.clientY); gestureMove(p.x, p.y); }
}, { passive: false });
function gestureEnd(cancel) {
  clearTimeout(G.timer);
  const item = G.item; if (!item) { if (G.mode === 'eaten') { G.mode = ''; suppressClick(); } return; }
  const mode = G.mode; G.item = null; G.mode = '';
  if (mode === 'swipe') {
    suppressClick();
    item.classList.remove('swiping', 'swipe-r', 'swipe-l', 'arm-edit', 'arm-del');
    const tk = item.querySelector('.tk'), del = item.querySelector('.del'), ed = item.querySelector('.edit');
    const w = item.offsetWidth, tx = G.tx;
    if (!cancel && tx <= -fullAt(w)) { swipeDelete(item); return; }
    if (!cancel && tx >= EDIT_AT) {
      tk.style.transform = ''; ed.style.transition = 'width .25s cubic-bezier(.2,.8,.2,1)'; ed.style.width = '0';
      item.classList.add('editing'); if (openItem === item) openItem = null;
      setTimeout(() => { item.classList.remove('editing'); ed.style.transition = ''; }, 260);
      openEditor(item.dataset.list, item.dataset.id);
      return;
    }
    if (!cancel && tx < -OPEN_AT) {
      tk.style.transform = 'translateX(-' + OPEN_W + 'px)'; del.style.width = OPEN_W + 'px'; item.classList.add('open'); openItem = item;
      return;
    }
    tk.style.transform = ''; item.classList.add('open'); if (openItem === item) openItem = null;
    ed.style.width = '0';
    setTimeout(() => { if (openItem !== item) { item.classList.remove('open'); del.style.width = ''; } }, 260);
  } else if (mode === 'drag') {
    finishDrag(); suppressClick();
  } else if (!mode && !cancel) {
    if (item === openItem) { closeSwipe(); suppressClick(); }
    // a plain tap checks the task off: that happens in the click handler below
  }
}
document.addEventListener('pointerup', (e) => { if (e.pointerId === G.pid) gestureEnd(false); });
document.addEventListener('pointercancel', (e) => {
  if (e.pointerId !== G.pid) return;
  // iOS may cancel pointer events once we take over the touch; the touchend below finishes it then
  if (G.mode === 'swipe' || G.mode === 'drag') return;
  gestureEnd(true);
});
document.addEventListener('touchend', () => { if (G.item && (G.mode === 'swipe' || G.mode === 'drag')) gestureEnd(false); });
document.addEventListener('touchcancel', () => { if (G.item && (G.mode === 'swipe' || G.mode === 'drag')) gestureEnd(false); });
let noClickUntil = 0;
function suppressClick() { noClickUntil = Date.now() + 350; }

// swiped all the way left: slide it off, close the gap, delete (no question)
function swipeDelete(item) {
  const tk = item.querySelector('.tk'), del = item.querySelector('.del'), w = item.offsetWidth;
  if (openItem === item) openItem = null;
  item.classList.add('open', 'arm-del');
  tk.style.transform = 'translateX(-' + w + 'px)'; del.style.transition = 'width .25s'; del.style.width = w + 'px';
  setTimeout(() => {
    item.style.height = item.offsetHeight + 'px'; void item.offsetHeight;
    item.classList.add('removing'); item.style.height = '0px';
    setTimeout(() => { removeTask(item.dataset.list, item.dataset.id); }, 260);
  }, 230);
}
function removeTask(list, id) {
  if (list === 'daily') D.daily = D.daily.filter((x) => x.id !== id); else D.other = D.other.filter((x) => x.id !== id);
  save(); draw();
}

function startDrag() {
  const item = G.item, grp = item.parentElement;
  if (!grp || !['daily', 'offday', 'other'].includes(grp.dataset.grp)) return;
  closeSwipe();
  G.mode = 'drag'; G.dy = 0;
  G.items = Array.from(grp.children);
  G.tops = G.items.map((el) => el.offsetTop); G.hs = G.items.map((el) => el.offsetHeight);
  G.from = G.to = G.items.indexOf(item);
  grp.classList.add('dragging'); item.classList.add('lift');
  try { if (navigator.vibrate) navigator.vibrate(10); } catch (e) {}
}
function dragUpdate() {
  const i = G.from, items = G.items, n = items.length;
  const minDy = -G.tops[i], maxDy = (G.tops[n - 1] + G.hs[n - 1]) - (G.tops[i] + G.hs[i]);
  const dy = Math.max(minDy - 10, Math.min(maxDy + 10, G.dy));
  items[i].style.transform = 'translateY(' + dy + 'px)';
  const center = G.tops[i] + G.hs[i] / 2 + dy;
  let t = i;
  for (let j = i + 1; j < n; j++) if (center > G.tops[j] + G.hs[j] / 2) t = j;
  for (let j = i - 1; j >= 0; j--) if (center < G.tops[j] + G.hs[j] / 2) t = j;
  G.to = t;
  items.forEach((el, j) => {
    if (j === i) return;
    let s = 0;
    if (i < t && j > i && j <= t) s = -G.hs[i];
    if (t < i && j >= t && j < i) s = G.hs[i];
    el.style.transform = s ? 'translateY(' + s + 'px)' : '';
  });
}
function finishDrag() {
  const items = G.items, i = G.from, t = G.to, item = items[i], grp = item.parentElement;
  // slide the lifted task into its new spot, then save the new order
  let target = 0;
  if (t > i) for (let j = i + 1; j <= t; j++) target += G.hs[j];
  if (t < i) for (let j = t; j < i; j++) target -= G.hs[j];
  item.style.transition = 'transform .2s ease'; item.style.transform = 'translateY(' + target + 'px)';
  item.classList.remove('lift');
  setTimeout(() => {
    grp.classList.remove('dragging');
    if (t !== i) {
      const list = item.dataset.list === 'daily' ? D.daily : D.other;
      const ids = items.map((el) => el.dataset.id);
      const moved = ids.splice(i, 1)[0]; ids.splice(t, 0, moved);
      // move the task in the full list, so tasks not shown here keep their places
      const from = list.findIndex((x) => x.id === moved);
      const task = list.splice(from, 1)[0];
      const after = t > 0 ? ids[t - 1] : null;
      const at = after ? list.findIndex((x) => x.id === after) + 1 : list.findIndex((x) => x.id === ids[1]);
      list.splice(at < 0 ? 0 : at, 0, task);
      save();
    }
    draw();
  }, 210);
}

// taps on the pages
document.getElementById('app').addEventListener('click', (e) => {
  const del = e.target.closest('[data-del]');
  if (del) { const it = del.closest('.item'); askDelete(it.dataset.list, it.dataset.id); return; }
  if (Date.now() < noClickUntil) return;
  if (openItem) { closeSwipe(); return; }
  const tk = e.target.closest('.tk');
  if (tk) { if (tk.classList.contains('off')) toast('Not on today’s list. Swipe right to edit.'); else toggleCheck(tk.parentElement); return; }
  const add = e.target.closest('[data-add]');
  if (add) { openEditor(add.dataset.add, null); return; }
  if (e.target.closest('[data-offtoggle]')) { V.offOpen = !V.offOpen; drawDaily(); return; }
  const sw = e.target.closest('[data-accent]');
  if (sw) { setAccent(sw.dataset.accent); return; }
  const act = e.target.closest('[data-act]'); if (!act) return;
  if (act.dataset.act === 'export') exportTasks();
  else if (act.dataset.act === 'import') importTasks();
  else if (act.dataset.act === 'bg-pick') pickBackground();
  else if (act.dataset.act === 'bg-remove') removeBackground();
  else if (act.dataset.act === 'remind-toggle') toggleReminders();
  else if (act.dataset.act === 'remind-test') testReminder();
});
document.getElementById('app').addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('tk') && !e.target.classList.contains('off')) { e.preventDefault(); toggleCheck(e.target.parentElement); }
});
document.getElementById('app').addEventListener('change', (e) => {
  if (e.target.id === 's-reset' && /^\d{2}:\d{2}$/.test(e.target.value)) {
    D.settings.resetTime = e.target.value; save();
    toast('New day starts at ' + fmtTime12(D.settings.resetTime));
  }
  if (e.target.id === 's-remind' && /^\d{2}:\d{2}$/.test(e.target.value)) {
    D.settings.remind.time = e.target.value; save(); syncReminderSoon(true);
    toast('Reminder at ' + fmtTime12(D.settings.remind.time));
  }
});
document.getElementById('app').addEventListener('input', (e) => {
  if (e.target.id === 's-accent') { setAccent(e.target.value); e.target.parentElement.style.setProperty('--c', e.target.value); }
});

// ---------- add / edit sheet ----------
const ED = { list: 'daily', id: null, days: ALL_DAYS.slice() };
function openEditor(list, id) {
  const t = id ? (list === 'daily' ? D.daily : D.other).find((x) => x.id === id) : null;
  if (id && !t) return;
  ED.list = list; ED.id = id; ED.days = t && t.days ? t.days.slice() : ALL_DAYS.slice();
  const title = (t ? 'Edit ' : 'New ') + (list === 'daily' ? 'daily task' : 'schoolwork');
  $('sheet').innerHTML = '<div class="sh-h">' + title + '</div>' +
    '<input class="fld" id="e-name" type="text" placeholder="' + (list === 'daily' ? 'Task name' : 'What do you need to do?') + '" maxlength="200" enterkeyhint="done" autocomplete="off" value="' + esc(t ? t.name : '') + '">' +
    '<textarea class="fld" id="e-note" placeholder="Note (optional)" rows="2" maxlength="2000">' + esc(t ? t.note : '') + '</textarea>' +
    (list === 'daily' ? '<div class="lbl2">Repeat on</div><div class="days" id="e-days">' + dayChips() + '</div>' : '') +
    '<div class="acts"><button class="btn sec" data-e="cancel">Cancel</button><button class="btn accent" data-e="save">Save</button></div>' +
    (t ? '<button class="del-link" data-e="delete">Delete task</button>' : '');
  $('scrim').classList.add('show'); $('sheet').classList.add('show');
  // a new task opens the keyboard right away (this has to happen during the tap for iOS to allow it)
  if (!t) $('e-name').focus();
}
function dayChips() {
  return [1, 2, 3, 4, 5, 6, 0].map((n) => '<button data-day="' + n + '" class="' + (ED.days.includes(n) ? 'on' : '') + '" aria-label="' + DAY_SHORT[n] + '">' + DAY_SHORT[n][0] + '</button>').join('');
}
function closeEditor() {
  if (isTyping()) document.activeElement.blur();
  $('sheet').classList.remove('show');
  if (!$('dlg').classList.contains('show')) $('scrim').classList.remove('show');
}
function saveEditor() {
  const name = $('e-name').value.trim(), note = $('e-note').value.trim();
  if (!name) { toast('Give the task a name'); $('e-name').focus(); return; }
  const list = ED.list === 'daily' ? D.daily : D.other;
  const now = Date.now();
  if (ED.id) {
    const t = list.find((x) => x.id === ED.id);
    if (t) { t.name = name; t.note = note; t.updatedAt = now; if (ED.list === 'daily') t.days = ED.days.slice(); }
  } else {
    const t = { id: uid(), name, note, createdAt: now, updatedAt: now };
    if (ED.list === 'daily') { t.days = ED.days.slice(); t.doneOn = ''; } else t.doneAt = 0;
    list.push(t);
  }
  save(); closeEditor(); draw();
  if (ED.list === 'daily' && !ED.id && !ED.days.includes(taskDate().getDay())) toast('Added. It shows up on its days.');
}
$('sheet').addEventListener('click', (e) => {
  const d = e.target.closest('[data-day]');
  if (d) {
    const n = +d.dataset.day;
    if (ED.days.includes(n)) { if (ED.days.length === 1) { toast('Pick at least one day'); return; } ED.days = ED.days.filter((x) => x !== n); }
    else ED.days.push(n);
    ED.days = ALL_DAYS.filter((x) => ED.days.includes(x));
    $('e-days').innerHTML = dayChips();
    return;
  }
  const b = e.target.closest('[data-e]'); if (!b) return;
  if (b.dataset.e === 'cancel') closeEditor();
  else if (b.dataset.e === 'save') saveEditor();
  else if (b.dataset.e === 'delete') { const list = ED.list, id = ED.id; closeEditor(); setTimeout(() => askDelete(list, id), 200); }
});
$('sheet').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'e-name') { e.preventDefault(); saveEditor(); } });

// ---------- dialogs and toast ----------
let dlgClose = null;
function openDlg(html, onClose) {
  $('dlg').innerHTML = html; dlgClose = onClose || null;
  $('scrim').classList.add('show'); $('dlg').classList.add('show');
}
function closeDlg() { $('dlg').classList.remove('show'); $('scrim').classList.remove('show'); const f = dlgClose; dlgClose = null; if (f) f(); }
$('scrim').addEventListener('click', () => {
  if ($('dlg').classList.contains('show')) closeDlg();
  else if ($('sheet').classList.contains('show')) closeEditor();
});
function confirmDlg(title, msg, ok = 'OK', danger = false) {
  return new Promise((res) => {
    openDlg('<h2>' + esc(title) + '</h2><p>' + esc(msg) + '</p><div class="acts"><button class="btn sec" data-a="no">Cancel</button><button class="btn ' + (danger ? 'danger' : 'accent') + '" data-a="yes">' + esc(ok) + '</button></div>', () => res(false));
    $('dlg').onclick = (e) => { const b = e.target.closest('[data-a]'); if (!b) return; dlgClose = null; closeDlg(); res(b.dataset.a === 'yes'); };
  });
}
async function askDelete(list, id) {
  const arr = list === 'daily' ? D.daily : D.other;
  const t = arr.find((x) => x.id === id); if (!t) return;
  const yes = await confirmDlg('Delete this task?', '“' + t.name + '” will be removed.', 'Delete', true);
  if (!yes) { closeSwipe(); return; }
  openItem = null;
  removeTask(list, id);
}
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2200); }

// ---------- backup ----------
async function exportTasks() {
  const data = { app: 'Markdown', version: 1, exportedAt: new Date().toISOString(), daily: D.daily, other: D.other, settings: D.settings };
  const name = 'markdown-backup-' + dayKey(new Date()) + '.json';
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const f = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f], title: 'Markdown backup' }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
}
function importTasks() {
  const el = $('f-json'); el.value = '';
  el.onchange = async () => {
    const file = el.files[0]; if (!file) return;
    let x;
    try { x = JSON.parse(await file.text()); } catch (e) { await confirmDlg('Import failed', 'That file is not a Markdown backup.', 'OK'); return; }
    if (!x || (!Array.isArray(x.daily) && !Array.isArray(x.other))) { await confirmDlg('Import failed', 'That file is not a Markdown backup.', 'OK'); return; }
    const n = normalize(x);
    const yes = await confirmDlg('Replace all tasks?', 'This replaces everything with the ' + plural(n.daily.length, 'daily task') + ' and ' + plural(n.other.length, 'schoolwork task') + ' in the file.', 'Replace', true);
    if (!yes) return;
    n.appVersion = D.appVersion; n.versionSince = D.versionSince;
    n.settings.remind = D.settings.remind; // reminders are set up per phone, not taken from the file
    D = n; pruneDone(); save(); applyAccent(); draw(); toast('Tasks imported');
  };
  el.click();
}

// ---------- reminders (notifications) ----------
// The phone signs up for push notifications and sends the reminder time plus the daily tasks (names, days,
// when they were last checked) and how much schoolwork is left to the reminder server. At the reminder time the
// server works out what's still left today and, if anything is, sends a notification.
function remindCard() {
  const r = D.settings.remind;
  if (!PUSH_URL) return '<div class="card semi"><div class="row soon"><span class="lbl">Reminders<small>Coming in a later version</small></span></div></div>';
  return '<div class="card semi">' +
    '<button class="row" data-act="remind-toggle" role="switch" aria-checked="' + r.on + '"><span class="lbl">Reminders<small>A notification if daily tasks or schoolwork are left</small></span><span class="switch' + (r.on ? ' on' : '') + '"></span></button>' +
    (r.on ? '<label class="row"><span class="lbl">Remind me at</span><input type="time" class="time-in" id="s-remind" value="' + esc(r.time) + '"></label>' +
      '<button class="row" data-act="remind-test"><span class="lbl">Send a test notification</span><span class="chev">' + I.chev + '</span></button>' : '') +
    '</div>';
}
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function keyBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
  const b = atob(s); return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
async function pushSub(create) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub && create) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) });
  return sub;
}
async function postPush(path, body) {
  const res = await fetch(PUSH_URL + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.text().catch(() => '')) || 'The reminder service answered ' + res.status);
  return res;
}
function reminderState(sub, changed) {
  const r = D.settings.remind;
  return {
    subscription: sub.toJSON(), on: r.on, time: r.time, changed: !!changed,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone, resetTime: D.settings.resetTime,
    daily: D.daily.map((t) => ({ name: t.name.slice(0, 80), days: t.days, doneOn: t.doneOn })),
    schoolLeft: schoolTodo().length,
  };
}
async function syncReminder(changed) {
  if (!PUSH_URL || !D.settings.remind.on || !pushSupported()) return;
  try { const sub = await pushSub(false); if (sub) await postPush('/save', reminderState(sub, changed)); } catch (e) { /* tried again on the next change or launch */ }
}
let remindTimer = 0, remindChanged = false;
function syncReminderSoon(changed) {
  if (!PUSH_URL || !D.settings.remind.on) return;
  if (changed) remindChanged = true;
  clearTimeout(remindTimer);
  remindTimer = setTimeout(() => { const c = remindChanged; remindChanged = false; syncReminder(c); }, 2000);
}
async function toggleReminders() {
  const r = D.settings.remind;
  if (r.on) {
    r.on = false; save(); drawSettings();
    try { const sub = await pushSub(false); if (sub) await postPush('/remove', { endpoint: sub.endpoint }); } catch (e) {}
    toast('Reminders off');
    return;
  }
  if (!pushSupported()) { confirmDlg('Open Markdown from the home screen', 'Reminders only work in the app opened from its home screen icon, not in Safari.', 'OK'); return; }
  // iOS only asks for permission straight after a tap, so this comes before anything else
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { confirmDlg('Notifications are blocked', 'Allow notifications for Markdown in the iPhone Settings app (Notifications → Markdown), then try again.', 'OK'); return; }
  try {
    const sub = await pushSub(true);
    r.on = true;
    await postPush('/save', reminderState(sub, true));
    save(); drawSettings(); toast('Reminders on at ' + fmtTime12(r.time));
  } catch (err) {
    r.on = false; save(); drawSettings();
    confirmDlg('Could not turn on reminders', (err && err.message) || String(err), 'OK');
  }
}
async function testReminder() {
  try {
    const sub = await pushSub(false);
    if (!sub) throw new Error('This phone is not signed up for notifications. Turn Reminders off and on again.');
    await postPush('/test', { endpoint: sub.endpoint });
    toast('Test sent. It should arrive in a few seconds.');
  } catch (err) { confirmDlg('Test failed', (err && err.message) || String(err), 'OK'); }
}

// ---------- new day ----------
// when the reset time passes (while open, or when coming back to the app), daily tasks show unchecked again
function checkNewDay() { if (V.lastDay && V.lastDay !== taskDay()) { V.lastDay = taskDay(); if (V.tab === 'daily') drawDaily(); } }
setInterval(checkNewDay, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkNewDay(); });
window.addEventListener('pageshow', checkNewDay);

// ---------- start ----------
load();
if (D.appVersion !== APP_VERSION) { D.appVersion = APP_VERSION; D.versionSince = Date.now(); save(); }
applyAccent();
V.lastDay = taskDay();
moveHighlight();
draw();
IDB.open().then(() => IDB.get('bg')).then((b) => { if (b) { showBg(b); if (V.tab === 'settings') drawSettings(); } }).catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
syncReminder(false);
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncReminder(false); });
