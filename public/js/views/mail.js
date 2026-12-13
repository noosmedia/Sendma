// Sendma – Mail-Ansicht (Liste + Lesebereich, 4 Ansichtsarten, Suche)
import { $, $$, h, esc, icon, api, toast, errToast, menu, avatar, fmtDate, dayGroup, fmtNum, debounce } from '../ui.js';
import { S, on, VIEWS, folderById, folderName, accountById, saveSettings, go } from '../store.js';
import { showMessage, emptyReader, readerKey, snoozeMenu, moveMenu, readerCtx, openMailWindow } from '../reader.js';
import { hitToHtml } from '../highlight.js';
import { openCompose } from '../compose.js';
import { openContactDialog } from './contacts.js';
import { messageActionItems } from '../plugins.js';

// Einträge installierter Plugins (z. B. „In MailVault archivieren“), mit Trennlinie davor
function pluginItems(ids, m) {
  const items = messageActionItems({ ids, message: m });
  return items.length ? ['-', ...items] : [];
}

let root, st, offs = [];
const PAGE = 80;

const LAYOUTS = [
  ['columns', 'columns', 'Spalten'],
  ['bottom', 'rows', 'Lesebereich unten'],
  ['list', 'list', 'Nur Liste'],
  ['cards', 'grid', 'Karten'],
];

export function render(container, r) {
  root = container;
  st = { r: null, items: [], total: 0, sel: null, checked: new Set(), filter: 'all', loading: false, terms: [], reqId: 0, anchor: null };
  root.innerHTML = `<div class="mailview">
    <section class="pane listpane">
      <div class="list-head">
        <div class="list-title"><h2 class="grad" id="lv-title"></h2><span class="cnt" id="lv-count"></span>
          <button class="icon-btn sm" id="lv-layout" aria-label="Ansichtsart" aria-haspopup="menu" data-tip="Ansichtsart ändern"></button></div>
        <div class="list-tools">
          <div class="seg" id="lv-filter">
            <button data-f="all" class="on">Alle</button><button data-f="unread">Ungelesen</button><button data-f="flagged" aria-label="Markiert" data-tip="Markiert">${icon('flag')}</button><button data-f="attach" aria-label="Mit Anhang" data-tip="Mit Anhang">${icon('paperclip')}</button>
          </div>
          <span class="grow"></span>
          <button class="icon-btn sm" id="lv-selall" data-tip="Alle E-Mails der Liste auswählen">${icon('checkSquare')}</button>
          <button class="icon-btn sm" id="lv-threads" data-tip="Als Konversationen gruppieren">${icon('layers')}</button>
          <button class="icon-btn sm" id="lv-preview" data-tip="Vorschau: wie viel Text je E-Mail">${icon('eye')}</button>
          <button class="icon-btn sm" id="lv-density" data-tip="Kompakte Liste">${icon('dash')}</button>
        </div>
      </div>
      <div class="bulkbar" id="lv-bulk" hidden></div>
      <div class="msglist" id="lv-list" tabindex="0"></div>
    </section>
    <div class="splitter" id="lv-split"></div>
    <section class="pane readpane" id="lv-reader"></section>
  </div>`;
  bind();
  applyLayout();
  navigate(r);
  offs = [
    on('changed', debounce(() => reload(true), 350)),
    on('bodies', debounce(() => { if (st.r?.view === 'search') reload(true); }, 1500)),
    on('moved', (ids) => removeItems(ids)),
    on('settings', applyLayout),
    on('newmail', () => reload(true)),
  ];
}

export function destroy() { st.reqId++; offs.forEach((f) => f()); offs = []; }

export function navigate(r) {
  const prev = st.r;
  st.r = r;
  const sameList = prev && prev.view === r.view && prev.folder === r.folder && prev.q === r.q && prev.account === r.account;
  if (!sameList) {
    st.checked.clear(); st.anchor = null;
    if (!r.msg) { st.sel = null; emptyReader($('#lv-reader')); root.querySelector('.mailview').classList.remove('reading'); }
    updateTitle();
    reload(false);
  }
  if (r.msg && r.msg !== st.sel) openMsg(r.msg, false);
  else if (!r.msg && sameList && st.sel) closeReader();
}

