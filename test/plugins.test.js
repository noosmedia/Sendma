import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// eigener Konfigurationsordner, bevor paths.js geladen wird
const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'sendma-plg-'));
process.env.SENDMA_CONFIG = cfg;
process.env.SENDMA_CACHE = path.join(cfg, 'cache');
const P = await import('../server/plugins.js');

function writePlugin(id, version, serverCode, extra = {}) {
  const dir = path.join(P.PLUGIN_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'server.mjs'), serverCode);
  fs.writeFileSync(path.join(dir, 'client.js'), 'export function activate() {}');
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ id, name: id.toUpperCase(), version, server: 'server.mjs', client: 'client.js', ...extra }));
}

const code = (v) => `
export function activate(host) { globalThis.plgLog.push('an ${v} ' + host.id + ' ' + host.dataDir); host.emit('hallo', { v: '${v}' }); }
export function deactivate() { globalThis.plgLog.push('aus ${v}'); }
export async function handle(req, res, sub, q, h) { return h.json(res, { v: '${v}', sub, x: q.get('x') }); }
`;

test('Plugins: laden, Anfragen weiterreichen, aktualisieren, defekte überspringen, entfernen', async () => {
  globalThis.plgLog = [];
  const events = [];
  assert.deepEqual(P.list(), []);
  writePlugin('demo', '1.0.0', code('1'));
  writePlugin('kaputt', '1.0.0', 'export function activate() { throw new Error("geht nicht") }');
  fs.mkdirSync(path.join(P.PLUGIN_DIR, '.demo-halbfertig'), { recursive: true });
  await P.initPlugins({ emit: (type, data) => events.push([type, data]) });
  try {
    const list = P.list();
    assert.deepEqual(list.map((p) => p.id).sort(), ['demo', 'kaputt']);
    assert.equal(list.find((p) => p.id === 'kaputt').error, 'geht nicht');
    assert.equal(list.find((p) => p.id === 'kaputt').client, null, 'defektes Plugin bekommt keine Oberfläche');
    assert.equal(list.find((p) => p.id === 'demo').client, 'client.js');
    assert.ok(globalThis.plgLog[0].startsWith('an 1 demo '));
    assert.ok(fs.existsSync(path.join(cfg, 'plugin-data', 'demo')), 'eigener Datenordner');
    assert.deepEqual(events.filter(([t]) => t === 'plugins'), [], 'beim Start keine Änderungsmeldung');
    assert.deepEqual(events.find(([t]) => t === 'plugin'), ['plugin', { id: 'demo', type: 'hallo', data: { v: '1' } }]);

    const out = {};
    const h = { json: (r, d) => Object.assign(out, d), fail: (r, msg, c) => Object.assign(out, { error: msg, code: c }) };
    await P.handle('demo', {}, {}, '/abc', new URLSearchParams('x=1'), h);
    assert.deepEqual(out, { v: '1', sub: '/abc', x: '1' });
    await P.handle('gibtsnicht', {}, {}, '/', new URLSearchParams(), h);
    assert.equal(out.code, 404);

    // Dateien der Oberfläche: nur direkt im Plugin-Ordner
    assert.ok(P.clientFile('demo', 'client.js'));
    assert.equal(P.clientFile('demo', '../demo/client.js'), null);
    assert.equal(P.clientFile('demo', 'server.mjs'), null, 'Server-Teil wird nicht ausgeliefert');
    assert.equal(P.clientFile('kaputt', 'client.js'), null);

    // Update: neue Fassung wird geladen, alte beendet
    await new Promise((r) => setTimeout(r, 20));
    writePlugin('demo', '2.0.0', code('2'));
    await P.rescan();
    assert.ok(globalThis.plgLog.includes('aus 1'));
    assert.ok(globalThis.plgLog.some((l) => l.startsWith('an 2 demo')));
    assert.equal(P.list().find((p) => p.id === 'demo').version, '2.0.0');
    await P.handle('demo', {}, {}, '/', new URLSearchParams(), h);
    assert.equal(out.v, '2');
    assert.ok(events.some(([t]) => t === 'plugins'), 'Oberfläche wird über die Änderung informiert');

    // von außen gelöscht
    fs.rmSync(path.join(P.PLUGIN_DIR, 'kaputt'), { recursive: true });
    await P.rescan();
    assert.deepEqual(P.list().map((p) => p.id), ['demo']);

    // in Sendma entfernt: Ordner und Daten weg
    await P.remove('demo');
    assert.ok(globalThis.plgLog.includes('aus 2'));
    assert.ok(!fs.existsSync(path.join(P.PLUGIN_DIR, 'demo')));
    assert.ok(!fs.existsSync(path.join(cfg, 'plugin-data', 'demo')));
    assert.deepEqual(P.list(), []);
    await assert.rejects(P.remove('../x'));

    // Plugin-Datei hinzufügen (Einstellungen → Plugins → „Plugin hinzufügen …“)
    const b64 = (t) => Buffer.from(t).toString('base64');
    const pkg = (id, v, files) => Buffer.from(JSON.stringify({ format: 'sendma-plugin', formatVersion: 1, id, files }));
    const files = (v) => ({ 'plugin.json': b64(JSON.stringify({ id: 'datei', name: 'Datei', version: v, server: 'server.mjs', client: 'client.js' })), 'server.mjs': b64(code(v)), 'client.js': b64('export function activate() {}'), 'setup.json': b64('{"x":1}') });
    events.length = 0;
    const r1 = await P.install(pkg('datei', '1', files('1')));
    assert.deepEqual(r1, { ok: true, id: 'datei', name: 'Datei', version: '1', error: null });
    assert.ok(globalThis.plgLog.includes('an 1 datei ' + path.join(cfg, 'plugin-data', 'datei')));
    assert.ok(fs.existsSync(path.join(P.PLUGIN_DIR, 'datei', 'setup.json')));
    assert.ok(events.some(([t]) => t === 'plugins'), 'Oberfläche lädt neu');
    fs.writeFileSync(path.join(cfg, 'plugin-data', 'datei', 'config.json'), '{}');
    const r2 = await P.install(pkg('datei', '2', files('2')));
    assert.equal(r2.version, '2');
    assert.ok(fs.existsSync(path.join(cfg, 'plugin-data', 'datei', 'config.json')), 'Daten bleiben beim Ersetzen erhalten');
    await P.handle('datei', {}, {}, '/', new URLSearchParams(), h);
    assert.equal(out.v, '2');
    assert.deepEqual(fs.readdirSync(P.PLUGIN_DIR).filter((n) => n.startsWith('.neu-')), [], 'kein halbfertiger Ordner übrig');
    await assert.rejects(P.install(Buffer.from('kein json')), /keine Plugin-Datei/);
    await assert.rejects(P.install(pkg('../x', '1', files('1'))), /ungültige Kennung/);
    await assert.rejects(P.install(pkg('datei', '3', { ...files('3'), '../boese.js': b64('x') })), /Ungültiger Dateiname/);
    await assert.rejects(P.install(pkg('anders', '1', files('1'))), /passt nicht/);
    assert.equal(P.list().find((p) => p.id === 'datei').version, '2', 'fehlerhafte Datei lässt das vorhandene Plugin unverändert');
    await P.remove('datei');
  } finally {
    await P.stopPlugins();
  }
});
