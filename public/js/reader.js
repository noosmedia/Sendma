// Sendma – Lesebereich (Konversation, sichere HTML-Anzeige, Treffer-Navigation)
import { $, $$, h, esc, icon, api, toast, errToast, menu, modal, avatar, fmtDate, fmtSize, hue, promptBox, confirmBox } from './ui.js';
import { S, accountById, folderName, foldersOf, saveSettings, go } from './store.js';
import { highlight, clearHighlights } from './highlight.js';
import { openCompose } from './compose.js';
import { contextItemsFor, copyText } from './controls.js';
import { openContactDialog } from './views/contacts.js';

let ctx = null; // aktueller Zustand des Lesebereichs

const IFRAME_CSS = `
html{background:#fff}
body{margin:0;padding:18px 20px;font:14.5px/1.6 Inter,"Segoe UI",Arial,sans-serif;color:#1d1b2e;word-wrap:break-word;overflow-wrap:anywhere}
img{max-width:100%;height:auto}
table{max-width:100% !important}
pre{white-space:pre-wrap}
a{color:#5b3fd6}
blockquote{margin:8px 0;padding:2px 0 2px 12px;border-left:3px solid #c4b5fd;color:#4b4766}
mark.hl{color:#1a1300 !important;border-radius:3px;padding:0 2px;margin:0 -1px;background:#fde047;box-shadow:0 0 0 1px rgba(0,0,0,.08)}
mark.hl.h1{background:#67e8f9} mark.hl.h2{background:#f9a8d4} mark.hl.h3{background:#86efac} mark.hl.h4{background:#fdba74} mark.hl.h5{background:#c4b5fd}
mark.hl.cur{outline:3px solid #ec4899;outline-offset:1px}
::-webkit-scrollbar{width:2px;height:2px}::-webkit-scrollbar-thumb{background:rgba(0,0,0,.25);border-radius:2px}::-webkit-scrollbar-track{background:transparent}
`;

