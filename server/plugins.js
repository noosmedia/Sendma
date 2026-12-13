// Sendma – Plugins
// Ein Plugin ist ein Ordner in ~/.config/sendma/plugins/<id> mit plugin.json und optional
// server.mjs (läuft im Sendma-Server), client.js und style.css (laufen in der Oberfläche).
// Ohne Plugins ist Sendma unverändert. Plugins fügt der Nutzer selbst hinzu: unter Einstellungen →
// Plugins wählt er eine Plugin-Datei (z. B. die, die MailVault speichert) und entfernt sie dort auch
// wieder. Andere Programme schreiben nichts in diesen Ordner. Ein fehlerhaftes Plugin wird übersprungen.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONFIG_DIR } from './paths.js';

export const PLUGIN_DIR = process.env.SENDMA_PLUGINS || path.join(CONFIG_DIR, 'plugins');
export const PLUGIN_DATA_DIR = path.join(path.dirname(PLUGIN_DIR), 'plugin-data');
const ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
const FILE = /^[A-Za-z0-9._-]+$/;

const loaded = new Map(); // id → { meta, dir, stamp, mod, error }
let base = null;
let scanning = null;
let watcher = null;
let poll = null;
let initial = null;
// Die Oberfläche fragt erst nach den Plugins, wenn der erste Abgleich fertig ist
export const pluginsReady = () => initial || Promise.resolve();
let started = false; // beim Start nicht „geändert“ melden – die Oberfläche lädt die Plugins dann ohnehin

function readMeta(dir, id) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
  if (meta.id !== id) throw new Error('plugin.json passt nicht zum Ordnernamen');
  for (const k of ['server', 'client', 'style']) if (meta[k] !== undefined && !FILE.test(String(meta[k]))) throw new Error(`Ungültige Angabe „${k}“`);
  return { id, name: String(meta.name || id), version: String(meta.version || ''), description: String(meta.description || ''), server: meta.server, client: meta.client, style: meta.style };
}

function stampOf(dir) {
  const st = fs.statSync(path.join(dir, 'plugin.json'));
  return `${st.ino}:${st.mtimeMs}:${st.size}`;
}

function hostFor(id, dir) {
  const dataDir = path.join(PLUGIN_DATA_DIR, id);
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  return {
    ...base,
    id,
    dir,
    dataDir,
    log: (...a) => console.log(new Date().toISOString(), `[Plugin ${id}]`, ...a),
    emit: (type, data) => base.emit('plugin', { id, type, data: data ?? null }),
  };
}

async function unload(id) {
  const p = loaded.get(id);
  loaded.delete(id);
  try { await p?.mod?.deactivate?.(); } catch (e) { console.error(`Plugin ${id}: Beenden fehlgeschlagen`, e.message); }
}

async function load(id, dir) {
  const entry = { meta: null, dir, stamp: '', mod: null, error: null };
  try {
    entry.stamp = stampOf(dir);
    entry.meta = readMeta(dir, id);
    if (entry.meta.server) {
      // ?v=… lädt nach einem Update die neue Fassung statt der zwischengespeicherten
      entry.mod = await import(`${pathToFileURL(path.join(dir, entry.meta.server)).href}?v=${encodeURIComponent(entry.stamp)}`);
      await entry.mod.activate?.(hostFor(id, dir));
    }
    console.log(`${new Date().toISOString()} Plugin ${entry.meta.name} ${entry.meta.version} geladen`);
  } catch (e) {
    entry.error = e.message || String(e);
    console.error(`Plugin ${id} konnte nicht geladen werden:`, entry.error);
  }
  loaded.set(id, entry);
}

// Plugin-Ordner abgleichen: neue laden, geänderte neu laden, entfernte beenden.
export function rescan() {
  if (scanning) return scanning.then(() => rescan());
  scanning = (async () => {
    let changed = false;
    const found = new Map();
    try {
      for (const d of fs.readdirSync(PLUGIN_DIR, { withFileTypes: true })) {
        if (!d.isDirectory() || d.name.startsWith('.') || !ID.test(d.name)) continue;
        const dir = path.join(PLUGIN_DIR, d.name);
        if (fs.existsSync(path.join(dir, 'plugin.json'))) found.set(d.name, dir);
      }
    } catch { /* noch kein Plugin-Ordner */ }
    for (const id of [...loaded.keys()]) if (!found.has(id)) { await unload(id); changed = true; }
    for (const [id, dir] of found) {
      const cur = loaded.get(id);
      let stamp = '';
      try { stamp = stampOf(dir); } catch { continue; }
      if (cur && cur.stamp === stamp) continue;
      if (cur) await unload(id);
      await load(id, dir);
      changed = true;
    }
    if (changed && started) base.emit('plugins', { list: list() });
  })().finally(() => { scanning = null; });
  return scanning;
}

