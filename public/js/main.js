import { initJump } from './jump.js';
import { initAppearance } from './appearance.js';
// Sendma – Hauptsteuerung
import { $, $$, h, esc, icon, hydrateIcons, api, toast, errToast, menu, promptBox, confirmBox, chime, debounce, fmtNum } from './ui.js';
import { S, on, fire, refreshState, saveSettings, applyLook, folderName, folderIcon, foldersOf, VIEWS, accountById, go } from './store.js';
import { keyboardZoom, zoomPercent } from './zoom.js';
import * as overview from './views/overview.js';
import * as mail from './views/mail.js';
import * as contacts from './views/contacts.js';
import * as settings from './views/settings.js';
import * as boxes from './views/boxes.js';
import * as calendar from './views/calendar.js';
import { openCompose, IS_COMPOSE_WIN, startComposeWindow, fromCompose, composeOpen } from './compose.js';
import { IS_VIEW_WIN, startViewWindow, IS_MAIL_WIN, startMailWindow } from './reader.js';
import { initSearch, setSearchText, showSearchHelp } from './search.js';
import { initControls } from './controls.js';
import { initUpdateHints, updateEvents } from './update.js';
import { loadPlugins, pluginView, pluginEvent } from './plugins.js';

const view = $('#view');
let current = null; // { mod, key }

// ---------- Navigation ----------
export function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, qs] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean);
  const params = new URLSearchParams(qs || '');
  if (!parts.length) return { name: 'overview' };
  if (parts[0] === 'mail') {
    if (parts[1] === 'folder') return { name: 'mail', view: 'folder', folder: Number(parts[2]), account: null, msg: Number(params.get('m')) || null };
    return { name: 'mail', view: parts[1] || 'inbox', account: Number(params.get('account')) || null, msg: Number(params.get('m')) || null };
  }
  if (parts[0] === 'search') return { name: 'mail', view: 'search', q: params.get('q') || '', account: Number(params.get('account')) || null, msg: Number(params.get('m')) || null };
  if (parts[0] === 'drafts' || parts[0] === 'outbox') return { name: 'boxes', box: parts[0] };
  if (parts[0] === 'contacts') return { name: 'contacts' };
  if (parts[0] === 'calendar') return { name: 'calendar' };
  if (parts[0] === 'settings') return { name: 'settings', section: parts[1] || 'accounts' };
  if (parts[0] === 'p' && parts[1]) return { name: 'plugin', plugin: parts[1], path: parts.slice(2), params };
  return { name: 'overview' };
}

function route() {
  let r = parseRoute();
  if (!S.accounts.length && !['settings', 'calendar', 'plugin'].includes(r.name)) r = { name: 'welcome' };
  const mods = { overview, mail, contacts, settings, boxes, calendar, welcome: overview };
  const mod = r.name === 'plugin' ? pluginView(r.plugin) || MISSING_PLUGIN : mods[r.name];
  const name = r.name === 'plugin' ? `plugin:${r.plugin}` : r.name;
  if (r.name !== 'mail' || r.view !== 'search') setSearchText('');
  if (current && current.mod === mod && mod.navigate && current.name === name) {
    mod.navigate(r);
  } else {
    current?.mod.destroy?.();
    view.innerHTML = '';
    current = { mod, name };
    document.title = 'Sendma';
    if (r.name === 'welcome') overview.renderWelcome(view);
    else mod.render(view, r);
  }
  highlightNav(r);
}
addEventListener('hashchange', route);

// Adresse eines Plugins, das (noch) nicht installiert ist
const MISSING_PLUGIN = {
  render(el) { el.innerHTML = `<div class="empty"><div class="big">${icon('puzzle')}</div><h3>Nicht verfügbar</h3><p>Dieses Plugin ist in Sendma nicht installiert.</p></div>`; },
};
on('reroute', route);