function linkify(escText) {
  return escText.replace(/\b(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/g, '<a href="$1">$1</a>')
    .replace(/(^|[\s(])([\w.+-]+@[\w-]+\.[\w.-]+\w)/g, '$1<a href="mailto:$2">$2</a>');
}
function plainHtml(text) {
  const lines = esc(text || '').split('\n');
  const out = []; let q = [];
  const flush = () => { if (q.length) { out.push(`<div class="q">${q.join('\n')}</div>`); q = []; } };
  for (const l of lines) {
    if (/^\s*&gt;/.test(l)) q.push(l.replace(/^\s*&gt;\s?/, ''));
    else { flush(); out.push(l); }
  }
  flush();
  return linkify(out.join('\n'));
}

function addrLine(list) { return (list || []).map((a) => esc(a.name ? `${a.name} <${a.address}>` : a.address)).join(', '); }
const personAttrs = (name, addr) => `data-act="person" data-addr="${esc(addr || '')}" data-name="${esc(name || '')}"`;
function addrLinks(list) { return (list || []).filter((a) => a.address).map((a) => `<span class="person-link" ${personAttrs(a.name, a.address)} data-tip="Kontakt-Aktionen">${esc(a.name ? `${a.name} <${a.address}>` : a.address)}</span>`).join(', '); }
function shortList(list) { return (list || []).map((a) => esc(a.name || a.address)).join(', '); }

function isTrusted(m) { const s = S.settings; return s.remoteImages === 'always' || (s.trustedSenders || []).includes((m.from_addr || '').toLowerCase()); }

function fileBadge(a) {
  const ext = (a.filename.split('.').pop() || '').slice(0, 4).toUpperCase();
  return ext && ext.length <= 4 && a.filename.includes('.') ? ext : (a.type.split('/')[1] || 'DATEI').slice(0, 4).toUpperCase();
}

function cardHtml(m, i, collapsed) {
  const atts = (m.attachments || []).filter((a) => !a.inline);
  const remoteBlocked = m.html && m.hasRemote && !isTrusted(m);
  return `<article class="msgcard ${collapsed ? 'collapsed' : ''}" data-id="${m.id}" style="--i:${i}">
    <div class="mc-head">
      <span class="person-av" ${m.from_addr ? personAttrs(m.from_name, m.from_addr) : ''}>${avatar(m.from_name, m.from_addr, 'lg')}</span>
      <div class="who"><b class="${m.from_addr ? 'person-link' : ''}" ${m.from_addr ? personAttrs(m.from_name, m.from_addr) : ''}>${esc(m.from_name || m.from_addr || 'Unbekannt')}</b><span class="addr">${m.from_name ? esc(m.from_addr) : ''}</span>
        <div class="to" data-details>an ${shortList(m.to) || '—'}${m.cc?.length ? `, Cc: ${shortList(m.cc)}` : ''} ${icon('chevDown', 'icon-sm')}</div>
        <div class="prev">${esc((m.text || '').replace(/\s+/g, ' ').slice(0, 160))}</div></div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">
        <time title="${esc(fmtDate(m.date, true))}">${esc(fmtDate(m.date))}${m.attachments?.some((a) => !a.inline) ? ' ' + icon('paperclip', 'icon-sm') : ''}</time>
        <div class="acts">
          <button class="icon-btn sm" data-act="reply" data-tip="Antworten">${icon('reply')}</button>
          <button class="icon-btn sm" data-act="cardmore" data-tip="Weitere Aktionen">${icon('more')}</button>
        </div>
      </div>
    </div>
    <dl class="mc-details" hidden>
      <dt>Von</dt><dd>${addrLinks([{ name: m.from_name, address: m.from_addr }]) || '—'}</dd>
      <dt>An</dt><dd>${addrLinks(m.to) || '—'}</dd>
      ${m.cc?.length ? `<dt>Cc</dt><dd>${addrLinks(m.cc)}</dd>` : ''}
      ${m.bcc?.length ? `<dt>Bcc</dt><dd>${addrLinks(m.bcc)}</dd>` : ''}
      ${m.reply_to?.length && m.reply_to[0].address !== m.from_addr ? `<dt>Antwort an</dt><dd>${addrLinks(m.reply_to)}</dd>` : ''}
      <dt>Datum</dt><dd>${esc(fmtDate(m.date, true))}</dd>
      <dt>Ordner</dt><dd>${esc(folderName(m.folder))} · ${esc(accountById(m.account_id)?.email || '')}</dd>
      <dt>Größe</dt><dd>${fmtSize(m.size)}</dd>
    </dl>
    ${remoteBlocked ? `<div class="remote-bar">${icon('lock')}<span class="rb-text">Externe Bilder wurden blockiert, damit der Absender nicht sieht, dass du die Mail geöffnet hast.</span>
      <span class="rb-acts"><button class="btn sm" data-act="loadimg">Bilder laden</button><button class="btn sm ghost" data-act="trust" data-tip="Bilder von ${esc(m.from_addr)} immer laden">Immer für diesen Absender</button></span></div>` : ''}
    <div class="mc-body">${m.loadError ? `<div class="note warn">Inhalt konnte nicht geladen werden: ${esc(m.loadError)}</div>` : m.html ? '<iframe sandbox="allow-same-origin allow-scripts allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" title="Inhalt der E-Mail"></iframe>' : `<div class="plain">${plainHtml(m.text) || '<span class="muted">(kein Text)</span>'}</div>`}</div>
    ${atts.length ? `<div class="mc-atts">${atts.map((a) => `<div class="att" data-part="${esc(a.part)}" title="${esc(a.filename)}">
      <span class="thumb" style="--h:${hue(a.type)}">${/^image\/(png|jpe?g|gif|webp|bmp)/i.test(a.type) ? `<img loading="lazy" src="/api/messages/${m.id}/attachment/${encodeURIComponent(a.part)}" alt="">` : esc(fileBadge(a))}</span>
      <span class="meta"><b>${esc(a.filename)}</b><span>${fmtSize(a.size)}</span></span>
      <button class="icon-btn sm" data-att="save" data-tip="In „Downloads“ speichern">${icon('download')}</button>
      <button class="icon-btn sm" data-att="open" data-tip="Mit Standardprogramm öffnen">${icon('external')}</button></div>`).join('')}</div>` : ''}
  </article>`;
}

// Grundfarben der Mail-Anzeige an die schlichte helle Farbwelt anpassen (Mails mit eigenen Farben behalten diese)
function themeCss() {
  const r = document.documentElement;
  if (r.dataset.theme === 'schlicht' && r.dataset.mode === 'light') return 'html{background:#f7f8f9}body{color:#40454d}a{color:#5576b0}';
  return '';
}

function buildSrcdoc(m, allowRemote) {
  const csp = allowRemote
    ? "default-src 'none'; img-src * data: blob:; style-src * 'unsafe-inline'; font-src * data:; media-src *"
    : "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; font-src data:";
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="referrer" content="no-referrer"><base target="_blank"><style>${IFRAME_CSS}${themeCss()}</style></head><body>${m.html}</body></html>`;
}

function mountIframe(card, m, allowRemote) {
  const ifr = card.querySelector('iframe');
  if (!ifr) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const fit = () => {
      try {
        const d = ifr.contentDocument; if (!d?.documentElement) return;
        const hh = Math.max(d.documentElement.scrollHeight, d.body?.scrollHeight || 0);
        ifr.style.height = `${Math.min(hh + 2, 200000)}px`;
      } catch {}
    };
    ifr.onload = () => {
      fit();
      const d = ifr.contentDocument;
      d.querySelectorAll('img').forEach((img) => img.addEventListener('load', fit));
      try { let raf = 0; new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); }).observe(d.body); } catch {}
      let n = 0; const iv = setInterval(() => { fit(); if (++n > 12) clearInterval(iv); }, 250);
      d.addEventListener('click', (e) => {
        const a = e.target.closest('a[href]'); if (!a) return;
        const href = a.getAttribute('href') || '';
        e.preventDefault();
        if (/^mailto:/i.test(href)) openCompose({ mode: 'new', to: decodeURIComponent(href.slice(7).split('?')[0]) });
        else if (/^https?:/i.test(href)) { api('/open-external', { body: { url: href } }); toast('Link wird im Browser geöffnet', { icon: 'external', sub: href, ms: 2500 }); }
        else if (href.startsWith('#')) { const t = d.getElementById(href.slice(1)) || d.querySelector(`[name="${CSS.escape(href.slice(1))}"]`); if (t) scrollToEl(t, ifr); }
      });
      // Klicks im Mailtext erreichen das Programm sonst nicht – offene Menüs würden offen bleiben
      d.addEventListener('mousedown', (e) => { if (e.button === 0) ifr.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
      d.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const r = ifr.getBoundingClientRect();
        const items = contextItemsFor(e.target, String(d.getSelection() || ''), d);
        menu(items.length ? items : [{ label: 'Zum Kopieren zuerst Text markieren', icon: 'info', action: null }], { x: r.left + e.clientX, y: r.top + e.clientY });
      });
      d.addEventListener('keydown', (e) => document.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, metaKey: e.metaKey, bubbles: true })));
      if (!done) { done = true; resolve(); }
    };
    ifr.srcdoc = buildSrcdoc(m, allowRemote);
    setTimeout(() => { if (!done) { done = true; resolve(); } }, 2500);
  });
}

function scroller() { return ctx?.root.querySelector('.reader-scroll'); }
function scrollToEl(el, ifr) {
  const sc = scroller(); if (!sc) return;
  const scR = sc.getBoundingClientRect();
  let top = el.getBoundingClientRect().top;
  if (ifr) top += ifr.getBoundingClientRect().top;
  const target = sc.scrollTop + top - scR.top - sc.clientHeight / 3;
  sc.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
}

// ---------- Treffer ----------
function collectMarks() {
  const out = [];
  for (const card of $$('.msgcard', ctx.root)) {
    if (card.classList.contains('collapsed')) continue;
    const ifr = card.querySelector('iframe');
    const marks = ifr ? [...(ifr.contentDocument?.querySelectorAll('mark.hl') || [])] : [...card.querySelectorAll('.mc-body mark.hl')];
    for (const mk of marks) out.push({ mk, ifr });
    for (const mk of card.querySelectorAll('.mc-atts mark.hl')) out.push({ mk, ifr: null });
  }
  return out;
}

function applyTerms(terms) {
  for (const card of $$('.msgcard', ctx.root)) {
    const ifr = card.querySelector('iframe');
    const body = ifr ? ifr.contentDocument?.body : card.querySelector('.mc-body');
    clearHighlights(body); clearHighlights(card.querySelector('.mc-atts'));
    if (!terms.length) continue;
    const marks = highlight(body, terms);
    highlight(card.querySelector('.mc-atts'), terms);
    if (marks.length && card.classList.contains('collapsed')) expand(card);
  }
  const subj = ctx.root.querySelector('.reader-subject');
  if (subj) { clearHighlights(subj); if (terms.length) highlight(subj, terms); }
  ctx.marks = collectMarks();
  ctx.cur = -1;
  renderHitNav();
}

function renderHitNav() {
  let nav = ctx.root.querySelector('.hitnav');
  if (!ctx.terms.length) { nav?.remove(); return; }
  if (!nav) {
    nav = h(`<div class="hitnav"><span class="terms"></span><button class="icon-btn sm" data-hn="prev" data-tip="Vorherige Fundstelle (Umschalt+Enter)">${icon('chevUp')}</button>
      <span class="cnt"></span><button class="icon-btn sm" data-hn="next" data-tip="Nächste Fundstelle (Enter / F3)">${icon('chevDown')}</button>
      <button class="icon-btn sm" data-hn="close" data-tip="Markierung entfernen">${icon('x')}</button></div>`);
    ctx.root.querySelector('.readpane-inner').appendChild(nav);
    nav.onclick = (e) => { const b = e.target.closest('[data-hn]'); if (!b) return; if (b.dataset.hn === 'next') step(1); else if (b.dataset.hn === 'prev') step(-1); else { ctx.terms = []; applyTerms([]); ctx.root.querySelector('.findbar')?.remove(); } };
  }
  nav.querySelector('.terms').innerHTML = ctx.terms.slice(0, 4).map((t, i) => `<mark class="hl h${i % 6}">${esc(t)}</mark>`).join('');
  nav.querySelector('.cnt').textContent = ctx.marks.length ? `${ctx.cur + 1 || '–'} / ${ctx.marks.length}` : 'keine Treffer';
}

function step(dir) {
  if (!ctx?.marks?.length) return;
  ctx.marks[ctx.cur]?.mk.classList.remove('cur');
  ctx.cur = (ctx.cur + dir + ctx.marks.length) % ctx.marks.length;
  const { mk, ifr } = ctx.marks[ctx.cur];
  mk.classList.add('cur');
  scrollToEl(mk, ifr);
  renderHitNav();
}

function expand(card) {
  card.classList.remove('collapsed');
  const m = ctx.items.find((x) => x.id === Number(card.dataset.id));
  if (m?.html && !card.dataset.mounted) { card.dataset.mounted = '1'; return mountIframe(card, m, isTrusted(m)); }
  return Promise.resolve();
}

// ---------- Anzeige ----------
export function emptyReader(root, text = 'Wähle eine E-Mail aus der Liste aus.') {
  ctx = null;
  root.innerHTML = `<div class="reader-empty"><div><div class="art"><div class="env"><svg viewBox="0 0 140 100" preserveAspectRatio="none" aria-hidden="true"><path d="M10 12 L70 58 L130 12"/></svg></div><div class="plane"><svg viewBox="-6 -6 60 60" overflow="visible" aria-hidden="true"><defs><linearGradient id="rp-paper" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e0e7ff"/></linearGradient><filter id="rp-neon" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.6"/></filter></defs><g transform="rotate(8 24 24)"><path d="M2 22 L46 4 L34 44 L24 30 Z" fill="#a5b4fc" opacity=".5" filter="url(#rp-neon)"/><path d="M2 22 L46 4 L34 44 L24 30 Z" fill="url(#rp-paper)" stroke="#a5b4fc" stroke-width=".8" stroke-linejoin="round"/><path d="M24 30 L46 4 L19 26 Z" fill="#c7d2fe"/><path d="M24 30 L22 40 L28 35 Z" fill="#a5b4fc"/></g></svg></div></div><h3>Nichts ausgewählt</h3><p>${esc(text)}</p></div></div>`;
}

export async function showMessage(root, id, { terms = [], threads = true, onAction, onBack, listMode = false } = {}) {
  const token = Symbol();
  ctx = { root, id, token, terms: terms.filter(Boolean), marks: [], cur: -1, items: [], onAction };
  root.innerHTML = `<div class="readpane-inner" style="display:flex;flex-direction:column;height:100%;position:relative">
    <div class="reader-top"></div><div class="reader-scroll"><div class="skel" style="height:30px;width:60%;margin-bottom:16px"></div><div class="skel" style="height:70px;margin-bottom:12px"></div><div class="skel" style="height:280px"></div></div></div>`;
  let items;
  try {
    items = threads ? (await api(`/thread/${id}`)).items : [await api(`/messages/${id}`)];
  } catch (e) { if (ctx?.token === token) root.querySelector('.reader-scroll').innerHTML = `<div class="empty"><h3>Konnte nicht geladen werden</h3><p>${esc(e.message)}</p></div>`; return; }
  if (ctx?.token !== token) return;
  if (!items.length) { emptyReader(root, 'Diese Nachricht gibt es nicht mehr.'); return; }
  ctx.items = items;
  const target = items.find((m) => m.id === id) || items[items.length - 1];
  ctx.target = target;
  const acc = accountById(target.account_id);
  const latest = items[items.length - 1];

  root.querySelector('.reader-top').innerHTML = `
    ${listMode ? `<button class="icon-btn" data-act="back" data-tip="Zurück zur Liste (Esc)">${icon('chevLeft')}</button><span class="sep"></span>` : ''}
    <button class="icon-btn" data-act="reply" data-tip="Antworten (R)">${icon('reply')}</button>
    <button class="icon-btn" data-act="replyAll" data-tip="Allen antworten (A)">${icon('replyAll')}</button>
    <button class="icon-btn" data-act="forward" data-tip="Weiterleiten (F)">${icon('forward')}</button><span class="sep"></span>
    <button class="icon-btn" data-act="archive" data-tip="Archivieren (E)">${icon('archive')}</button>
    <button class="icon-btn danger" data-act="delete" data-tip="Löschen (Entf)">${icon('trash')}</button>
    <button class="icon-btn" data-act="${target.folder?.special === 'junk' ? 'notspam' : 'spam'}" data-tip="${target.folder?.special === 'junk' ? 'Kein Spam' : 'Als Spam markieren'}">${icon('spam')}</button><span class="sep"></span>
    <button class="icon-btn" data-act="unread" data-tip="Als ungelesen markieren (U)">${icon('mail')}</button>
    <button class="icon-btn ${target.flagged ? 'flag-on' : ''}" data-act="flag" data-tip="Markieren (S)">${icon(target.flagged ? 'flagFill' : 'flag')}</button>
    <button class="icon-btn" data-act="snooze" data-tip="Zurückstellen (Z)">${icon('clock')}</button>
    <button class="icon-btn" data-act="move" data-tip="Verschieben (V)">${icon('move')}</button>
    <span style="flex:1"></span>
    <button class="icon-btn" data-act="find" data-tip="In dieser E-Mail suchen (Strg+F)">${icon('search')}</button>
    <button class="icon-btn" data-act="more" data-tip="Mehr">${icon('more')}</button>`;

  const sc = root.querySelector('.reader-scroll');
  const unreadIds = new Set(items.filter((m) => !m.seen).map((m) => m.id));
  const hasHit = (m) => ctx.terms.length && termsIn(m, ctx.terms);
  sc.innerHTML = `<h1 class="reader-subject">${esc(target.subject || '(kein Betreff)')}</h1>
    <div class="reader-chips"><span class="chip acc" style="--acc:${acc?.color || 'var(--accent-1)'}">${icon('folder')}${esc(folderName(target.folder))}</span>
      ${items.length > 1 ? `<span class="chip">${icon('layers')}${items.length} Nachrichten</span>` : ''}
      ${target.priority ? `<span class="chip" style="color:var(--bad)">${icon('alert')}Wichtig</span>` : ''}
      ${target.snooze_until ? `<span class="chip">${icon('clock')}bis ${esc(fmtDate(target.snooze_until, true))}</span>` : ''}
      ${target.list_unsub ? `<button class="chip" data-act="unsub" style="border:0;cursor:pointer">${icon('x')}Abbestellen</button>` : ''}</div>
    ${items.map((m, i) => cardHtml(m, i, !(m.id === target.id || m === latest || unreadIds.has(m.id) || hasHit(m)))).join('')}`;

  // Inhalte (iframes) aufbauen
  const mounts = [];
  for (const card of $$('.msgcard', sc)) {
    if (card.classList.contains('collapsed')) continue;
    const m = items.find((x) => x.id === Number(card.dataset.id));
    if (m.html) { card.dataset.mounted = '1'; mounts.push(mountIframe(card, m, isTrusted(m))); }
  }
  bindReader(root, { onBack });
  for (const m of items) icsBoxes(sc, m);
  // zur Zielnachricht scrollen, falls weiter unten
  const tCard = sc.querySelector(`.msgcard[data-id="${target.id}"]`);
  if (tCard && items.length > 1 && !ctx.terms.length) setTimeout(() => tCard.scrollIntoView({ block: 'start', behavior: 'smooth' }), 80);
  await Promise.all(mounts);
  if (ctx?.token !== token) return;
  if (ctx.terms.length) {
    applyTerms(ctx.terms);
    // erste Fundstelle im Text anspringen
    if (ctx.marks.length) setTimeout(() => step(1), 120);
  }
  // als gelesen markieren
  const delay = Number(S.settings.markReadDelay ?? 1);
  if (unreadIds.size && delay >= 0) {
    setTimeout(() => {
      if (ctx?.token !== token) return;
      api('/messages/action', { body: { ids: [...unreadIds], action: 'read' } }).then(() => onAction?.('read', [...unreadIds])).catch(() => {});
    }, delay * 1000);
  }
}

// Termineinladungen (.ics) direkt in der Mail anzeigen
const isIcs = (a) => /text\/calendar|application\/ics/i.test(a.type) || /\.ics$/i.test(a.filename);
async function icsBoxes(sc, m) {
  const atts = (m.attachments || []).filter(isIcs);
  if (!atts.length) return;
  const card = sc.querySelector(`.msgcard[data-id="${m.id}"]`);
  if (!card) return;
  let cals = [];
  try { cals = (await api('/cal/calendars')).calendars.filter((c) => !c.readonly); } catch {}
  for (const a of atts) {
    let evs;
    try { evs = await api(`/cal/preview?messageId=${m.id}&part=${encodeURIComponent(a.part)}`); } catch { continue; }
    if (!evs.length) continue;
    const box = h(`<div class="ics-box">${evs.map((e) => `<div class="row">${icon('calendar')}<div class="grow"><b>${esc(e.summary || '(ohne Titel)')}</b><div class="muted small">${esc(e.all_day ? new Date(e.start).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + ' (ganztägig)' : fmtDate(e.start, true) + ' – ' + new Date(e.end).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }))}${e.location ? ' · ' + esc(e.location) : ''}${e.recurring ? ' · Serientermin' : ''}</div></div></div>`).join('')}
      <div class="row"><select class="input" style="width:auto;min-width:200px;height:34px">${cals.map((c) => `<option value="${c.id}">${esc(c.name)}${c.account_name ? ' – ' + esc(c.account_name) : ''}</option>`).join('')}</select>
      <button class="btn sm primary" data-imp>${icon('plus')}${evs.some((e) => e.existing) ? 'Im Kalender aktualisieren' : 'In Kalender übernehmen'}</button>${evs.some((e) => e.existing) ? '<span class="muted small">steht schon im Kalender</span>' : ''}</div></div>`);
    card.querySelector('.mc-body').after(box);
    box.querySelector('[data-imp]').onclick = async (ev) => {
      ev.stopPropagation();
      try { await api('/cal/import', { body: { messageId: m.id, part: a.part, calendarId: Number(box.querySelector('select').value) } }); toast('Termin in den Kalender übernommen', { type: 'ok', icon: 'calendar', action: () => go('#/calendar'), actionLabel: 'Kalender' }); box.querySelector('[data-imp]').innerHTML = `${icon('check')}Übernommen`; }
      catch (err) { errToast(err); }
    };
  }
}

function termsIn(m, terms) {
  const hay = `${m.subject} ${m.text} ${(m.attachments || []).map((a) => a.filename).join(' ')}`.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return terms.some((t) => hay.includes(String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()));
}

function threadIds() {
  // Aktionen gelten für alle Nachrichten der Unterhaltung im selben Ordner
  const t = ctx.target;
  return ctx.items.filter((m) => m.folder_id === t.folder_id).map((m) => m.id);
}

export async function doAction(act, el) {
  if (!ctx) return;
  const t = ctx.target;
  const latestIn = [...ctx.items].reverse().find((m) => m.folder?.special !== 'sent') || ctx.items[ctx.items.length - 1];
  const ids = threadIds();
  const run = async (action, extra = {}, msg) => {
    try { await api('/messages/action', { body: { ids, action, ...extra } }); if (msg) toast(msg, { type: 'ok' }); ctx?.onAction?.(action, ids); }
    catch (e) { errToast(e); }
  };
  switch (act) {
    case 'back': ctx.root.dispatchEvent(new CustomEvent('reader-back', { bubbles: true })); break;
    case 'reply': openCompose({ mode: 'reply', message: latestIn }); break;
    case 'replyAll': openCompose({ mode: 'replyAll', message: latestIn }); break;
    case 'forward': openCompose({ mode: 'forward', message: t }); break;
    case 'archive': run('archive', {}, 'Archiviert'); break;
    case 'delete': run('delete', {}, t.folder?.special === 'trash' ? 'Endgültig gelöscht' : 'In den Papierkorb verschoben'); break;
    case 'spam': run('spam', {}, 'Als Spam markiert'); break;
    case 'notspam': run('notspam', {}, 'In den Posteingang verschoben'); break;
    case 'unread': run('unread'); break;
    case 'flag': {
      const on = !t.flagged; t.flagged = on ? 1 : 0;
      await run(on ? 'flag' : 'unflag');
      const b = ctx.root.querySelector('[data-act="flag"]'); if (b) { b.classList.toggle('flag-on', on); b.innerHTML = icon(on ? 'flagFill' : 'flag'); }
      break;
    }
    case 'snooze': snoozeMenu(el || ctx.root.querySelector('[data-act="snooze"]'), (until) => run('snooze', { until }, `Zurückgestellt bis ${fmtDate(until, true)}`)); break;
    case 'move': moveMenu(el || ctx.root.querySelector('[data-act="move"]'), t.account_id, t.folder_id, (fid, name) => run('move', { folderId: fid }, `Nach „${name}“ verschoben`)); break;
    case 'find': openFind(); break;
    case 'unsub': unsubscribe(t); break;
    case 'more': menu([
      { label: 'Drucken', icon: 'printer', action: () => printMsg(t) },
      { label: 'Als .eml-Datei speichern', icon: 'download', action: () => api(`/messages/${t.id}/source?save=1`).then((r) => toast('Gespeichert', { type: 'ok', sub: r.path, ms: 6000 })).catch(errToast) },
      { label: 'Quelltext anzeigen', icon: 'code', action: () => showSource(t) },
      '-',
      { label: `Mails von ${t.from_name || t.from_addr} suchen`, icon: 'search', action: () => go(`#/search?q=${encodeURIComponent('von:' + t.from_addr)}`) },
      { label: 'Absender als Kontakt speichern …', icon: 'users', action: () => openContactDialog(t.from_addr, t.from_name) },
      { label: 'Regel für diesen Absender …', icon: 'wand', action: () => go(`#/settings/rules?from=${encodeURIComponent(t.from_addr)}&account=${t.account_id}`) },
    ], el || ctx.root.querySelector('[data-act="more"]')); break;
  }
}

