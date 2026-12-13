// Sendma – Plugins in der Oberfläche
// Lädt client.js/style.css installierter Plugins und gibt ihnen definierte Stellen zum Andocken:
// eigener Bereich in der Seitenleiste, eigene Ansichten unter #/p/<id>/…, Einträge im
// Rechtsklick-Menü der Mail-Liste, Ereignisse vom eigenen Server-Teil.
import * as ui from './ui.js';
import { S, on, fire, go, folderById, accountById, foldersOf, folderName, folderIcon, saveSettings } from './store.js';
import { openCompose } from './compose.js';
import { mountIframe } from './reader.js';
import { highlight as markTerms } from './highlight.js';

const views = new Map(); // id → { render, navigate, destroy, onKey }
const sidebars = new Map(); // id → render(el)
const actions = new Map(); // id → (ctx) → Menüeinträge
const listeners = new Map(); // id → (type, data) → void
export let plugins = [];

function makeApp(p, highlight) {
  return {
    id: p.id,
    version: p.version,
    ui,
    // saveSettings: Plugins mit eigener E-Mail-Liste nutzen dieselben Listen-Einstellungen wie Sendma
    store: { S, on, fire, go, folderById, accountById, foldersOf, folderName, folderIcon, saveSettings },
    // Aufruf des eigenen Server-Teils: /api/plugins/<id>/…
    call: (path, opts) => ui.api(`/plugins/${p.id}${path}`, opts),
    url: (path) => `/api/plugins/${p.id}${path}`,
    openCompose,
    // E-Mail-Inhalt so anzeigen wie Sendma selbst (geschützter Rahmen, Links, Kontextmenü)
    mountMailFrame: (card, html, allowRemote) => mountIframe(card, { html }, allowRemote),
    // Suchwörter farbig markieren wie bei der eigenen Suche (auch im Mail-Rahmen, nach dem Laden)
    markTerms: (root, terms) => markTerms(root, terms),
    registerIcon: ui.registerIcon,
    registerView: (mod) => views.set(p.id, mod),
    addSidebar: (render) => { sidebars.set(p.id, render); renderPluginSidebar(); },
    addMessageActions: (fn) => actions.set(p.id, fn),
    onEvent: (fn) => listeners.set(p.id, fn),
    highlight,
  };
}

export async function loadPlugins(highlight) {
  try { plugins = await ui.api('/plugins'); } catch { plugins = []; }
  for (const p of plugins) {
    if (p.style) document.head.appendChild(ui.h(`<link rel="stylesheet" href="/plugins/${p.id}/${p.style}?v=${encodeURIComponent(p.version)}">`));
    if (!p.client) continue;
    try {
      const mod = await import(`/plugins/${p.id}/${p.client}?v=${encodeURIComponent(p.version)}`);
      await mod.activate?.(makeApp(p, highlight));
    } catch (e) {
      console.error(`Plugin ${p.id}`, e);
      p.error = e.message;
    }
  }
}

export const pluginView = (id) => views.get(id) || null;

// Seitenleiste: jedes Plugin bekommt einen eigenen Bereich, den Sendma selbst nie überschreibt
export function renderPluginSidebar() {
  const root = document.getElementById('nav-plugins');
  if (!root) return;
  for (const [id, render] of sidebars) {
    let el = root.querySelector(`[data-plugin="${id}"]`);
    if (!el) { el = document.createElement('div'); el.dataset.plugin = id; root.appendChild(el); }
    try { render(el); } catch (e) { console.error(`Plugin ${id}`, e); }
  }
}

// Zusätzliche Einträge für das Rechtsklick-Menü der Mail-Liste
export function messageActionItems(ctx) {
  const out = [];
  for (const [id, fn] of actions) {
    try { out.push(...(fn(ctx) || []).filter(Boolean)); } catch (e) { console.error(`Plugin ${id}`, e); }
  }
  return out;
}

export function pluginEvent(d) {
  const fn = listeners.get(d.id);
  if (fn) { try { fn(d.type, d.data); } catch (e) { console.error(`Plugin ${d.id}`, e); } }
}
