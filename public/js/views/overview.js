// Sendma – Übersicht (animiertes Dashboard) und Willkommensseite
import { $, $$, h, esc, icon, api, avatar, fmtDate, fmtNum, fmtSize, countUp, toast } from '../ui.js';
import { S, on, go, folderName, accountById } from '../store.js';
import { openCompose } from '../compose.js';
import { openWizard } from './settings.js';

let root, offs = [], tipEl;

export function render(container) {
  root = container;
  root.innerHTML = '<div class="scroll-page"><div class="page" id="ov"></div></div>';
  load();
  lastSig = '';
  offs = [on('newmail', () => load(true)), on('calendar', () => load(true))];
}
export function destroy() { offs.forEach((f) => f()); offs = []; tipEl?.remove(); }

let lastLoad = 0;
let lastSig = '';
async function load(quiet) {
  if (quiet && Date.now() - lastLoad < 4000) return;
  lastLoad = Date.now();
  let d;
  try { d = await api('/overview'); d.upcoming = await api('/cal/upcoming?days=14&limit=6').catch(() => []); } catch (e) { $('#ov').innerHTML = `<div class="empty"><h3>Fehler</h3><p>${esc(e.message)}</p></div>`; return; }
  if (!$('#ov')) return;
  // nur neu zeichnen, wenn sich etwas Sichtbares geändert hat (Einlese-Fortschritt und Speichergröße ändern sich ständig)
  const sig = JSON.stringify({ ...d, stats: { ...d.stats, pending: 0, dbSize: 0 }, accounts: d.accounts.map((a) => ({ ...a, status: 0, progress: 0, last_sync: 0 })) });
  if (quiet && sig === lastSig) return;
  lastSig = sig;
  draw(d, quiet);
}

function greeting() {
  const hh = new Date().getHours();
  return hh >= 5 && hh < 11 ? 'Guten Morgen' : hh >= 11 && hh < 18 ? 'Guten Tag' : 'Guten Abend';
}