// Menü für eine Person (Absender oder Empfänger) – Kontakt anlegen, schreiben, suchen, kopieren
export async function personMenu(anchor, addr, name, accountId) {
  if (!addr) return;
  let c = null;
  try { c = await api(`/contacts/${encodeURIComponent(addr)}`); } catch {}
  const who = name || addr;
  menu([
    { title: who === addr ? addr : `${who} · ${addr}` },
    { label: c?.manual ? 'Kontakt bearbeiten …' : 'Als Kontakt speichern …', icon: 'users', action: () => openContactDialog(addr, name) },
    { label: 'E-Mail schreiben', icon: 'pen', action: () => openCompose({ mode: 'new', to: name ? `${name} <${addr}>` : addr, accountId }) },
    { label: `Mails mit ${who} suchen`, icon: 'search', action: () => go(`#/search?q=${encodeURIComponent(addr)}`) },
    { label: 'Adresse kopieren', icon: 'copy', action: () => copyText(addr) },
  ], anchor);
}

export function snoozeMenu(anchor, cb) {
  const now = new Date();
  const at = (days, hh, mm = 0) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(hh, mm, 0, 0); return d.getTime(); };
  const nextMon = (() => { const d = new Date(now); const add = ((8 - d.getDay()) % 7) || 7; d.setDate(d.getDate() + add); d.setHours(8, 0, 0, 0); return d.getTime(); })();
  const sat = (() => { const d = new Date(now); const add = ((6 - d.getDay()) + 7) % 7 || 7; d.setDate(d.getDate() + add); d.setHours(9, 0, 0, 0); return d.getTime(); })();
  const fmt = (ts) => new Date(ts).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const later = Date.now() + 3 * 3600000;
  menu([
    { title: 'Zurückstellen bis …' },
    { label: 'Später heute', hint: fmt(later), icon: 'clock', action: () => cb(later) },
    { label: 'Morgen früh', hint: fmt(at(1, 8)), icon: 'sun', action: () => cb(at(1, 8)) },
    { label: 'Übermorgen', hint: fmt(at(2, 8)), icon: 'calendar', action: () => cb(at(2, 8)) },
    { label: 'Am Wochenende', hint: fmt(sat), icon: 'calendar', action: () => cb(sat) },
    { label: 'Nächste Woche', hint: fmt(nextMon), icon: 'calendar', action: () => cb(nextMon) },
    '-',
    { label: 'Datum & Uhrzeit wählen …', icon: 'pen', action: () => pickDateTime('Zurückstellen bis').then((ts) => ts && cb(ts)) },
  ], anchor);
}

