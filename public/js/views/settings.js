import { ZOOM_PRESETS, zoomFactor, zoomPercent } from '../zoom.js';
import { drawUpdates } from '../update.js';
import { themeOptions } from '../appearance.js';
// Sendma – Einstellungen
import { $, $$, h, esc, icon, api, toast, errToast, modal, confirmBox, fmtDate } from '../ui.js';
import { S, on, fire, refreshState, saveSettings, accountById, foldersOf, folderName, go } from '../store.js';
import { openCaldavDialog, openGoogleDialog, editCalendar } from './calendar.js';

let root, offs = [];
const SECTIONS = [
  ['accounts', 'Konten', 'globe'], ['calendar', 'Kalender', 'calendar'], ['look', 'Darstellung', 'palette'], ['reading', 'Lesen & Schreiben', 'mailOpen'],
  ['notify', 'Abruf & Hinweise', 'bell'], ['templates', 'Vorlagen', 'template'], ['rules', 'Regeln', 'wand'], ['plugins', 'Plugins', 'puzzle'], ['keys', 'Tastenkürzel', 'keyboard'], ['updates', 'Updates', 'download'], ['about', 'Über Sendma', 'info'],
];
const SEC = [[1, 'SSL/TLS'], [0, 'STARTTLS'], [2, 'Keine (unsicher)']];

const qparams = () => new URLSearchParams(location.hash.split('?')[1] || '');

export function render(container, r) {
  root = container;
  root.innerHTML = `<div class="scroll-page"><div class="page"><div class="page-head"><div><h1 class="grad">Einstellungen</h1><p>Konten, Aussehen und Verhalten von Sendma</p></div></div>
    <div class="settings"><nav class="set-nav">${SECTIONS.map(([k, t, ic]) => `<a href="#/settings/${k}" data-s="${k}">${icon(ic)}${esc(t)}</a>`).join('')}</nav><div id="set-body"></div></div></div></div>`;
  navigate(r);
  offs = [
    on('state', () => { if (current === 'accounts') drawAccounts(); }),
    on('update', () => { if (current === 'updates') drawUpdates($('#set-body')); }),
    on('calendar', () => { if (current === 'calendar') drawCalendar(); }),
    on('settings', () => { if (current === 'look') updateZoomButtons(); }),
  ];
}
export function destroy() { offs.forEach((f) => f()); offs = []; }

let current = null;
export function navigate(r) {
  current = r.section;
  $$('.set-nav a', root).forEach((a) => a.classList.toggle('active', a.dataset.s === r.section));
  const body = $('#set-body');
  body.innerHTML = '';
  body.onclick = null;
  body.className = 'set-section page';
  ({ accounts: drawAccounts, calendar: drawCalendar, look: drawLook, reading: drawReading, notify: drawNotify, templates: drawTemplates, rules: drawRules, plugins: drawPlugins, keys: drawKeys, updates: () => drawUpdates(body), about: drawAbout }[r.section] || drawAccounts)();
}

function toggleRow(key, title, sub) {
  return `<div class="set-row"><div class="lbl"><b>${esc(title)}</b><span>${esc(sub)}</span></div><label class="toggle"><input type="checkbox" data-set="${key}" ${S.settings[key] ? 'checked' : ''}><span></span></label></div>`;
}
function bindToggles(el) {
  el.querySelectorAll('[data-set]').forEach((inp) => inp.addEventListener('change', () => {
    const v = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' || inp.dataset.num ? Number(inp.value) : inp.value;
    saveSettings({ [inp.dataset.set]: v }).then(() => toast('Gespeichert', { type: 'ok', ms: 1500 }));
  }));
}

// ---------- Konten ----------
let orderDrag = false;
function drawAccounts() {
  const body = $('#set-body'); if (!body || current !== 'accounts' || orderDrag) return;
  body.innerHTML = `<div class="card"><h3>${icon('globe')}E-Mail-Konten<span class="muted">${S.accounts.length} ${S.accounts.length === 1 ? 'Konto' : 'Konten'}</span><button class="btn sm primary" id="acc-add">${icon('plus')}Konto hinzufügen</button></h3>
    ${S.accounts.length > 1 ? '<p class="muted small acc-hint">Konto mit der Maus an die gewünschte Stelle ziehen – die Seitenleiste zeigt dieselbe Reihenfolge. „Gemeinsam anzeigen“ legt fest, ob die E-Mails des Kontos im Posteingang und den anderen gemeinsamen Ansichten erscheinen.</p>' : ''}
    <div id="acc-list">${S.accounts.map((a) => `<div class="acc-row" data-acc-id="${a.id}" style="--acc:${a.color}">${S.accounts.length > 1 ? `<button type="button" class="acc-grip" data-tip="Ziehen zum Verschieben" aria-label="${esc(a.name)} verschieben, auch mit Pfeil hoch und runter">${icon('grip')}</button>` : ''}<span class="acc-dot" style="width:16px;height:16px"></span>
      <div class="info"><b>${esc(a.name)}</b><span>${esc(a.email)} · ${esc(a.imap_host)}</span>${a.sync_error ? `<div class="err">${esc(a.sync_error)}</div>` : `<div class="muted small">${a.last_sync ? `zuletzt abgerufen ${esc(fmtDate(a.last_sync))}` : 'noch nicht abgerufen'}</div>`}</div>
      <div class="acc-acts">${S.accounts.length > 1 ? `<label class="acc-uni">Gemeinsam anzeigen<span class="toggle"><input type="checkbox" data-uni="${a.id}" ${a.unified ? 'checked' : ''}><span></span></span></label>` : ''}
      <button class="btn sm" data-a="sync" data-id="${a.id}">${icon('refresh')}Abrufen</button><button class="btn sm" data-a="edit" data-id="${a.id}">${icon('pen')}Bearbeiten</button>
      <button class="icon-btn sm danger" data-a="del" data-id="${a.id}" data-tip="Konto entfernen">${icon('trash')}</button></div></div>`).join('') || '<p class="muted">Noch kein Konto eingerichtet.</p>'}</div>
    </div>
    <div class="note">${icon('lock', 'icon-sm')} Passwörter werden verschlüsselt auf diesem Rechner gespeichert (<code>~/.config/sendma</code>). Die E-Mails bleiben auf dem Server deines Anbieters; Sendma hält eine lokale Kopie für die schnelle Suche.</div>`;
  $('#acc-add').onclick = () => openWizard();
  body.querySelector('#acc-list').onclick = async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = accountById(b.dataset.id);
    if (b.dataset.a === 'sync') { api(`/accounts/${a.id}/sync`, { body: {} }); toast(`${a.name} wird abgerufen …`, { icon: 'refresh' }); }
    if (b.dataset.a === 'edit') openWizard(a);
    if (b.dataset.a === 'del' && await confirmBox('Konto entfernen?', `„${a.email}“ wird aus Sendma entfernt, mit allen lokal gespeicherten Kopien. Die E-Mails auf dem Server deines Anbieters bleiben erhalten.`, { ok: 'Entfernen', danger: true })) {
      await api(`/accounts/${a.id}`, { method: 'DELETE' }).catch(errToast); await refreshState(); drawAccounts(); toast('Konto entfernt', { type: 'ok' });
    }
  };
  body.querySelector('#acc-list').onchange = async (e) => {
    const inp = e.target.closest('[data-uni]'); if (!inp) return;
    const a = accountById(inp.dataset.uni);
    const unified = inp.checked ? 1 : 0;
    try {
      await api(`/accounts/${a.id}`, { method: 'PUT', body: { unified } });
      toast(unified ? `${a.name} erscheint in den gemeinsamen Ansichten` : `${a.name} erscheint nur noch im eigenen Bereich`, { type: 'ok' });
    } catch (err) { errToast(err); }
    refreshState().catch(errToast);
  };
  bindOrder(body.querySelector('#acc-list'));
  const edit = Number(qparams().get('edit'));
  if (edit && accountById(edit)) { history.replaceState(null, '', '#/settings/accounts'); openWizard(accountById(edit)); }
}

