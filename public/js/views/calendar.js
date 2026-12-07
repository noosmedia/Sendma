// Sendma – Kalender (Monat, Woche, Tag, Liste) mit eigenen Kalendern, CalDAV und Google
import { $, $$, h, esc, icon, api, toast, errToast, menu, modal, confirmBox, debounce } from '../ui.js';
import { on } from '../store.js';

const DAY = 86400000;
const HOUR_PX = 52;
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const COLORS = ['#8b5cf6', '#22d3ee', '#f472b6', '#34d399', '#fbbf24', '#fb7185', '#60a5fa', '#a3e635', '#f97316', '#c084fc'];
const REMINDERS = [[-1, 'keine'], [0, 'zum Zeitpunkt'], [5, '5 Minuten vorher'], [10, '10 Minuten vorher'], [15, '15 Minuten vorher'], [30, '30 Minuten vorher'], [60, '1 Stunde vorher'], [120, '2 Stunden vorher'], [1440, '1 Tag vorher'], [2880, '2 Tage vorher'], [10080, '1 Woche vorher']];
const REPEAT = [['none', 'keine'], ['daily', 'täglich'], ['weekdays', 'werktags (Mo–Fr)'], ['weekly', 'wöchentlich'], ['monthly', 'monatlich'], ['yearly', 'jährlich']];
export const CALDAV_PRESETS = [
  ['nextcloud', 'Nextcloud', '', 'https://DEIN-SERVER/remote.php/dav', 'Adresse deines Nextcloud-Servers mit /remote.php/dav am Ende. Bei Zwei-Faktor-Anmeldung ein App-Passwort anlegen (Einstellungen → Sicherheit).'],
  ['icloud', 'iCloud', 'https://caldav.icloud.com/', '', 'Apple-ID als Benutzername und ein app-spezifisches Passwort (appleid.apple.com → Anmeldung und Sicherheit).'],
  ['mailbox', 'mailbox.org', 'https://dav.mailbox.org/caldav/', '', 'Benutzername ist deine mailbox.org-Adresse.'],
  ['posteo', 'Posteo', 'https://posteo.de:8443/', '', 'Benutzername ist deine Posteo-Adresse. Den Kalender gibt es in den Posteo-Einstellungen.'],
  ['other', 'Anderer CalDAV-Server', '', 'https://…', 'Adresse aus der Anleitung deines Anbieters. Meist reicht die Startadresse – Sendma sucht die Kalender selbst.'],
];

let root, st, offs = [];