export function pickDateTime(title, ok = 'Übernehmen') {
  return new Promise((resolve) => {
    const d = new Date(Date.now() + 86400000); d.setHours(8, 0, 0, 0);
    const dv = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let done = false;
    const m = modal(`<h2>${esc(title)}</h2><div class="form" style="margin-top:14px"><div class="row"><label class="field grow">Datum<input class="input" type="date" data-d value="${dv}"></label><label class="field" style="width:140px">Uhrzeit<input class="input" type="time" data-t value="08:00"></label></div></div>
      <div class="actions"><button class="btn" data-close>Abbrechen</button><button class="btn primary" data-ok>${esc(ok)}</button></div>`, { onClose: () => !done && resolve(null) });
    m.el.querySelector('[data-ok]').onclick = () => {
      const [y, mo, da] = m.el.querySelector('[data-d]').value.split('-').map(Number); const [hh, mi] = (m.el.querySelector('[data-t]').value || '08:00').split(':').map(Number);
      const ts = new Date(y, mo - 1, da, hh, mi).getTime();
      if (!ts || ts < Date.now()) { toast('Bitte einen Zeitpunkt in der Zukunft wählen', { type: 'err' }); return; }
      done = true; resolve(ts); m.close();
    };
  });
}

export function moveMenu(anchor, accountId, currentFolder, cb) {
  const list = foldersOf(accountId).filter((f) => !f.noselect && f.id !== currentFolder).sort((a, b) => (a.sort - b.sort) || a.path.localeCompare(b.path, 'de'));
  menu([{ title: 'Verschieben nach' }, ...list.map((f) => ({ label: folderName(f), icon: f.special === 'trash' ? 'trash' : f.special === 'archive' ? 'archive' : f.special === 'inbox' ? 'inbox' : 'folder', action: () => cb(f.id, folderName(f)) }))], anchor);
}

