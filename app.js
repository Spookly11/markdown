'use strict';
// Version: raise the middle number with every change to the app.
const APP_VERSION = '1.0.0';
// Markdown for iPhone: a home screen web app for to-do lists. Tasks live on the phone (localStorage).

// ---------- small helpers ----------
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const dayKey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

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
const isTyping = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && a.type !== 'file'; };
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
  check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  cal: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
};

// ---------- data ----------
// D.daily: [{ id, name, note, days: [weekday numbers, 0 = Sunday], doneOn: 'YYYY-MM-DD' or '', createdAt, updatedAt }]
// D.other: [{ id, name, note, createdAt, updatedAt }]
// A daily task counts as done when doneOn is the current "task day", so tasks uncheck themselves at the reset time.
const KEY = 'markdown-data';
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const emptyData = () => ({ version: 1, daily: [], other: [], settings: { resetTime: '04:00' }, appVersion: '', versionSince: 0 });
let D = emptyData();
function load() {
  try { const s = localStorage.getItem(KEY); if (s) D = normalize(JSON.parse(s)); } catch (e) { D = emptyData(); }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { toast('Could not save on this phone'); }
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
    id: str(t.id || uid(), 40), name: str(t.name, 200), note: str(t.note, 2000), createdAt: +t.createdAt || Date.now(), updatedAt: +t.updatedAt || Date.now(),
  }));
  const s = x.settings || {};
  if (/^\d{2}:\d{2}$/.test(s.resetTime || '')) d.settings.resetTime = s.resetTime;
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
  else if (V.tab === 'other') drawOther();
  else drawSettings();
}
function taskRow(t, list, opts = {}) {
  const dl = list === 'daily' ? daysLabel(t.days) : '';
  return '<div class="item" data-id="' + esc(t.id) + '" data-list="' + list + '">' +
    '<button class="del" data-del tabindex="-1">Delete</button>' +
    '<div class="tk' + (opts.done ? ' done' : '') + '">' +
    (opts.off ? '<div class="ck-off">' + I.cal + '</div>' : '<button class="ck" data-ck aria-label="Check off ' + esc(t.name) + '">' + I.check + '</button>') +
    '<div class="m"><div class="n"><span>' + esc(t.name) + '</span></div>' +
    (t.note ? '<div class="no">' + esc(t.note) + '</div>' : '') +
    (dl ? '<div class="dy">' + esc(dl) + '</div>' : '') + '</div></div></div>';
}
function dailySub() {
  const list = todaysDaily(); const done = list.filter(isDone).length;
  const date = taskDate().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  return { text: list.length ? date + ' · ' + done + ' of ' + list.length + ' done' : date, pct: list.length ? done / list.length * 100 : 0 };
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
function drawOther() {
  let h = '<div class="head"><div><h1>Other</h1><div class="sub">' + (D.other.length ? plural(D.other.length, 'task') + ' to do' : 'Nothing to do') + '</div></div>' +
    '<button class="addb" data-add="other" aria-label="Add a task">' + I.plus + '</button></div>';
  h += D.other.length ? '<div class="grp semi" data-grp="other">' + D.other.map((t) => taskRow(t, 'other', { done: pendingDone.has(t.id) })).join('') + '</div>'
    : '<div class="empty"><div class="big">All clear</div>Tap + to add a task. Checked tasks disappear.</div>';
  $('p-other').innerHTML = h;
}
function drawSettings() {
  const since = D.versionSince ? new Date(D.versionSince).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '';
  $('p-settings').innerHTML = '<div class="head"><h1>Settings</h1></div>' +
    '<div class="section-label">Daily tasks</div>' +
    '<div class="card semi"><label class="row"><span class="lbl">New day starts at<small>Daily tasks uncheck themselves at this time</small></span>' +
    '<input type="time" class="time-in" id="s-reset" value="' + esc(D.settings.resetTime) + '"></label></div>' +
    '<div class="section-label">Notifications</div>' +
    '<div class="card semi"><div class="row soon"><span class="lbl">Reminders<small>Coming in a later version</small></span></div></div>' +
    '<div class="section-label">Backup</div>' +
    '<div class="card semi"><button class="row" data-act="export"><span class="lbl">Export tasks<small>Save a backup file (to Files, for example)</small></span><span class="chev">' + I.chev + '</span></button>' +
    '<button class="row" data-act="import"><span class="lbl">Import tasks<small>Replace everything with a backup file</small></span><span class="chev">' + I.chev + '</span></button></div>' +
    '<div class="version">Markdown ' + APP_VERSION + (since ? '<br>Updated ' + esc(since) : '') + '</div>';
}
// check a daily task in place, so the line and the progress bar animate
function updateDailyProgress() {
  const sub = dailySub();
  const s = $('d-sub'), b = $('d-bar');
  if (s) s.textContent = sub.text;
  if (b) b.style.width = sub.pct + '%';
}

// ---------- checking off ----------
const pendingDone = new Map(); // other tasks that were just checked and are about to disappear
function toggleCheck(item) {
  const id = item.dataset.id, list = item.dataset.list, tk = item.querySelector('.tk');
  if (list === 'daily') {
    const t = D.daily.find((x) => x.id === id); if (!t) return;
    t.doneOn = isDone(t) ? '' : taskDay();
    save();
    tk.classList.toggle('done', isDone(t));
    updateDailyProgress();
    return;
  }
  // other: the line draws across, then the task slides away. Tap again before it goes to keep it.
  if (pendingDone.has(id)) { clearTimeout(pendingDone.get(id)); pendingDone.delete(id); tk.classList.remove('done'); return; }
  tk.classList.add('done');
  pendingDone.set(id, setTimeout(() => {
    tk.classList.add('gone');
    setTimeout(() => {
      pendingDone.delete(id);
      D.other = D.other.filter((x) => x.id !== id); save();
      if (V.tab === 'other') drawOther();
    }, 320);
  }, 900));
}

// ---------- swipe to delete, press and hold to reorder ----------
const G = { item: null, mode: '', x0: 0, y0: 0, base: 0, tx: 0, timer: 0, dy: 0, tops: [], hs: [], items: [], from: 0, to: 0, pid: null };
let openItem = null;
function closeSwipe() {
  if (!openItem) return;
  const it = openItem; openItem = null;
  it.querySelector('.tk').style.transform = '';
  it.classList.remove('open');
  setTimeout(() => { if (openItem !== it) { it.querySelector('.del').style.width = ''; } }, 260);
}
function pageOf(el) { return el.closest('.page'); }
document.getElementById('app').addEventListener('pointerdown', (e) => {
  if (e.button > 0) return;
  const tk = e.target.closest('.tk'); if (!tk || e.target.closest('[data-ck]')) return;
  const item = tk.parentElement;
  if (openItem && openItem !== item) { closeSwipe(); G.mode = 'eaten'; G.item = null; return; }
  G.item = item; G.mode = ''; G.pid = e.pointerId;
  G.x0 = localX(e); G.y0 = localY(e);
  G.base = item === openItem ? -84 : 0; G.tx = G.base;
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
    if (tx > 0) tx = tx / 4; // a little stretch to the right
    tx = Math.max(-w * 0.75, tx);
    G.tx = tx;
    G.item.querySelector('.tk').style.transform = 'translateX(' + tx + 'px)';
    G.item.querySelector('.del').style.width = Math.max(84, -tx) + 'px';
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
    item.classList.remove('swiping');
    const tk = item.querySelector('.tk'), del = item.querySelector('.del');
    if (G.tx < -42 && !cancel) {
      tk.style.transform = 'translateX(-84px)'; del.style.width = '84px'; item.classList.add('open'); openItem = item;
    } else {
      tk.style.transform = ''; item.classList.add('open'); if (openItem === item) openItem = null;
      setTimeout(() => { if (openItem !== item) { item.classList.remove('open'); del.style.width = ''; } }, 260);
    }
    suppressClick();
  } else if (mode === 'drag') {
    finishDrag(); suppressClick();
  } else if (!mode && !cancel) {
    if (item === openItem) { closeSwipe(); suppressClick(); }
    // a plain tap on a task opens it for editing: that happens in the click handler below, so the
    // click that follows the tap doesn't land on the sheet's backdrop and close it again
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

function startDrag() {
  const item = G.item, grp = item.parentElement;
  if (!grp || !grp.dataset.grp) return;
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
      // move the task in the full list, so tasks hidden today keep their places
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

// taps on buttons inside the pages
document.getElementById('app').addEventListener('click', (e) => {
  const ck = e.target.closest('[data-ck]');
  if (ck) { if (openItem) { closeSwipe(); return; } toggleCheck(ck.closest('.item')); return; }
  const del = e.target.closest('[data-del]');
  if (del) { const it = del.closest('.item'); askDelete(it.dataset.list, it.dataset.id); return; }
  if (Date.now() < noClickUntil) return;
  if (openItem) { closeSwipe(); return; }
  const add = e.target.closest('[data-add]');
  if (add) { openEditor(add.dataset.add, null); return; }
  if (e.target.closest('[data-offtoggle]')) { V.offOpen = !V.offOpen; drawDaily(); return; }
  const tk = e.target.closest('.tk');
  if (tk) { const it = tk.parentElement; openEditor(it.dataset.list, it.dataset.id); return; }
  const act = e.target.closest('[data-act]');
  if (act && act.dataset.act === 'export') exportTasks();
  if (act && act.dataset.act === 'import') importTasks();
});
document.getElementById('app').addEventListener('change', (e) => {
  if (e.target.id === 's-reset' && /^\d{2}:\d{2}$/.test(e.target.value)) {
    D.settings.resetTime = e.target.value; save();
    toast('New day starts at ' + fmtTime12(D.settings.resetTime));
  }
});

// ---------- add / edit sheet ----------
const ED = { list: 'daily', id: null, days: ALL_DAYS.slice() };
function openEditor(list, id) {
  const t = id ? (list === 'daily' ? D.daily : D.other).find((x) => x.id === id) : null;
  if (id && !t) return;
  ED.list = list; ED.id = id; ED.days = t && t.days ? t.days.slice() : ALL_DAYS.slice();
  const title = (t ? 'Edit ' : 'New ') + (list === 'daily' ? 'daily task' : 'task');
  $('sheet').innerHTML = '<div class="sh-h">' + title + '</div>' +
    '<input class="fld" id="e-name" type="text" placeholder="Task name" maxlength="200" enterkeyhint="done" autocomplete="off" value="' + esc(t ? t.name : '') + '">' +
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
    if (ED.list === 'daily') { t.days = ED.days.slice(); t.doneOn = ''; }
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
  if (list === 'daily') D.daily = D.daily.filter((x) => x.id !== id); else D.other = D.other.filter((x) => x.id !== id);
  save(); draw();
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
    const yes = await confirmDlg('Replace all tasks?', 'This replaces everything with the ' + plural(n.daily.length, 'daily task') + ' and ' + plural(n.other.length, 'other task') + ' in the file.', 'Replace', true);
    if (!yes) return;
    n.appVersion = D.appVersion; n.versionSince = D.versionSince;
    D = n; save(); draw(); toast('Tasks imported');
  };
  el.click();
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
V.lastDay = taskDay();
moveHighlight();
draw();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