function updateTitle() {
  const r = st.r;
  let title = '', c = 'inbox';
  if (r.view === 'folder') { const f = folderById(r.folder); title = folderName(f) || 'Ordner'; const a = f && accountById(f.account_id); root.querySelector('.listpane').style.setProperty('--c1', a?.color || 'var(--accent-1)'); }
  else if (r.view === 'search') { title = 'Suche'; c = 'home'; }
  else { title = VIEWS[r.view]?.title || 'Posteingang'; c = VIEWS[r.view]?.c || 'inbox'; }
  const account = accountById(r.account || (r.view === 'folder' && folderById(r.folder)?.account_id));
  const t = $('#lv-title');
  t.textContent = account ? `${title} · ${account.name || account.email}` : title;
  t.dataset.tip = t.textContent;
  if (r.view !== 'folder') { root.querySelector('.listpane').style.setProperty('--c1', `var(--c-${c}-1)`); }
  root.querySelector('.listpane').style.setProperty('--c2', `var(--c-${c}-2)`);
  document.title = `${title} – Sendma`;
}

function applyLayout() {
  const s = S.settings;
  const mv = root?.querySelector('.mailview'); if (!mv) return;
  mv.classList.remove('l-columns', 'l-bottom', 'l-list', 'l-cards');
  mv.classList.add(`l-${s.layout || 'columns'}`);
  mv.classList.toggle('compact', s.density === 'compact');
  mv.dataset.preview = String(s.previewLines ?? 1);
  mv.dataset.chips = s.showAccountChip === false ? '0' : '1';
  $('#lv-layout').innerHTML = icon(LAYOUTS.find(([k]) => k === s.layout)?.[1] || 'columns') + icon('chevDown', 'icon-sm');
  $('#lv-threads')?.classList.toggle('on', !!s.threads);
  $('#lv-density')?.classList.toggle('on', s.density === 'compact');
  const lw = Number(localStorage.getItem('sendma.listW')) || 440; mv.style.setProperty('--list-w', `${lw}px`);
  const lh = localStorage.getItem('sendma.listH'); if (lh) mv.style.setProperty('--list-h', lh);
}

// ---------- Laden ----------
async function reload(keep) {
  const r = st.r; if (!r) return;
  const id = ++st.reqId;
  const list = $('#lv-list');
  if (!list) return;
  if (!keep) { list.innerHTML = skeleton(); list.dataset.sig = ''; list.scrollTop = 0; }
  const scrollTop = list.scrollTop;
  try {
    let data;
    if (r.view === 'search') {
      if (!r.q.trim()) { st.items = []; st.total = 0; st.terms = []; renderList(); return; }
      const p = new URLSearchParams({ q: r.q, limit: '300' });
      if (r.account) p.set('account', r.account);
      data = await api(`/search?${p}`);
      if (!list.isConnected || id !== st.reqId) return;
      st.terms = data.terms || [];
      st.searchInfo = data;
      st.items = applyFilter(data.items);
      st.total = data.total;
    } else {
      const p = new URLSearchParams({ view: r.view, limit: String(Math.max(PAGE, keep ? st.items.length : 0)), threads: S.settings.threads ? '1' : '0' });
      if (r.folder) p.set('folder', r.folder);
      if (r.account) p.set('account', r.account);
      if (st.filter !== 'all') p.set(st.filter, '1');
      data = await api(`/messages?${p}`);
      if (!list.isConnected || id !== st.reqId) return;
      st.items = data.items; st.total = data.total; st.terms = [];
    }
    renderList();
    if (keep) list.scrollTop = scrollTop;
  } catch (e) { if (id === st.reqId) list.innerHTML = `<div class="empty"><h3>Fehler beim Laden</h3><p>${esc(e.message)}</p></div>`; }
}

function applyFilter(items) {
  if (st.filter === 'unread') return items.filter((m) => !m.seen);
  if (st.filter === 'flagged') return items.filter((m) => m.flagged);
  if (st.filter === 'attach') return items.filter((m) => m.has_attach);
  return items;
}

