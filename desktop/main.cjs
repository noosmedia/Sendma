// Sendma – Programmfenster für Windows, macOS und das Linux-AppImage (Electron).
// Gegenstück zu bin/sendma-app.py (Linux, GTK + WebKit): gleiche Fenster, gleiche Nachrichten der Oberfläche.
//   Sendma.exe          Fenster öffnen
//   Sendma.exe --tray   nur das Symbol neben der Uhr (Fenster bei Klick)
//   Sendma.exe --smoke  Starttest: Server starten, Oberfläche laden, Ergebnis in SENDMA_SMOKE_OUT schreiben
'use strict';
const { app, BrowserWindow, Tray, Menu, Notification, dialog, ipcMain, shell, screen, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const PORT = Number(process.env.SENDMA_PORT || 7796);
const URL = `http://127.0.0.1:${PORT}/`;
const APP_DIR = app.isPackaged ? path.join(process.resourcesPath, 'sendma') : path.join(__dirname, '..');
const CONFIG = process.env.SENDMA_CONFIG || path.join(os.homedir(), '.config', 'sendma');
const CACHE = process.env.SENDMA_CACHE || path.join(os.homedir(), '.cache', 'sendma');
const STATE_FILE = path.join(CONFIG, 'window.json');
const TOKEN_FILE = path.join(CONFIG, 'token');
const LOG = path.join(CACHE, 'server.log');
const ICON = path.join(__dirname, 'build', 'icon.png');
const TRAY_ICON = path.join(__dirname, 'build', 'tray.png');
const TRAY_UNREAD = path.join(__dirname, 'build', 'tray-unread.png');
const DEV = process.argv.includes('--dev');
const SMOKE = process.argv.includes('--smoke');
const START_HIDDEN = process.argv.includes('--tray');
const BG = '#07061a';
// Mindestgröße bei Faktor 1 (wie MIN_W/MIN_H in sendma-app.py)
const MIN_W = 1400, MIN_H = 760;

const state = { main: null, tray: null, quitting: false, server: null, settings: { tray: true, closeToTray: true }, geo: {} };

// ---------------------------------------------- Hilfen
function token() {
  try { return fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch { return ''; }
}

async function api(p, method = 'GET', body) {
  const r = await fetch(URL + 'api' + p, {
    method,
    headers: { Cookie: `sendma_t=${token()}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(4000),
  });
  return r.json();
}

async function serverOk() {
  try { const r = await fetch(URL + 'api/ping', { signal: AbortSignal.timeout(2000) }); return r.ok; } catch { return false; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ensureServer() {
  if (await serverOk()) return true;
  const node = app.isPackaged ? path.join(APP_DIR, 'node', process.platform === 'win32' ? 'node.exe' : 'node') : 'node';
  try {
    fs.mkdirSync(CACHE, { recursive: true });
    const log = fs.openSync(LOG, 'a');
    state.server = spawn(node, [path.join(APP_DIR, 'server', 'index.js')], { cwd: APP_DIR, stdio: ['ignore', log, log], windowsHide: true, env: { ...process.env, SENDMA_DESKTOP: 'electron' } });
    state.server.on('error', () => { state.server = null; });
    state.server.on('exit', (code, signal) => { state.server = null; state.serverExit = `Ende mit ${code ?? signal}`; });
  } catch { return false; }
  // der erste Start kann dauern (z. B. Intel-Version auf einem Apple-Chip); ein beendeter Server wird nicht abgewartet
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    if (await serverOk()) { state.serverMs = Date.now() - t0; return true; }
    if (!state.server) return serverOk();
    await sleep(200);
  }
  return false;
}

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; }
}

function saveState(patch) {
  const st = { ...loadState(), ...patch }; // andere Einträge (z. B. Schreibfenster) behalten
  try {
    fs.mkdirSync(CONFIG, { recursive: true });
    fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(st));
    fs.renameSync(STATE_FILE + '.tmp', STATE_FILE);
  } catch {}
}

function windowZoom(settings) {
  const z = Number(settings?.zoom);
  return z >= 0.5 && z <= 2 ? z : 0.9; // wie DEFAULT_ZOOM in public/js/zoom.js
}

function onScreen(b) {
  const cx = b.x + Math.floor(b.width / 2), cy = b.y + 40;
  return screen.getAllDisplays().some(({ bounds: g }) => cx >= g.x && cx < g.x + g.width && cy >= g.y && cy < g.y + g.height);
}

function minSize(z) {
  let w = Math.round(MIN_W * z), h = Math.round(MIN_H * z);
  for (const d of screen.getAllDisplays()) { w = Math.min(w, d.workArea.width - 40); h = Math.min(h, d.workArea.height - 40); }
  return [Math.max(w, 800), Math.max(h, 560)];
}

async function refreshSettings() {
  try { state.settings = await api('/settings'); } catch {}
}

function openExternal(url) {
  if (/^(https?:|mailto:)/i.test(url || '')) shell.openExternal(url).catch(() => {});
}

const internal = (url) => /^(about:|data:|blob:)/.test(url) || url.startsWith(`http://127.0.0.1:${PORT}`);

function notify(title, body) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: ICON });
  n.on('click', showWindow);
  n.show();
}

// ---------------------------------------------- Gemeinsames für alle Fenster
// Ansichtsgröße über den Fenster-Zoom (wie set_zoom_level unter Linux). Chromium teilt den Zoom
// über alle Fenster derselben Adresse; das PDF-Fenster braucht Zoom 1 und läuft darum in einem
// eigenen Speicherbereich (partition) – CSS-Zoom füllt die Fensterhöhe nicht (gemessen 13.12.2026).
function applyZoom(win, z) {
  if (win.sendmaFixedZoom) return;
  win.sendmaZoom = z;
  win.webContents.setZoomFactor(z);
}

const VIEWER_PARTITION = 'sendma-viewer';

function makeWindow({ title, bounds, minimum, fixedZoom = false, show = true }) {
  const win = new BrowserWindow({
    title, ...bounds, minWidth: minimum[0], minHeight: minimum[1], show, icon: ICON, backgroundColor: BG, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, plugins: true, devTools: DEV,
      ...(fixedZoom ? { partition: VIEWER_PARTITION } : {}) },
  });
  win.sendmaFixedZoom = fixedZoom;
  win.sendmaZoom = fixedZoom ? 1 : windowZoom(state.settings);
  const wc = win.webContents;
  wc.on('did-finish-load', () => wc.setZoomFactor(win.sendmaZoom));
  // Links aus E-Mails im normalen Browser öffnen, keine neuen Sendma-Fenster
  wc.setWindowOpenHandler(({ url }) => { if (url && !url.startsWith('about:')) openExternal(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => { if (!internal(url)) { e.preventDefault(); openExternal(url); } });
  wc.on('will-frame-navigate', (e) => { if (!e.isMainFrame && !internal(e.url)) { e.preventDefault(); openExternal(e.url); } });
  // Strg + Mausrad: zurück auf die eingestellte Ansichtsgröße – die stellt Sendma selbst ein
  wc.on('zoom-changed', () => setImmediate(() => wc.setZoomFactor(win.sendmaZoom)));
  wc.on('page-title-updated', (e, t) => { e.preventDefault(); win.setTitle(t || title); });
  return win;
}

function placeNear(saved, size) {
  const b = { width: saved.width || size[0], height: saved.height || size[1] };
  if (saved.x != null && saved.y != null && onScreen({ ...b, x: saved.x, y: saved.y })) return { ...b, x: saved.x, y: saved.y };
  const m = state.main;
  if (m && m.isVisible()) {
    const mb = m.getBounds();
    return { ...b, x: mb.x + Math.max(0, Math.floor((mb.width - b.width) / 2)), y: mb.y + Math.max(0, Math.floor((mb.height - b.height) / 2)) };
  }
  return b; // mittig
}

// ---------------------------------------------- Hauptfenster
async function buildMain(serverReady) {
  const st = loadState();
  const z = windowZoom(state.settings);
  const min = minSize(z);
  const b = { width: Math.max(min[0], st.width || 1440), height: Math.max(min[1], st.height || 920) };
  if (st.x != null && st.y != null && onScreen({ ...b, x: st.x, y: st.y })) Object.assign(b, { x: st.x, y: st.y });
  const win = makeWindow({ title: 'Sendma', bounds: b, minimum: min, show: false });
  state.main = win;
  state.geo = { trayHint: !!st.trayHint };
  if (st.maximized) win.maximize();

  const saveGeo = () => {
    if (win.isDestroyed()) return;
    const nb = win.getNormalBounds();
    saveState({ width: nb.width, height: nb.height, x: nb.x, y: nb.y, maximized: win.isMaximized(), trayHint: state.geo.trayHint });
  };
  state.saveMainGeo = saveGeo;

  win.on('close', async (e) => {
    saveGeo();
    if (state.quitting) return;
    if (state.tray && state.settings.tray !== false && state.settings.closeToTray !== false) {
      e.preventDefault();
      win.hide(); // nur verstecken – Sendma bleibt neben der Uhr
      if (!state.geo.trayHint) {
        state.geo.trayHint = true;
        saveGeo();
        notify('Sendma läuft im Hintergrund weiter', 'Über das Symbol neben der Uhr öffnest du Sendma wieder. Ganz beenden: Rechtsklick auf das Symbol → Beenden.');
      }
      return;
    }
    quitAll(); // kein Symbol neben der Uhr → Schließen beendet Sendma
  });
  win.on('closed', () => { state.main = null; });

  if (serverReady || await ensureServer()) {
    const t = token(); // Zugangsschlüssel → Server setzt ein Cookie, das alle Fenster teilen
    win.loadURL(URL + (t ? '?t=' + encodeURIComponent(t) : ''));
  } else {
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
      `<body style="background:${BG};color:#f4f2ff;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0">` +
      `<div style="text-align:center"><h2>Der Sendma-Server konnte nicht gestartet werden.</h2><p>Protokoll: ${LOG}</p></div></body>`));
  }
  return win;
}

function showWindow() {
  if (!state.main) { buildMain(true).then((w) => w.once('ready-to-show', () => w.show())); return; }
  if (state.main.isMinimized()) state.main.restore();
  state.main.show();
  state.main.focus();
}

// ---------------------------------------------- Schreibfenster
function openCompose(key) {
  const z = windowZoom(state.settings);
  const saved = loadState().compose || {};
  const win = makeWindow({ title: 'Neue E-Mail', bounds: placeNear(saved, [Math.round(900 * z), Math.round(820 * z)]), minimum: [Math.round(620 * z), Math.round(520 * z)] });
  win.sendmaKind = 'compose';
  let allowClose = false;
  const close = () => {
    if (win.isDestroyed()) return;
    const nb = win.getNormalBounds();
    saveState({ compose: { width: nb.width, height: nb.height, x: nb.x, y: nb.y } });
    allowClose = true;
    win.close();
  };
  win.sendmaClose = close;
  // Fenster-X: erst die Abfrage im Schreibfenster (Weiter bearbeiten / Verwerfen / Als Entwurf speichern)
  win.on('close', (e) => {
    if (allowClose || state.quitting) return;
    e.preventDefault();
    win.webContents.executeJavaScript("typeof window.sendmaRequestClose === 'function' ? (window.sendmaRequestClose(), true) : false")
      .then((asked) => { if (!asked) close(); }, close);
  });
  win.loadURL(URL + '?compose=' + encodeURIComponent(key));
}

// ---------------------------------------------- Zusatzfenster (PDF-Anhang, einzelne E-Mail)
function openChild(query, title, geoKey, size, fixedZoom) {
  const z = windowZoom(state.settings);
  const saved = loadState()[geoKey] || {};
  const win = makeWindow({ title, bounds: placeNear(saved, [Math.round(size[0] * z), Math.round(size[1] * z)]), minimum: [Math.round(480 * z), Math.round(400 * z)], fixedZoom });
  win.sendmaKind = 'child';
  const keep = () => {
    if (win.isDestroyed() || win.isMaximized()) return;
    const nb = win.getNormalBounds();
    saveState({ [geoKey]: { width: nb.width, height: nb.height, x: nb.x, y: nb.y } });
  };
  win.on('close', keep);
  win.sendmaClose = () => win.close();
  const load = () => win.loadURL(URL + '?' + query);
  if (!fixedZoom) return load();
  // eigener Speicherbereich → Zugangs-Cookie dort setzen (der Server leitet ?t= auf / um und verliert die Angaben)
  win.webContents.session.cookies.set({ url: URL, name: 'sendma_t', value: token(), httpOnly: true, sameSite: 'strict', path: '/' })
    .then(load, load);
}

function openView(query, title) {
  const q = new URLSearchParams(query);
  const params = new URLSearchParams();
  for (const k of ['m', 'p', 'n', 's', 't']) if (q.has(k)) params.set(k, q.get(k)); // nur bekannte Felder
  if (!/^\d+$/.test(params.get('m') || '')) return;
  openChild('view=1&' + params.toString(), title, 'viewer', [1000, 900], true);
}

function openMail(mid) {
  const id = Number(mid);
  if (Number.isInteger(id)) openChild(`mailwin=${id}`, 'E-Mail', 'mailwin', [1000, 900], false);
}

// ---------------------------------------------- Speichern-Dialog für Anhänge
async function saveAttachmentAs(win, info) {
  const mid = Number(info?.m);
  if (!Number.isInteger(mid)) return;
  const part = String(info.p || '');
  const name = path.basename(String(info.n || 'Anhang').replace(/\0/g, '')) || 'Anhang';
  let folder = loadState().saveDir;
  if (!folder || !fs.existsSync(folder)) folder = app.getPath('downloads');
  const { canceled, filePath } = await dialog.showSaveDialog(win, { title: 'Anhang speichern', defaultPath: path.join(folder, name), buttonLabel: 'Speichern' });
  if (canceled || !filePath) return;
  let result = { name: path.basename(filePath), path: filePath };
  try {
    const r = await fetch(`${URL}api/messages/${mid}/attachment/${encodeURIComponent(part)}?download=1`, { headers: { Cookie: `sendma_t=${token()}` }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error('Server antwortet mit ' + r.status);
    fs.writeFileSync(filePath, Buffer.from(await r.arrayBuffer()));
    saveState({ saveDir: path.dirname(filePath) });
  } catch (e) { result = { error: e.message }; }
  if (!win.isDestroyed()) win.webContents.executeJavaScript(`window.sendmaSaved && window.sendmaSaved(${JSON.stringify(result)})`).catch(() => {});
}

// ---------------------------------------------- Nachrichten der Oberfläche
ipcMain.on('sendma', (e, raw) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return;
  let data;
  try { data = JSON.parse(raw); } catch { return; }
  if (data.composeWindow) return openCompose(String(data.composeWindow));
  if (data.viewWindow) return openView(String(data.viewWindow), String(data.title || 'Anhang'));
  if (data.mailWindow) return openMail(data.mailWindow);
  if (data.saveAs) return void saveAttachmentAs(win, data.saveAs);
  if (data.closeWindow) { if (win !== state.main && win.sendmaClose) win.sendmaClose(); return; }
  if ('toMain' in data) {
    if (state.main) state.main.webContents.executeJavaScript(`window.sendmaFromCompose && window.sendmaFromCompose(${JSON.stringify(data.toMain)})`).catch(() => {});
    return;
  }
  if ('zoom' in data) {
    const z = windowZoom(data);
    applyZoom(win, z);
    if (win === state.main) {
      state.settings.zoom = z;
      const [w, h] = minSize(z);
      win.setMinimumSize(w, h);
    }
  }
});

// ---------------------------------------------- Hinweise vom Server (neue Mails, Erinnerungen)
function listenEvents() {
  const req = http.get(URL + 'api/events', { headers: { Cookie: `sendma_t=${token()}` } }, (res) => {
    let buf = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const type = block.match(/^event: (.*)$/m)?.[1];
        const json = block.match(/^data: (.*)$/m)?.[1];
        if (type === 'updateRestart') restartForUpdate();
        if (type === 'desktopNotify' && json) { try { const d = JSON.parse(json); notify(d.title || 'Sendma', d.body || ''); } catch {} }
      }
    });
    res.on('end', () => setTimeout(listenEvents, 3000));
  });
  req.on('error', () => setTimeout(listenEvents, 3000));
}