// Reihenfolge der Konten: Zeile ziehen oder am Griff mit Pfeil hoch/runter
function bindOrder(list) {
  const rows = () => [...list.querySelectorAll('.acc-row')];
  const save = async () => {
    const ids = rows().map((r) => Number(r.dataset.accId));
    if (ids.every((id, i) => id === S.accounts[i]?.id)) { drawAccounts(); return; }
    S.accounts.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    fire('state', S); // Seitenleiste sofort mitziehen
    try { await api('/accounts/order', { method: 'PUT', body: { ids } }); }
    catch (e) { errToast(e); refreshState().catch(() => {}); }
  };
  list.addEventListener('keydown', (e) => {
    const row = e.target.closest('.acc-grip')?.closest('.acc-row');
    if (!row || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const other = e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
    if (!other) return;
    if (e.key === 'ArrowUp') other.before(row); else other.after(row);
    save();
    const grip = $(`#acc-list [data-acc-id="${row.dataset.accId}"] .acc-grip`);
    grip?.focus(); grip?.scrollIntoView({ block: 'nearest' });
  });
  list.addEventListener('pointerdown', (e) => {
    const row = e.target.closest('.acc-row');
    if (e.button !== 0 || !row || rows().length < 2 || e.target.closest('button:not(.acc-grip), label')) return;
    const page = list.closest('.scroll-page');
    const startY = e.clientY;
    let y = startY, frame = 0, last = 0;
    const place = () => {
      const before = rows().find((r) => { if (r === row) return false; const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; }) || null;
      if (before !== row.nextElementSibling) list.insertBefore(row, before);
    };
    // am oberen und unteren Rand weiterblättern
    const tick = (now) => {
      const dt = last ? Math.min(0.2, (now - last) / 1000) : 0; // Tempo unabhängig von der Bildrate
      last = now;
      const b = page.getBoundingClientRect();
      const edge = 70;
      const d = y < b.top + edge ? y - b.top - edge : y > b.bottom - edge ? y - b.bottom + edge : 0;
      if (d && dt) page.scrollTo({ top: page.scrollTop + Math.max(-1200, Math.min(1200, d * 16)) * dt, behavior: 'instant' });
      place();
      frame = requestAnimationFrame(tick);
    };
    const move = (ev) => {
      y = ev.clientY;
      if (orderDrag || Math.abs(y - startY) < 5) return;
      orderDrag = true;
      row.classList.add('dragging');
      document.documentElement.classList.add('acc-sorting');
      frame = requestAnimationFrame(tick);
    };
    const end = (keep) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); removeEventListener('blur', cancel); removeEventListener('keydown', key, true);
      cancelAnimationFrame(frame);
      document.documentElement.classList.remove('acc-sorting');
      row.classList.remove('dragging');
      if (!orderDrag) return;
      orderDrag = false;
      if (keep && list.isConnected) { place(); save(); } else drawAccounts();
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev) => { if (ev.key === 'Escape' && orderDrag) { ev.preventDefault(); ev.stopPropagation(); cancel(); } };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel); addEventListener('blur', cancel); addEventListener('keydown', key, true);
  });
}