function highlightNav(r) {
  $$('.sidebar [data-nav], .folder-item').forEach((a) => a.classList.remove('active'));
  let sel = null;
  if (r.name === 'overview') sel = '[data-nav="overview"]';
  else if (r.name === 'mail' && r.view === 'folder') sel = `.folder-item[data-folder="${r.folder}"]`;
  else if (r.name === 'mail' && r.view !== 'search') sel = `[data-nav="${r.view}"]`;
  else if (r.name === 'boxes') sel = `[data-nav="${r.box}"]`;
  else if (r.name === 'contacts' || r.name === 'settings' || r.name === 'calendar') sel = `[data-nav="${r.name}"]`;
  else if (r.name === 'plugin') sel = `[data-nav="${CSS.escape(`p:${[r.plugin, ...r.path].join('/')}`)}"]`;
  if (sel) $$(sel).forEach((a) => a.classList.add('active'));
}

// ---------- Seitenleiste ----------
const closedAccounts = new Set(JSON.parse(localStorage.getItem('sendma.closedAcc') || '[]'));

function navLink(key, title, ic, c, count, muted) {
  const n = count ? `<span class="nav-badge ${muted ? 'muted' : ''}">${count > 999 ? '999+' : count}</span>` : '';
  return `<a href="#/${key === 'overview' ? '' : ['drafts', 'outbox', 'calendar'].includes(key) ? key : 'mail/' + key}" data-nav="${key}" data-tip-side="${esc(title)}" style="--c1:var(--c-${c}-1);--c2:var(--c-${c}-2)">${icon(ic)}<span>${esc(title)}</span>${n}${count && !muted ? '<span class="badge-dot on"></span>' : ''}</a>`;
}

// Bereiche der Seitenleiste (auf- und zuklappbar, Zustand wird gemerkt)
const closedSecs = new Set(JSON.parse(localStorage.getItem('sendma.closedSec') || '[]'));
function navSec(key, title, inner) {
  return `<div class="nav-sec ${closedSecs.has(key) ? 'closed' : ''}" data-sec="${key}">
    <button class="nav-sec-head" aria-expanded="${!closedSecs.has(key)}" data-sec-head="${key}"><span>${esc(title)}</span>${icon('chevDown', 'acc-chev icon-sm')}</button>
    <div class="nav-sec-body">${inner}</div></div>`;
}

export function renderSidebar() {
  const c = S.counts || {};
  const link = (k) => { const v = VIEWS[k]; return navLink(k, v.title, v.icon, v.c, v.count ? c[v.count] : 0, v.muted); };
  const mails = Object.keys(VIEWS).filter((k) => !VIEWS[k].late && k !== 'sent').map(link).join('');
  const folders = [link('sent'), navLink('drafts', 'Entwürfe', 'draft', 'drafts', c.drafts, true), navLink('outbox', 'Postausgang', 'outbox', 'outbox', c.outbox, false),
    ...Object.keys(VIEWS).filter((k) => VIEWS[k].late).map(link)].join('');
  const mainHtml = navLink('overview', 'Übersicht', 'home', 'home', 0) + navSec('mails', 'E-Mails', mails) + navSec('folders', 'Ordner', folders);
  if ($('#nav-main').dataset.html !== mainHtml) { $('#nav-main').innerHTML = mainHtml; $('#nav-main').dataset.html = mainHtml; }

  let accHtml = S.accounts.map((a) => {
    const folders = foldersOf(a.id);
    const byPath = new Map(folders.map((f) => [f.path, f]));
    const depth = (f) => { let d = 0; let p = f.parent_path; while (p && byPath.has(p) && d < 6) { d++; p = byPath.get(p).parent_path; } return d; };
    // Sonderordner zuerst, dann Baum in Pfad-Reihenfolge
    const special = folders.filter((f) => f.special && !f.parent_path || f.special === 'inbox').sort((x, y) => x.sort - y.sort);
    const others = folders.filter((f) => !special.includes(f)).sort((x, y) => x.path.localeCompare(y.path, 'de'));
    const items = [...special, ...others].map((f) => {
      const d = special.includes(f) ? 0 : depth(f);
      const badge = f.unread && !['sent', 'drafts', 'trash'].includes(f.special) ? `<span class="nav-badge" style="--c1:${a.color};--c2:${a.color}">${f.unread}</span>` : '';
      return `<div class="folder-item ${f.noselect ? 'noselect' : ''}" data-folder="${f.id}" data-account="${a.id}" style="--depth:${d}" data-tip-side="${esc(folderName(f))}">${icon(folderIcon(f))}<span>${esc(folderName(f))}</span>${badge}</div>`;
    }).join('');
    return `<div class="acc-block ${closedAccounts.has(a.id) ? 'closed' : ''}" data-acc="${a.id}" style="--acc:${a.color}">
      <div class="acc-head" data-acc-head="${a.id}" data-tip-side="${esc(a.name || a.email)}"><span class="acc-dot"></span><span class="acc-meta">${esc(a.name || a.email)}</span><span class="acc-status ${a.status}" id="accst-${a.id}"></span>${icon('chevDown', 'acc-chev icon-sm')}</div>
      <div class="acc-folders">${items || '<div class="folder-item muted"><span>Wird abgerufen …</span></div>'}</div></div>`;
  }).join('');
  if (accHtml) accHtml = navSec('accounts', 'Konten', accHtml);
  if ($('#nav-accounts').dataset.html !== accHtml) { $('#nav-accounts').innerHTML = accHtml; $('#nav-accounts').dataset.html = accHtml; }
  highlightNav(parseRoute());
}