// ---------------------------------------------- Symbol neben der Uhr
// macOS: Menüleisten-Symbole sind 18 pt hoch
function trayImage(file) {
  const img = nativeImage.createFromPath(file);
  return process.platform === 'darwin' ? img.resize({ width: 18, height: 18 }) : img;
}

// Autostart: Windows und macOS über Electron, AppImage über ~/.config/autostart
function setAutostart(on) {
  if (process.platform === 'win32' || process.platform === 'darwin') {
    app.setLoginItemSettings({ openAtLogin: on, args: ['--tray'] });
    return;
  }
  if (!process.env.APPIMAGE) return;
  const f = path.join(os.homedir(), '.config', 'autostart', 'sendma-tray.desktop');
  try {
    if (on) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, `[Desktop Entry]\nType=Application\nName=Sendma\nComment=E-Mail-Programm im Hintergrund\nExec="${process.env.APPIMAGE}" --tray\nIcon=sendma\nX-GNOME-Autostart-enabled=true\nX-GNOME-Autostart-Delay=15\n`);
    } else fs.rmSync(f, { force: true });
  } catch {}
}

function buildTray() {
  const tray = new Tray(trayImage(TRAY_ICON));
  tray.setToolTip('Sendma');
  const last = { unread: null, autostart: null, tray: null, status: 'Sendma' };
  const menu = () => Menu.buildFromTemplate([
    { label: last.status, enabled: false },
    { type: 'separator' },
    { label: 'Sendma öffnen', click: showWindow },
    { label: 'Neue E-Mail', click: newMail },
    { label: 'Alle Konten abrufen', click: () => api('/sync', 'POST', {}).catch(() => {}) },
    { type: 'separator' },
    { label: 'Beenden', click: quitAll },
  ]);
  tray.setContextMenu(menu());
  tray.on('click', showWindow);
  state.tray = tray;

  const refresh = async () => {
    await refreshSettings();
    const on = state.settings.tray !== false;
    if (on !== last.tray) {
      last.tray = on;
      // Symbol ausgeschaltet und Fenster versteckt → Fenster zeigen, sonst wäre Sendma unerreichbar
      if (!on && (!state.main || !state.main.isVisible())) showWindow();
    }
    const auto = !!state.settings.trayAutostart;
    if (auto !== last.autostart) {
      last.autostart = auto;
      setAutostart(auto);
    }
    let n = null;
    try { n = Number((await api('/state')).counts?.inbox || 0); } catch {}
    if (n !== null && n !== last.unread) {
      last.unread = n;
      tray.setImage(trayImage(n ? TRAY_UNREAD : TRAY_ICON));
      tray.setToolTip(n ? `Sendma – ${n} ungelesen` : 'Sendma');
      last.status = n ? `${n} ungelesene E-Mail${n !== 1 ? 's' : ''} im Posteingang` : 'Keine ungelesenen E-Mails';
      tray.setContextMenu(menu());
    }
  };
  setTimeout(refresh, 1000);
  setInterval(refresh, 10000);
}