async function loadMore() {
  if (st.loading || st.r.view === 'search' || st.items.length >= st.total) return;
  const current = st;
  const id = st.reqId;
  st.loading = true;
  const p = new URLSearchParams({ view: st.r.view, limit: String(PAGE), offset: String(st.items.length), threads: S.settings.threads ? '1' : '0' });
  if (st.r.folder) p.set('folder', st.r.folder);
  if (st.r.account) p.set('account', st.r.account);
  if (st.filter !== 'all') p.set(st.filter, '1');
  try {
    const data = await api(`/messages?${p}`);
    if (st !== current || id !== st.reqId || !$('#lv-list')) return;
    const known = new Set(st.items.map((m) => m.id));
    st.items.push(...data.items.filter((m) => !known.has(m.id)));
    st.total = data.total;
    renderList(true);
  } catch (e) { if (st === current && id === st.reqId) errToast(e); }
  finally { current.loading = false; }
}

function skeleton() {
  return Array.from({ length: 8 }, (_, i) => `<div class="mi" style="--i:${i}"><div class="skel" style="width:38px;height:38px;border-radius:13px"></div><div style="display:flex;flex-direction:column;gap:7px"><div class="skel" style="height:12px;width:45%"></div><div class="skel" style="height:11px;width:80%"></div><div class="skel" style="height:10px;width:65%"></div></div></div>`).join('');
}

// ---------- Darstellung ----------
function itemHtml(m, i) {
  const unread = S.settings.threads && m.tunread !== undefined ? m.tunread > 0 : !m.seen;
  const flagged = m.tflag ?? m.flagged;
  const att = m.tatt ?? m.has_attach;
  const isSent = m.folder_special === 'sent' || m.folder_special === 'drafts';
  let who = m.from_name || m.from_addr || 'Unbekannt';
  if (isSent) { try { const to = JSON.parse(m.to_json || '[]'); who = 'An: ' + (to.map((a) => a.name || a.address).join(', ') || '—'); } catch {} }
  const subj = m.subject_hl ? hitToHtml(m.subject_hl, esc, st.terms) : esc(m.subject || '(kein Betreff)');
  const snip = m.hit ? hitToHtml(m.hit, esc, st.terms) : esc(m.snippet || '');
  const acc = accountById(m.account_id);
  const showAcc = S.accounts.length > 1 && st.r.view !== 'folder';
  const cards = S.settings.layout === 'cards';
  const chips = [
    showAcc ? `<span class="chip acc" style="--acc:${acc?.color}">${esc(acc?.name || '')}</span>` : '',
    st.r.view === 'search' || ['unread', 'flagged', 'attachments'].includes(st.r.view) ? `<span class="chip">${esc(folderName({ special: m.folder_special, name: m.folder_name }))}</span>` : '',
    m.snooze_until && m.snooze_until > Date.now() ? `<span class="chip">${icon('clock')}${esc(fmtDate(m.snooze_until))}</span>` : '',
  ].join('');
  const icons = `<span class="icons">${m.priority ? icon('alert', 'pr') : ''}${att ? icon('paperclip') : ''}${m.answered ? icon('reply') : ''}${flagged ? icon('flagFill', 'fl') : ''}</span>`;
  const tc = m.tcount > 1 ? `<span class="tc">${m.tcount}</span>` : '';
  const av = `<div class="av-wrap" data-check>${avatar(m.from_name, m.from_addr)}<span class="chk">${icon('check', 'icon-sm')}</span></div>`;
  const actions = `<button class="icon-btn sm message-actions" aria-label="Aktionen für ${esc(who)}" aria-haspopup="menu" data-tip="Weitere Aktionen">${icon('more')}</button>`;
  const cls = `mi ${st.altIdx % 2 ? 'alt' : ''} ${unread ? 'unread' : ''} ${st.sel === m.id ? 'sel' : ''} ${st.checked.has(m.id) ? 'checked' : ''}`;
  if (cards) {
    return `<div class="${cls}" data-id="${m.id}" style="--i:${i}">
      <div class="card-top">${av}<div style="min-width:0;flex:1"><div class="l1"><span class="from">${esc(who)}</span>${tc}</div><time>${esc(fmtDate(m.date))}</time></div>${icons}${actions}</div>
      <div class="subj">${subj}</div><div class="snip ${m.hit ? 'hit' : ''}">${snip}</div>${chips ? `<div class="meta-chips">${chips}</div>` : ''}</div>`;
  }
  return `<div class="${cls}" data-id="${m.id}" style="--i:${i}">${av}
    <div class="body"><div class="l1"><span class="from">${esc(who)}</span>${tc}${icons}<time title="${esc(fmtDate(m.date, true))}">${esc(fmtDate(m.date))}</time></div>
      <div class="subj">${subj}<span class="snip"> – ${snip}</span></div><div class="snip ${m.hit ? 'hit' : ''}">${snip}</div>${chips ? `<div class="meta-chips">${chips}</div>` : ''}</div>${actions}</div>`;
}