function draw(d, quiet) {
  const s = d.stats;
  const name = S.accounts.find((a) => a.display_name)?.display_name?.split(' ')[0];
  const stats = [
    ['unread', 'Ungelesen', s.unread, 'mail', 'unread', '#/mail/unread'],
    ['today', 'Heute empfangen', s.today, 'inbox', 'inbox', '#/mail/inbox'],
    ['week', 'Letzte 7 Tage', s.week, 'calendar', 'snooze', '#/mail/inbox'],
    ['flagged', 'Markiert', s.flagged, 'flag', 'flag', '#/mail/flagged'],
    ['sent30', 'Gesendet (30 Tage)', s.sent30, 'send', 'sent', '#/mail/sent'],
    ['att', 'Mit Anhang', s.attachments, 'paperclip', 'att', '#/mail/attachments'],
  ];
  $('#ov').innerHTML = `
    <div class="ov-hero">
      <div><h1>${greeting()}</h1>
        <p>${s.unread ? `Du hast <b>${fmtNum(s.unread)}</b> ungelesene E-Mail${s.unread === 1 ? '' : 's'}${s.today ? `, heute kamen <b>${fmtNum(s.today)}</b> neue an` : ''}.` : 'Alles gelesen.'}
        ${s.outbox ? ` Im Postausgang ${s.outbox === 1 ? 'wartet 1 E-Mail' : `warten ${s.outbox} E-Mails`}.` : ''}</p></div>
      <div class="ov-actions">
        <button class="btn primary" data-a="compose">${icon('pen')}Neue E-Mail</button>
        <button class="btn" data-a="inbox">${icon('inbox')}Posteingang</button>
        <button class="btn" data-a="sync">${icon('refresh')}Abrufen</button>
      </div>
    </div>
    <div class="stats">${stats.map(([k, l, n, ic, c, href], i) => `<a class="stat reveal" href="${href}" style="--i:${i};--c1:var(--c-${c}-1);--c2:var(--c-${c}-2)"><div class="ico">${icon(ic)}</div><div class="num" data-count="${n}">0</div><div class="lbl">${esc(l)}</div></a>`).join('')}</div>
    <div class="ov-grid">
      <div class="card span-8 reveal" style="--i:2"><h3>${icon('zap')}Verlauf der letzten 30 Tage<span class="muted legend"><span><b style="background:var(--accent-1)"></b>empfangen</span><span><b style="background:var(--chart-2, var(--accent-2))"></b>gesendet</span></span></h3><div id="ov-chart"></div></div>
      <div class="card span-4 reveal" style="--i:3"><h3>${icon('mail')}Neu & ungelesen<span class="muted">${fmtNum(s.unread)}</span></h3><div class="mini-list">${miniList(d.recent, 'Keine ungelesenen E-Mails')}</div></div>
      <div class="card span-7 reveal" style="--i:4"><h3>${icon('clock')}Wann deine E-Mails ankommen<span class="muted">letzte 90 Tage</span></h3><div id="ov-heat"></div></div>
      <div class="card span-5 reveal" style="--i:5"><h3>${icon('users')}Häufigste Absender<span class="muted">90 Tage</span></h3><div class="bars" id="ov-senders"></div></div>
      <div class="card span-3 reveal" style="--i:8"><h3>${icon('calendar')}Nächste Termine<a class="icon-btn sm" href="#/calendar" data-tip="Kalender öffnen" style="margin-left:auto">${icon('external')}</a></h3><div class="mini-list">${upcomingList(d.upcoming)}</div></div>
      <div class="card span-3 reveal" style="--i:8"><h3>${icon('flag')}Markiert</h3><div class="mini-list">${miniList(d.flaggedList, 'Nichts markiert')}</div></div>
      <div class="card span-3 reveal" style="--i:9"><h3>${icon('paperclip')}Größte Anhänge</h3><div class="mini-list">${miniList(d.bigAtt, 'Keine Anhänge', true)}</div></div>
      <div class="card span-3 reveal" style="--i:7"><h3>${icon('folder')}Ordner</h3><div id="ov-donut"></div></div>
      <div class="card span-12 reveal" style="--i:6"><h3>${icon('globe')}Konten<span class="muted">${S.accounts.length}</span></h3><div class="acc-rows" id="ov-accs"></div></div>
      <div class="card span-12 reveal" style="--i:10"><div class="row" style="flex-wrap:wrap;gap:28px;justify-content:space-around;text-align:center">
        ${[['E-Mails gesamt', fmtNum(s.total), 'mail'], ['Kontakte', fmtNum(s.contacts), 'users'], ['Zurückgestellt', fmtNum(s.snoozed), 'clock'], ['Lokaler Speicher', fmtSize(s.dbSize), 'archive'], ['Für die Suche eingelesen', s.total ? `${Math.round(((s.total - s.pending) / s.total) * 100)} %` : '–', 'search']]
          .map(([l, v, ic]) => `<div><div class="muted small">${icon(ic, 'icon-sm')} ${esc(l)}</div><div class="display" style="font-size:24px;font-weight:650;margin-top:4px">${esc(v)}</div></div>`).join('')}
      </div></div>
    </div>`;
  $('#ov').classList.toggle('calm', !!quiet);
  $$('[data-count]', root).forEach((el) => (quiet ? (el.textContent = fmtNum(el.dataset.count)) : countUp(el, Number(el.dataset.count))));
  root.querySelector('.ov-actions').onclick = (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'compose') openCompose({ mode: 'new' });
    if (a === 'inbox') go('#/mail/inbox');
    if (a === 'sync') { api('/sync', { body: {} }); toast('Alle Konten werden abgerufen …', { icon: 'refresh', ms: 2500 }); }
  };
  root.querySelectorAll('.mini-item[data-id]').forEach((el) => (el.onclick = () => go(`#/mail/${el.dataset.view}?m=${el.dataset.id}`)));
  chart($('#ov-chart'), d.days);
  heat($('#ov-heat'), d.heat);
  senders($('#ov-senders'), d.senders);
  accounts($('#ov-accs'), d.accounts);
  donut($('#ov-donut'), d.folders);
}