function initSidebar() {
  const side = $('.sidebar');
  side.addEventListener('click', (e) => {
    const sh = e.target.closest('[data-sec-head]');
    if (sh) {
      const key = sh.dataset.secHead;
      const sec = sh.parentElement; sec.classList.toggle('closed');
      sh.setAttribute('aria-expanded', String(!sec.classList.contains('closed')));
      if (sec.classList.contains('closed')) closedSecs.add(key); else closedSecs.delete(key);
      try { localStorage.setItem('sendma.closedSec', JSON.stringify([...closedSecs])); } catch {}
      return;
    }
    const head = e.target.closest('[data-acc-head]');
    if (head && document.documentElement.classList.contains('side-collapsed')) {
      // zugeklappt: Klick auf den Kontopunkt öffnet den Posteingang dieses Kontos
      const inbox = S.folders.find((f) => f.account_id === Number(head.dataset.accHead) && f.special === 'inbox');
      if (inbox) go(`#/mail/folder/${inbox.id}`);
      return;
    }
    if (head) {
      const id = Number(head.dataset.accHead);
      const blk = head.parentElement; blk.classList.toggle('closed');
      if (blk.classList.contains('closed')) closedAccounts.add(id); else closedAccounts.delete(id);
      localStorage.setItem('sendma.closedAcc', JSON.stringify([...closedAccounts]));
      return;
    }
    const fi = e.target.closest('.folder-item[data-folder]');
    if (fi && !fi.classList.contains('noselect')) go(`#/mail/folder/${fi.dataset.folder}`);
  });
  side.addEventListener('contextmenu', (e) => {
    const fi = e.target.closest('.folder-item[data-folder]');
    const head = e.target.closest('[data-acc-head]');
    if (!fi && !head) return;
    e.preventDefault();
    if (head) {
      const a = accountById(head.dataset.accHead);
      menu([
        { label: 'Jetzt abrufen', icon: 'refresh', action: () => api(`/accounts/${a.id}/sync`, { body: {} }) },
        { label: 'Neuer Ordner …', icon: 'folderPlus', action: () => newFolder(a.id) },
        { label: 'Konto bearbeiten', icon: 'settings', action: () => go(`#/settings/accounts?edit=${a.id}`) },
      ], { x: e.clientX, y: e.clientY });
      return;
    }
    const f = S.folders.find((x) => x.id === Number(fi.dataset.folder));
    menu([
      { label: 'Öffnen', icon: 'folder', action: () => go(`#/mail/folder/${f.id}`) },
      { label: 'Alle als gelesen markieren', icon: 'mailOpen', action: () => api(`/folders/${f.id}/readall`, { body: {} }).catch(errToast) },
      { label: 'Ordner abrufen', icon: 'refresh', action: () => api(`/folders/${f.id}/sync`, { body: {} }).catch(errToast) },
      '-',
      { label: 'Unterordner anlegen …', icon: 'folderPlus', action: () => newFolder(f.account_id, f.path) },
      !f.special && { label: 'Umbenennen …', icon: 'pen', action: async () => { const n = await promptBox('Ordner umbenennen', { label: 'Neuer Name', value: f.name, ok: 'Umbenennen' }); if (n) api(`/folders/${f.id}`, { method: 'PUT', body: { name: n } }).then(refreshState).catch(errToast); } },
      ['trash', 'junk'].includes(f.special) && { label: `${folderName(f)} leeren`, icon: 'trash', danger: true, action: async () => { if (await confirmBox(`${folderName(f)} leeren?`, `Alle ${f.total} Nachrichten werden endgültig gelöscht.`, { ok: 'Endgültig löschen', danger: true })) api(`/folders/${f.id}/empty`, { body: {} }).then(() => toast(`${folderName(f)} geleert`, { type: 'ok' })).catch(errToast); } },
      !f.special && { label: 'Ordner löschen', icon: 'trash', danger: true, action: async () => { if (await confirmBox('Ordner löschen?', `„${f.name}“ und alle darin enthaltenen Nachrichten werden auf dem Server gelöscht.`, { ok: 'Löschen', danger: true })) api(`/folders/${f.id}`, { method: 'DELETE' }).then(refreshState).catch(errToast); } },
    ], { x: e.clientX, y: e.clientY });
  });
  // Ziehen & Ablegen von Nachrichten auf Ordner
  side.addEventListener('dragover', (e) => {
    const fi = e.target.closest('.folder-item[data-folder]');
    if (!fi || !e.dataTransfer.types.includes('application/x-sendma-ids')) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    $$('.folder-item.drop-target').forEach((x) => x !== fi && x.classList.remove('drop-target'));
    fi.classList.add('drop-target');
  });
  side.addEventListener('dragleave', (e) => { const fi = e.target.closest('.folder-item'); if (fi && !fi.contains(e.relatedTarget)) fi.classList.remove('drop-target'); });
  side.addEventListener('drop', async (e) => {
    const fi = e.target.closest('.folder-item[data-folder]');
    $$('.folder-item.drop-target').forEach((x) => x.classList.remove('drop-target'));
    if (!fi) return;
    e.preventDefault();
    const ids = JSON.parse(e.dataTransfer.getData('application/x-sendma-ids') || '[]');
    if (!ids.length) return;
    const f = S.folders.find((x) => x.id === Number(fi.dataset.folder));
    try {
      await api('/messages/action', { body: { ids, action: 'move', folderId: f.id } });
      toast(`${ids.length === 1 ? 'Nachricht' : ids.length + ' Nachrichten'} nach „${folderName(f)}“ verschoben`, { type: 'ok', icon: 'move' });
      fire('moved', ids);
    } catch (err) { errToast(err); }
  });
  $('#side-toggle').onclick = toggleSidebar;
  $('#compose-btn').onclick = () => openCompose({ mode: 'new' });
}

