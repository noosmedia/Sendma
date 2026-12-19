// Sendma – Updates: neue Versionen bei GitHub finden, laden, prüfen und installieren
//   exe       Windows: Setup-Datei, wird vom Programmfenster still ausgeführt (desktop/main.cjs)
//   appimage  Linux-AppImage: die Datei wird ersetzt
//   deb       Linux-Paket unter /opt/sendma: Installation mit Passwortabfrage (pkexec)
//   dmg       macOS: laden und öffnen, in den Programme-Ordner zieht man selbst (nicht bei Apple beglaubigt)
//   source    Projektordner: nur Hinweis
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { APP_DIR, CACHE_DIR } from './paths.js';

const REPO = 'noosmedia/Sendma';
const TEST_FEED = process.env.SENDMA_UPDATE_FEED || ''; // nur für den automatischen Update-Test beim Bauen
const FEED = TEST_FEED || `https://api.github.com/repos/${REPO}/releases/latest`;
const DIR = path.join(CACHE_DIR, 'update');
const PENDING = path.join(DIR, 'pending.json'); // Windows: fertig geladene Setup-Datei für den nächsten Start
const ASSETS = {
  exe: /^Sendma-Setup-[\d.]+\.exe$/,
  appimage: /^Sendma-[\d.]+-x86_64\.AppImage$/,
  deb: /^sendma_[\d.]+_amd64\.deb$/,
  dmg: new RegExp(`^Sendma-[\\d.]+-${process.arch}\\.dmg$`),
};