function renderList(append = false) {
  const list = $('#lv-list');
  if (!list) return;
  const r = st.r;
  const cnt = $('#lv-count');
  if (r.view === 'search') {
    const si = st.searchInfo || {};
    cnt.textContent = r.q ? `${fmtNum(st.total)} Treffer · ${si.ms ?? 0} ms` : '';
  } else {
    const unread = r.view === 'folder' ? folderById(r.folder)?.unread : null;
    cnt.textContent = `${fmtNum(st.total)} ${S.settings.threads ? 'Unterhaltungen' : 'E-Mails'}${unread ? ` · ${fmtNum(unread)} ungelesen` : ''}`;
  }
  if (!st.items.length) {
    list.dataset.sig = '';
    list.innerHTML = r.view === 'search' && !r.q ? emptyState('search', 'Suchen', 'Tippe oben ein Suchwort ein.')
      : r.view === 'search' ? emptyState('search', 'Keine Treffer', `Für „${r.q}“ wurde nichts gefunden.${st.searchInfo?.pending ? ` (${fmtNum(st.searchInfo.pending)} Mails werden noch für die Suche eingelesen.)` : ''}`)
        : st.filter !== 'all' ? emptyState('filter', 'Nichts gefunden', 'Mit diesem Filter gibt es hier keine E-Mails.')
          : emptyState(r.view === 'inbox' ? 'sparkles' : 'inbox', r.view === 'inbox' ? 'Alles erledigt!' : 'Hier ist nichts', r.view === 'inbox' ? 'Dein Posteingang ist leer.' : 'Dieser Bereich enthält keine E-Mails.');
    return;
  }
  const html = [];
  let lastGroup = '';
  const banner = r.view === 'search' && st.terms.length ? `<div class="search-banner">${icon('sparkles')}<span>Suchwörter werden in den Mails farbig markiert:</span><span class="terms">${st.terms.slice(0, 6).map((t, i) => `<mark class="hl h${i % 6}">${esc(t)}</mark>`).join('')}</span>${st.searchInfo?.pending ? `<span class="muted small" style="margin-left:auto">noch ${fmtNum(st.searchInfo.pending)} Mails werden eingelesen</span>` : ''}</div>` : '';
  if (banner) html.push(banner);
  st.items.forEach((m, i) => {
    if (r.view !== 'search' || S.settings.searchSort === 'date') {
      const g = dayGroup(m.date);
      if (g !== lastGroup && r.view !== 'search') { html.push(`<div class="group-head">${esc(g)}</div>`); lastGroup = g; }
    }
    st.altIdx = i;
    html.push(itemHtml(m, append ? 0 : i));
  });
  if (r.view !== 'search' && st.items.length < st.total) html.push('<div class="list-more" id="lv-more">Weitere werden geladen …</div>');
  const out = html.join('');
  if (list.dataset.sig !== out) { list.innerHTML = out; list.dataset.sig = out; }
  renderBulk();
}

