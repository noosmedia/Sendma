// Sendma – Updates: Hinweis auf neue Versionen und Einstellungen → Updates
import { $, esc, icon, api, toast, errToast, confirmBox, fmtDate, fmtSize } from './ui.js';
import { S, on, fire, saveSettings, go } from './store.js';

const active = () => S.settings.updates !== 'off' || S.update?.ready;

export async function restartForUpdate() {
  if (!await confirmBox('Sendma neu starten?', 'Sendma wird kurz geschlossen und öffnet sich mit der neuen Version wieder. Offene E-Mails bitte vorher senden oder als Entwurf speichern.', { ok: 'Neu starten' })) return;
  try { await api('/update/restart', { body: {} }); } catch (e) { errToast(e); }
}

function badge() {
  const a = $('.sidebar [data-nav="settings"]'); if (!a) return;
  const u = S.update || {};
  const show = active() && (u.available || u.ready);
  let b = a.querySelector('.nav-badge');
  if (show && !b) { b = document.createElement('span'); b.className = 'nav-badge'; b.textContent = 'Update'; a.append(b); }
  if (!show) b?.remove();
  a.setAttribute('href', show ? '#/settings/updates' : '#/settings');
}

// je Version und Zustand nur einmal melden, der Vermerk an „Einstellungen“ bleibt
let hint = null;
function announce() {
  const u = S.update || {};
  const here = location.hash.startsWith('#/settings/updates'); // dort steht schon alles
  if (here) { hint?.close(); hint = null; }
  if (!active()) return;
  const key = u.ready ? `bereit:${u.ready}` : u.available ? `neu:${u.available.version}` : '';
  if (!key || localStorage.getItem('sendma.updateSeen') === key) return;
  if (!u.ready && S.settings.updates === 'auto' && ['exe', 'appimage'].includes(u.kind) && !u.error) return; // lädt von selbst, Meldung folgt danach
  localStorage.setItem('sendma.updateSeen', key);
  hint?.close(); hint = null;
  if (here) return;
  if (u.ready) hint = toast(`Sendma ${u.ready} ist bereit`, { icon: 'download', sub: 'Nach einem Neustart läuft die neue Version', ms: 0, action: restartForUpdate, actionLabel: 'Neu starten' });
  else hint = toast(`Neue Version ${u.available.version} verfügbar`, { icon: 'download', sub: `Du hast ${u.current}`, ms: 0, action: () => go('#/settings/updates'), actionLabel: 'Ansehen' });
}

export function initUpdateHints() {
  const refresh = () => { badge(); announce(); };
  on('update', refresh); on('state', badge); on('settings', badge);
  refresh();
}

// Neuigkeiten vom Server
export function updateEvents(es) {
  es.addEventListener('update', (e) => { S.update = JSON.parse(e.data); fire('update', S.update); });
  es.addEventListener('updateRestart', () => {
    const win = window.webkit?.messageHandlers?.sendma;
    if (win) win.postMessage(JSON.stringify({ restart: true }));
    else toast('Bitte Sendma schließen und neu öffnen', { icon: 'refresh', ms: 0 });
  });
}

const AUTO_TEXT = {
  exe: 'Automatisch: Neue Versionen werden geladen und beim nächsten Start von Sendma installiert.',
  appimage: 'Automatisch: Neue Versionen werden geladen und laufen ab dem nächsten Start von Sendma.',
  deb: 'Automatisch: Neue Versionen werden schon geladen. Zum Installieren fragt Linux nach deinem Passwort.',
  dmg: 'Auf dem Mac meldet Sendma neue Versionen. Installieren musst du sie selbst.',
  source: 'Dieses Sendma läuft aus dem Projektordner. Neue Versionen werden nur angezeigt.',
};

export function drawUpdates(body) {
  hint?.close(); hint = null;
  const u = S.update || {}; const v = u.available; const mode = S.settings.updates || 'notify';
  const busy = ['checking', 'downloading', 'installing'].includes(u.status);
  const modes = [['notify', 'Nur Bescheid sagen'], ...(['exe', 'appimage', 'deb'].includes(u.kind) ? [['auto', 'Automatisch']] : []), ['off', 'Aus']];
  const line = u.ready ? `Version ${u.ready} ist bereit und läuft nach einem Neustart.`
    : u.status === 'checking' ? 'Suche nach Updates …'
      : u.status === 'downloading' ? `Version ${v.version} wird geladen: ${u.progress} %`
        : u.status === 'installing' ? `Version ${v.version} wird installiert …`
          : v ? `Version ${v.version} ist verfügbar${v.size ? ` (${fmtSize(v.size)})` : ''}.`
            : u.checked ? `Sendma ist aktuell. Zuletzt geprüft: ${fmtDate(u.checked)}` : 'Noch nicht nach Updates gesucht.';
  const main = u.ready ? `<button class="btn sm primary" data-u="restart">${icon('refresh')}Neu starten</button>`
    : v && u.kind !== 'source' ? `<button class="btn sm primary" data-u="install" ${busy ? 'disabled' : ''}>${icon('download')}${u.kind === 'dmg' ? 'Herunterladen und öffnen' : 'Jetzt aktualisieren'}</button>` : '';
  body.innerHTML = `<div class="card"><h3>${icon('download')}Updates</h3>
      <div class="set-row"><div class="lbl"><b>Installiert: Version ${esc(u.current || S.version)}</b><span>${esc(line)}</span>${u.error ? `<span class="upd-err">${esc(u.error)}</span>` : ''}</div>
        ${u.ready ? '' : `<button class="btn sm" data-u="check" ${busy ? 'disabled' : ''}>${icon('refresh')}Jetzt suchen</button>`}${main}</div>
      ${u.status === 'downloading' ? `<div class="upd-bar"><i style="width:${u.progress}%"></i></div>` : ''}
      ${v?.notes.length ? `<div class="upd-notes"><b>Neu in Version ${esc(v.version)}</b><ul>${v.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
      ${v ? `<p class="small upd-link"><a href="#" data-u="page">Version ${esc(v.version)} bei GitHub ansehen</a></p>` : ''}
      ${v && u.kind === 'dmg' ? '<p class="muted small">Nach dem Öffnen Sendma beenden und in den Programme-Ordner ziehen.</p>' : ''}</div>
    <div class="card"><h3>${icon('settings')}Einstellung</h3>
      <div class="set-row"><div class="lbl"><b>Neue Versionen</b><span>${esc(AUTO_TEXT[u.kind] || '')}</span></div>
        <select class="input" style="width:220px" id="upd-mode">${modes.map(([k, t]) => `<option value="${k}" ${k === mode ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
    <div class="note">${icon('lock', 'icon-sm')} Sendma fragt beim Start und alle 6 Stunden bei GitHub nach, ob es eine neue Version gibt. Dabei werden keine Daten von dir übertragen; GitHub sieht wie bei jedem Aufruf die Internetadresse. Jede Datei wird vor dem Installieren mit der Prüfsumme von GitHub verglichen.</div>`;
  body.querySelector('#upd-mode').onchange = (e) => saveSettings({ updates: e.target.value }).then(() => toast('Gespeichert', { type: 'ok', ms: 1500 })).catch(errToast);
  body.onclick = async (e) => {
    const b = e.target.closest('[data-u]'); if (!b) return;
    e.preventDefault();
    if (b.dataset.u === 'restart') return restartForUpdate();
    if (b.dataset.u === 'page') return api('/open-external', { body: { url: v.page } }).catch(errToast);
    try { await api(b.dataset.u === 'check' ? '/update/check' : '/update/install', { body: {} }); } catch (err) { errToast(err); }
  };
}