const secSel = (name, val) => `<select class="input" data-k="${name}">${SEC.map(([v, t]) => `<option value="${v}" ${Number(val) === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;

export function openWizard(acc = null) {
  const editing = !!acc;
  const st = { step: editing ? 2 : 1, cfg: acc ? { ...acc } : { color: S.colors[S.accounts.length % S.colors.length] } };
  const m = modal('<div id="wz"></div>', { wide: true });
  const el = m.el.querySelector('#wz');
  const val = (k) => el.querySelector(`[data-k="${k}"]`)?.value ?? '';

  function draw() {
    if (st.step === 1) {
      el.innerHTML = `<div class="wizard-steps"><i class="on"></i><i></i></div>
        <h2>E-Mail-Konto hinzufügen</h2><p class="sub">Gib deine Adresse und dein Passwort ein – Sendma sucht die passenden Server-Einstellungen automatisch.</p>
        <div class="form">
          <label class="field">Dein Name (wird Empfängern angezeigt)<input class="input" data-k="display_name" value="${esc(st.cfg.display_name || '')}" placeholder="z. B. Max Mustermann"></label>
          <label class="field">E-Mail-Adresse<input class="input" data-k="email" type="email" value="${esc(st.cfg.email || '')}" placeholder="name@beispiel.de"></label>
          <label class="field">Passwort<input class="input" data-k="password" type="password" value="${esc(st.cfg.password || '')}" placeholder="Passwort oder App-Passwort"></label>
        </div>
        <div class="actions"><button class="btn" data-close>Abbrechen</button><button class="btn" data-manual>Manuell einrichten</button><button class="btn primary" data-next>${icon('wand')}Weiter</button></div>`;
      const next = async (manual) => {
        st.cfg.display_name = val('display_name'); st.cfg.email = val('email').trim(); st.cfg.password = val('password');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(st.cfg.email)) { toast('Bitte eine gültige E-Mail-Adresse eingeben', { type: 'err' }); return; }
        if (!st.cfg.password) { toast('Bitte das Passwort eingeben', { type: 'err' }); return; }
        if (!manual) {
          const b = el.querySelector('[data-next]'); b.disabled = true; b.innerHTML = '<span class="spinner"></span> Suche Einstellungen …';
          try { Object.assign(st.cfg, await api('/accounts/detect', { body: { email: st.cfg.email } })); }
          catch (e) { errToast(e); b.disabled = false; b.innerHTML = 'Weiter'; return; }
        } else {
          const dom = st.cfg.email.split('@')[1];
          Object.assign(st.cfg, { imap_host: `imap.${dom}`, imap_port: 993, imap_secure: 1, smtp_host: `smtp.${dom}`, smtp_port: 465, smtp_secure: 1, username: st.cfg.email, source: 'manuell', note: '' });
        }
        st.cfg.name ||= st.cfg.email;
        st.step = 2; draw();
      };
      el.querySelector('[data-next]').onclick = () => next(false);
      el.querySelector('[data-manual]').onclick = () => next(true);
      el.querySelectorAll('input').forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') next(false); }));
      setTimeout(() => el.querySelector(st.cfg.display_name ? '[data-k="email"]' : '[data-k="display_name"]').focus(), 60);
      return;
    }
    const c = st.cfg;
    el.innerHTML = `${editing ? '' : '<div class="wizard-steps"><i class="on"></i><i class="on"></i></div>'}
      <h2>${editing ? 'Konto bearbeiten' : 'Server-Einstellungen'}</h2>
      <p class="sub">${editing ? esc(c.email) : `Gefunden über: <b>${esc(c.source || '')}</b>. Bitte prüfen und dann testen.`}</p>
      ${c.note ? `<div class="note warn" style="margin-bottom:14px">${icon('info', 'icon-sm')} ${esc(c.note)}</div>` : ''}
      <div class="form two">
        <label class="field">Kontoname (in Sendma)<input class="input" data-k="name" value="${esc(c.name || c.email)}"></label>
        <label class="field">Dein Name für Empfänger<input class="input" data-k="display_name" value="${esc(c.display_name || '')}"></label>
        <label class="field">Benutzername<input class="input" data-k="username" value="${esc(c.username || c.email)}"></label>
        <label class="field">Passwort<input class="input" type="password" data-k="password" value="${esc(c.password || '')}" placeholder="${editing ? 'leer lassen = unverändert' : ''}"></label>
        <label class="field">Posteingangs-Server (IMAP)<input class="input" data-k="imap_host" value="${esc(c.imap_host || '')}"></label>
        <div class="row"><label class="field" style="width:100px">Port<input class="input" data-k="imap_port" type="number" value="${esc(c.imap_port || 993)}"></label><label class="field grow">Verschlüsselung${secSel('imap_secure', c.imap_secure ?? 1)}</label></div>
        <label class="field">Postausgangs-Server (SMTP)<input class="input" data-k="smtp_host" value="${esc(c.smtp_host || '')}"></label>
        <div class="row"><label class="field" style="width:100px">Port<input class="input" data-k="smtp_port" type="number" value="${esc(c.smtp_port || 465)}"></label><label class="field grow">Verschlüsselung${secSel('smtp_secure', c.smtp_secure ?? 1)}</label></div>
        <div class="field full">Farbe<div class="swatches">${S.colors.map((col) => `<button type="button" data-color="${col}" class="${col === c.color ? 'on' : ''}" style="background:${col}"></button>`).join('')}</div></div>
        <div class="field full sig-field">
          <div class="sig-head"><span>Signatur (wird unter neue E-Mails gesetzt)</span><div class="seg" data-sigmode><button type="button" data-m="text">Einfacher Text</button><button type="button" data-m="html">HTML</button></div></div>
          <textarea class="input" data-k="signature" rows="5" spellcheck="false">${esc(c.signature || '')}</textarea>
          <div class="sig-prev-lbl">Vorschau – so sieht die Signatur beim Empfänger aus</div>
          <iframe class="sig-prev" sandbox title="Vorschau der Signatur"></iframe>
        </div>
      </div>
      <div id="wz-test" style="margin-top:14px"></div>
      <div class="actions">${editing ? '' : '<button class="btn" data-back>Zurück</button>'}<button class="btn" data-close>Abbrechen</button><button class="btn" data-test>${icon('zap')}Verbindung testen</button><button class="btn primary" data-save>${icon('check')}${editing ? 'Speichern' : 'Konto hinzufügen'}</button></div>`;
    el.querySelectorAll('[data-color]').forEach((b) => (b.onclick = () => { c.color = b.dataset.color; el.querySelectorAll('[data-color]').forEach((x) => x.classList.toggle('on', x === b)); }));
    el.querySelector('[data-back]')?.addEventListener('click', () => { collect(); st.step = 1; draw(); });
    el.querySelector('[data-close]').onclick = m.close;
    // Signatur: einfacher Text oder HTML, mit Vorschau
    const sigTa = el.querySelector('[data-k="signature"]');
    const sigPrev = el.querySelector('.sig-prev');
    let sigMode = /<[a-z][\s\S]*>/i.test(c.signature || '') ? 'html' : 'text';
    const sigRender = () => {
      const v = sigTa.value;
      const body = sigMode === 'html' ? cleanSigHtml(v) : esc(v).replace(/\n/g, '<br>');
      sigPrev.srcdoc = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src * data:; style-src 'unsafe-inline'"><style>body{margin:12px 14px;font:14px/1.5 system-ui,sans-serif;color:#202124;background:#fff}</style><body>${body ? '-- <br>' + body : '<span style="color:#888">(keine Signatur)</span>'}</body>`;
    };
    const sigSet = (mode) => {
      sigMode = mode;
      el.querySelectorAll('[data-sigmode] button').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
      sigTa.classList.toggle('code', mode === 'html');
      sigTa.placeholder = mode === 'html' ? '<p>Viele Grüße<br><b>Max Mustermann</b></p>\n<p style="color:#666">Firma GmbH · Tel. 0123 456789</p>' : 'Viele Grüße\nMax Mustermann';
      sigRender();
    };
    el.querySelector('[data-sigmode]').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) sigSet(b.dataset.m); };
    sigTa.addEventListener('input', sigRender);
    sigSet(sigMode);
    el.querySelector('[data-test]').onclick = () => test();
    el.querySelector('[data-save]').onclick = () => save();
  }

  function collect() {
    const c = st.cfg;
    // Einfacher Text: spitze Klammern nicht als HTML deuten lassen
    const sm = el.querySelector('[data-sigmode] .on')?.dataset.m;
    if (sm === 'text') { const ta = el.querySelector('[data-k="signature"]'); if (/<[a-z][\s\S]*>/i.test(ta.value)) ta.value = ta.value.replace(/</g, '‹').replace(/>/g, '›'); }
    for (const k of ['name', 'display_name', 'username', 'imap_host', 'smtp_host', 'signature']) c[k] = val(k);
    for (const k of ['imap_port', 'smtp_port', 'imap_secure', 'smtp_secure']) c[k] = Number(val(k));
    const pw = val('password'); if (pw || !editing) c.password = pw;
    return c;
  }

  async function test() {
    const c = collect();
    const box = el.querySelector('#wz-test');
    box.innerHTML = '<div class="test-res"><span><span class="spinner" style="display:inline-block;vertical-align:-2px"></span> Verbindung wird getestet …</span></div>';
    try {
      const r = await api('/accounts/test', { body: { ...c, id: acc?.id } });
      box.innerHTML = `<div class="test-res"><span class="${r.imap === 'ok' ? 'ok' : 'bad'}">${icon(r.imap === 'ok' ? 'check' : 'x', 'icon-sm')} Empfangen (IMAP): ${r.imap === 'ok' ? 'Anmeldung erfolgreich' : esc(r.imap)}</span>
        <span class="${r.smtp === 'ok' ? 'ok' : 'bad'}">${icon(r.smtp === 'ok' ? 'check' : 'x', 'icon-sm')} Senden (SMTP): ${r.smtp === 'ok' ? 'Anmeldung erfolgreich' : esc(r.smtp)}</span></div>`;
      return r.imap === 'ok' && r.smtp === 'ok';
    } catch (e) { box.innerHTML = `<div class="test-res"><span class="bad">${esc(e.message)}</span></div>`; return false; }
  }

  async function save() {
    const c = collect();
    const btn = el.querySelector('[data-save]');
    const connChanged = !editing || c.password || ['imap_host', 'imap_port', 'imap_secure', 'smtp_host', 'smtp_port', 'smtp_secure', 'username'].some((k) => String(c[k]) !== String(acc[k]));
    if (connChanged) {
      btn.disabled = true;
      const ok = await test();
      btn.disabled = false;
      if (!ok && !(await confirmBox('Test nicht erfolgreich', 'Die Verbindung konnte nicht vollständig hergestellt werden. Trotzdem speichern?', { ok: 'Trotzdem speichern' }))) return;
    }
    try {
      if (editing) await api(`/accounts/${acc.id}`, { method: 'PUT', body: c });
      else await api('/accounts', { body: c });
      await refreshState();
      m.close();
      toast(editing ? 'Konto gespeichert' : 'Konto hinzugefügt – E-Mails werden abgerufen …', { type: 'ok', icon: editing ? 'check' : 'refresh' });
      if (!editing) go('#/mail/inbox');
      else drawAccounts();
    } catch (e) { errToast(e); }
  }
  draw();
}