function emptyState(ic, title, text) {
  return `<div class="empty"><div class="big">${icon(ic)}</div><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;
}

function renderBulk() {
  const bar = $('#lv-bulk');
  const n = st.checked.size;
  const sa = $('#lv-selall');
  if (sa) {
    const all = n > 0 && st.items.every((m) => st.checked.has(m.id));
    sa.classList.toggle('on', all);
    sa.dataset.tip = all ? 'Auswahl aufheben' : 'Alle E-Mails der Liste auswählen';
  }
  if (!n) { bar.hidden = true; return; }
  bar.hidden = false;
  bar.innerHTML = `<b>${n} ausgewählt</b>
    <button class="icon-btn sm" data-b="read" data-tip="Als gelesen">${icon('mailOpen')}</button>
    <button class="icon-btn sm" data-b="unread" data-tip="Als ungelesen">${icon('mail')}</button>
    <button class="icon-btn sm" data-b="flag" data-tip="Markieren">${icon('flag')}</button>
    <button class="icon-btn sm" data-b="archive" data-tip="Archivieren">${icon('archive')}</button>
    <button class="icon-btn sm" data-b="move" data-tip="Verschieben">${icon('move')}</button>
    <button class="icon-btn sm" data-b="spam" data-tip="Spam">${icon('spam')}</button>
    <button class="icon-btn sm danger" data-b="delete" data-tip="Löschen">${icon('trash')}</button>
    <button class="icon-btn sm" data-b="all" data-tip="Alle auswählen">${icon('check')}</button>
    <button class="icon-btn sm" data-b="none" data-tip="Auswahl aufheben">${icon('x')}</button>`;
}

// ---------- Auswahl & Öffnen ----------
function openMsg(id, push = true) {
  st.sel = id;
  $$('#lv-list .mi').forEach((el) => el.classList.toggle('sel', Number(el.dataset.id) === id));
  const mv = root.querySelector('.mailview');
  mv.classList.add('reading');
  const layout = S.settings.layout || 'columns';
  if (push) {
    const base = location.hash.replace(/([?&])m=\d+/, '$1').replace(/[?&]$/, '');
    const target = base + (base.includes('?') ? '&' : '?') + `m=${id}`;
    history.replaceState(null, '', target);
  }
  showMessage($('#lv-reader'), id, {
    terms: st.terms, threads: !!S.settings.threads, listMode: layout === 'list' || layout === 'cards',
    onAction: (action, ids) => afterAction(action, ids),
  });
}

function closeReader() {
  st.sel = null;
  root.querySelector('.mailview').classList.remove('reading');
  emptyReader($('#lv-reader'));
  $$('#lv-list .mi.sel').forEach((el) => el.classList.remove('sel'));
  history.replaceState(null, '', location.hash.replace(/([?&])m=\d+/, '$1').replace(/[?&]$/, ''));
}

function afterAction(action, ids) {
  if (['archive', 'delete', 'spam', 'notspam', 'move', 'snooze'].includes(action)) {
    const leaving = ids.includes(st.sel) || (st.sel && st.items.find((m) => m.id === st.sel && ids.includes(m.id)));
    removeItems(ids, leaving);
  } else if (action === 'read' || action === 'unread') {
    for (const m of st.items) if (ids.includes(m.id) || (readerCtx()?.items || []).some((x) => x.id === m.id && ids.includes(x.id))) { m.seen = action === 'read' ? 1 : 0; if (m.tunread !== undefined) m.tunread = action === 'read' ? 0 : 1; }
    patchItems();
  } else if (action === 'flag' || action === 'unflag') {
    for (const m of st.items) if (ids.includes(m.id)) { m.flagged = action === 'flag' ? 1 : 0; if (m.tflag !== undefined) m.tflag = m.flagged; }
    patchItems();
  }
}

function patchItems() {
  const list = $('#lv-list');
  if (!list) return;
  const top = list.scrollTop;
  renderList(true);
  list.scrollTop = top;
}

function removeItems(ids, selectNext = true) {
  const idx = st.items.findIndex((m) => m.id === st.sel);
  const thread = readerCtx()?.items?.map((m) => m.id) || [];
  const gone = (m) => ids.includes(m.id) || (m.id === st.sel && ids.some((x) => thread.includes(x)));
  const wasSel = st.items.find((m) => m.id === st.sel && gone(m));
  st.items = st.items.filter((m) => !gone(m));
  for (const id of ids) st.checked.delete(id);
  st.total = Math.max(0, st.total - ids.length);
  patchItems();
  if (wasSel && selectNext) {
    const next = st.items[Math.min(idx, st.items.length - 1)];
    const layout = S.settings.layout || 'columns';
    if (next && (layout === 'columns' || layout === 'bottom')) openMsg(next.id);
    else closeReader();
  }
}

function selectedIds(el) {
  const id = Number(el?.dataset.id);
  if (st.checked.size && (!id || st.checked.has(id))) return [...st.checked];
  return id ? [id] : [];
}

async function quick(action, ids, anchor) {
  if (!ids.length) return;
  if (action === 'snooze') { snoozeMenu(anchor, (until) => quick('snooze:' + until, ids)); return; }
  if (action === 'move') {
    const m = st.items.find((x) => x.id === ids[0]);
    moveMenu(anchor, m.account_id, m.folder_id, (fid, name) => quick('move:' + fid, ids, null, name));
    return;
  }
  let body = { ids, action };
  if (action.startsWith('snooze:')) body = { ids, action: 'snooze', until: Number(action.split(':')[1]) };
  if (action.startsWith('move:')) body = { ids, action: 'move', folderId: Number(action.split(':')[1]) };
  // ganze Unterhaltung mitnehmen, wenn gruppiert
  try {
    await api('/messages/action', { body });
    const msg = { archive: 'Archiviert', delete: 'Gelöscht', spam: 'Als Spam markiert', notspam: 'In den Posteingang verschoben', snooze: 'Zurückgestellt', move: 'Verschoben' }[body.action];
    if (msg) toast(`${msg}${ids.length > 1 ? ` (${ids.length})` : ''}`, { type: 'ok', ms: 2500 });
    afterAction(body.action, ids);
  } catch (e) { errToast(e); }
}

// ---------- Ereignisse ----------
function bind() {
  const list = $('#lv-list');
  list.addEventListener('click', (e) => {
    if (st.suppressClick) return;
    const actions = e.target.closest('.message-actions');
    const item = e.target.closest('.mi[data-id]');
    if (!item) return;
    const id = Number(item.dataset.id);
    if (actions) { showActions(item, actions); return; }
    if (e.target.closest('[data-check]') || e.ctrlKey || e.metaKey) { toggleCheck(id); return; }
    if (e.shiftKey && (st.anchor || st.sel)) { rangeCheck(st.anchor || st.sel, id); return; }
    st.anchor = id;
    if (st.checked.size) { st.checked.clear(); patchItems(); }
    openMsg(id);
  });
  list.addEventListener('dblclick', (e) => {
    const item = e.target.closest('.mi[data-id]');
    if (!item || e.target.closest('.message-actions, [data-check]')) return;
    // Doppelklick: E-Mail in einem eigenen Fenster öffnen
    openMailWindow(Number(item.dataset.id));
  });
  list.addEventListener('scroll', () => { if (list.scrollTop + list.clientHeight > list.scrollHeight - 300) loadMore(); });
  list.addEventListener('contextmenu', (e) => {
    const item = e.target.closest('.mi[data-id]'); if (!item) return;
    e.preventDefault();
    showActions(item, { x: e.clientX, y: e.clientY });
  });

  function showActions(item, at) {
    const id = Number(item.dataset.id);
    if (!st.checked.has(id) && st.checked.size) { st.checked.clear(); patchItems(); }
    const ids = selectedIds(item);
    const m = st.items.find((x) => x.id === id);
    menu([
      ids.length === 1 && { label: 'Öffnen', icon: 'mailOpen', action: () => openMsg(id) },
      ids.length === 1 && window.webkit?.messageHandlers?.sendma && { label: 'In neuem Fenster öffnen', icon: 'external', action: () => openMailWindow(id) },
      ids.length === 1 && { label: 'Antworten', icon: 'reply', action: async () => openCompose({ mode: 'reply', message: await api(`/messages/${id}`) }) },
      ids.length === 1 && { label: 'Allen antworten', icon: 'replyAll', action: async () => openCompose({ mode: 'replyAll', message: await api(`/messages/${id}`) }) },
      ids.length === 1 && { label: 'Weiterleiten', icon: 'forward', action: async () => openCompose({ mode: 'forward', message: await api(`/messages/${id}`) }) },
      ids.length === 1 && '-',
      { label: m.seen ? 'Als ungelesen markieren' : 'Als gelesen markieren', icon: m.seen ? 'mail' : 'mailOpen', action: () => quick(m.seen ? 'unread' : 'read', ids) },
      { label: m.flagged ? 'Markierung entfernen' : 'Markieren', icon: 'flag', action: () => quick(m.flagged ? 'unflag' : 'flag', ids) },
      { label: 'Zurückstellen …', icon: 'clock', action: () => snoozeMenu(at, (until) => quick('snooze:' + until, ids)) },
      { label: 'Verschieben …', icon: 'move', action: () => moveMenu(at, m.account_id, m.folder_id, (fid) => quick('move:' + fid, ids)) },
      '-',
      { label: 'Archivieren', icon: 'archive', action: () => quick('archive', ids) },
      { label: m.folder_special === 'junk' ? 'Kein Spam' : 'Spam', icon: 'spam', action: () => quick(m.folder_special === 'junk' ? 'notspam' : 'spam', ids) },
      { label: 'Löschen', icon: 'trash', danger: true, action: () => quick('delete', ids) },
      ...pluginItems(ids, m),
      ids.length === 1 && '-',
      ids.length === 1 && { label: `Alle von ${m.from_name || m.from_addr}`, icon: 'search', action: () => go(`#/search?q=${encodeURIComponent('von:' + m.from_addr)}`) },
      ids.length === 1 && m.from_addr && { label: 'Absender als Kontakt speichern …', icon: 'users', action: () => openContactDialog(m.from_addr, m.from_name) },
    ], at);
  }
  // Eigenes Ziehen auf Ordner (statt des WebKit-Zieh-Bilds, das schon bei winzigen Mausbewegungen erschien)
  list.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.target.closest('button, [data-check]')) return;
    const item = e.target.closest('.mi[data-id]'); if (!item) return;
    const sx = e.clientX, sy = e.clientY;
    let ghost = null, target = null, ids = null;
    const findFolder = (x, y) => document.elementFromPoint(x, y)?.closest('.folder-item[data-folder]') || null;
    const move = (m) => {
      if (!ghost) {
        if (Math.hypot(m.clientX - sx, m.clientY - sy) < 8) return;
        ids = selectedIds(item);
        ghost = h(`<div class="drag-ghost">${icon('mail', 'icon-sm')}${ids.length === 1 ? '1 E-Mail' : `${ids.length} E-Mails`}</div>`);
        document.body.appendChild(ghost);
        document.body.classList.add('dragging-mail');
      }
      ghost.style.left = `${m.clientX + 14}px`; ghost.style.top = `${m.clientY + 10}px`;
      const f = findFolder(m.clientX, m.clientY);
      if (f !== target) { target?.classList.remove('drop-target'); target = f; target?.classList.add('drop-target'); }
    };
    const end = async (u) => {
      removeEventListener('mousemove', move); removeEventListener('mouseup', end); removeEventListener('keydown', esc, true);
      if (!ghost) return;
      ghost.remove(); document.body.classList.remove('dragging-mail');
      target?.classList.remove('drop-target');
      st.suppressClick = true; setTimeout(() => { st.suppressClick = false; }, 0);
      if (!u || !target) return;
      const f = S.folders.find((x) => x.id === Number(target.dataset.folder));
      try {
        await api('/messages/action', { body: { ids, action: 'move', folderId: f.id } });
        toast(`${ids.length === 1 ? 'E-Mail' : ids.length + ' E-Mails'} nach „${folderName(f)}“ verschoben`, { type: 'ok', icon: 'move' });
        removeItems(ids);
      } catch (err) { errToast(err); }
    };
    const esc = (k) => { if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); end(null); } };
    addEventListener('mousemove', move); addEventListener('mouseup', end); addEventListener('keydown', esc, true);
  });

  $('#lv-bulk').addEventListener('click', (e) => {
    const b = e.target.closest('[data-b]'); if (!b) return;
    const act = b.dataset.b;
    if (act === 'none') { st.checked.clear(); patchItems(); return; }
    if (act === 'all') { st.items.forEach((m) => st.checked.add(m.id)); patchItems(); return; }
    quick(act, [...st.checked], b);
  });
  $('#lv-selall').onclick = () => {
    const all = st.items.length && st.items.every((m) => st.checked.has(m.id));
    if (all) st.checked.clear(); else st.items.forEach((m) => st.checked.add(m.id));
    patchItems();
  };
  $('#lv-filter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    st.filter = st.filter === b.dataset.f ? 'all' : b.dataset.f;
    $$('#lv-filter button').forEach((x) => x.classList.toggle('on', x.dataset.f === st.filter));
    reload(false);
  });
  $('#lv-layout').onclick = (e) => {
    menu(LAYOUTS.map(([key, glyph, label]) => ({
      label, icon: glyph, hint: key === S.settings.layout ? '✓' : '',
      action: () => {
        if (key === S.settings.layout) return;
        saveSettings({ layout: key }).catch(errToast);
        renderList();
        if (st.sel) openMsg(st.sel, false);
      },
    })), e.currentTarget);
  };
  $('#lv-threads').onclick = () => { saveSettings({ threads: !S.settings.threads }); applyLayout(); reload(false); toast(S.settings.threads ? 'Konversationen werden gruppiert' : 'Einzelne E-Mails werden angezeigt', { ms: 2000, icon: 'layers' }); };
  $('#lv-preview').onclick = (e) => {
    const cur = Number(S.settings.previewLines ?? 1);
    const set = (patch) => { saveSettings(patch); applyLayout(); };
    menu([
      { title: 'Vorschautext je E-Mail' },
      { label: 'Aus (nur Absender und Betreff)', icon: cur === 0 ? 'check' : 'dash', action: () => set({ previewLines: 0 }) },
      { label: '1 Zeile', icon: cur === 1 ? 'check' : 'dash', action: () => set({ previewLines: 1 }) },
      { label: '2 Zeilen', icon: cur === 2 ? 'check' : 'dash', action: () => set({ previewLines: 2 }) },
      { label: '3 Zeilen', icon: cur === 3 ? 'check' : 'dash', action: () => set({ previewLines: 3 }) },
      '-',
      { label: S.settings.showAccountChip === false ? 'Konto-Etikett anzeigen' : 'Konto-Etikett ausblenden', icon: 'mail', action: () => set({ showAccountChip: S.settings.showAccountChip === false }) },
    ], e.currentTarget);
  };
  $('#lv-density').onclick = () => { saveSettings({ density: S.settings.density === 'compact' ? 'comfortable' : 'compact' }); applyLayout(); };
  root.addEventListener('reader-back', () => closeReader());

  // Trennlinie verschieben
  const sp = $('#lv-split');
  sp.addEventListener('mousedown', (e) => {
    e.preventDefault(); sp.classList.add('drag');
    const mv = root.querySelector('.mailview'); const r = mv.getBoundingClientRect();
    const bottom = mv.classList.contains('l-bottom');
    const move = (ev) => {
      if (bottom) { const p = Math.min(80, Math.max(20, ((ev.clientY - r.top) / r.height) * 100)); mv.style.setProperty('--list-h', `${p}%`); localStorage.setItem('sendma.listH', `${p}%`); }
      else { const w = Math.min(r.width - 380, Math.max(300, ev.clientX - r.left)); mv.style.setProperty('--list-w', `${w}px`); localStorage.setItem('sendma.listW', w); }
    };
    const up = () => { sp.classList.remove('drag'); removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  });
}