function upcomingList(list) {
  if (!list?.length) return '<div class="muted small" style="padding:10px">Keine Termine in den nächsten 14 Tagen</div>';
  const now = new Date(); const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return list.map((e) => {
    const day = e.start < today + 86400000 ? 'Heute' : e.start < today + 2 * 86400000 ? 'Morgen' : new Date(e.start).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
    const time = e.all_day ? 'ganztägig' : new Date(e.start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    return `<a class="mini-item" href="#/calendar"><span class="avatar sm" style="background:${e.color};box-shadow:none;color:var(--on-color)">${icon('calendar', 'icon-sm')}</span>
      <div class="t"><b>${esc(e.summary || '(ohne Titel)')}</b><span>${esc(day)} · ${esc(time)}${e.location ? ` · ${esc(e.location)}` : ''}</span></div></a>`;
  }).join('');
}

function miniList(items, emptyText, size) {
  if (!items?.length) return `<div class="muted small" style="padding:10px">${esc(emptyText)}</div>`;
  return items.map((m) => `<div class="mini-item" data-id="${m.id}" data-view="${m.flagged ? 'flagged' : m.folder_special === 'inbox' ? 'inbox' : 'attachments'}">${avatar(m.from_name, m.from_addr, 'sm')}
    <div class="t"><b>${esc(m.from_name || m.from_addr)}</b><span>${esc(m.subject || '(kein Betreff)')}</span></div><time>${size ? fmtSize(m.size) : esc(fmtDate(m.date))}</time></div>`).join('');
}

function smooth(pts, minY = -Infinity, maxY = Infinity) {
  if (pts.length < 2) return '';
  const cl = (v) => Math.max(minY, Math.min(maxY, v));
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, cl(p1[1] + (p2[1] - p0[1]) / 6)];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, cl(p2[1] - (p3[1] - p1[1]) / 6)];
    d += ` C${c1[0].toFixed(1)},${Math.min(c1[1], 1e9).toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

function chart(el, days) {
  const W = Math.max(400, el.clientWidth), H = 230, pl = 34, pr = 10, pt = 14, pb = 26;
  const max = Math.max(4, ...days.map((d) => Math.max(d.recv, d.sent)));
  const nice = Math.ceil(max / 4) * 4;
  const x = (i) => pl + (i / (days.length - 1)) * (W - pl - pr);
  const y = (v) => pt + (1 - v / nice) * (H - pt - pb);
  const recv = days.map((d, i) => [x(i), y(d.recv)]), sent = days.map((d, i) => [x(i), y(d.sent)]);
  const grid = [0, 1, 2, 3, 4].map((k) => { const v = (nice / 4) * k; return `<line class="gridline" x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${pl - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`; }).join('');
  const labels = days.map((d, i) => (i % 5 === 0 || i === days.length - 1) ? `<text class="axis" x="${x(i)}" y="${H - 6}" text-anchor="middle">${d.d.slice(8, 10)}.${d.d.slice(5, 7)}.</text>` : '').join('');
  const rp = smooth(recv, pt, y(0)), sp = smooth(sent, pt, y(0));
  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
    <defs><linearGradient id="gr1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent-1)" stop-opacity=".45"/><stop offset="1" stop-color="var(--accent-1)" stop-opacity="0"/></linearGradient>
    <linearGradient id="gr2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--chart-2, var(--accent-2))" stop-opacity=".3"/><stop offset="1" stop-color="var(--chart-2, var(--accent-2))" stop-opacity="0"/></linearGradient>
    <linearGradient id="gl1" x1="0" x2="1"><stop offset="0" stop-color="var(--accent-1)"/><stop offset="1" stop-color="var(--accent-3)"/></linearGradient></defs>
    ${grid}${labels}
    <path class="area" d="${rp} L${x(days.length - 1)},${y(0)} L${x(0)},${y(0)} Z" fill="url(#gr1)"/>
    <path class="area" d="${sp} L${x(days.length - 1)},${y(0)} L${x(0)},${y(0)} Z" fill="url(#gr2)"/>
    <path class="line" d="${rp}" stroke="url(#gl1)"/>
    <path class="line" d="${sp}" stroke="var(--chart-2, var(--accent-2))" style="animation-delay:.5s"/>
    ${recv.map((p, i) => days[i].recv ? `<circle class="dot" cx="${p[0]}" cy="${p[1]}" r="3.5" fill="var(--accent-1)" style="--i:${i}"/>` : '').join('')}
    <line id="ov-cursor" x1="0" x2="0" y1="${pt}" y2="${H - pb}" stroke="var(--stroke-2)" stroke-width="1.5" opacity="0"/>
    ${days.map((d, i) => `<rect x="${x(i) - (W - pl - pr) / days.length / 2}" y="0" width="${(W - pl - pr) / days.length}" height="${H}" fill="transparent" data-i="${i}"/>`).join('')}
  </svg>`;
  el.querySelectorAll('.line').forEach((p) => p.style.setProperty('--len', Math.ceil(p.getTotalLength())));
  const cursor = el.querySelector('#ov-cursor');
  el.querySelectorAll('rect[data-i]').forEach((r) => {
    r.addEventListener('mousemove', (e) => {
      const d = days[Number(r.dataset.i)];
      tipEl ||= h('<div class="chart-tip"></div>'); document.body.appendChild(tipEl);
      tipEl.innerHTML = `<b>${new Date(d.d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</b><br><span style="color:var(--accent-1)">●</span> ${d.recv} empfangen · <span style="color:var(--chart-2, var(--accent-2))">●</span> ${d.sent} gesendet`;
      tipEl.style.left = `${e.clientX + 14}px`; tipEl.style.top = `${e.clientY - 10}px`;
      cursor.setAttribute('x1', x(Number(r.dataset.i))); cursor.setAttribute('x2', x(Number(r.dataset.i))); cursor.setAttribute('opacity', 1);
    });
    r.addEventListener('mouseleave', () => { tipEl?.remove(); cursor.setAttribute('opacity', 0); });
  });
}

