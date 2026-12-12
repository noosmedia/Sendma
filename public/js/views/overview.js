// Sendma – Übersicht (animiertes Dashboard) und Willkommensseite
import { $, $$, esc, icon, api, avatar, fmtDate, fmtNum, fmtSize, countUp } from '../ui.js';
import { S, on, folderName, accountById } from '../store.js';
import { landscape } from '../landscape.js';
import { arrivals } from './arrivals.js';
import { mountChart } from './activity.js';
import { openWizard } from './settings.js';

let dispose;
export function render(container) {
  destroy();
  container.innerHTML = '<div class="scroll-page"><div class="page" id="ov"><div class="skel ov-loading"></div></div></div>';
  const page = $('#ov', container);
  let lastSig, timer, unmountChart, pending = false;
  const refresh = () => {
    if (!timer) timer = setTimeout(load, 1200);
  };

  async function load() {
    timer = null;
    if (!page.isConnected) return;
    if (pending) { refresh(); return; }
    pending = true;
    try {
      const [d, upcoming] = await Promise.all([
        api('/overview'), api('/cal/upcoming?days=14&limit=6').catch(() => []),
      ]);
      if (!page.isConnected) return;
      d.upcoming = upcoming;
      const sig = JSON.stringify({ ...d, accounts: d.accounts.map((a) => ({ ...a, status: 0, progress: 0, last_sync: 0 })) });
      if (sig === lastSig) return;
      unmountChart?.();
      unmountChart = draw(page, d, !!lastSig);
      lastSig = sig;
    } catch (e) {
      if (!lastSig) page.innerHTML = `<div class="empty"><h3>Fehler</h3><p>${esc(e.message)}</p></div>`;
    } finally { pending = false; }
  }

  // Begrüßung und Datumswechsel auch ohne eingehende Post aktualisieren.
  let day = new Date().toDateString();
  const clock = setInterval(() => {
    const title = page.querySelector('.welcome-copy h1');
    if (title && title.textContent !== greeting()) title.textContent = greeting();
    if (day !== new Date().toDateString()) {
      day = new Date().toDateString();
      refresh();
    }
  }, 60000);
  const offs = ['newmail', 'calendar', 'changed'].map((evt) => on(evt, refresh));
  dispose = () => {
    clearInterval(clock);
    clearTimeout(timer);
    offs.forEach((f) => f());
    unmountChart?.();
  };
  load();
}

export function destroy() { dispose?.(); dispose = null; }

function greeting() {
  const hh = new Date().getHours();
  return hh >= 5 && hh < 11 ? 'Guten Morgen' : hh >= 11 && hh < 18 ? 'Guten Tag' : 'Guten Abend';
}