function watch() {
  try { fs.mkdirSync(PLUGIN_DIR, { recursive: true, mode: 0o700 }); } catch {}
  let t = null;
  try {
    watcher = fs.watch(PLUGIN_DIR, () => { clearTimeout(t); t = setTimeout(() => rescan().catch(() => {}), 800); });
    watcher.on('error', () => {});
  } catch { /* ohne Überwachung bleibt die regelmäßige Prüfung */ }
  // Updates innerhalb eines Plugin-Ordners meldet fs.watch nicht immer
  poll = setInterval(() => rescan().catch(() => {}), 15000);
}

export async function initPlugins(hostBase) {
  base = hostBase;
  initial = rescan();
  await initial;
  started = true;
  watch();
}

export async function stopPlugins() {
  clearInterval(poll);
  try { watcher?.close(); } catch {}
  for (const id of [...loaded.keys()]) await unload(id);
}

export function list() {
  return [...loaded.entries()].map(([id, p]) => ({
    id, name: p.meta?.name || id, version: p.meta?.version || '', description: p.meta?.description || '',
    client: p.meta?.client && !p.error ? p.meta.client : null, style: p.meta?.style && !p.error ? p.meta.style : null, error: p.error,
  }));
}

// Anfrage an /api/plugins/<id>/… an das Plugin weiterreichen
export async function handle(id, req, res, sub, q, helpers) {
  const p = loaded.get(id);
  if (!p?.mod?.handle) return helpers.fail(res, 'Dieses Plugin ist nicht installiert', 404);
  return p.mod.handle(req, res, sub || '/', q, helpers);
}

// Datei der Oberfläche eines Plugins (client.js, style.css …); nur Dateien direkt im Plugin-Ordner
export function clientFile(id, name) {
  const p = loaded.get(id);
  if (!p || p.error || !FILE.test(name) || !['.js', '.css', '.svg', '.png', '.woff2'].includes(path.extname(name))) return null;
  const f = path.join(p.dir, name);
  return fs.existsSync(f) ? f : null;
}

// Plugin entfernen (Einstellungen → Plugins); seine Daten werden mit gelöscht
export async function remove(id) {
  if (!ID.test(id)) throw new Error('Ungültiges Plugin');
  await unload(id);
  fs.rmSync(path.join(PLUGIN_DIR, id), { recursive: true, force: true });
  fs.rmSync(path.join(PLUGIN_DATA_DIR, id), { recursive: true, force: true });
  base?.emit('plugins', { list: list() });
}

// Plugin-Datei hinzufügen (Einstellungen → Plugins → „Plugin hinzufügen …“). Die Datei ist JSON:
// { format: 'sendma-plugin', formatVersion: 1, id, files: { Dateiname: base64 } }. Ein schon
// vorhandenes Plugin mit derselben Kennung wird ersetzt, seine Daten bleiben erhalten.
export async function install(buf) {
  let pkg;
  try { pkg = JSON.parse(buf.toString('utf8')); } catch { throw new Error('Das ist keine Plugin-Datei'); }
  if (pkg?.format !== 'sendma-plugin' || pkg.formatVersion !== 1 || typeof pkg.files !== 'object' || !pkg.files) throw new Error('Das ist keine Plugin-Datei für Sendma');
  const id = String(pkg.id || '');
  if (!ID.test(id)) throw new Error('Die Plugin-Datei hat eine ungültige Kennung');
  const files = Object.entries(pkg.files);
  if (!files.some(([n]) => n === 'plugin.json')) throw new Error('In der Plugin-Datei fehlt plugin.json');
  fs.mkdirSync(PLUGIN_DIR, { recursive: true, mode: 0o700 });
  const tmp = path.join(PLUGIN_DIR, `.neu-${id}-${process.pid}-${Date.now()}`);
  fs.mkdirSync(tmp, { mode: 0o700 });
  try {
    for (const [name, data] of files) {
      if (!FILE.test(name) || name.startsWith('.') || typeof data !== 'string') throw new Error(`Ungültiger Dateiname in der Plugin-Datei: ${name}`);
      fs.writeFileSync(path.join(tmp, name), Buffer.from(data, 'base64'), { mode: 0o600 });
    }
    const meta = readMeta(tmp, id);
    const dir = path.join(PLUGIN_DIR, id);
    if (scanning) await scanning.catch(() => {});
    await unload(id);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(tmp, dir);
    await rescan();
    if (!started) base?.emit('plugins', { list: list() });
    const p = loaded.get(id);
    return { ok: true, id, name: meta.name, version: meta.version, error: p?.error || null };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