function heat(el, rows) {
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const r of rows) grid[(r.wd + 6) % 7][r.h] = r.n; // Montag zuerst
  const max = Math.max(1, ...grid.flat());
  const names = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  let html = '<div></div>' + Array.from({ length: 24 }, (_, hh) => `<div style="text-align:center">${hh % 3 === 0 ? hh : ''}</div>`).join('');
  let i = 0;
  grid.forEach((row, wd) => {
    html += `<div>${names[wd]}</div>`;
    row.forEach((n, hh) => { html += `<div class="cell" style="--v:${(n / max) * 0.95};--i:${i++}" data-tip="${names[wd]} ${hh}–${hh + 1} Uhr: ${n} E-Mail${n === 1 ? '' : 's'}"></div>`; });
  });
  el.innerHTML = `<div class="heat">${html}</div>`;
}

function senders(el, list) {
  if (!list.length) { el.innerHTML = '<div class="muted small">Noch keine Daten</div>'; return; }
  const max = list[0].n;
  const pal = [['var(--c-inbox-1)', 'var(--c-inbox-2)'], ['var(--c-unread-1)', 'var(--c-unread-2)'], ['var(--c-att-1)', 'var(--c-att-2)'], ['var(--c-flag-1)', 'var(--c-flag-2)'], ['var(--c-sent-1)', 'var(--c-sent-2)'], ['var(--c-drafts-1)', 'var(--c-drafts-2)']];
  el.innerHTML = list.map((s, i) => `<div class="bar-row" data-addr="${esc(s.addr)}" style="--c1:${pal[i % 6][0]};--c2:${pal[i % 6][1]}">${avatar(s.name, s.addr, 'sm')}
    <div style="min-width:0"><div class="nm">${esc(s.name || s.addr)}</div><div class="track"><div class="fill" data-w="${(s.n / max) * 100}"></div></div></div><span class="n">${s.n}</span></div>`).join('');
  requestAnimationFrame(() => setTimeout(() => el.querySelectorAll('.fill').forEach((f, i) => setTimeout(() => (f.style.width = `${f.dataset.w}%`), i * 80)), 200));
  el.querySelectorAll('.bar-row').forEach((r) => (r.onclick = () => go(`#/search?q=${encodeURIComponent('von:' + r.dataset.addr)}`)));
}