async function unsubscribe(m) {
  const raw = m.list_unsub || '';
  const http = raw.match(/<(https?:[^>]+)>/i)?.[1];
  const mailto = raw.match(/<mailto:([^>]+)>/i)?.[1];
  if (!(await confirmBox('Newsletter abbestellen?', http ? 'Die Abmeldeseite des Absenders wird im Browser geöffnet.' : 'Sendma erstellt eine Abmelde-E-Mail an den Absender.', { ok: 'Abbestellen' }))) return;
  if (http) api('/open-external', { body: { url: http } });
  else if (mailto) { const [to, qs] = mailto.split('?'); const subj = new URLSearchParams(qs || '').get('subject') || 'unsubscribe'; openCompose({ mode: 'new', to: decodeURIComponent(to), subject: subj, body: 'unsubscribe', accountId: m.account_id }); }
}

async function showSource(m) {
  const src = await api(`/messages/${m.id}/source`).catch((e) => e.message);
  modal(`<h2>Quelltext</h2><pre style="max-height:60vh;overflow:auto;background:var(--glass);padding:14px;border-radius:12px;font-size:12px;white-space:pre-wrap;word-break:break-all">${esc(String(src).slice(0, 400000))}</pre><div class="actions"><button class="btn primary" data-close>Schließen</button></div>`, { wide: true });
}