function toggleCheck(id) {
  if (st.checked.has(id)) st.checked.delete(id); else st.checked.add(id);
  st.anchor = id;
  const el = $(`#lv-list .mi[data-id="${id}"]`); el?.classList.toggle('checked', st.checked.has(id));
  renderBulk();
}
function rangeCheck(a, b) {
  const ia = st.items.findIndex((m) => m.id === a), ib = st.items.findIndex((m) => m.id === b);
  if (ia < 0 || ib < 0) return;
  const [s, e] = ia < ib ? [ia, ib] : [ib, ia];
  for (let i = s; i <= e; i++) st.checked.add(st.items[i].id);
  patchItems();
}

export function onKey(e) {
  if (readerKey(e)) return;
  const idx = st.items.findIndex((m) => m.id === st.sel);
  if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); const n = st.items[Math.min(st.items.length - 1, idx + 1)]; if (n) { openMsg(n.id); $(`#lv-list .mi[data-id="${n.id}"]`)?.scrollIntoView({ block: 'nearest' }); } }
  else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); const n = st.items[Math.max(0, idx - 1)]; if (n) { openMsg(n.id); $(`#lv-list .mi[data-id="${n.id}"]`)?.scrollIntoView({ block: 'nearest' }); } }
  else if (e.key === 'Escape') { if (st.checked.size) { st.checked.clear(); patchItems(); } else if (st.sel) closeReader(); }
  else if (e.key === 'x' && st.sel) toggleCheck(st.sel);
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); st.items.forEach((m) => st.checked.add(m.id)); patchItems(); }
  else if ((e.key === 'Delete' || e.key === '#') && st.checked.size) quick('delete', [...st.checked]);
}