function accounts(el, list) {
  el.innerHTML = list.map((a) => {
    const p = a.quota_total ? Math.min(1, a.quota_used / a.quota_total) : null;
    const sub = a.sync_error ? `<span style="color:var(--bad)">${esc(a.sync_error)}</span>`
      : `${fmtNum(a.unread)} ungelesen · ${fmtNum(a.total)} gesamt${p !== null ? ` · ${fmtSize(a.quota_used)} von ${fmtSize(a.quota_total)}` : ''}`;
    return `<a class="acc-row2" href="#/mail/inbox?account=${a.id}" style="--acc:${a.color}" data-tip="${esc(a.email)}${a.last_sync ? `\nabgerufen ${esc(fmtDate(a.last_sync))}` : ''}">
      <span class="acc-dot"></span>
      <span class="t"><b>${esc(a.name)}</b><small>${sub}</small>${p !== null ? `<i class="qbar"><i style="width:${Math.round(p * 100)}%"></i></i>` : ''}</span>
      ${a.unread ? `<span class="nav-badge" style="--c1:${a.color};--c2:${a.color}">${fmtNum(a.unread)}</span>` : ''}</a>`;
  }).join('') || '<div class="muted">Keine Konten</div>';
}

function donut(el, folders) {
  const top = folders.slice(0, 6);
  const total = top.reduce((s, f) => s + f.total, 0);
  if (!total) { el.innerHTML = '<div class="muted small">Noch keine Daten</div>'; return; }
  const cols = ['var(--d1, var(--accent-1))', 'var(--d2, var(--accent-2))', 'var(--d3, var(--accent-3))', 'var(--d4, var(--c-flag-1))', 'var(--d5, var(--c-att-1))', 'var(--d6, var(--c-sent-2))'];
  const C = 2 * Math.PI * 52;
  let off = 0;
  const arcs = top.map((f, i) => { const len = (f.total / total) * C; const a = `<circle cx="70" cy="70" r="52" stroke="${cols[i]}" stroke-dasharray="0 ${C}" data-len="${len}" stroke-dashoffset="${-off}"/>`; off += len; return a; }).join('');
  el.innerHTML = `<div class="donut"><svg viewBox="0 0 140 140"><circle cx="70" cy="70" r="52" stroke="var(--glass-2)"/>${arcs}</svg>
    <div class="lg">${top.map((f, i) => `<div><b style="background:${cols[i]}"></b><span>${esc(folderName(f))}${S.accounts.length > 1 ? ` <small class="muted">${esc(accountById(f.account_id)?.name || '')}</small>` : ''}</span><span class="muted" style="margin-left:auto">${fmtNum(f.total)}</span></div>`).join('')}</div></div>`;
  setTimeout(() => el.querySelectorAll('circle[data-len]').forEach((c) => c.setAttribute('stroke-dasharray', `${c.dataset.len} ${C}`)), 200);
}

// ---------- Willkommen ----------
export function renderWelcome(container) {
  container.innerHTML = `<div class="scroll-page"><div class="welcome page">
    <img class="logo" src="/icon.svg" alt="">
    <h1>Willkommen bei <span class="grad">Sendma</span></h1>
    <p>Dein E-Mail-Programm für alle Postfächer – schnell, schön und mit blitzschneller Volltextsuche.</p>
    <div class="features">
      ${[['inbox', 'Alle Konten an einem Ort', 'IMAP-Postfächer von GMX, WEB.DE, T-Online, Gmail, IONOS, eigener Domain …'],
        ['search', 'Volltextsuche', 'Findet jedes Wort in jeder Mail, markiert es farbig und springt direkt hin.'],
        ['columns', 'Vier Ansichten', 'Spalten, Lesebereich unten, Liste oder Karten – dazu Konversationen.'],
        ['home', 'Übersicht', 'Animierte Statistiken über deine Postfächer.'],
        ['clock', 'Zurückstellen & Später senden', 'Mails kommen zur gewählten Zeit wieder, Antworten gehen geplant raus.'],
        ['lock', 'Privat & sicher', 'Läuft nur auf deinem Rechner, externe Bilder werden blockiert, Passwörter verschlüsselt.']]
        .map(([ic, t, d]) => `<div>${icon(ic)}<b>${t}</b><span>${d}</span></div>`).join('')}
    </div>
    <button class="btn primary" id="wl-add" style="height:50px;padding:0 28px;font-size:16px">${icon('plus')}E-Mail-Konto einrichten</button>
  </div></div>`;
  container.querySelector('#wl-add').onclick = () => openWizard();
}