async function newFolder(accountId, parentPath = null) {
  const n = await promptBox(parentPath ? 'Unterordner anlegen' : 'Neuer Ordner', { label: 'Name des Ordners', ok: 'Anlegen', placeholder: 'z. B. Rechnungen' });
  if (!n) return;
  try { await api('/folders', { body: { accountId, name: n, parentPath } }); await refreshState(); toast(`Ordner „${n}“ angelegt`, { type: 'ok' }); }
  catch (e) { errToast(e); }
}

function toggleSidebar() {
  document.documentElement.classList.toggle('side-collapsed');
  applyLook();
}

// ---------- Uhr ----------
function clock() {
  const d = new Date();
  $('#clock').innerHTML = `<div class="t">${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</div><div class="d">${d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</div>`;
}

// ---------- Live-Ereignisse vom Server ----------
const refreshSoon = debounce(async () => { await refreshState().catch(() => {}); }, 250);
function initEvents() {
  const es = new EventSource('/api/events');
  es.addEventListener('changed', (e) => { refreshSoon(); fire('changed', JSON.parse(e.data)); });
  es.addEventListener('folders', () => refreshSoon());
  es.addEventListener('bodies', (e) => fire('bodies', JSON.parse(e.data)));
  es.addEventListener('drafts', () => refreshSoon());
  es.addEventListener('settings', (e) => { Object.assign(S.settings, JSON.parse(e.data)); applyLook(); });
  es.addEventListener('account', (e) => {
    const d = JSON.parse(e.data);
    const a = accountById(d.id);
    const prev = a?.status;
    if (a) Object.assign(a, { status: d.status, progress: d.progress, error: d.error });
    const st = $(`#accst-${d.id}`); if (st) st.className = `acc-status ${d.status}`;
    updateSyncChip();
    // nur beim Wechsel des Zustands (z. B. Abgleich → bereit) neu laden, nicht bei jeder Fortschrittsmeldung
    if (prev !== d.status && (d.status === 'bereit' || d.status === 'fehler')) { refreshSoon(); fire('account', d); }
  });
  es.addEventListener('progress', (e) => {
    const d = JSON.parse(e.data);
    const a = accountById(d.id);
    if (a) a.progress = d.progress;
    updateSyncChip();
  });
  es.addEventListener('newmail', (e) => {
    const d = JSON.parse(e.data);
    refreshSoon();
    fire('newmail', d);
    if (S.settings.notifySound !== false) chime();
    const first = d.items?.[0];
    toast(d.snoozed ? (d.count === 1 ? 'Zurückgestellte E-Mail ist wieder da' : `${d.count} zurückgestellte E-Mails sind wieder da`) : (d.count === 1 ? `Neue E-Mail von ${first?.from || '?'}` : `${d.count} neue E-Mails`),
      { icon: d.snoozed ? 'clock' : 'mail', sub: first?.subject || '', ms: 6000, action: first ? () => go(`#/mail/inbox?${accountById(d.accountId)?.unified === 0 ? `account=${d.accountId}&` : ''}m=${first.id}`) : null, actionLabel: 'Öffnen' });
  });
  es.addEventListener('outbox', (e) => {
    const d = JSON.parse(e.data);
    refreshSoon();
    fire('outbox', d);
    if (d.status === 'gesendet') toast('E-Mail gesendet', { type: 'ok', icon: 'send', sub: d.subject || '' });
    if (d.status === 'fehler') toast('Senden fehlgeschlagen', { type: 'err', sub: d.error, ms: 10000, action: () => go('#/outbox'), actionLabel: 'Postausgang' });
  });
  es.addEventListener('calendar', () => fire('calendar'));
  es.addEventListener('plugin', (e) => pluginEvent(JSON.parse(e.data)));
  // Plugin installiert, aktualisiert oder entfernt: Oberfläche neu laden (offenes Schreibfenster nicht verlieren)
  es.addEventListener('plugins', () => {
    if (!composeOpen()) { location.reload(); return; }
    toast('Ein Plugin wurde installiert oder geändert', { icon: 'puzzle', ms: 0, action: () => location.reload(), actionLabel: 'Neu laden' });
  });
  es.addEventListener('reminder', (e) => {
    const d = JSON.parse(e.data);
    if (S.settings.notifySound !== false) chime();
    const when = d.all_day ? 'ganztägig' : new Date(d.start).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    toast(`Termin: ${d.summary || 'ohne Titel'}`, { icon: 'calendar', sub: `${when}${d.location ? ' · ' + d.location : ''}`, ms: 15000, action: () => go('#/calendar'), actionLabel: 'Kalender' });
  });
  updateEvents(es);
  es.onerror = () => {};
}