function newMail() {
  const fresh = !state.main;
  showWindow();
  setTimeout(() => state.main?.webContents.executeJavaScript("document.getElementById('compose-btn')?.click()").catch(() => {}), fresh ? 1800 : 50);
}

function quitAll() {
  state.quitting = true;
  state.saveMainGeo?.();
  app.quit();
}

// ---------------------------------------------- Updates (Laden und Prüfen: server/update.js)
const PENDING = path.join(CACHE, 'update', 'pending.json');

// Windows: die geprüfte Setup-Datei still ausführen; sie beendet Sendma und startet es danach wieder
function runSetup(onlyAuto) {
  let p;
  try { p = JSON.parse(fs.readFileSync(PENDING, 'utf8')); } catch { return false; }
  const num = (v) => String(v).split('.').reduce((n, x) => n * 10000 + (parseInt(x, 10) || 0), 0);
  // automatisch nur ein Versuch je Version, sonst würde ein fehlschlagendes Update jeden Start blockieren
  if (num(p.version) <= num(app.getVersion()) || (onlyAuto && (!p.auto || p.tried))) return false;
  try {
    const sum = crypto.createHash('sha256').update(fs.readFileSync(p.file)).digest('hex');
    if (sum !== p.sha256) return false;
    fs.writeFileSync(PENDING, JSON.stringify({ ...p, tried: p.version }));
    spawn(p.file, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
    return true;
  } catch { return false; }
}

function restartForUpdate() {
  if (state.quitting) return;
  if (process.platform === 'win32') { if (runSetup(false)) quitAll(); return; }
  if (!process.env.APPIMAGE) return;
  // warten, bis Fenster und Server beendet sind, dann die ersetzte Datei starten
  const env = { ...process.env };
  for (const k of ['APPDIR', 'ARGV0', 'OWD', 'APPIMAGE']) delete env[k];
  const pids = [process.pid, state.server?.pid].filter(Boolean).map(String);
  spawn('/bin/sh', ['-c', 'f="$1"; shift; for p in "$@"; do while kill -0 "$p" 2>/dev/null; do sleep 0.2; done; done; sleep 0.5; exec "$f"', 'sendma', process.env.APPIMAGE, ...pids], { cwd: os.homedir(), detached: true, stdio: 'ignore', env }).unref();
  quitAll();
}

// ---------------------------------------------- Starttest (für die automatische Prüfung bei GitHub)
async function smokeTest() {
  const out = process.env.SENDMA_SMOKE_OUT;
  let result;
  try {
    const ok = await ensureServer();
    if (!ok) throw new Error(`Server startet nicht (${state.serverExit || 'läuft noch, antwortet nicht'})`);
    const win = await buildMain(true);
    await new Promise((res, rej) => { win.webContents.once('did-finish-load', res); win.webContents.once('did-fail-load', (_e, c, d) => rej(new Error(d))); });
    await sleep(3000);
    result = await win.webContents.executeJavaScript(`({ title: document.title, view: !!document.querySelector('#view'), bridge: !!window.webkit?.messageHandlers?.sendma, side: document.querySelectorAll('.nav-item, .nav-sec').length })`);
    result.ok = result.view && result.bridge;
    result.serverMs = state.serverMs;
  } catch (e) { result = { ok: false, error: e.message }; }
  if (out) fs.writeFileSync(out, JSON.stringify(result));
  state.quitting = true;
  if (state.server) try { state.server.kill(); } catch {} // app.exit überspringt will-quit
  app.exit(result.ok ? 0 : 1);
}

// ---------------------------------------------- Start
if (!app.requestSingleInstanceLock()) {
  app.quit(); // Sendma läuft schon → das vorhandene Fenster wird nach vorne geholt
} else {
  app.on('second-instance', (_e, argv) => { if (!argv.includes('--tray')) showWindow(); });
  app.setAppUserModelId('de.noosmedia.sendma');
  if (process.platform === 'darwin') {
    // macOS: ohne Bearbeiten-Menü gehen Cmd+C/V/X/A nicht; Zoom behandelt weiter die Oberfläche
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' },
      { role: 'windowMenu' },
    ]));
    app.on('activate', () => { if (state.started) showWindow(); }); // Klick aufs Dock-Symbol (nicht schon beim Start)
  } else {
    Menu.setApplicationMenu(null); // kein Menü: Strg+Plus/Minus, F5 usw. behandelt die Oberfläche selbst
  }
  app.whenReady().then(async () => {
    if (SMOKE) return smokeTest();
    if (process.platform === 'win32' && runSetup(true)) return quitAll();
    const ready = await ensureServer();
    await refreshSettings();
    buildTray();
    listenEvents();
    const win = await buildMain(ready);
    state.started = true;
    if (!(START_HIDDEN && state.settings.tray !== false)) win.once('ready-to-show', () => win.show());
  });
  app.on('window-all-closed', () => {}); // weiterlaufen neben der Uhr
  app.on('before-quit', () => { state.quitting = true; });
  app.on('will-quit', () => { if (state.server) try { state.server.kill(); } catch {} });
  // Abmelden/Herunterfahren unter Linux und macOS schickt SIGTERM: sauber beenden, Server mitnehmen
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, quitAll);
}