function draw(page, d, quiet) {
  const s = d.stats;
  const date = new Date().toLocaleDateString('de-DE', { dateStyle: 'full' });
  const stats = [
    ['Ungelesen', s.unread, 'mail', 'unread', '#/mail/unread'],
    ['Heute empfangen', s.today, 'inbox', 'inbox', '#/mail/inbox'],
    ['Letzte 7 Tage', s.week, 'calendar', 'snooze', '#/mail/inbox'],
    ['Markiert', s.flagged, 'flag', 'flag', '#/mail/flagged'],
    ['Gesendet (30 Tage)', s.sent30, 'send', 'sent', '#/mail/sent'],
    ['Mit Anhang', s.attachments, 'paperclip', 'att', '#/mail/attachments'],
  ];
  page.innerHTML = `
    <section class="ov-hero">
      ${landscape()}
      <div class="welcome-copy">
        <time>${date}</time>
        <h1>${greeting()}</h1>
        <p>${s.unread ? `Du hast <b>${fmtNum(s.unread)} ungelesene E-Mail${s.unread === 1 ? '' : 's'}</b>.` : 'Alles gelesen.'}
        ${s.outbox ? `<a href="#/outbox">${fmtNum(s.outbox)} im Postausgang</a>` : ''}</p>
      </div>
    </section>
    <div class="stats">${stats.map(([l, n, ic, c, href]) => `<a class="stat" href="${href}" style="--c1:var(--c-${c}-1)">
      <div class="ico">${icon(ic)}</div><div><div class="num" data-count="${n}">${fmtNum(n)}</div><div class="lbl">${esc(l)}</div></div></a>`).join('')}</div>
    <div class="ov-grid">
      <section class="card span-7 activity">
        <div class="activity-head"><h3>${icon('zap')}E-Mail-Verlauf</h3>
          <div class="seg" aria-label="Zeitraum">${[7, 30].map((n) => `<button data-days="${n}">${n} Tage</button>`).join('')}</div>
        </div>
        <div class="totals"></div><div id="ov-chart"></div><div class="chart-readout"></div>
      </section>
      <section class="card span-5 arrivals"><h3>${icon('inbox')}Eingang nach Uhrzeit<span class="muted">90 Tage</span></h3>
        <div id="ov-heat"></div>
      </section>
      <section class="card span-7 recent"><h3>${icon('mail')}Neu & ungelesen<a class="muted" href="#/mail/unread">Alle anzeigen ${icon('chevRight', 'icon-sm')}</a></h3>
        <div class="mini-list">${miniList(d.recent, 'Keine ungelesenen E-Mails', 'unread')}</div>
      </section>
      <div class="card span-5 reveal" style="--i:5"><h3>${icon('users')}Häufigste Absender<span class="muted">90 Tage</span></h3><div class="bars" id="ov-senders"></div></div>
      <div class="card span-3 reveal" style="--i:8"><h3>${icon('calendar')}Nächste Termine<a class="icon-btn sm" href="#/calendar" data-tip="Kalender öffnen" style="margin-left:auto">${icon('external')}</a></h3><div class="mini-list">${upcomingList(d.upcoming)}</div></div>
      <div class="card span-3 reveal" style="--i:8"><h3>${icon('flag')}Markiert</h3><div class="mini-list">${miniList(d.flaggedList, 'Nichts markiert', 'flagged')}</div></div>
      <div class="card span-3 reveal" style="--i:9"><h3>${icon('paperclip')}Größte Anhänge</h3><div class="mini-list">${miniList(d.bigAtt, 'Keine Anhänge', 'attachments')}</div></div>
      <div class="card span-3 reveal" style="--i:7"><h3>${icon('folder')}Ordner</h3><div id="ov-donut"></div></div>
      <div class="card span-12 reveal" style="--i:6"><h3>${icon('globe')}Konten<span class="muted">${S.accounts.length}</span></h3><div class="acc-rows" id="ov-accs"></div></div>
      <div class="card span-12 reveal" style="--i:10"><div class="row" style="flex-wrap:wrap;gap:28px;justify-content:space-around;text-align:center">
        ${[['E-Mails gesamt', fmtNum(s.total), 'mail'], ['Kontakte', fmtNum(s.contacts), 'users'], ['Zurückgestellt', fmtNum(s.snoozed), 'clock'], ['Lokaler Speicher', fmtSize(s.dbSize), 'archive'], ['Für die Suche eingelesen', s.total ? `${Math.round(((s.total - s.pending) / s.total) * 100)} %` : '–', 'search']]
          .map(([l, v, ic]) => `<div><div class="muted small">${icon(ic, 'icon-sm')} ${esc(l)}</div><div class="display" style="font-size:24px;font-weight:650;margin-top:4px">${esc(v)}</div></div>`).join('')}
      </div></div>
    </div>`;
  page.classList.toggle('calm', quiet);
  if (!quiet && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    $$('[data-count]', page).forEach((el) => countUp(el, Number(el.dataset.count), 550));
  }
  arrivals($('#ov-heat'), d.heat);
  senders($('#ov-senders'), d.senders);
  accounts($('#ov-accs'), d.accounts);
  donut($('#ov-donut'), d.folders);
  return mountChart($('.activity', page), d.days);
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

function miniList(items, emptyText, view) {
  if (!items?.length) return `<div class="muted small" style="padding:10px">${esc(emptyText)}</div>`;
  return items.map((m) => `<a class="mini-item" href="#/mail/${view}?m=${m.id}">${avatar(m.from_name, m.from_addr, 'sm')}
    <div class="t"><b>${esc(m.from_name || m.from_addr)}</b><span>${esc(m.subject || '(kein Betreff)')}</span></div>
    <time>${view === 'attachments' ? fmtSize(m.size) : esc(fmtDate(m.date))}</time></a>`).join('');
}

function senders(el, list) {
  if (!list.length) { el.innerHTML = '<div class="muted small">Noch keine Daten</div>'; return; }
  const max = list[0].n;
  const colors = ['inbox', 'unread', 'att', 'flag', 'sent', 'drafts'];
  el.innerHTML = list.map((s, i) => `<a class="bar-row" href="#/search?q=${encodeURIComponent('von:' + s.addr)}" style="--c1:var(--c-${colors[i % colors.length]}-1);--c2:var(--c-${colors[i % colors.length]}-2)">${avatar(s.name, s.addr, 'sm')}
    <div style="min-width:0"><div class="nm">${esc(s.name || s.addr)}</div><div class="track"><div class="fill" style="width:${(s.n / max) * 100}%;--i:${i}"></div></div></div><span class="n">${fmtNum(s.n)}</span></a>`).join('');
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
