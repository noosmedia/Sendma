// Update-Test mit dem fertigen Programm (läuft beim Bauen bei GitHub):
//   node packaging/update-e2e.mjs <exe|deb|appimage> <Datei der „neuen“ Version> <Programm>
// Spielt GitHub nach, lässt Sendma die Datei laden, prüfen und installieren und wartet auf den Neustart.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const [kind, file, program] = process.argv.slice(2);
const data = fs.readFileSync(file);
const good = crypto.createHash('sha256').update(data).digest('hex');
const names = { exe: 'Sendma-Setup-99.0.0.exe', deb: 'sendma_99.0.0_amd64.deb', appimage: 'Sendma-99.0.0-x86_64.AppImage' };
let digest = '0'.repeat(64); // zuerst eine falsche Prüfsumme
const feed = http.createServer((req, res) => {
  if (req.url === '/file') return res.end(data);
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ tag_name: 'v99.0.0', body: '## Neu in dieser Version\n\n- Testpunkt\n\n## Installieren\n', assets: [{ name: names[kind], size: data.length, digest: `sha256:${digest}`, browser_download_url: `http://127.0.0.1:${feed.address().port}/file` }] }));
});
await new Promise((r) => feed.listen(0, '127.0.0.1', r));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sendma-update-'));
// Windows startet das Programm nach dem Setup ohne unsere Umgebung, darum dort die normalen Ordner
const own = kind === 'exe' ? {} : { SENDMA_CONFIG: path.join(tmp, 'cfg'), SENDMA_CACHE: path.join(tmp, 'cache'), SENDMA_PORT: '19881' };
const cfg = own.SENDMA_CONFIG || path.join(os.homedir(), '.config', 'sendma');
const cache = own.SENDMA_CACHE || path.join(os.homedir(), '.cache', 'sendma');
const base = `http://127.0.0.1:${own.SENDMA_PORT || 7796}/api`;
const marker = kind === 'exe' && path.join(path.dirname(program), 'LICENSES.chromium.html');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (p, method = 'GET') => {
  const r = await fetch(base + p, { method, headers: { Cookie: `sendma_t=${fs.readFileSync(path.join(cfg, 'token'), 'utf8').trim()}`, 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined });
  return r.json();
};
async function until(what, fn, secs) {
  for (const end = Date.now() + secs * 1000; Date.now() < end; await sleep(500)) { try { const v = await fn(); if (v) { console.log('ok:', what); return v; } } catch {} }
  throw new Error(`Zeit abgelaufen: ${what}`);
}
const settled = async () => { const u = await call('/update'); return u.status === 'idle' && (u.error || u.ready) && u; };

let code = 0;
try {
  spawn(program, [], { env: { ...process.env, ...own, SENDMA_UPDATE_FEED: `http://127.0.0.1:${feed.address().port}/latest` }, stdio: 'inherit', detached: true }).unref();
  const before = await until('Sendma läuft', () => call('/update'), 90);
  assert.equal(before.kind, kind);
  await sleep(40000); // Fenster vollständig laden lassen (es löst den Neustart aus)
  if (marker) fs.rmSync(marker);

  const found = await call('/update/check', 'POST');
  assert.equal(found.available?.version, '99.0.0', JSON.stringify(found));
  assert.deepEqual(found.available.notes, ['Testpunkt']);
  await call('/update/install', 'POST');
  const bad = await until('falsche Prüfsumme abgelehnt', settled, 120);
  assert.match(bad.error, /Prüfsumme/); assert.equal(bad.ready, null);

  digest = good;
  await call('/update/check', 'POST');
  await call('/update/install', 'POST');
  const done = await until('Update bereit', settled, 240);
  assert.equal(done.ready, '99.0.0', done.error);
  assert.deepEqual(await call('/update/restart', 'POST'), { ok: true });
  const after = await until('Sendma mit neuem Server neu gestartet', async () => { const u = await call('/update'); return u.pid !== before.pid && u; }, 180);
  if (kind === 'deb') assert.equal(after.current, '99.0.0');
  if (kind === 'appimage') assert.equal(crypto.createHash('sha256').update(fs.readFileSync(program)).digest('hex'), good);
  if (marker) await until('Dateien neu installiert', () => fs.existsSync(marker), 10);
  console.log('Update-Test bestanden:', before.current, '→', after.current);
} catch (e) {
  code = 1; console.error(e);
  try { console.error(await call('/update')); } catch {}
  try { console.error(fs.readFileSync(path.join(cache, 'server.log'), 'utf8').slice(-3000)); } catch {}
}
feed.closeAllConnections(); feed.close();
process.exit(code);