// Klartext, was ein Konto gerade tut
function activityText(a) {
  const p = a.progress || {};
  if (a.status === 'verbinde') return `Verbinde mit dem Server …`;
  if (a.status === 'abgleich') {
    if (p.mails && p.mailsTotal) return `Neue E-Mails werden abgerufen: ${p.step} (${fmtNum(p.mails)} von ${fmtNum(p.mailsTotal)})`;
    return p.step && p.total ? `Ordner werden abgeglichen: ${p.step} (${p.done} von ${p.total})` : 'Ordner werden abgeglichen …';
  }
  if (p.kind === 'index') return `Suche wird vorbereitet: noch ${fmtNum(p.left)} E-Mail${p.left === 1 ? '' : 's'}`;
  return '';
}

function updateSyncChip() {
  const busy = S.accounts.filter((a) => a.status === 'abgleich' || a.status === 'verbinde' || a.progress);
  const chip = $('#sync-chip');
  if (!busy.length) { chip.hidden = true; $('#sync-btn').classList.remove('spin'); return; }
  chip.hidden = false;
  const syncing = busy.filter((a) => a.status === 'abgleich' || a.status === 'verbinde');
  const indexing = busy.filter((a) => a.progress?.kind === 'index');
  const a = syncing[0] || busy[0];
  let text, tip;
  if (syncing.length) {
    text = syncing.length > 1 ? `E-Mails werden abgerufen (${syncing.length} Konten)` : 'E-Mails werden abgerufen …';
    tip = `Sendma holt gerade neue E-Mails und Ordner vom Server deines Anbieters.\n\n${syncing.slice(0, 6).map((x) => `${x.name}: ${activityText(x)}`).join('\n')}${syncing.length > 6 ? `\n… und ${syncing.length - 6} weitere` : ''}\n\nKlicken für alle Einzelheiten.`;
  } else {
    const left = indexing.reduce((n, x) => n + (x.progress.left || 0), 0);
    text = `Suche wird vorbereitet: noch ${fmtNum(left)}`;
    tip = 'Sendma lädt im Hintergrund den Text deiner E-Mails, damit die Volltextsuche auch Wörter im Inhalt findet. Absender und Betreff sind schon durchsuchbar. Die Anzeige verschwindet von selbst, wenn alles eingelesen ist. Klicken für Einzelheiten.';
  }
  $('#sync-text').textContent = text;
  chip.dataset.tip = tip;
  $('#sync-btn').classList.toggle('spin', a.status === 'abgleich' || a.status === 'verbinde');
}

