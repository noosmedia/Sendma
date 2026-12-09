// Sendma – gemeinsamer Zustand
import { api } from './ui.js';

const listeners = new Map();
export const S = { accounts: [], folders: [], counts: {}, settings: {}, colors: [], version: '', loaded: false };

export function on(evt, fn) { if (!listeners.has(evt)) listeners.set(evt, new Set()); listeners.get(evt).add(fn); return () => listeners.get(evt).delete(fn); }
export function fire(evt, data) { for (const fn of listeners.get(evt) || []) { try { fn(data); } catch (e) { console.error(e); } } }

export async function refreshState() {
  const st = await api('/state');
  Object.assign(S, st, { loaded: true });
  applyLook();
  fire('state', S);
  return S;
}

export async function saveSettings(patch) {
  Object.assign(S.settings, patch);
  applyLook();
  fire('settings', S.settings);
  S.settings = await api('/settings', { method: 'PUT', body: patch });
  return S.settings;
}

export function applyLook() {
  const s = S.settings || {};
  const root = document.documentElement;
  root.dataset.theme = s.theme || 'aurora';
  const mode = s.mode === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : (s.mode || 'dark');
  root.dataset.mode = mode;
  root.classList.toggle('no-anim-bg', s.animatedBg === false);
  applyZoom(Number(s.zoom) || 1);
  try {
    localStorage.setItem('sendma.look', JSON.stringify({ theme: s.theme, mode: s.mode, animatedBg: s.animatedBg, collapsed: root.classList.contains('side-collapsed') }));
  } catch {}
}

// Ansichtsgröße: im Sendma-Fenster über den Zoom von WebKit (wie Strg+/- in Chrome), sonst per CSS
export const ZOOM_STEPS = [0.7, 0.8, 0.85, 0.9, 0.95, 1, 1.1, 1.2, 1.3, 1.5];
let lastZoom = null;
function applyZoom(z) {
  if (z === lastZoom) return;
  lastZoom = z;
  const h = window.webkit?.messageHandlers?.sendma;
  if (h) h.postMessage(JSON.stringify({ zoom: z }));
  else document.documentElement.style.zoom = z === 1 ? '' : String(z);
}

export const accountById = (id) => S.accounts.find((a) => a.id === Number(id));
export const folderById = (id) => S.folders.find((f) => f.id === Number(id));
export const SPECIAL = {
  inbox: { name: 'Posteingang', icon: 'inbox' }, sent: { name: 'Gesendet', icon: 'send' }, drafts: { name: 'Entwürfe', icon: 'draft' },
  trash: { name: 'Papierkorb', icon: 'trash' }, junk: { name: 'Spam', icon: 'spam' }, archive: { name: 'Archiv', icon: 'archive' },
};
export function folderName(f) { return f ? (SPECIAL[f.special]?.name || f.name) : ''; }
export function folderIcon(f) { return SPECIAL[f?.special]?.icon || 'folder'; }
export function foldersOf(accountId) { return S.folders.filter((f) => f.account_id === Number(accountId)); }
export function specialFolder(accountId, sp) { return S.folders.find((f) => f.account_id === Number(accountId) && f.special === sp); }

// Ansichten mit Name, Symbol und Farben
export const VIEWS = {
  inbox: { title: 'Posteingang', icon: 'inbox', c: 'inbox', count: 'inbox' },
  unread: { title: 'Ungelesen', icon: 'mail', c: 'unread', count: 'unread' },
  flagged: { title: 'Markiert', icon: 'flag', c: 'flag', count: 'flagged' },
  snoozed: { title: 'Zurückgestellt', icon: 'clock', c: 'snooze', count: 'snoozed', muted: true },
  attachments: { title: 'Mit Anhang', icon: 'paperclip', c: 'att' },
  sent: { title: 'Gesendet', icon: 'send', c: 'sent' },
  // stehen in der Seitenleiste nach „Postausgang“
  archive: { title: 'Archiv', icon: 'archive', c: 'archive', late: true },
  spam: { title: 'Spam', icon: 'spam', c: 'spam', count: 'spam', muted: true, late: true },
  trash: { title: 'Papierkorb', icon: 'trash', c: 'trash', count: 'trash', muted: true, late: true },
};

export function go(hash) { if (location.hash === hash) fire('reroute'); else location.hash = hash; }
