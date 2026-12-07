// Sendma – Kontakte (automatisch gesammelt + eigene)
import { $, $$, esc, icon, api, toast, errToast, avatar, fmtDate, modal, confirmBox, debounce, menu, fmtNum } from '../ui.js';
import { S, go, saveSettings } from '../store.js';
import { openCompose } from '../compose.js';

let root, q = '', favOnly = false, list = [], sortKey = 'freq', sortDir = 1, counts = {};
const SCOPES = [['mine', 'Meine Kontakte'], ['auto', 'Automatisch gesammelt'], ['all', 'Alle']];
const scope = () => (SCOPES.some((x) => x[0] === S.settings.contactsScope) ? S.settings.contactsScope : 'mine');
const VIEWS = [['cards', 'grid', 'Kacheln'], ['list', 'list', 'Liste'], ['az', 'hash', 'A–Z']];
const viewMode = () => (VIEWS.some((v) => v[0] === S.settings.contactsView) ? S.settings.contactsView : 'cards');

export function render(container) {
  root = container;
  root.innerHTML = `<div class="scroll-page" id="ct-scroll"><div class="page" style="--c1:var(--c-contacts-1);--c2:var(--c-contacts-2)">
    <div class="page-head"><div><h1 class="grad">Kontakte</h1><p>Dein eigenes Adressbuch – dazu alle Absender und Empfänger, die Sendma aus deinen E-Mails sammelt.</p></div>
      <div class="row"><div class="search" style="height:40px;max-width:320px">${icon('search', 'search-ico')}<input id="ct-q" placeholder="Kontakte durchsuchen …"></div>
        <div class="seg" id="ct-view">${VIEWS.map(([k, ic, t]) => `<button data-v="${k}" data-tip="${t}">${icon(ic)}</button>`).join('')}</div>
        <button class="btn" id="ct-fav">${icon('star')}Favoriten</button><button class="btn primary" id="ct-new">${icon('plus')}Neuer Kontakt</button></div></div>
    <div class="seg ct-scope" id="ct-scope"></div>
    <div id="ct-list"></div></div></div>`;
  $('#ct-q').oninput = debounce((e) => { q = e.target.value; load(); }, 200);
  $('#ct-new').onclick = () => edit({});
  $('#ct-fav').onclick = (e) => { favOnly = !favOnly; e.currentTarget.classList.toggle('primary', favOnly); load(); };
  $('#ct-view').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; saveSettings({ contactsView: b.dataset.v }); draw(); };
  $('#ct-list').onclick = onClick;
  $('#ct-scope').onclick = (e) => { const b = e.target.closest('[data-s]'); if (!b) return; saveSettings({ contactsScope: b.dataset.s }); sortKey = b.dataset.s === 'mine' ? 'name' : 'freq'; sortDir = 1; load(); };
  sortKey = scope() === 'mine' ? 'name' : 'freq';
  load();
}

async function load() {
  [list, counts] = await Promise.all([api(`/contacts?q=${encodeURIComponent(q)}&limit=800&scope=${scope()}`).catch(() => []), api('/contacts/counts').catch(() => ({}))]);
  const sc = $('#ct-scope');
  if (sc) sc.innerHTML = SCOPES.map(([k, t]) => `<button data-s="${k}" class="${scope() === k ? 'on' : ''}">${t}<span class="cnt">${fmtNum((k === 'mine' ? counts.mine : k === 'auto' ? counts.auto : counts.total) || 0)}</span></button>`).join('');
  if (favOnly) list = list.filter((c) => c.favorite);
  draw();
}