// ---------- Kalender ----------
async function drawCalendar() {
  const body = $('#set-body'); if (!body || current !== 'calendar') return;
  const r = await api('/cal/calendars').catch(() => ({ calendars: [], accounts: [] }));
  if (current !== 'calendar') return;
  const own = r.calendars.filter((c) => !c.account_id);
  body.innerHTML = `<div class="card"><h3>${icon('calendar')}Eigene Kalender<span class="muted">liegen nur auf diesem Rechner</span><button class="btn sm primary" id="cal-new">${icon('plus')}Eigenen Kalender anlegen</button></h3>
      ${own.map((c) => `<div class="acc-row" style="--acc:${c.color}"><span class="acc-dot" style="width:16px;height:16px"></span><div class="info"><b>${esc(c.name)}</b></div><button class="btn sm" data-editcal="${c.id}">${icon('pen')}Bearbeiten</button></div>`).join('')}
      </div>
    <div class="card"><h3>${icon('globe')}Verbundene Kalender<span class="muted">werden in beide Richtungen abgeglichen</span><button class="btn sm primary" id="cal-dav">${icon('plus')}CalDAV verbinden</button><button class="btn sm" id="cal-google">${icon('plus')}Google verbinden</button></h3>
      ${r.accounts.map((a) => `<div class="acc-row"><span class="acc-dot" style="width:16px;height:16px;--acc:var(--c-cal-1)"></span>
        <div class="info"><b>${esc(a.name)}</b><span>${a.type === 'google' ? 'Google Kalender' : esc(a.server_url)}${a.username ? ` · ${esc(a.username)}` : ''} · ${r.calendars.filter((c) => c.account_id === a.id).length} Kalender</span>
        ${a.sync_error ? `<div class="err">${esc(a.sync_error)}</div>` : `<div class="muted small">${a.last_sync ? `zuletzt abgeglichen ${esc(fmtDate(a.last_sync))}` : 'noch nicht abgeglichen'}</div>`}</div>
        <button class="btn sm" data-calsync="${a.id}">${icon('refresh')}Abgleichen</button><button class="icon-btn sm danger" data-caldel="${a.id}" data-tip="Verbindung entfernen">${icon('trash')}</button></div>`).join('') || '<p class="muted">Noch kein Kalender verbunden.</p>'}
      <p class="muted small" style="margin:8px 0 0">CalDAV: Nextcloud, iCloud, mailbox.org, Posteo und andere.</p></div>
    <div class="note">${icon('info', 'icon-sm')} Abgleich alle 10 Minuten und sofort nach jeder Änderung in Sendma. Erinnerungen erscheinen als Hinweis neben der Uhr, solange der Sendma-Dienst läuft.</div>`;
  body.querySelector('#cal-new').onclick = () => editCalendar();
  body.querySelector('#cal-dav').onclick = () => openCaldavDialog();
  body.querySelector('#cal-google').onclick = () => openGoogleDialog();
  body.querySelectorAll('[data-editcal]').forEach((b) => (b.onclick = () => editCalendar(r.calendars.find((c) => c.id === Number(b.dataset.editcal)))));
  body.querySelectorAll('[data-calsync]').forEach((b) => (b.onclick = async () => { b.disabled = true; await api(`/cal/accounts/${b.dataset.calsync}/sync`, { body: {} }).catch(errToast); b.disabled = false; drawCalendar(); }));
  body.querySelectorAll('[data-caldel]').forEach((b) => (b.onclick = async () => {
    const a = r.accounts.find((x) => x.id === Number(b.dataset.caldel));
    if (await confirmBox('Verbindung entfernen?', `„${a.name}“ wird aus Sendma entfernt. Die Termine auf dem Server bleiben erhalten.`, { ok: 'Entfernen', danger: true })) { await api(`/cal/accounts/${a.id}`, { method: 'DELETE' }).catch(errToast); drawCalendar(); }
  }));
}