export function newer(a, b) {
  const p = (v) => String(v || '').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

export function detectKind({ dir, platform, env, exists = fs.existsSync }) {
  if (exists(path.join(dir, '.git'))) return 'source';
  if (env.SENDMA_DESKTOP === 'electron') {
    if (platform === 'win32') return 'exe';
    if (platform === 'darwin') return 'dmg';
    if (env.APPIMAGE) return 'appimage';
  }
  return platform === 'linux' && dir === '/opt/sendma' ? 'deb' : 'source';
}

// Neuerungen aus dem Release-Text: die Punkte unter „Neu in dieser Version“
export function releaseNotes(body) {
  const part = String(body || '').replace(/\r/g, '').split(/^## /m).find((s) => s.startsWith('Neu'));
  return part ? part.split('\n').filter((l) => /^[-*] /.test(l)).map((l) => l.slice(2).replace(/\*\*/g, '').trim()) : [];
}

export function readRelease(rel, kind, current) {
  if (!rel || rel.draft || rel.prerelease || !newer(rel.tag_name, current)) return null;
  const version = String(rel.tag_name).replace(/^v/, '');
  if (!/^\d+(\.\d+){1,2}$/.test(version)) return null;
  const out = { version, notes: releaseNotes(rel.body), page: `https://github.com/${REPO}/releases/tag/v${version}`, asset: null };
  if (kind === 'source') return out;
  const a = (rel.assets || []).find((x) => ASSETS[kind].test(x.name));
  if (!a) return null; // für dieses System (noch) keine Datei
  out.asset = { name: a.name, size: a.size, url: a.browser_download_url, sha256: /^sha256:([0-9a-f]{64})$/.exec(a.digest || '')?.[1] || null };
  return out;
}

async function sha256(file) {
  const h = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return h.digest('hex');
}

let ctx = null, kind = 'source', release = null, busy = false;
const st = { status: 'idle', progress: 0, error: '', checked: 0, ready: null };

export function updateState() {
  return {
    kind, current: ctx?.version, pid: process.pid, ...st,
    available: release && { version: release.version, notes: release.notes, page: release.page, size: release.asset?.size || 0 },
  };
}
function set(patch) { Object.assign(st, patch); ctx.emit('update', updateState()); }

const readPending = () => { try { return JSON.parse(fs.readFileSync(PENDING, 'utf8')); } catch { return null; } };

export async function checkUpdate() {
  if (busy || st.ready) return updateState();
  busy = true;
  set({ status: 'checking', error: '' });
  try {
    const r = await fetch(FEED, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Sendma' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`GitHub antwortet mit ${r.status}`);
    release = readRelease(await r.json(), kind, ctx.version);
    set({ status: 'idle', checked: Date.now() });
  } catch (e) {
    set({ status: 'idle', error: `Suche nach Updates nicht möglich: ${e.name === 'TimeoutError' || e.message === 'fetch failed' ? 'GitHub ist nicht erreichbar' : e.message}` });
  } finally { busy = false; }
  return updateState();
}

async function download(target) {
  const a = release.asset;
  if (!a.sha256) throw new Error('Zu dieser Datei gibt es keine Prüfsumme');
  if (!TEST_FEED && !a.url.startsWith(`https://github.com/${REPO}/releases/download/`)) throw new Error('Unerwartete Download-Adresse');
  if (fs.existsSync(target) && await sha256(target) === a.sha256) return; // schon vollständig geladen
  set({ status: 'downloading', progress: 0 });
  const part = `${target}.part`;
  const stop = new AbortController();
  let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(new Error('Verbindung abgebrochen')), 60000); };
  alive();
  try {
    const r = await fetch(a.url, { headers: { 'User-Agent': 'Sendma' }, signal: stop.signal });
    if (!r.ok) throw new Error(`Download nicht möglich (${r.status})`);
    let got = 0;
    const hash = crypto.createHash('sha256');
    const meter = new Transform({ transform(chunk, _enc, cb) {
      alive(); got += chunk.length; hash.update(chunk);
      const p = Math.min(99, Math.floor((got / a.size) * 100));
      if (p !== st.progress) set({ progress: p });
      cb(got > a.size ? new Error('Datei ist größer als angegeben') : null, chunk);
    } });
    await pipeline(Readable.fromWeb(r.body), meter, fs.createWriteStream(part, { mode: 0o600 }), { signal: stop.signal });
    if (hash.digest('hex') !== a.sha256) throw new Error('Die geladene Datei ist beschädigt (Prüfsumme stimmt nicht)');
    fs.renameSync(part, target);
  } catch (e) { fs.rmSync(part, { force: true }); throw stop.signal.aborted ? stop.signal.reason : e; }
  finally { clearTimeout(timer); }
}

function installDeb(file) {
  return new Promise((resolve, reject) => {
    const p = spawn('pkexec', ['apt-get', '-y', '-q', '-o', 'Dpkg::Use-Pty=0', 'install', file], { env: ctx.sessionEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    p.stdout.resume();
    p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    p.on('error', () => reject(new Error(`Installation nicht möglich (pkexec fehlt). Von Hand: sudo apt install ${file}`)));
    p.on('close', (code) => {
      if (code === 0) return resolve();
      if (code === 126 || code === 127) return reject(new Error('Installation abgebrochen: Das Passwort wurde nicht bestätigt'));
      console.error('Update', code, err);
      reject(new Error(/lock|gesperrt|Sperr/i.test(err) ? 'Gerade läuft eine andere Installation. Bitte gleich noch einmal versuchen' : `Installation fehlgeschlagen (${code}). Von Hand: sudo apt install ${file}`));
    });
  });
}

// prepare: nur laden (automatische Updates beim .deb, weil die Installation das Passwort braucht)
export async function installUpdate({ prepare = false, auto = false } = {}) {
  if (busy || st.ready || !release?.asset) return updateState();
  busy = true;
  set({ error: '' });
  try {
    fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
    for (const f of fs.readdirSync(DIR)) if (f !== release.asset.name) fs.rmSync(path.join(DIR, f), { force: true, recursive: true });
    const { version } = release;
    if (kind === 'appimage') {
      // gleicher Dateiname wie bisher, damit Verknüpfungen weiter stimmen
      const own = process.env.APPIMAGE;
      const next = path.join(path.dirname(own), `.${path.basename(own)}.neu`);
      try { fs.accessSync(path.dirname(own), fs.constants.W_OK); } catch { throw new Error(`Der Ordner ${path.dirname(own)} ist schreibgeschützt. Bitte die neue Version von Hand herunterladen`); }
      await download(next);
      set({ status: 'installing' });
      fs.chmodSync(next, 0o755);
      fs.renameSync(next, own);
      set({ status: 'idle', ready: version });
    } else {
      const file = path.join(DIR, release.asset.name);
      await download(file);
      if (kind === 'exe') {
        fs.writeFileSync(PENDING, JSON.stringify({ version, file, sha256: release.asset.sha256, auto }));
        set({ status: 'idle', ready: version });
      } else if (kind === 'deb' && !prepare) {
        set({ status: 'installing' });
        fs.chmodSync(DIR, 0o700);
        await installDeb(file);
        fs.rmSync(file, { force: true });
        set({ status: 'idle', ready: version });
      } else {
        set({ status: 'idle' });
        if (kind === 'dmg') ctx.openExternal(file);
      }
    }
  } catch (e) { console.error('Update', e); set({ status: 'idle', error: e.message }); }
  finally { busy = false; }
  return updateState();
}

async function routine() {
  const mode = ctx.mode();
  if (mode === 'off') return;
  await checkUpdate();
  if (mode !== 'auto' || !release?.asset) return;
  if (kind === 'exe' && readPending()?.tried === release.version) return; // hat schon einmal nicht geklappt: nicht endlos wiederholen
  if (kind === 'exe' || kind === 'appimage') await installUpdate({ auto: true });
  else if (kind === 'deb') await installUpdate({ prepare: true });
}

export function initUpdates(c) {
  ctx = c;
  kind = detectKind({ dir: APP_DIR, platform: process.platform, env: process.env });
  const p = readPending();
  if (p && !newer(p.version, ctx.version)) fs.rmSync(DIR, { recursive: true, force: true });
  if (TEST_FEED) return; // der Test ruft die Schritte selbst auf
  setTimeout(() => routine().catch((e) => console.error('Update', e)), 20000);
  setInterval(() => routine().catch((e) => console.error('Update', e)), 6 * 3600000);
}
export const updateModeChanged = () => { routine().catch((e) => console.error('Update', e)); };