// ---------- Tastenkürzel ----------
function initKeys() {
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    const typing = t.closest?.('input, textarea, select, [contenteditable="true"]');
    if ((e.ctrlKey || e.metaKey) && !e.altKey && ['+', '=', '-', '0'].includes(e.key)) {
      e.preventDefault();
      const zoom = keyboardZoom(S.settings.zoom, e.key);
      saveSettings({ zoom }).catch(errToast);
      toast(`Ansichtsgröße ${zoomPercent(zoom)} %`, { icon: 'search', ms: 1500 });
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b' && !typing) { e.preventDefault(); toggleSidebar(); return; }
    if (e.key === 'F11') { e.preventDefault(); toggleFull(); return; }
    if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r')) { e.preventDefault(); location.reload(); return; }
    if (typing) return;
    if (document.querySelector('.modal-back, .menu, :popover-open, dialog[open]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) { current?.mod.onKey?.(e); return; }
    if (e.key === '/') { e.preventDefault(); $('#search-input').focus(); $('#search-input').select(); return; }
    if (e.key === 'c' && !document.querySelector('.compose')) { e.preventDefault(); openCompose({ mode: 'new' }); return; }
    if (e.key === '?') { e.preventDefault(); go('#/settings/keys'); return; }
    if (e.key === 'g') { goPending = true; setTimeout(() => (goPending = false), 900); return; }
    if (goPending) {
      goPending = false;
      const map = { i: '#/mail/inbox', u: '#/mail/unread', s: '#/mail/flagged', o: '#/', d: '#/drafts', t: '#/mail/sent', k: '#/contacts', c: '#/calendar' };
      if (map[e.key]) { e.preventDefault(); go(map[e.key]); return; }
    }
    current?.mod.onKey?.(e);
  });
}
let goPending = false;

function toggleFull() {
  if (document.fullscreenElement) document.exitFullscreen?.(); else document.documentElement.requestFullscreen?.().catch(() => {});
}

// ---------- Start ----------
async function init() {
  hydrateIcons();
  initControls();
  if (IS_COMPOSE_WIN) {
    try { await refreshState(); } catch (e) { toast('Sendma-Server nicht erreichbar', { type: 'err' }); return; }
    const es = new EventSource('/api/events');
    es.addEventListener('settings', (e) => { Object.assign(S.settings, JSON.parse(e.data)); applyLook(); });
    startComposeWindow();
    return;
  }
  if (IS_VIEW_WIN) {
    try { await refreshState(); } catch (e) { toast('Sendma-Server nicht erreichbar', { type: 'err' }); return; }
    startViewWindow();
    return;
  }
  if (IS_MAIL_WIN) {
    try { await refreshState(); } catch (e) { toast('Sendma-Server nicht erreichbar', { type: 'err' }); return; }
    const es = new EventSource('/api/events');
    es.addEventListener('settings', (e) => { Object.assign(S.settings, JSON.parse(e.data)); applyLook(); });
    startMailWindow();
    return;
  }
  window.sendmaFromCompose = fromCompose;
  try { await refreshState(); }
  catch (e) { view.innerHTML = `<div class="empty"><h3>Sendma-Server nicht erreichbar</h3><p>${esc(e.message)}</p></div>`; return; }
  renderSidebar();
  initSidebar();
  initAppearance();
  initJump();
  initEvents();
  initKeys();
  initSearch(go);
  clock(); setInterval(clock, 15000);
  updateSyncChip();
  $('#sync-chip').onclick = (e) => {
    const busy = S.accounts.filter((a) => a.status === 'abgleich' || a.status === 'verbinde' || a.progress);
    menu([{ title: 'Was Sendma gerade tut' }, ...busy.map((a) => ({ label: `${a.name}: ${activityText(a)}`, icon: a.progress?.kind === 'index' && a.status === 'bereit' ? 'search' : 'refresh', action: null }))], e.currentTarget);
  };
  $('#sync-btn').onclick = () => { api('/sync', { body: {} }); toast('Alle Konten werden abgerufen …', { icon: 'refresh', ms: 2500 }); };
  $('#mode-btn').onclick = () => saveSettings({ mode: document.documentElement.dataset.mode === 'light' ? 'dark' : 'light' }).then(updateModeIcon);
  $('#full-btn').onclick = toggleFull;
  $('#search-help').onclick = showSearchHelp;
  document.addEventListener('fullscreenchange', () => { $('#full-btn').innerHTML = icon(document.fullscreenElement ? 'shrink' : 'expand'); });
  on('state', () => { renderSidebar(); updateModeIcon(); });
  on('settings', updateModeIcon);
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (S.settings.mode === 'system') applyLook(); });
  updateModeIcon();
  initUpdateHints();
  await loadPlugins(() => highlightNav(parseRoute()));
  // Links mit target=_blank (z. B. im Chrome-Ersatzfenster) im normalen Browser öffnen
  route();
}
function updateModeIcon() { $('#mode-btn').innerHTML = icon(document.documentElement.dataset.mode === 'light' ? 'moon' : 'sun'); }

init();