function printMsg(m) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  const head = `<h2 style="font-family:Arial">${esc(m.subject)}</h2><p style="font:12px Arial;color:#555">Von: ${addrLine([{ name: m.from_name, address: m.from_addr }])}<br>An: ${addrLine(m.to)}<br>Datum: ${esc(fmtDate(m.date, true))}</p><hr>`;
  f.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'none'"><style>${IFRAME_CSS}</style></head><body>${head}${m.html || `<pre style="white-space:pre-wrap;font:14px Arial">${esc(m.text)}</pre>`}</body></html>`;
  f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { errToast(e); } setTimeout(() => f.remove(), 60000); };
}

function openFind() {
  if (!ctx) return;
  let bar = ctx.root.querySelector('.findbar');
  if (bar) { bar.querySelector('input').select(); return; }
  bar = h(`<div class="findbar">${icon('search')}<input placeholder="In dieser E-Mail suchen …"><button class="icon-btn sm" data-tip="Schließen">${icon('x')}</button></div>`);
  ctx.root.querySelector('.readpane-inner').appendChild(bar);
  const inp = bar.querySelector('input');
  inp.value = ctx.terms.join(' ');
  inp.focus(); inp.select();
  let t;
  inp.oninput = () => { clearTimeout(t); t = setTimeout(() => { ctx.terms = inp.value.match(/"[^"]+"|\S+/g)?.map((x) => x.replace(/"/g, '')) || []; applyTerms(ctx.terms); if (ctx.marks.length) step(1); }, 200); };
  inp.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); bar.remove(); }
  };
  bar.querySelector('button').onclick = () => bar.remove();
}