// ---------- Darstellung ----------
function updateZoomButtons() {
  const group = $('#zoom-seg');
  const currentPercent = zoomPercent(S.settings.zoom);
  const values = [...new Set([...ZOOM_PRESETS, currentPercent])].sort((a, b) => a - b);
  group.innerHTML = values.map((n) => `<button data-z="${n}" aria-pressed="${n === currentPercent}" class="${n === currentPercent ? 'on' : ''}">${n} %</button>`).join('');
}

function drawLook() {
  const s = S.settings;
  const body = $('#set-body');
  body.innerHTML = `<div class="card"><h3>${icon('palette')}Farbwelt</h3>${themeOptions()}</div>
    <div class="card"><h3>${icon('sun')}Hell oder dunkel</h3><div class="seg" id="mode-seg">${[['dark', 'Dunkel', 'moon'], ['light', 'Hell', 'sun'], ['system', 'Wie System', 'globe']].map(([k, t, ic]) => `<button data-m="${k}" class="${(s.mode || 'dark') === k ? 'on' : ''}">${icon(ic)}${t}</button>`).join('')}</div>
      ${toggleRow('animatedBg', 'Animierter Hintergrund', 'Sanft wandernde Farbflächen im Hintergrund')}</div>
    <div class="card"><h3>${icon('columns')}Ansichtsart der E-Mail-Liste</h3><div class="layout-cards">${[
      ['columns', 'Spalten', 'grid-template-columns:1fr 1.6fr'], ['bottom', 'Lesebereich unten', 'grid-template-rows:1fr 1.4fr'], ['list', 'Nur Liste', 'grid-template-rows:repeat(4,1fr)'], ['cards', 'Karten', 'grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr']]
      .map(([k, t, g]) => `<div class="layout-card ${s.layout === k ? 'on' : ''}" data-layout="${k}"><div class="pv" style="${g}">${k === 'list' ? '<i></i><i></i><i></i><i></i>' : k === 'cards' ? '<i></i><i></i><i></i><i></i>' : '<i></i><i></i>'}</div>${t}</div>`).join('')}</div>
      <div class="set-row"><div class="lbl"><b>Zeilenabstand</b><span>Kompakt zeigt mehr E-Mails auf einmal</span></div><div class="seg" id="dens-seg"><button data-d="comfortable" class="${s.density !== 'compact' ? 'on' : ''}">Komfortabel</button><button data-d="compact" class="${s.density === 'compact' ? 'on' : ''}">Kompakt</button></div></div>
      <div class="set-row"><div class="lbl"><b>Ansichtsgröße</b><span>Mit Strg + Plus oder Minus anpassen. Strg + 0 stellt die Standardgröße von 100 % wieder her.</span></div><div class="seg" id="zoom-seg"></div></div>
      <div class="set-row"><div class="lbl"><b>Vorschautext</b><span>Wie viel Text unter Absender und Betreff steht</span></div><div class="seg" id="prev-seg">${[[0, 'Aus'], [1, '1 Zeile'], [2, '2 Zeilen'], [3, '3 Zeilen']].map(([v, t]) => `<button data-pl="${v}" class="${Number(s.previewLines ?? 1) === v ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      ${toggleRow('showAccountChip', 'Konto-Etikett in der Liste', 'Zeigt bei jeder E-Mail, in welches Postfach sie gehört')}
      ${toggleRow('threads', 'Konversationen gruppieren', 'Antworten und Weiterleitungen zu einem Thema zusammenfassen')}</div>`;
  body.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => { saveSettings({ mode: b.dataset.m }); drawLook(); }));
  body.querySelectorAll('[data-layout]').forEach((c) => (c.onclick = () => { saveSettings({ layout: c.dataset.layout }); drawLook(); toast('Ansicht geändert', { type: 'ok', ms: 1500 }); }));
  body.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => { saveSettings({ density: b.dataset.d }); drawLook(); }));
  updateZoomButtons();
  $('#zoom-seg').onclick = (e) => {
    const button = e.target.closest('[data-z]');
    if (button && !button.classList.contains('on')) saveSettings({ zoom: zoomFactor(Number(button.dataset.z)) }).catch(errToast);
  };
  body.querySelectorAll('[data-pl]').forEach((b) => (b.onclick = () => { saveSettings({ previewLines: Number(b.dataset.pl) }); drawLook(); }));
  bindToggles(body);
}

// ---------- Lesen & Schreiben ----------
function drawReading() {
  const s = S.settings;
  const body = $('#set-body');
  body.innerHTML = `<div class="card"><h3>${icon('mailOpen')}Lesen</h3>
    <div class="set-row"><div class="lbl"><b>Als gelesen markieren</b><span>Wann eine geöffnete E-Mail als gelesen gilt</span></div>
      <select class="input" style="width:220px" data-set="markReadDelay" data-num="1">${[[0, 'sofort'], [1, 'nach 1 Sekunde'], [3, 'nach 3 Sekunden'], [10, 'nach 10 Sekunden'], [-1, 'nie automatisch']].map(([v, t]) => `<option value="${v}" ${Number(s.markReadDelay) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="set-row"><div class="lbl"><b>Externe Bilder</b><span>Bilder aus dem Internet verraten dem Absender, wann du die Mail liest</span></div>
      <select class="input" style="width:220px" data-set="remoteImages"><option value="ask" ${s.remoteImages !== 'always' ? 'selected' : ''}>blockieren (empfohlen)</option><option value="always" ${s.remoteImages === 'always' ? 'selected' : ''}>immer laden</option></select></div>
    <div class="set-row"><div class="lbl"><b>Vertrauenswürdige Absender</b><span>${(s.trustedSenders || []).length ? esc(s.trustedSenders.join(', ')) : 'keine'}</span></div>${(s.trustedSenders || []).length ? '<button class="btn sm" id="clear-trust">Liste leeren</button>' : ''}</div></div>
    <div class="card"><h3>${icon('pen')}Schreiben & Senden</h3>
    <div class="set-row"><div class="lbl"><b>Standardformat</b><span>Formatierter Text (HTML) oder reiner Text</span></div>
      <select class="input" style="width:220px" data-set="composeFormat"><option value="html" ${s.composeFormat !== 'text' ? 'selected' : ''}>Formatiert</option><option value="text" ${s.composeFormat === 'text' ? 'selected' : ''}>Nur Text</option></select></div>
    <div class="set-row"><div class="lbl"><b>Senden rückgängig machen</b><span>So lange kannst du eine gesendete E-Mail noch zurückholen</span></div>
      <select class="input" style="width:220px" data-set="undoSeconds" data-num="1">${[[0, 'aus'], [5, '5 Sekunden'], [10, '10 Sekunden'], [20, '20 Sekunden'], [30, '30 Sekunden']].map(([v, t]) => `<option value="${v}" ${Number(s.undoSeconds) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>`;
  bindToggles(body);
  body.querySelector('#clear-trust')?.addEventListener('click', () => saveSettings({ trustedSenders: [] }).then(drawReading));
}

// ---------- Abruf & Hinweise ----------
function drawNotify() {
  const s = S.settings;
  const body = $('#set-body');
  body.innerHTML = `<div class="card"><h3>${icon('bell')}Hinweise</h3>
    ${toggleRow('notify', 'Desktop-Benachrichtigungen', 'Meldung neben der Uhr bei neuen E-Mails im Posteingang')}
    ${toggleRow('notifySound', 'Hinweiston', 'Kurzer Ton bei neuen E-Mails, während Sendma geöffnet ist')}
    <div class="set-row"><div class="lbl"><b>Test</b><span>Ton jetzt abspielen</span></div><button class="btn sm" id="t-sound">${icon('bell')}Abspielen</button></div></div>
    <div class="card"><h3>${icon('mail')}Symbol neben der Uhr</h3>
    ${toggleRow('tray', 'Symbol anzeigen', 'Zeigt Sendma neben der Uhr – mit rotem Punkt bei ungelesenen E-Mails; Klick öffnet das Menü mit der Anzahl')}
    ${toggleRow('closeToTray', 'Beim Schließen ins Symbol verkleinern', 'Das Fenster verschwindet beim Schließen, Sendma bleibt neben der Uhr erreichbar')}
    ${toggleRow('trayAutostart', 'Beim Anmelden im Hintergrund starten', 'Sendma startet nach dem Einschalten des Rechners nur als Symbol neben der Uhr')}</div>
    <div class="card"><h3>${icon('refresh')}Abruf</h3>
    <div class="set-row"><div class="lbl"><b>Alle Ordner abgleichen</b><span>Neue Mails im Posteingang kommen sofort an (IMAP IDLE); die übrigen Ordner werden in diesem Abstand abgeglichen</span></div>
      <select class="input" style="width:220px" data-set="syncMinutes" data-num="1">${[[2, 'alle 2 Minuten'], [5, 'alle 5 Minuten'], [10, 'alle 10 Minuten'], [30, 'alle 30 Minuten'], [60, 'stündlich']].map(([v, t]) => `<option value="${v}" ${Number(s.syncMinutes) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>`;
  bindToggles(body);
  body.querySelector('#t-sound').onclick = async () => (await import('../ui.js')).chime();
}

// ---------- Vorlagen ----------
function drawTemplates() {
  const body = $('#set-body');
  const tpls = [...(S.settings.templates || [])];
  body.innerHTML = `<div class="card"><h3>${icon('template')}Textvorlagen<span class="muted">im Schreibfenster über ${icon('template', 'icon-sm')} einfügen</span><button class="btn sm" id="tpl-add">${icon('plus')}Neue Vorlage</button><button class="btn sm primary" id="tpl-save">${icon('check')}Speichern</button></h3>
    <div id="tpl-list" style="display:flex;flex-direction:column;gap:12px">${tpls.map((t, i) => `<div class="acc-row" style="align-items:flex-start;flex-direction:column" data-i="${i}">
      <div class="row" style="width:100%"><input class="input" data-n value="${esc(t.name)}" placeholder="Name"><button class="icon-btn sm danger" data-del data-tip="Löschen">${icon('trash')}</button></div>
      <div class="editor input" contenteditable="true" data-h style="min-height:80px;height:auto;width:100%;padding:10px 13px">${t.html}</div></div>`).join('')}</div>
    </div>`;
  const collect = () => $$('#tpl-list [data-i]', body).map((r) => ({ name: r.querySelector('[data-n]').value.trim() || 'Vorlage', html: r.querySelector('[data-h]').innerHTML }));
  body.querySelector('#tpl-add').onclick = () => { S.settings.templates = [...collect(), { name: 'Neue Vorlage', html: '<p>…</p>' }]; drawTemplates(); };
  body.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { const l = collect(); l.splice(Number(b.closest('[data-i]').dataset.i), 1); S.settings.templates = l; drawTemplates(); }));
  body.querySelector('#tpl-save').onclick = () => saveSettings({ templates: collect() }).then(() => toast('Vorlagen gespeichert', { type: 'ok' }));
}

// ---------- Regeln ----------
const FIELDS = [['from', 'Absender'], ['to', 'Empfänger'], ['subject', 'Betreff'], ['any', 'Absender, Betreff oder Text']];
const OPS = [['contains', 'enthält'], ['equals', 'ist genau'], ['starts', 'beginnt mit'], ['not', 'enthält nicht']];
const ACTIONS = [['move', 'in Ordner verschieben'], ['read', 'als gelesen markieren'], ['flag', 'markieren'], ['delete', 'löschen (Papierkorb)']];

async function drawRules() {
  const body = $('#set-body');
  const rules = await api('/rules').catch(() => []);
  const label = (list, k) => list.find((x) => x[0] === k)?.[1] || k;
  body.innerHTML = `<div class="card"><h3>${icon('wand')}Regeln für neue E-Mails<span class="muted">werden auf neu eintreffende Mails im Posteingang angewendet</span><button class="btn sm primary" id="rule-add">${icon('plus')}Neue Regel</button></h3>
    ${rules.length ? rules.map((r) => `<div class="acc-row" data-id="${r.id}"><label class="toggle"><input type="checkbox" data-en ${r.enabled ? 'checked' : ''}><span></span></label>
      <div class="info"><b>${esc(r.name || 'Regel')}</b><span>Wenn ${esc(label(FIELDS, r.field))} ${esc(label(OPS, r.op))} „${esc(r.value)}“ → ${esc(label(ACTIONS, r.action))}${r.action === 'move' ? ` „${esc(r.target)}“` : ''}${r.account_id ? ` · ${esc(accountById(r.account_id)?.name || '')}` : ' · alle Konten'}</span></div>
      <button class="btn sm" data-run>${icon('zap')}Jetzt anwenden</button><button class="icon-btn sm" data-edit data-tip="Bearbeiten">${icon('pen')}</button><button class="icon-btn sm danger" data-del data-tip="Löschen">${icon('trash')}</button></div>`).join('') : '<p class="muted">Noch keine Regeln. Beispiel: Alle Mails von „newsletter@…“ in den Ordner „Newsletter“ verschieben.</p>'}
    </div>`;
  body.querySelector('#rule-add').onclick = () => editRule({});
  body.querySelectorAll('[data-id]').forEach((row) => {
    const r = rules.find((x) => x.id === Number(row.dataset.id));
    row.querySelector('[data-en]').onchange = (e) => api('/rules', { body: { ...r, enabled: e.target.checked } });
    row.querySelector('[data-edit]').onclick = () => editRule(r);
    row.querySelector('[data-del]').onclick = async () => { if (await confirmBox('Regel löschen?', r.name || '', { ok: 'Löschen', danger: true })) { await api(`/rules/${r.id}`, { method: 'DELETE' }); drawRules(); } };
    row.querySelector('[data-run]').onclick = async () => { try { const res = await api(`/rules/${r.id}/run`, { body: {} }); toast(`Regel auf ${res.count} E-Mail${res.count === 1 ? '' : 's'} angewendet`, { type: 'ok' }); } catch (e) { errToast(e); } };
  });
  const qp = qparams();
  if (qp.get('from')) { history.replaceState(null, '', '#/settings/rules'); editRule({ field: 'from', op: 'contains', value: qp.get('from'), account_id: Number(qp.get('account')) || null, name: `Mails von ${qp.get('from')}` }); }
}

function editRule(r) {
  const m = modal(`<h2>${r.id ? 'Regel bearbeiten' : 'Neue Regel'}</h2><p class="sub">Wird auf neue E-Mails im Posteingang angewendet.</p>
    <div class="form two">
      <label class="field full">Name<input class="input" data-k="name" value="${esc(r.name || '')}" placeholder="z. B. Newsletter wegsortieren"></label>
      <label class="field">Konto<select class="input" data-k="account_id"><option value="">alle Konten</option>${S.accounts.map((a) => `<option value="${a.id}" ${r.account_id === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <label class="field">Wenn<select class="input" data-k="field">${FIELDS.map(([k, t]) => `<option value="${k}" ${r.field === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="field">Bedingung<select class="input" data-k="op">${OPS.map(([k, t]) => `<option value="${k}" ${r.op === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="field">Wert<input class="input" data-k="value" value="${esc(r.value || '')}" placeholder="z. B. newsletter@"></label>
      <label class="field">Dann<select class="input" data-k="action">${ACTIONS.map(([k, t]) => `<option value="${k}" ${r.action === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="field" data-target-wrap>Zielordner<select class="input" data-k="target"></select></label>
    </div><div class="actions"><button class="btn" data-close>Abbrechen</button><button class="btn primary" data-ok>Speichern</button></div>`);
  const v = (k) => m.el.querySelector(`[data-k="${k}"]`);
  const fillTargets = () => {
    const accId = Number(v('account_id').value) || S.accounts[0]?.id;
    const fs = foldersOf(accId).filter((f) => !f.noselect && f.special !== 'inbox');
    v('target').innerHTML = fs.map((f) => `<option value="${esc(f.path)}" ${r.target === f.path ? 'selected' : ''}>${esc(folderName(f))}</option>`).join('') || '<option value="">(keine Ordner)</option>';
    m.el.querySelector('[data-target-wrap]').hidden = v('action').value !== 'move';
  };
  v('account_id').onchange = fillTargets; v('action').onchange = fillTargets; fillTargets();
  m.el.querySelector('[data-ok]').onclick = async () => {
    if (!v('value').value.trim()) { toast('Bitte einen Wert angeben', { type: 'err' }); return; }
    try {
      await api('/rules', { body: { id: r.id, name: v('name').value, account_id: Number(v('account_id').value) || null, field: v('field').value, op: v('op').value, value: v('value').value.trim(), action: v('action').value, target: v('target').value, enabled: r.enabled ?? true } });
      m.close(); toast('Regel gespeichert', { type: 'ok' }); drawRules();
    } catch (e) { errToast(e); }
  };
}

// ---------- Tastenkürzel & Info ----------
function drawKeys() {
  const keys = [['C', 'Neue E-Mail'], ['/', 'Suchen'], ['Strg+K', 'Gehe zu Konto, Ordner oder Ansicht'], ['J / ↓', 'Nächste E-Mail'], ['K / ↑', 'Vorherige E-Mail'], ['R', 'Antworten'], ['A', 'Allen antworten'], ['F', 'Weiterleiten'], ['E', 'Archivieren'], ['Entf / #', 'Löschen'],
    ['U', 'Als ungelesen markieren'], ['S', 'Markieren'], ['Z', 'Zurückstellen'], ['V', 'Verschieben'], ['X', 'Auswählen'], ['Strg+A', 'Alle auswählen'], ['Esc', 'Schließen / Auswahl aufheben'],
    ['Strg+F', 'In der E-Mail suchen'], ['Enter / F3', 'Nächste Fundstelle'], ['Umschalt+Enter', 'Vorherige Fundstelle'], ['Strg+Enter', 'Senden (im Schreibfenster)'], ['Strg+S', 'Entwurf speichern'],
    ['G dann I', 'Posteingang'], ['G dann U', 'Ungelesen'], ['G dann S', 'Markiert'], ['G dann T', 'Gesendet'], ['G dann D', 'Entwürfe'], ['G dann O', 'Übersicht'], ['G dann K', 'Kontakte'], ['G dann C', 'Kalender'], ['N (im Kalender)', 'Neuer Termin'], ['M / W / D / L (im Kalender)', 'Monat / Woche / Tag / Liste'], ['Strg+B', 'Seitenleiste ein/aus'], ['F11', 'Vollbild'], ['F5', 'Neu laden'], ['?', 'Diese Hilfe']];
  $('#set-body').innerHTML = `<div class="card"><h3>${icon('keyboard')}Tastenkürzel</h3><div class="kbd-grid">${keys.map(([k, t]) => `<div><span>${esc(t)}</span><kbd>${esc(k)}</kbd></div>`).join('')}</div></div>`;
}

// ---------- Plugins ----------
async function drawPlugins() {
  const body = $('#set-body'); if (!body || current !== 'plugins') return;
  let list = [];
  try { list = await api('/plugins'); } catch (e) { errToast(e); }
  if (current !== 'plugins') return;
  body.innerHTML = `<div class="card"><h3>${icon('puzzle')}Plugins<span class="muted">${list.length} installiert</span><button class="btn sm" id="plg-add">${icon('plus')}Plugin hinzufügen …</button><input type="file" id="plg-file" accept=".sendma-plugin" hidden></h3>
    <div id="plg-list">${list.map((p) => `<div class="set-row"><div class="lbl"><b>${esc(p.name)}${p.version ? ` <span class="muted small">Version ${esc(p.version)}</span>` : ''}</b><span>${esc(p.description)}</span>${p.error ? `<div class="err">Konnte nicht geladen werden: ${esc(p.error)}</div>` : ''}</div>
      <button class="btn sm danger" data-rm="${esc(p.id)}">${icon('trash')}Entfernen</button></div>`).join('') || '<p class="muted">Kein Plugin installiert. Sendma funktioniert ohne Plugins vollständig.</p>'}</div></div>
    <div class="note">${icon('info', 'icon-sm')} Plugins erweitern Sendma, zum Beispiel um das Archiv von MailVault. Die Plugin-Datei bekommen Sie vom jeweiligen Programm (bei MailVault unter Verwaltung → Mailprogramme → „Add-in-Datei speichern …“) und fügen sie hier hinzu. Danach lädt Sendma kurz neu.</div>`;
  const file = body.querySelector('#plg-file');
  body.querySelector('#plg-add').onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0]; file.value = ''; if (!f) return;
    try {
      const r = await fetch('/api/plugins', { method: 'POST', body: f });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `Fehler ${r.status}`);
      if (d.error) toast(`${d.name} wurde hinzugefügt, konnte aber nicht geladen werden`, { type: 'err', sub: d.error, ms: 9000 });
      else toast(`${d.name} hinzugefügt`, { type: 'ok', sub: 'Sendma lädt neu …' });
    } catch (err) { errToast(err); }
  };
  body.querySelector('#plg-list').onclick = async (e) => {
    const b = e.target.closest('[data-rm]'); if (!b) return;
    const p = list.find((x) => x.id === b.dataset.rm);
    if (!(await confirmBox(`${p.name} entfernen?`, `Das Plugin „${p.name}“ und seine Einstellungen werden aus Sendma entfernt. Daten des Programms selbst (z. B. das Archiv von MailVault) bleiben erhalten.`, { ok: 'Entfernen', danger: true }))) return;
    try { await api(`/plugins/${encodeURIComponent(p.id)}`, { method: 'DELETE' }); toast(`${p.name} entfernt`, { type: 'ok' }); }
    catch (err) { errToast(err); }
  };
}

function drawAbout() {
  $('#set-body').innerHTML = `<div class="card" style="text-align:center"><img src="/icon.svg" style="width:96px;height:96px;margin:6px auto 14px" alt=""><h2 class="grad" style="font-size:34px">Sendma</h2><p class="muted">Version ${esc(S.version)}</p>
    <p>Dein E-Mail-Programm für Linux – IMAP & SMTP, Volltextsuche, Konversationen, Zurückstellen, geplantes Senden, Regeln und Vorlagen.</p></div>
    <div class="card"><h3>${icon('lock')}Datenschutz & Speicherorte</h3>
      <div class="set-row"><div class="lbl"><b>Nur lokal</b><span>Die Oberfläche läuft nur auf diesem Rechner (127.0.0.1) und ist mit einem Zugangsschlüssel geschützt.</span></div></div>
      <div class="set-row"><div class="lbl"><b>Datenbank & Einstellungen</b><span><code>~/.config/sendma/sendma.db</code></span></div></div>
      <div class="set-row"><div class="lbl"><b>Zwischenspeicher</b><span><code>~/.cache/sendma</code> (Anhänge, Protokoll) – kann gelöscht werden</span></div></div>
      <div class="set-row"><div class="lbl"><b>HTML-Mails</b><span>werden abgeschottet angezeigt: Skripte laufen nie, externe Inhalte nur nach Freigabe.</span></div></div></div>`;
}

// HTML-Signatur von Skripten befreien (auch für die Vorschau)
export function cleanSigHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<(iframe|object|embed|form|meta|link|base)[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
}