const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };
const startOfWeek = (t) => { const d = new Date(startOfDay(t)); const wd = (d.getDay() + 6) % 7; return addDays(d.getTime(), -wd); };
const startOfMonth = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
const fmtTime = (t) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const fmtDay = (t, o = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(t).toLocaleDateString('de-DE', o);
const sameDay = (a, b) => startOfDay(a) === startOfDay(b);
const dateVal = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const timeVal = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const parseDT = (dv, tv) => { const [y, m, d] = dv.split('-').map(Number); const [hh, mm] = (tv || '00:00').split(':').map(Number); return new Date(y, m - 1, d, hh || 0, mm || 0).getTime(); };

export function render(container) {
  root = container;
  st = {
    view: localStorage.getItem('sendma.calView') || 'month',
    date: Date.now(),
    cals: [], accounts: [], events: [],
  };
  root.innerHTML = `<div class="calview">
    <aside class="pane cal-side">
      <button class="compose-btn cal-new" id="cv-new">${icon('plus')}<span>Neuer Termin</span></button>
      <div class="mini" id="cv-mini"></div>
      <div class="cal-lists" id="cv-lists"></div>
      <button class="btn sm" id="cv-add">${icon('plus')}Kalender hinzufügen</button>
    </aside>
    <section class="pane cal-main">
      <div class="cal-head">
        <div class="row"><button class="btn sm" id="cv-today">Heute</button>
          <button class="icon-btn sm" id="cv-prev" data-tip="Zurück">${icon('chevLeft')}</button><button class="icon-btn sm" id="cv-next" data-tip="Weiter">${icon('chevRight')}</button>
          <h2 class="grad" id="cv-title"></h2></div>
        <div class="row"><button class="icon-btn sm" id="cv-sync" data-tip="Kalender abgleichen">${icon('refresh')}</button>
          <div class="seg" id="cv-views"><button data-v="month">Monat</button><button data-v="week">Woche</button><button data-v="day">Tag</button><button data-v="list">Liste</button></div></div>
      </div>
      <div class="cal-body" id="cv-body"></div>
    </section>
  </div>`;
  bind();
  loadCalendars().then(load);
  offs = [on('calendar', debounce(() => loadCalendars().then(load), 300))];
  document.title = 'Kalender – Sendma';
}
export function destroy() { offs.forEach((f) => f()); offs = []; }

async function loadCalendars() {
  try { const r = await api('/cal/calendars'); st.cals = r.calendars; st.accounts = r.accounts; } catch (e) { errToast(e); }
  drawLists();
}

function range() {
  if (st.view === 'month') { const s = startOfWeek(startOfMonth(st.date)); return [s, addDays(s, 42)]; }
  if (st.view === 'week') { const s = startOfWeek(st.date); return [s, addDays(s, 7)]; }
  if (st.view === 'day') { const s = startOfDay(st.date); return [s, addDays(s, 1)]; }
  const s = startOfDay(st.date); return [s, addDays(s, 90)];
}

let reqId = 0;
async function load() {
  const id = ++reqId;
  const [from, to] = range();
  try {
    const ev = await api(`/cal/events?from=${from}&to=${to}`);
    if (id !== reqId) return;
    st.events = ev;
  } catch (e) { errToast(e); st.events = []; }
  draw();
}

function draw() {
  $$('#cv-views button').forEach((b) => b.classList.toggle('on', b.dataset.v === st.view));
  const d = new Date(st.date);
  const t = $('#cv-title');
  if (st.view === 'month') t.textContent = d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  else if (st.view === 'week') { const s = startOfWeek(st.date), e = addDays(s, 6); t.textContent = `${fmtDay(s, { day: 'numeric', month: 'short' })} – ${fmtDay(e, { day: 'numeric', month: 'short', year: 'numeric' })}`; }
  else if (st.view === 'day') t.textContent = fmtDay(st.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  else t.textContent = `Ab ${fmtDay(st.date, { day: 'numeric', month: 'long' })}`;
  drawMini();
  const body = $('#cv-body');
  body.className = `cal-body v-${st.view}`;
  if (st.view === 'month') drawMonth(body);
  else if (st.view === 'list') drawList(body);
  else drawWeek(body, st.view === 'day' ? 1 : 7);
}

// ---------- Seitenleiste ----------
function drawMini() {
  const el = $('#cv-mini');
  const m0 = startOfMonth(st.miniDate || st.date);
  const s = startOfWeek(m0);
  const month = new Date(m0).getMonth();
  const busy = new Set(st.events.map((e) => startOfDay(e.start)));
  let html = `<div class="mini-head"><button class="icon-btn sm" data-mm="-1">${icon('chevLeft')}</button><b>${new Date(m0).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</b><button class="icon-btn sm" data-mm="1">${icon('chevRight')}</button></div><div class="mini-grid">`;
  html += WD.map((w) => `<span class="wd">${w[0]}</span>`).join('');
  for (let i = 0; i < 42; i++) {
    const day = addDays(s, i); const dd = new Date(day);
    const cls = [dd.getMonth() !== month ? 'out' : '', sameDay(day, Date.now()) ? 'today' : '', sameDay(day, st.date) ? 'sel' : '', busy.has(day) ? 'busy' : ''].join(' ');
    html += `<button class="md ${cls}" data-day="${day}">${dd.getDate()}</button>`;
  }
  el.innerHTML = html + '</div>';
}

function drawLists() {
  const el = $('#cv-lists'); if (!el) return;
  const groups = [{ title: 'Eigene Kalender', acc: null, cals: st.cals.filter((c) => !c.account_id) }];
  for (const a of st.accounts) groups.push({ title: a.name, acc: a, cals: st.cals.filter((c) => c.account_id === a.id) });
  el.innerHTML = groups.map((g) => `<div class="cal-group">
    <div class="cal-group-head"><span>${esc(g.title)}</span>${g.acc ? `<span class="muted small">${g.acc.type === 'google' ? 'Google' : 'CalDAV'}</span><button class="icon-btn sm" data-accmenu="${g.acc.id}">${icon('more')}</button>` : ''}</div>
    ${g.acc?.sync_error ? `<div class="cal-err">${esc(g.acc.sync_error)}</div>` : ''}
    ${g.cals.map((c) => `<label class="cal-item" data-cal="${c.id}" style="--cc:${c.color}"><input type="checkbox" ${c.enabled ? 'checked' : ''}><span class="cbox">${icon('check', 'icon-sm')}</span><span class="nm">${esc(c.name)}</span>${c.readonly ? `<span class="muted" data-tip="nur lesbar">${icon('lock', 'icon-sm')}</span>` : ''}<button class="icon-btn sm" data-calmenu="${c.id}">${icon('more')}</button></label>`).join('') || '<div class="muted small" style="padding:4px 8px">Noch keine Kalender abgeglichen</div>'}
  </div>`).join('');
}

// ---------- Monat ----------
function eventsOn(day) {
  const s = day, e = addDays(day, 1);
  return st.events.filter((x) => x.start < e && (x.end > s || (x.end === x.start && x.start >= s)));
}

function chip(ev, day) {
  const cont = ev.start < day;
  const label = ev.all_day || cont ? '' : `<b>${fmtTime(ev.start)}</b> `;
  return `<div class="ev-chip ${ev.all_day ? 'allday' : ''}" data-ev="${ev.id}" data-occ="${ev.occ}" style="--cc:${ev.color}" title="${esc(ev.summary)}">${label}${esc(ev.summary || '(ohne Titel)')}</div>`;
}

function drawMonth(body) {
  const s = startOfWeek(startOfMonth(st.date));
  const month = new Date(st.date).getMonth();
  let html = `<div class="month"><div class="m-wd">${WD.map((w) => `<span>${w}</span>`).join('')}</div><div class="m-grid">`;
  for (let i = 0; i < 42; i++) {
    const day = addDays(s, i); const dd = new Date(day);
    const evs = eventsOn(day);
    const max = 3;
    html += `<div class="m-cell ${dd.getMonth() !== month ? 'out' : ''} ${sameDay(day, Date.now()) ? 'today' : ''} ${[5, 6].includes((dd.getDay() + 6) % 7) ? 'we' : ''}" data-day="${day}" style="--i:${i}">
      <span class="m-num">${dd.getDate() === 1 ? dd.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }) : dd.getDate()}</span>
      ${evs.slice(0, max).map((e) => chip(e, day)).join('')}${evs.length > max ? `<button class="m-more" data-goday="${day}">+${evs.length - max} weitere</button>` : ''}</div>`;
  }
  body.innerHTML = html + '</div></div>';
}

// ---------- Woche / Tag ----------
function layoutDay(evs) {
  // überlappende Termine nebeneinander anordnen
  const sorted = [...evs].sort((a, b) => a.start - b.start || b.end - a.end);
  const out = []; let cluster = []; let clusterEnd = -Infinity;
  const flush = () => {
    const cols = [];
    for (const e of cluster) { let c = cols.findIndex((end) => end <= e.start); if (c < 0) { c = cols.length; cols.push(0); } cols[c] = Math.max(e.end, e.start + 15 * 60000); out.push({ e, col: c }); }
    for (const o of out.slice(out.length - cluster.length)) o.cols = cols.length;
    cluster = [];
  };
  for (const e of sorted) { if (e.start >= clusterEnd && cluster.length) { flush(); clusterEnd = -Infinity; } cluster.push(e); clusterEnd = Math.max(clusterEnd, e.end, e.start + 15 * 60000); }
  if (cluster.length) flush();
  return out;
}

function drawWeek(body, n) {
  const s = n === 1 ? startOfDay(st.date) : startOfWeek(st.date);
  const days = Array.from({ length: n }, (_, i) => addDays(s, i));
  const allDay = days.map((d) => eventsOn(d).filter((e) => e.all_day || (e.end - e.start >= DAY && e.start <= d)));
  let html = `<div class="week" style="--n:${n}">
    <div class="w-head"><span></span>${days.map((d) => `<div class="w-day ${sameDay(d, Date.now()) ? 'today' : ''}" data-goday="${d}"><span>${WD[(new Date(d).getDay() + 6) % 7]}</span><b>${new Date(d).getDate()}</b></div>`).join('')}</div>
    <div class="w-allday"><span class="muted small">ganztägig</span>${allDay.map((list, i) => `<div class="w-adcell" data-day="${days[i]}">${list.map((e) => chip(e, days[i])).join('')}</div>`).join('')}</div>
    <div class="w-scroll" id="cv-scroll"><div class="w-grid">
      <div class="w-hours">${Array.from({ length: 24 }, (_, hh) => `<span style="top:${hh * HOUR_PX}px">${hh ? String(hh).padStart(2, '0') + ':00' : ''}</span>`).join('')}</div>`;
  days.forEach((d) => {
    const timed = eventsOn(d).filter((e) => !(e.all_day || (e.end - e.start >= DAY && e.start <= d)));
    const parts = layoutDay(timed.map((e) => ({ ...e, start: Math.max(e.start, d), end: Math.min(Math.max(e.end, e.start + 15 * 60000), addDays(d, 1)) })));
    html += `<div class="w-col ${sameDay(d, Date.now()) ? 'today' : ''}" data-day="${d}">${parts.map(({ e, col, cols }) => {
      const top = ((e.start - d) / 3600000) * HOUR_PX; const hgt = Math.max(20, ((e.end - e.start) / 3600000) * HOUR_PX - 2);
      return `<div class="ev-block ${e.readonly ? 'ro' : ''}" data-ev="${e.id}" data-occ="${e.occ}" style="--cc:${e.color};top:${top}px;height:${hgt}px;left:calc(${(col / cols) * 100}% + 2px);width:calc(${100 / cols}% - 4px)">
        <b>${esc(e.summary || '(ohne Titel)')}</b><span>${fmtTime(e.start)}–${fmtTime(e.end)}${e.location ? ` · ${esc(e.location)}` : ''}</span></div>`;
    }).join('')}${sameDay(d, Date.now()) ? `<div class="now-line" style="top:${((Date.now() - d) / 3600000) * HOUR_PX}px"></div>` : ''}</div>`;
  });
  body.innerHTML = html + '</div></div></div>';
  const sc = $('#cv-scroll');
  sc.scrollTop = st.scrollTop ?? Math.max(0, 7 * HOUR_PX - 10);
  sc.addEventListener('scroll', () => { st.scrollTop = sc.scrollTop; });
}

// ---------- Liste ----------
function drawList(body) {
  const evs = st.events.filter((e) => e.end > Date.now() - DAY || e.start >= startOfDay(st.date));
  if (!evs.length) { body.innerHTML = `<div class="empty"><div class="big">${icon('calendar')}</div><h3>Keine Termine</h3><p>In den nächsten 90 Tagen ist nichts eingetragen.</p></div>`; return; }
  const byDay = new Map();
  for (const e of evs) { const k = Math.max(startOfDay(e.start), startOfDay(st.date)); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(e); }
  body.innerHTML = `<div class="agenda">${[...byDay].map(([day, list], i) => `<div class="ag-day reveal" style="--i:${Math.min(i, 12)}">
    <div class="ag-date ${sameDay(day, Date.now()) ? 'today' : ''}"><b>${new Date(day).getDate()}</b><span>${fmtDay(day, { weekday: 'short', month: 'short' })}</span></div>
    <div class="ag-list">${list.map((e) => `<div class="ag-ev" data-ev="${e.id}" data-occ="${e.occ}" style="--cc:${e.color}"><span class="ag-time">${e.all_day ? 'ganztägig' : `${fmtTime(e.start)} – ${fmtTime(e.end)}`}</span>
      <span class="ag-t"><b>${esc(e.summary || '(ohne Titel)')}</b>${e.location ? `<small>${icon('globe', 'icon-sm')} ${esc(e.location)}</small>` : ''}</span><span class="chip" style="--acc:${e.color}">${esc(e.cal_name)}</span>${e.recurring ? `<span class="muted" data-tip="Serientermin">${icon('refresh', 'icon-sm')}</span>` : ''}</div>`).join('')}</div></div>`).join('')}</div>`;
}

// ---------- Termin anzeigen / bearbeiten ----------
const writable = () => st.cals.filter((c) => !c.readonly);

async function showEvent(id, occ) {
  let ev;
  try { ev = await api(`/cal/events/${id}`); } catch (e) { errToast(e); return; }
  const o = st.events.find((x) => x.id === id && String(x.occ) === String(occ)) || ev;
  const when = ev.all_day
    ? (sameDay(o.start, o.end - 1) ? fmtDay(o.start) : `${fmtDay(o.start, { day: 'numeric', month: 'long' })} – ${fmtDay(o.end - 1, { day: 'numeric', month: 'long', year: 'numeric' })}`)
    : `${fmtDay(o.start)}, ${fmtTime(o.start)} – ${sameDay(o.start, o.end) ? fmtTime(o.end) : `${fmtDay(o.end, { day: 'numeric', month: 'short' })} ${fmtTime(o.end)}`}`;
  const rep = ev.rrule ? REPEAT.find((r) => r[0] === ev.rrule.freq)?.[1] || 'wiederholt sich' : '';
  const m = modal(`<div class="ev-detail" style="--cc:${ev.color}">
    <div class="row" style="align-items:flex-start"><span class="ev-dot"></span><div class="grow"><h2>${esc(ev.summary || '(ohne Titel)')}</h2><p class="sub" style="margin:4px 0 0">${esc(when)}</p></div></div>
    <div class="ev-rows">
      ${rep ? `<div>${icon('refresh')}<span>${esc(rep)}${ev.rrule.interval > 1 ? ` (alle ${ev.rrule.interval})` : ''}${ev.rrule.until ? `, bis ${fmtDay(ev.rrule.until, { day: 'numeric', month: 'long', year: 'numeric' })}` : ev.rrule.count ? `, ${ev.rrule.count}-mal` : ''}</span></div>` : ''}
      ${ev.location ? `<div>${icon('globe')}<span>${esc(ev.location)}</span></div>` : ''}
      ${ev.reminders.length ? `<div>${icon('bell')}<span>${ev.reminders.map((r) => REMINDERS.find((x) => x[0] === r)?.[1] || `${r} ${r === 1 ? 'Minute' : 'Minuten'} vorher`).join(', ')}</span></div>` : ''}
      <div>${icon('calendar')}<span>${esc(ev.cal_name)}${ev.readonly ? ' (nur lesbar)' : ''}${ev.pending ? ' · wird übertragen …' : ''}</span></div>
      ${ev.organizer ? `<div>${icon('user')}<span>Organisator: ${esc(ev.organizer.name || ev.organizer.email)}</span></div>` : ''}
      ${ev.attendees.length ? `<div>${icon('users')}<span>${ev.attendees.map((a) => esc(a.name || a.email)).join(', ')}</span></div>` : ''}
      ${ev.url ? `<div>${icon('link')}<span><a href="#" data-url="${esc(ev.url)}" style="color:var(--accent-2)">${esc(ev.url)}</a></span></div>` : ''}
      ${ev.description ? `<div>${icon('file')}<span style="white-space:pre-wrap">${esc(ev.description)}</span></div>` : ''}
    </div></div>
    <div class="actions">${ev.readonly ? '' : `<button class="btn danger" data-del>${icon('trash')}Löschen</button><span class="grow"></span><button class="btn" data-dup>${icon('plus')}Kopie</button><button class="btn primary" data-edit>${icon('pen')}Bearbeiten</button>`}<button class="btn" data-close>Schließen</button></div>`);
  m.el.querySelector('[data-url]')?.addEventListener('click', (e) => { e.preventDefault(); api('/open-external', { body: { url: e.target.dataset.url } }); });
  m.el.querySelector('[data-edit]')?.addEventListener('click', () => { m.close(); editEvent(ev); });
  m.el.querySelector('[data-dup]')?.addEventListener('click', () => { m.close(); editEvent({ ...ev, id: null, summary: `${ev.summary} (Kopie)`, start: o.start, end: o.end, rrule: null }); });
  m.el.querySelector('[data-del]')?.addEventListener('click', async (e) => {
    if (ev.rrule) {
      menu([
        { label: 'Nur diesen Termin', icon: 'calendar', action: () => del(`/cal/events/${id}?occurrence=${o.occ}`) },
        { label: 'Ganze Serie', icon: 'trash', danger: true, action: () => del(`/cal/events/${id}`) },
      ], e.currentTarget);
    } else if (await confirmBox('Termin löschen?', ev.summary || '', { ok: 'Löschen', danger: true })) del(`/cal/events/${id}`);
  });
  const del = async (url) => { try { await api(url, { method: 'DELETE' }); m.close(); toast('Termin gelöscht', { type: 'ok' }); load(); } catch (err) { errToast(err); } };
}

export function editEvent(ev = {}) {
  const cals = writable();
  if (!cals.length) { toast('Es gibt keinen beschreibbaren Kalender', { type: 'err' }); return; }
  const now = Date.now();
  const defStart = ev.start ?? (() => { const d = new Date(st?.date || now); const n = new Date(); d.setHours(n.getHours() + 1, 0, 0, 0); return d.getTime(); })();
  const allDay = !!ev.all_day;
  const end = ev.end ?? defStart + 3600000;
  const endShown = allDay ? end - DAY : end; // ganztägig: letzter Tag inklusive
  const r = ev.rrule || { freq: 'none', interval: 1 };
  const remind = ev.reminders?.length ? ev.reminders[0] : (ev.id ? -1 : 15);
  const m = modal(`<h2>${ev.id ? 'Termin bearbeiten' : 'Neuer Termin'}</h2>
    <div class="form ev-form">
      <input class="input big" data-k="summary" placeholder="Titel" value="${esc(ev.summary || '')}">
      <div class="row"><label class="field grow">Kalender<select class="input" data-k="calendar_id">${cals.map((c) => `<option value="${c.id}" ${c.id === (ev.calendar_id || st?.lastCal || cals[0].id) ? 'selected' : ''}>${esc(c.name)}${c.account_name ? ` – ${esc(c.account_name)}` : ''}</option>`).join('')}</select></label>
        <label class="row" style="margin-top:20px;gap:8px"><span class="toggle"><input type="checkbox" data-k="all_day" ${allDay ? 'checked' : ''}><span></span></span>ganztägig</label></div>
      <div class="row"><label class="field grow">Beginn<input class="input" type="date" data-k="sd" value="${dateVal(defStart)}"></label><label class="field" data-time style="width:130px">Uhrzeit<input class="input" type="time" step="300" data-k="stime" value="${timeVal(defStart)}"></label></div>
      <div class="row"><label class="field grow">Ende<input class="input" type="date" data-k="ed" value="${dateVal(endShown)}"></label><label class="field" data-time style="width:130px">Uhrzeit<input class="input" type="time" step="300" data-k="etime" value="${timeVal(endShown)}"></label></div>
      <div class="row"><label class="field grow">Wiederholung<select class="input" data-k="freq">${REPEAT.map(([k, t]) => `<option value="${k}" ${r.freq === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="field" data-rep style="width:110px">alle<input class="input" type="number" min="1" max="99" data-k="interval" value="${r.interval || 1}"></label></div>
      <div class="row" data-rep><label class="field grow">Endet<select class="input" data-k="rend"><option value="never" ${!r.until && !r.count ? 'selected' : ''}>nie</option><option value="until" ${r.until ? 'selected' : ''}>am Datum</option><option value="count" ${r.count ? 'selected' : ''}>nach Anzahl</option></select></label>
        <label class="field" data-rend="until" style="width:170px">Datum<input class="input" type="date" data-k="until" value="${r.until ? dateVal(r.until) : dateVal(addDays(defStart, 90))}"></label>
        <label class="field" data-rend="count" style="width:110px">Anzahl<input class="input" type="number" min="1" max="999" data-k="count" value="${r.count || 10}"></label></div>
      <label class="field">Erinnerung<select class="input" data-k="remind">${REMINDERS.map(([v, t]) => `<option value="${v}" ${v === remind ? 'selected' : ''}>${t}</option>`).join('')}${remind > 0 && !REMINDERS.some((x) => x[0] === remind) ? `<option value="${remind}" selected>${remind} ${remind === 1 ? 'Minute' : 'Minuten'} vorher</option>` : ''}</select></label>
      <label class="field">Ort<input class="input" data-k="location" value="${esc(ev.location || '')}" placeholder="Adresse oder Raum"></label>
      <label class="field">Beschreibung<textarea class="input" data-k="description" rows="3">${esc(ev.description || '')}</textarea></label>
      <label class="field">Link<input class="input" data-k="url" value="${esc(ev.url || '')}" placeholder="z. B. Videokonferenz"></label>
    </div>
    <div class="actions"><button class="btn" data-close>Abbrechen</button><button class="btn primary" data-save>${icon('check')}Speichern</button></div>`, { wide: true });
  const v = (k) => m.el.querySelector(`[data-k="${k}"]`);
  const sync = () => {
    const ad = v('all_day').checked;
    m.el.querySelectorAll('[data-time]').forEach((x) => (x.hidden = ad));
    const rep = v('freq').value !== 'none';
    m.el.querySelectorAll('[data-rep]').forEach((x) => (x.hidden = !rep));
    m.el.querySelectorAll('[data-rend]').forEach((x) => (x.hidden = !rep || x.dataset.rend !== v('rend').value));
  };
  ['all_day', 'freq', 'rend'].forEach((k) => v(k).addEventListener('change', sync));
  // Ende mitziehen, wenn der Beginn geändert wird
  let dur = end - defStart;
  const startMs = () => parseDT(v('sd').value, v('all_day').checked ? '00:00' : v('stime').value);
  const endMs = () => parseDT(v('ed').value, v('all_day').checked ? '00:00' : v('etime').value);
  ['sd', 'stime'].forEach((k) => v(k).addEventListener('change', () => { const s = startMs(); const e = s + (v('all_day').checked ? Math.max(0, dur - DAY) : dur); v('ed').value = dateVal(e); v('etime').value = timeVal(e); }));
  ['ed', 'etime'].forEach((k) => v(k).addEventListener('change', () => { dur = endMs() - startMs() + (v('all_day').checked ? DAY : 0); }));
  sync();
  setTimeout(() => v('summary').focus(), 60);
  v('summary').addEventListener('keydown', (e) => { if (e.key === 'Enter') m.el.querySelector('[data-save]').click(); });
  m.el.querySelector('[data-save]').onclick = async () => {
    const ad = v('all_day').checked;
    const s = startMs(); let e = endMs();
    if (!ad && e <= s) { toast('Das Ende muss nach dem Beginn liegen', { type: 'err' }); return; }
    if (ad && e < s) e = s;
    const freq = v('freq').value;
    const data = {
      calendar_id: Number(v('calendar_id').value), summary: v('summary').value.trim(), all_day: ad ? 1 : 0, start: s, end: e,
      location: v('location').value.trim(), description: v('description').value, url: v('url').value.trim(),
      rrule: freq === 'none' ? null : { freq, interval: Number(v('interval').value) || 1, until: v('rend').value === 'until' ? parseDT(v('until').value, '00:00') : null, count: v('rend').value === 'count' ? Number(v('count').value) || 1 : null },
      reminders: Number(v('remind').value) >= 0 ? [Number(v('remind').value)] : [],
    };
    try {
      if (ev.id) await api(`/cal/events/${ev.id}`, { method: 'PUT', body: data });
      else await api('/cal/events', { body: data });
      if (st) st.lastCal = data.calendar_id;
      m.close(); toast(ev.id ? 'Termin gespeichert' : 'Termin angelegt', { type: 'ok' });
      if (root?.isConnected) load();
    } catch (err) { errToast(err); }
  };
}

// ---------- Kalender & Konten verwalten ----------
function calMenu(id, anchor) {
  const c = st.cals.find((x) => x.id === id);
  menu([
    { label: 'Nur diesen anzeigen', icon: 'eye', action: async () => { for (const x of st.cals) await api(`/cal/calendars/${x.id}`, { method: 'PUT', body: { enabled: x.id === id } }); loadCalendars().then(load); } },
    { label: 'Umbenennen / Farbe …', icon: 'palette', action: () => editCalendar(c) },
    !c.account_id && { label: 'Kalender löschen', icon: 'trash', danger: true, action: async () => { if (await confirmBox('Kalender löschen?', `„${c.name}“ und alle Termine darin werden gelöscht.`, { ok: 'Löschen', danger: true })) api(`/cal/calendars/${id}`, { method: 'DELETE' }).then(() => loadCalendars().then(load)).catch(errToast); } },
  ], anchor);
}

export function editCalendar(c = null) {
  let color = c?.color || COLORS[Math.floor(Math.random() * COLORS.length)];
  const m = modal(`<h2>${c ? 'Kalender bearbeiten' : 'Neuer eigener Kalender'}</h2><p class="sub">${c?.account_id ? 'Name und Farbe gelten nur in Sendma.' : 'Eigene Kalender liegen nur auf diesem Rechner.'}</p>
    <div class="form"><label class="field">Name<input class="input" data-k="name" value="${esc(c?.name || '')}" placeholder="z. B. Familie"></label>
    <div class="field">Farbe<div class="swatches">${COLORS.map((col) => `<button type="button" data-color="${col}" class="${col === color ? 'on' : ''}" style="background:${col}"></button>`).join('')}</div></div></div>
    <div class="actions"><button class="btn" data-close>Abbrechen</button><button class="btn primary" data-ok>Speichern</button></div>`);
  m.el.querySelectorAll('[data-color]').forEach((b) => (b.onclick = () => { color = b.dataset.color; m.el.querySelectorAll('[data-color]').forEach((x) => x.classList.toggle('on', x === b)); }));
  m.el.querySelector('[data-ok]').onclick = async () => {
    const name = m.el.querySelector('[data-k="name"]').value.trim() || 'Kalender';
    try {
      if (c) await api(`/cal/calendars/${c.id}`, { method: 'PUT', body: { name, color } });
      else await api('/cal/calendars', { body: { name, color } });
      m.close(); if (root?.isConnected) loadCalendars().then(load);
    } catch (e) { errToast(e); }
  };
}

export function openCaldavDialog() {
  const m = modal(`<h2>CalDAV-Kalender verbinden</h2><p class="sub">Für Nextcloud, iCloud, mailbox.org, Posteo und andere Anbieter mit CalDAV. Termine werden in beide Richtungen abgeglichen.</p>
    <div class="form"><label class="field">Anbieter<select class="input" data-k="preset">${CALDAV_PRESETS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
      <div class="note" data-hint></div>
      <label class="field">Server-Adresse<input class="input" data-k="server_url"></label>
      <div class="row"><label class="field grow">Benutzername<input class="input" data-k="username" autocomplete="off"></label><label class="field grow">Passwort<input class="input" type="password" data-k="password" autocomplete="new-password"></label></div>
      <label class="field">Name in Sendma<input class="input" data-k="name" placeholder="z. B. Nextcloud"></label>
      <div data-res></div></div>
    <div class="actions"><button class="btn" data-close>Abbrechen</button><button class="btn" data-test>${icon('zap')}Testen</button><button class="btn primary" data-ok>${icon('check')}Verbinden</button></div>`, { wide: true });
  const v = (k) => m.el.querySelector(`[data-k="${k}"]`);
  const pick = () => { const p = CALDAV_PRESETS.find((x) => x[0] === v('preset').value); v('server_url').value = p[2]; v('server_url').placeholder = p[3] || p[2]; m.el.querySelector('[data-hint]').textContent = p[4]; if (!v('name').value || CALDAV_PRESETS.some((x) => x[1] === v('name').value)) v('name').value = p[0] === 'other' ? '' : p[1]; };
  v('preset').onchange = pick; pick();
  const body = () => ({ server_url: v('server_url').value.trim(), username: v('username').value.trim(), password: v('password').value, name: v('name').value.trim() || v('server_url').value.trim() });
  const res = m.el.querySelector('[data-res]');
  m.el.querySelector('[data-test]').onclick = async () => {
    res.innerHTML = '<div class="test-res"><span><span class="spinner" style="display:inline-block;vertical-align:-2px"></span> Verbindung wird getestet …</span></div>';
    const r = await api('/cal/accounts/test', { body: body() }).catch((e) => ({ ok: false, error: e.message }));
    res.innerHTML = `<div class="test-res">${r.ok ? `<span class="ok">${icon('check', 'icon-sm')} Verbunden – ${r.calendars.length} Kalender gefunden${r.calendars.length ? `: ${r.calendars.map(esc).join(', ')}` : ''}</span>` : `<span class="bad">${icon('x', 'icon-sm')} ${esc(r.error)}</span>`}</div>`;
  };
  const okBtn = m.el.querySelector('[data-ok]');
  okBtn.onclick = async () => {
    const b = body();
    if (!b.server_url || !b.username || !b.password) { toast('Bitte Adresse, Benutzername und Passwort angeben', { type: 'err' }); return; }
    // Knopf über die Variable sperren/freigeben: e.currentTarget ist nach dem await leer, dann blieb er für immer gesperrt
    okBtn.disabled = true;
    res.innerHTML = '<div class="test-res"><span><span class="spinner" style="display:inline-block;vertical-align:-2px"></span> Wird verbunden und abgeglichen …</span></div>';
    try { await api('/cal/accounts', { body: b }); m.close(); toast(`„${b.name}“ verbunden – Termine werden abgeglichen`, { type: 'ok' }); if (root?.isConnected) loadCalendars().then(load); }
    catch (err) { res.innerHTML = `<div class="test-res"><span class="bad">${icon('x', 'icon-sm')} ${esc(err.message)}</span></div>`; }
    finally { okBtn.disabled = false; }
  };
}

export function openGoogleDialog() {
  const redirect = `${location.origin}/oauth/google`;
  const m = modal(`<h2>Google Kalender verbinden</h2>
    <p class="sub">Google erlaubt den Kalender-Zugriff nur über eine eigene, kostenlose Zugangskennung aus der Google Cloud Console. Das ist einmalig nötig:</p>
    <ol class="steps">
      <li>Öffne <a href="#" data-ext="https://console.cloud.google.com/">console.cloud.google.com</a>, lege ein Projekt an (z. B. „Sendma“).</li>
      <li>Unter <b>APIs &amp; Dienste → Bibliothek</b> die <b>CalDAV API</b> aktivieren.</li>
      <li>Unter <b>OAuth-Zustimmungsbildschirm</b> „Extern“ wählen und deine Google-Adresse als <b>Testnutzer</b> eintragen.</li>
      <li>Unter <b>Anmeldedaten → Anmeldedaten erstellen → OAuth-Client-ID</b> den Typ <b>Desktop-App</b> wählen.</li>
      <li>Client-ID und Clientschlüssel hier eintragen und auf „Mit Google verbinden“ klicken. Dein Browser öffnet die Google-Anmeldung.</li>
    </ol>
    <div class="form"><label class="field">Client-ID<input class="input" data-k="clientId" placeholder="….apps.googleusercontent.com"></label>
      <label class="field">Clientschlüssel (Client-Secret)<input class="input" type="password" data-k="clientSecret"></label>
      <div class="note small">Rückleitungsadresse (wird automatisch verwendet): <code>${esc(redirect)}</code></div>
      <div data-res></div></div>
    <div class="actions"><button class="btn" data-close>Schließen</button><button class="btn primary" data-ok>${icon('globe')}Mit Google verbinden</button></div>`, { wide: true });
  m.el.querySelectorAll('[data-ext]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); api('/open-external', { body: { url: a.dataset.ext } }); }));
  const res = m.el.querySelector('[data-res]');
  let off = null;
  m.el.querySelector('[data-ok]').onclick = async () => {
    const clientId = m.el.querySelector('[data-k="clientId"]').value.trim();
    const clientSecret = m.el.querySelector('[data-k="clientSecret"]').value.trim();
    if (!clientId || !clientSecret) { toast('Bitte Client-ID und Clientschlüssel eintragen', { type: 'err' }); return; }
    try {
      const r = await api('/cal/google/start', { body: { clientId, clientSecret } });
      res.innerHTML = `<div class="test-res"><span><span class="spinner" style="display:inline-block;vertical-align:-2px"></span> Warte auf die Anmeldung im Browser … Falls sich nichts öffnet: <a href="#" data-ext2 style="color:var(--accent-2)">Anmeldeseite öffnen</a></span></div>`;
      res.querySelector('[data-ext2]').onclick = (e) => { e.preventDefault(); api('/open-external', { body: { url: r.url } }); };
      const before = (await api('/cal/calendars')).accounts.length;
      off = on('calendar', async () => {
        const now = await api('/cal/calendars');
        if (now.accounts.length > before) { off?.(); m.close(); toast('Google Kalender verbunden', { type: 'ok' }); if (root?.isConnected) loadCalendars().then(load); }
      });
    } catch (e) { errToast(e); }
  };
}

function accMenu(id, anchor) {
  const a = st.accounts.find((x) => x.id === id);
  menu([
    { label: 'Jetzt abgleichen', icon: 'refresh', action: () => api(`/cal/accounts/${id}/sync`, { body: {} }).then(() => toast('Abgeglichen', { type: 'ok', ms: 1800 })).catch(errToast) },
    { label: 'Verbindung entfernen', icon: 'trash', danger: true, action: async () => { if (await confirmBox('Verbindung entfernen?', `„${a.name}“ wird aus Sendma entfernt. Die Termine auf dem Server bleiben erhalten.`, { ok: 'Entfernen', danger: true })) api(`/cal/accounts/${id}`, { method: 'DELETE' }).then(() => loadCalendars().then(load)).catch(errToast); } },
  ], anchor);
}

export function addMenu(anchor) {
  menu([
    { label: 'Eigener Kalender', icon: 'calendar', action: () => editCalendar() },
    { label: 'CalDAV verbinden (Nextcloud, iCloud …)', icon: 'globe', action: () => openCaldavDialog() },
    { label: 'Google Kalender verbinden', icon: 'globe', action: () => openGoogleDialog() },
  ], anchor);
}

// ---------- Bedienung ----------
function step(dir) {
  const d = new Date(st.date);
  if (st.view === 'month') d.setMonth(d.getMonth() + dir, 1);
  else if (st.view === 'week') d.setDate(d.getDate() + 7 * dir);
  else if (st.view === 'day') d.setDate(d.getDate() + dir);
  else d.setDate(d.getDate() + 30 * dir);
  st.date = d.getTime(); st.miniDate = null;
  load();
}
function setView(v) { st.view = v; localStorage.setItem('sendma.calView', v); load(); }

function bind() {
  $('#cv-new').onclick = () => editEvent({});
  $('#cv-add').onclick = (e) => addMenu(e.currentTarget);
  $('#cv-today').onclick = () => { st.date = Date.now(); st.miniDate = null; load(); };
  $('#cv-prev').onclick = () => step(-1);
  $('#cv-next').onclick = () => step(1);
  $('#cv-sync').onclick = () => { api('/cal/sync', { body: {} }); toast('Kalender werden abgeglichen …', { icon: 'refresh', ms: 2000 }); };
  $('#cv-views').onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) setView(b.dataset.v); };
  $('#cv-mini').onclick = (e) => {
    const mm = e.target.closest('[data-mm]');
    if (mm) { const d = new Date(st.miniDate || st.date); d.setMonth(d.getMonth() + Number(mm.dataset.mm), 1); st.miniDate = d.getTime(); drawMini(); return; }
    const md = e.target.closest('[data-day]');
    if (md) { st.date = Number(md.dataset.day); st.miniDate = null; if (st.view === 'list') st.view = 'day'; load(); }
  };
  $('#cv-lists').addEventListener('change', async (e) => {
    const item = e.target.closest('[data-cal]'); if (!item) return;
    await api(`/cal/calendars/${item.dataset.cal}`, { method: 'PUT', body: { enabled: e.target.checked } }).catch(errToast);
    const c = st.cals.find((x) => x.id === Number(item.dataset.cal)); if (c) c.enabled = e.target.checked ? 1 : 0;
    load();
  });
  $('#cv-lists').addEventListener('click', (e) => {
    const cm = e.target.closest('[data-calmenu]'); if (cm) { e.preventDefault(); e.stopPropagation(); calMenu(Number(cm.dataset.calmenu), cm); return; }
    const am = e.target.closest('[data-accmenu]'); if (am) { e.preventDefault(); accMenu(Number(am.dataset.accmenu), am); }
  });
  const body = $('#cv-body');
  body.addEventListener('click', (e) => {
    if (dragState?.moved) return;
    const ev = e.target.closest('[data-ev]');
    if (ev) { showEvent(Number(ev.dataset.ev), ev.dataset.occ); return; }
    const gd = e.target.closest('[data-goday]');
    if (gd) { st.date = Number(gd.dataset.goday); setView('day'); return; }
    const cell = e.target.closest('.m-cell, .w-adcell');
    if (cell) { const d = new Date(Number(cell.dataset.day)); const n = new Date(); d.setHours(cell.classList.contains('w-adcell') ? 0 : Math.min(n.getHours() + 1, 22), 0, 0, 0); editEvent(cell.classList.contains('w-adcell') ? { start: d.getTime(), end: d.getTime() + DAY, all_day: 1 } : { start: d.getTime(), end: d.getTime() + 3600000 }); return; }
    const col = e.target.closest('.w-col');
    if (col) {
      const r = col.getBoundingClientRect();
      const mins = Math.floor((((e.clientY - r.top) / HOUR_PX) * 60) / 30) * 30;
      const s = Number(col.dataset.day) + mins * 60000;
      editEvent({ start: s, end: s + 3600000 });
    }
  });
  // Ziehen im Monat / ganztägig (Tag wechseln) – eigenes Ziehen statt des WebKit-Zieh-Bilds
  body.addEventListener('mousedown', (e) => {
    const c = e.target.closest('.ev-chip[data-ev]'); if (!c || e.button !== 0) return;
    const ev = st.events.find((x) => x.id === Number(c.dataset.ev) && String(x.occ) === c.dataset.occ);
    if (!ev || ev.readonly) return;
    const sx = e.clientX, sy = e.clientY;
    let ghost = null, cell = null;
    const move = (m) => {
      if (!ghost) {
        if (Math.hypot(m.clientX - sx, m.clientY - sy) < 8) return;
        if (ev.recurring) { toast('Serientermine bitte über „Bearbeiten“ verschieben', { ms: 2500 }); end(null); return; }
        ghost = h(`<div class="drag-ghost" style="background:${ev.color};color:var(--on-color)">${icon('calendar', 'icon-sm')}${esc(ev.summary || '(ohne Titel)')}</div>`);
        document.body.appendChild(ghost); document.body.classList.add('dragging-mail');
      }
      ghost.style.left = `${m.clientX + 14}px`; ghost.style.top = `${m.clientY + 10}px`;
      const t = document.elementFromPoint(m.clientX, m.clientY)?.closest('.m-cell, .w-adcell') || null;
      if (t !== cell) { cell?.classList.remove('drop-on'); cell = t; cell?.classList.add('drop-on'); }
    };
    const end = async (u) => {
      removeEventListener('mousemove', move); removeEventListener('mouseup', end);
      if (!ghost) return;
      ghost.remove(); document.body.classList.remove('dragging-mail'); cell?.classList.remove('drop-on');
      dragState = { moved: true }; setTimeout(() => { dragState = null; }, 0);
      if (!u || !cell) return;
      const delta = Number(cell.dataset.day) - startOfDay(ev.start);
      const toAllDay = cell.classList.contains('w-adcell') ? true : undefined;
      if (!delta && toAllDay === undefined) return;
      try { await api(`/cal/events/${ev.id}/move`, { body: { delta, allDay: toAllDay } }); toast('Termin verschoben', { type: 'ok', ms: 1500 }); load(); } catch (err) { errToast(err); }
    };
    addEventListener('mousemove', move); addEventListener('mouseup', end);
  });
  // Ziehen in Woche/Tag (Uhrzeit und Tag ändern, 15-Minuten-Raster)
  body.addEventListener('mousedown', (e) => {
    const blk = e.target.closest('.ev-block'); if (!blk || e.button !== 0) return;
    const ev = st.events.find((x) => x.id === Number(blk.dataset.ev) && String(x.occ) === blk.dataset.occ);
    if (!ev || ev.readonly) return;
    const col = blk.closest('.w-col'); const cols = $$('.w-col', body);
    const colW = col.getBoundingClientRect().width;
    dragState = { blk, ev, x: e.clientX, y: e.clientY, moved: false, dMin: 0, dDay: 0, colIdx: cols.indexOf(col), n: cols.length };
    const move = (m) => {
      const dx = m.clientX - dragState.x, dy = m.clientY - dragState.y;
      if (!dragState.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
      if (ev.recurring) { if (!dragState.warned) { dragState.warned = true; toast('Serientermine bitte über „Bearbeiten“ verschieben', { ms: 2500 }); } return; }
      dragState.moved = true;
      dragState.dMin = Math.round(((dy / HOUR_PX) * 60) / 15) * 15;
      dragState.dDay = Math.max(-dragState.colIdx, Math.min(dragState.n - 1 - dragState.colIdx, Math.round(dx / colW)));
      blk.style.transform = `translate(${dragState.dDay * colW}px, ${(dragState.dMin / 60) * HOUR_PX}px)`;
      blk.classList.add('dragging');
      blk.querySelector('span').textContent = `${fmtTime(ev.start + dragState.dMin * 60000)}–${fmtTime(ev.end + dragState.dMin * 60000)}`;
    };
    const up = async () => {
      removeEventListener('mousemove', move); removeEventListener('mouseup', up);
      const ds = dragState;
      setTimeout(() => { dragState = null; }, 0);
      if (!ds.moved) return;
      const delta = ds.dMin * 60000 + ds.dDay * DAY;
      if (!delta) { load(); return; }
      try { await api(`/cal/events/${ev.id}/move`, { body: { delta } }); toast('Termin verschoben', { type: 'ok', ms: 1500 }); } catch (err) { errToast(err); }
      load();
    };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  });
}
let dragState = null;

export function onKey(e) {
  if (e.key === 'n' || e.key === 'c') { e.preventDefault(); editEvent({}); }
  else if (e.key === 't') { st.date = Date.now(); load(); }
  else if (e.key === 'ArrowLeft' || e.key === 'p') step(-1);
  else if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'm') setView('month');
  else if (e.key === 'w') setView('week');
  else if (e.key === 'd') setView('day');
  else if (e.key === 'l') setView('list');
}