function bindReader(root) {
  root.onclick = async (e) => {
    const actBtn = e.target.closest('[data-act]');
    const card = e.target.closest('.msgcard');
    if (actBtn && actBtn.dataset.act === 'person' && card?.classList.contains('collapsed')) { /* zugeklappte Karte: erst aufklappen */ }
    else if (actBtn) {
      e.stopPropagation();
      const act = actBtn.dataset.act;
      if (act === 'person') { personMenu(actBtn, actBtn.dataset.addr, actBtn.dataset.name, ctx.items.find((x) => x.id === Number(card?.dataset.id))?.account_id); return; }
      const m = card ? ctx.items.find((x) => x.id === Number(card.dataset.id)) : null;
      if (act === 'loadimg' && m) { actBtn.closest('.remote-bar').remove(); card.dataset.mounted = '1'; await mountIframe(card, m, true); if (ctx.terms.length) applyTerms(ctx.terms); return; }
      if (act === 'trust' && m) {
        const list = [...new Set([...(S.settings.trustedSenders || []), m.from_addr.toLowerCase()])];
        await saveSettings({ trustedSenders: list });
        actBtn.closest('.remote-bar').remove(); await mountIframe(card, m, true);
        toast(`Bilder von ${m.from_addr} werden ab jetzt immer geladen`, { type: 'ok' });
        return;
      }
      if (act === 'reply' && m) { openCompose({ mode: 'reply', message: m }); return; }
      if (act === 'cardmore' && m) {
        menu([
          { label: 'Antworten', icon: 'reply', action: () => openCompose({ mode: 'reply', message: m }) },
          { label: 'Allen antworten', icon: 'replyAll', action: () => openCompose({ mode: 'replyAll', message: m }) },
          { label: 'Weiterleiten', icon: 'forward', action: () => openCompose({ mode: 'forward', message: m }) },
          '-',
          m.from_addr && { label: 'Absender als Kontakt speichern …', icon: 'users', action: () => openContactDialog(m.from_addr, m.from_name) },
          { label: 'Drucken', icon: 'printer', action: () => printMsg(m) },
          { label: 'Quelltext anzeigen', icon: 'code', action: () => showSource(m) },
          { label: 'Als .eml speichern', icon: 'download', action: () => api(`/messages/${m.id}/source?save=1`).then((r) => toast('Gespeichert', { type: 'ok', sub: r.path, ms: 6000 })).catch(errToast) },
        ], actBtn);
        return;
      }
      doAction(act, actBtn);
      return;
    }
    const attBtn = e.target.closest('[data-att]');
    const att = e.target.closest('.att');
    if (att && card) {
      const m = ctx.items.find((x) => x.id === Number(card.dataset.id));
      const a = m.attachments.find((x) => x.part === att.dataset.part);
      if (attBtn) {
        e.stopPropagation();
        if (attBtn.dataset.att === 'save') { saveAttachment(m, a); return; }
        api(`/messages/${m.id}/attachment/${encodeURIComponent(a.part)}/${attBtn.dataset.att}`, { body: {} })
          .then(() => toast(`„${a.filename}“ wird geöffnet`, { icon: 'external', ms: 2500 }))
          .catch(errToast);
        return;
      }
      previewAttachment(m, a);
      return;
    }
    if (e.target.closest('[data-details]') && card) { e.stopPropagation(); const dl = card.querySelector('.mc-details'); dl.hidden = !dl.hidden; return; }
    if (e.target.closest('.mc-head') && card) {
      if (card.classList.contains('collapsed')) { await expand(card); if (ctx.terms.length) applyTerms(ctx.terms); }
      else if (ctx.items.length > 1) card.classList.add('collapsed');
    }
  };
}

// PDF in einem eigenen Desktop-Fenster (frei verschiebbar), wie das Schreibfenster.
// Im Browser ohne Fenster-Brücke bleibt es bei der Ansicht innerhalb der Seite.
const viewBridge = () => window.webkit?.messageHandlers?.sendma;
export const IS_VIEW_WIN = new URLSearchParams(location.search).has('view');