const nameOf = (c) => (c.name || c.email || '').trim();
const letterOf = (c) => { const ch = (nameOf(c).normalize('NFD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]/u) || ['#'])[0].toUpperCase(); return /[A-Z]/.test(ch) ? ch : '#'; };
const favIcon = (c) => (c.favorite ? icon('star', 'fav') : '');
const mineBtn = (c) => (c.manual ? '' : `<button class="icon-btn sm" data-a="mine" data-tip="Zu meinen Kontakten hinzufügen">${icon('plus')}</button>`);
const actBtns = (c) => `${mineBtn(c)}<button class="icon-btn sm" data-a="write" data-tip="E-Mail schreiben">${icon('pen')}</button><button class="icon-btn sm" data-a="mails" data-tip="E-Mails anzeigen">${icon('search')}</button><button class="icon-btn sm" data-a="edit" data-tip="Bearbeiten">${icon('settings')}</button><button class="icon-btn sm danger" data-a="del" data-tip="${c.manual ? 'Aus meinen Kontakten entfernen / löschen' : 'Löschen'}">${icon('trash')}</button>`;
const extra = (c) => [c.company && (c.position ? `${c.position}, ${c.company}` : c.company), c.mobile || c.phone].filter(Boolean).join(' · ');

function draw() {
  const el = $('#ct-list'); if (!el) return;
  const v = viewMode();
  $$('#ct-view button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  el.className = v === 'cards' ? 'contacts' : v === 'list' ? 'ct-table' : 'ct-az';
  if (!list.length) {
    el.className = '';
    el.innerHTML = scope() === 'mine' && !q && !favOnly
      ? `<div class="empty"><div class="big">${icon('users')}</div><h3>Noch keine eigenen Kontakte</h3><p>Lege Kontakte selbst an oder übernimm sie aus den automatisch gesammelten Absendern (dort über ${icon('plus', 'icon-sm')} „Zu meinen Kontakten“).</p>
         <div class="row" style="justify-content:center;margin-top:14px"><button class="btn primary" data-a="new">${icon('plus')}Neuer Kontakt</button><button class="btn" data-a="toauto">${icon('users')}Gesammelte anzeigen</button></div></div>`
      : `<div class="empty"><div class="big">${icon('users')}</div><h3>Keine Kontakte</h3><p>${q || favOnly ? 'Nichts gefunden.' : 'Sobald E-Mails abgerufen sind, erscheinen hier deine Kontakte.'}</p></div>`;
    return;
  }
  if (v === 'cards') {
    el.innerHTML = list.map((c) => `<div class="contact" data-email="${esc(c.email)}">
      <div class="top">${avatar(c.name, c.email, 'lg')}<div class="who"><b>${esc(nameOf(c))}</b><span>${esc(c.email)}</span>${c.company ? `<span>${esc(c.position ? `${c.position}, ${c.company}` : c.company)}</span>` : ''}${c.mobile || c.phone ? `<span>${esc(c.mobile || c.phone)}</span>` : ''}</div>${favIcon(c)}<button class="icon-btn sm" data-a="edit" data-tip="Bearbeiten">${icon('pen')}</button><button class="icon-btn sm danger" data-a="del" data-tip="Löschen">${icon('trash')}</button></div>
      ${c.sent || c.received ? `<div class="cnts"><span>${icon('inbox', 'icon-sm')} ${fmtNum(c.received)} empfangen</span><span>${icon('send', 'icon-sm')} ${fmtNum(c.sent)} gesendet</span>${c.last ? `<span class="muted">${esc(fmtDate(c.last))}</span>` : ''}</div>` : c.address ? `<div class="cnts"><span>${esc(c.address)}</span></div>` : ''}
      <div class="acts"><button class="btn sm primary" data-a="write">${icon('pen')}Schreiben</button><button class="btn sm" data-a="mails">${icon('search')}E-Mails</button>${c.manual ? '' : `<button class="btn sm" data-a="mine" data-tip="Zu „Meine Kontakte“ hinzufügen">${icon('plus')}Übernehmen</button>`}</div></div>`).join('');
    return;
  }
  if (v === 'list') {
    const keyFn = { name: (c) => nameOf(c).toLowerCase(), email: (c) => c.email, company: (c) => (c.company || '').toLowerCase(), received: (c) => c.received, sent: (c) => c.sent, last: (c) => c.last || 0, freq: (c) => c.sent * 4 + c.received }[sortKey];
    const sorted = [...list].sort((a, b) => { const x = keyFn(a), y = keyFn(b); return (x < y ? -1 : x > y ? 1 : 0) * (['received', 'sent', 'last', 'freq'].includes(sortKey) ? -sortDir : sortDir); });
    const th = (k, t, cls = '') => `<div class="th ${cls} ${sortKey === k ? 'on' : ''}" data-sort="${k}">${t}${sortKey === k ? icon(sortDir === 1 ? 'chevDown' : 'chevUp', 'icon-sm') : ''}</div>`;
    el.innerHTML = `<div class="ct-row ct-head"><div></div>${th('name', 'Name')}${th('email', 'E-Mail')}${th('company', 'Firma / Telefon')}${th('received', 'Empfangen', 'ct-num')}${th('sent', 'Gesendet', 'ct-num')}${th('last', 'Zuletzt', 'ct-num')}</div>`
      + sorted.map((c, i) => `<div class="ct-row ${i % 2 ? 'alt' : ''}" data-email="${esc(c.email)}">${avatar(c.name, c.email, 'sm')}
        <div class="nm">${esc(nameOf(c))} ${favIcon(c)}</div><div class="em">${esc(c.email)}</div><div class="co">${esc(extra(c))}</div>
        <div class="ct-num">${c.received ? fmtNum(c.received) : '–'}</div><div class="ct-num">${c.sent ? fmtNum(c.sent) : '–'}</div><div class="ct-num muted">${c.last && (c.sent || c.received) ? esc(fmtDate(c.last)) : '–'}</div><div class="acts">${actBtns(c)}</div></div>`).join('');
    return;
  }
  // A–Z
  const groups = new Map();
  for (const c of [...list].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'de', { sensitivity: 'base' }))) {
    const l = letterOf(c); if (!groups.has(l)) groups.set(l, []); groups.get(l).push(c);
  }
  const letters = [...groups.keys()].sort((a, b) => (a === '#') - (b === '#') || a.localeCompare(b));
  el.innerHTML = `<div class="az-bar">${'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('').map((l) => `<button data-jump="${l}" ${groups.has(l) ? '' : 'disabled'}>${l}</button>`).join('')}</div>`
    + letters.map((l) => `<section class="az-group" id="az-${l === '#' ? 'x' : l}"><h4>${l}<span class="muted">${groups.get(l).length}</span></h4><div class="az-items">${groups.get(l).map((c) => `<div class="az-item" data-email="${esc(c.email)}">${avatar(c.name, c.email, 'sm')}<div class="t"><b>${esc(nameOf(c))} ${favIcon(c)}</b><span>${esc(extra(c) ? `${c.email} · ${extra(c)}` : c.email)}</span></div><div class="acts">${actBtns(c)}</div></div>`).join('')}</div></section>`).join('');
}

async function onClick(e) {
  const s = e.target.closest('[data-sort]');
  if (s) { if (sortKey === s.dataset.sort) sortDir = -sortDir; else { sortKey = s.dataset.sort; sortDir = 1; } draw(); return; }
  const j = e.target.closest('[data-jump]');
  if (j) { const g = $(`#az-${j.dataset.jump === '#' ? 'x' : j.dataset.jump}`); const sc = $('#ct-scroll'); if (g && sc) sc.scrollTo({ top: g.offsetTop - 70, behavior: 'smooth' }); return; }
  const b = e.target.closest('[data-a]');
  if (b?.dataset.a === 'new') { edit({}); return; }
  if (b?.dataset.a === 'toauto') { saveSettings({ contactsScope: 'auto' }); sortKey = 'freq'; load(); return; }
  const row = e.target.closest('[data-email]'); if (!row) return;
  const c = list.find((x) => x.email === row.dataset.email); if (!c) return;
  const a = b ? b.dataset.a : (viewMode() !== 'cards' ? 'edit' : null);
  if (a === 'write') openCompose({ mode: 'new', to: c.name ? `${c.name} <${c.email}>` : c.email });
  if (a === 'mails') go(`#/search?q=${encodeURIComponent(c.email)}`);
  if (a === 'edit') edit(c);
  if (a === 'mine') { await api(`/contacts/${encodeURIComponent(c.email)}/mine`, { body: { mine: true } }).catch(errToast); toast(`${nameOf(c)} ist jetzt in „Meine Kontakte“`, { type: 'ok' }); load(); }
  if (a === 'del') {
    if (c.manual && (c.sent || c.received)) {
      menu([
        { label: 'Aus „Meine Kontakte“ entfernen', icon: 'minus', action: async () => { await api(`/contacts/${encodeURIComponent(c.email)}/mine`, { body: { mine: false } }); toast('Aus „Meine Kontakte“ entfernt – bleibt bei den gesammelten', { type: 'ok' }); load(); } },
        { label: 'Ganz löschen', icon: 'trash', danger: true, action: async () => { if (await confirmBox('Kontakt löschen?', c.email, { ok: 'Löschen', danger: true })) { await api(`/contacts/${encodeURIComponent(c.email)}`, { method: 'DELETE' }); load(); } } },
      ], b || row);
    } else if (await confirmBox('Kontakt löschen?', c.email, { ok: 'Löschen', danger: true })) { await api(`/contacts/${encodeURIComponent(c.email)}`, { method: 'DELETE' }); load(); }
  }
}

// Aus einer E-Mail heraus: vorhandenen Kontakt laden, sonst mit Name und Adresse vorausfüllen
export async function openContactDialog(email, name = '') {
  let c = null;
  try { c = await api(`/contacts/${encodeURIComponent(email)}`); } catch {}
  if (c) { if (!c.name && name) c.name = name; edit(c, false, c.manual ? '' : 'Als Kontakt speichern'); }
  else edit({ email, name }, true);
}

function edit(c, fresh = false, title = '') {
  const f = (k, label, ph = '', type = 'text', cls = '') => `<label class="field ${cls}">${label}<input class="input" type="${type}" data-k="${k}" value="${esc(c[k] || '')}" placeholder="${esc(ph)}"></label>`;
  const m = modal(`<h2>${title || (c.email && !fresh ? 'Kontakt bearbeiten' : 'Neuer Kontakt')}</h2><p class="sub">${c.email && !fresh && !c.manual ? 'Beim Speichern wird der Kontakt in „Meine Kontakte“ übernommen.' : 'Wird in „Meine Kontakte“ gespeichert.'}</p>
    <div class="form two">
      ${f('name', 'Name', 'Vor- und Nachname')}${f('email', 'E-Mail-Adresse', 'name@beispiel.de', 'email')}
      ${f('phone', 'Telefon')}${f('mobile', 'Mobil')}
      ${f('company', 'Firma')}${f('position', 'Position')}
      ${f('address', 'Adresse', 'Straße, PLZ Ort', 'text', 'full')}
      ${f('website', 'Webseite', 'https://…')}${f('birthday', 'Geburtstag', '', 'date')}
      <label class="field full">Notiz<textarea class="input" data-k="note">${esc(c.note || '')}</textarea></label>
      <label class="row full"><span class="toggle"><input type="checkbox" data-k="favorite" ${c.favorite ? 'checked' : ''}><span></span></span>Favorit (erscheint bei Vorschlägen zuerst)</label>
    </div>
    <div class="actions"><button class="btn" data-close>Abbrechen</button><button class="btn primary" data-ok>${icon('check')}Speichern</button></div>`, { wide: true });
  m.el.querySelector('[data-ok]').onclick = async () => {
    const v = (k) => m.el.querySelector(`[data-k="${k}"]`);
    const body = { oldEmail: fresh ? undefined : c.email, favorite: v('favorite').checked };
    for (const k of ['name', 'email', 'phone', 'mobile', 'company', 'position', 'address', 'website', 'birthday', 'note']) body[k] = v(k).value;
    try { await api('/contacts', { body }); m.close(); toast('Kontakt gespeichert', { type: 'ok' }); if (root?.isConnected) load(); }
    catch (e) { errToast(e); }
  };
}