// Speichern: im Sendma-Fenster fragt ein Speichern-Dialog nach Ort und Namen.
// Im Browser ohne Fenster-Brücke wie bisher in den Downloads-Ordner.
export function saveAttachment(m, a) {
  if (viewBridge()) { viewBridge().postMessage(JSON.stringify({ saveAs: { m: m.id, p: a.part, n: a.filename || 'Anhang' } })); return; }
  api(`/messages/${m.id}/attachment/${encodeURIComponent(a.part)}/save`, { body: {} })
    .then((r) => toast(`„${a.filename}“ gespeichert`, { type: 'ok', sub: r.path, ms: 6000 })).catch(errToast);
}
// Rückmeldung des Fensters nach dem Speichern-Dialog
window.sendmaSaved = (r) => {
  if (r?.error) toast('Speichern fehlgeschlagen', { type: 'err', sub: r.error, ms: 6000 });
  else if (r?.path) toast(`„${r.name}“ gespeichert`, { type: 'ok', sub: r.path, ms: 6000 });
};

function attButtons(m, a, root) {
  root.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => {
    if (b.dataset.x === 'save') { saveAttachment(m, a); return; }
    api(`/messages/${m.id}/attachment/${encodeURIComponent(a.part)}/open`, { body: {} })
      .then((r) => toast('Wird geöffnet', { type: 'ok', sub: r.path })).catch(errToast);
  }));
}

// Eigenes Fenster für eine E-Mail (Doppelklick in der Liste)
export const IS_MAIL_WIN = new URLSearchParams(location.search).has('mailwin');
export function openMailWindow(id) {
  if (!viewBridge()) return false;
  viewBridge().postMessage(JSON.stringify({ mailWindow: Number(id) }));
  return true;
}
export function startMailWindow() {
  const id = Number(new URLSearchParams(location.search).get('mailwin'));
  document.body.classList.add('mail-win');
  const root = h('<section class="pane readpane mailwin-reader"></section>');
  document.body.appendChild(root);
  showMessage(root, id, {
    threads: !!S.settings.threads,
    onAction: (action) => {
      // Mail ist aus dem Ordner weg → Fenster schließen
      if (['archive', 'delete', 'spam', 'notspam', 'move'].includes(action)) viewBridge()?.postMessage(JSON.stringify({ closeWindow: true }));
    },
  }).then(() => { const t = ctx?.target; if (t) document.title = t.subject || '(kein Betreff)'; });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input, textarea, [contenteditable="true"]')) return;
    readerKey(e);
  });
}

export function startViewWindow() {
  const q = new URLSearchParams(location.search);
  const m = { id: Number(q.get('m')) };
  const a = { part: q.get('p') || '', filename: q.get('n') || 'Anhang', size: Number(q.get('s')) || 0, type: q.get('t') || 'application/pdf' };
  document.body.classList.add('view-win');
  document.title = a.filename;
  const url = `/api/messages/${m.id}/attachment/${encodeURIComponent(a.part)}?view=1`;
  const el = h(`<div class="viewer"><header><div class="vt"><h2>${esc(a.filename)}</h2><p class="sub">${fmtSize(a.size)} · ${esc(a.type)}</p></div>
    <div class="actions"><button class="btn" data-x="open">${icon('external')}Öffnen</button><button class="btn" data-x="save">${icon('download')}Speichern</button></div></header>
    <iframe src="${url}"></iframe></div>`);
  // Fenster läuft mit Zoom 1 (PDF-Betrachter), Kopfzeile in der eingestellten Ansichtsgröße
  // (ohne Fenster-Brücke setzt applyLook den Zoom per CSS auf die ganze Seite – den PDF-Betrachter bricht das)
  document.documentElement.style.zoom = '';
  el.querySelector('header').style.zoom = String(Number(S.settings?.zoom) || 1);
  document.body.appendChild(el);
  attButtons(m, a, el);
}

function previewAttachment(m, a) {
  if (/pdf/i.test(a.type) && viewBridge()) {
    const q = new URLSearchParams({ m: m.id, p: a.part, n: a.filename || '', s: a.size || 0, t: a.type || '' });
    viewBridge().postMessage(JSON.stringify({ viewWindow: q.toString(), title: a.filename || 'Anhang' }));
    return;
  }
  const url = `/api/messages/${m.id}/attachment/${encodeURIComponent(a.part)}`;
  let body;
  if (/^image\/(png|jpe?g|gif|webp|bmp)/i.test(a.type)) body = `<img src="${url}" style="max-width:100%;max-height:70vh;margin:0 auto;border-radius:12px">`;
  else if (/pdf/i.test(a.type)) body = `<iframe src="${url}?view=1" style="width:100%;height:70vh;border:0;border-radius:12px;background:#fff"></iframe>`;
  else if (/^text\/plain/i.test(a.type)) body = `<iframe src="${url}" sandbox style="width:100%;height:60vh;border:0;border-radius:12px;background:#fff"></iframe>`;
  else body = `<div class="empty"><div class="big">${icon('file')}</div><h3>${esc(a.filename)}</h3><p>${fmtSize(a.size)} · ${esc(a.type)}</p><p>Für diese Dateiart gibt es keine Vorschau.</p></div>`;
  const md = modal(`<h2 style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a.filename)}</h2><p class="sub">${fmtSize(a.size)} · ${esc(a.type)}</p>${body}
    <div class="actions"><button class="btn" data-x="open">${icon('external')}Öffnen</button><button class="btn" data-x="save">${icon('download')}Speichern</button><button class="btn primary" data-close>Schließen</button></div>`, { wide: true });
  attButtons(m, a, md.el);
}

export function readerKey(e) {
  if (!ctx) return false;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); openFind(); return true; }
  if (e.key === 'F3' || (e.key === 'Enter' && ctx.terms.length && ctx.marks.length)) { e.preventDefault(); step(e.shiftKey ? -1 : 1); return true; }
  const map = { r: 'reply', a: 'replyAll', f: 'forward', e: 'archive', Delete: 'delete', '#': 'delete', u: 'unread', s: 'flag', z: 'snooze', v: 'move', p: 'print' };
  const act = map[e.key];
  if (act && act !== 'print') { e.preventDefault(); doAction(act); return true; }
  return false;
}
export const readerCtx = () => ctx;
