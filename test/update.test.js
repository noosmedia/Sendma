import test from 'node:test';
import assert from 'node:assert/strict';
import { newer, detectKind, releaseNotes, readRelease } from '../server/update.js';

test('Versionen werden als Zahlen verglichen', () => {
  assert.equal(newer('v1.10.0', '1.9.9'), true);
  assert.equal(newer('1.2.0', '1.2.0'), false);
  assert.equal(newer('1.1.9', '1.2.0'), false);
});

test('Installationsart wird erkannt', () => {
  const k = (dir, platform, env = {}, git = false) => detectKind({ dir, platform, env, exists: () => git });
  assert.equal(k('/home/a/sendma', 'linux', {}, true), 'source');
  assert.equal(k('/opt/sendma', 'linux'), 'deb');
  assert.equal(k('/tmp/.mount/sendma', 'linux', { SENDMA_DESKTOP: 'electron', APPIMAGE: '/x' }), 'appimage');
  assert.equal(k('C:\\Sendma', 'win32', { SENDMA_DESKTOP: 'electron' }), 'exe');
  assert.equal(k('/Applications', 'darwin', { SENDMA_DESKTOP: 'electron' }), 'dmg');
});

test('Release wird nur mit passender, neuerer Datei angeboten', () => {
  const digest = 'sha256:' + 'a'.repeat(64);
  const rel = { tag_name: 'v1.3.0', body: '## Neu in dieser Version\r\n- **Eins**\r\n- Zwei\r\n\r\n## Installieren\r\n- nicht', assets: [{ name: 'sendma_1.3.0_amd64.deb', size: 5, digest, browser_download_url: 'https://x' }] };
  assert.deepEqual(releaseNotes(rel.body), ['Eins', 'Zwei']);
  assert.equal(readRelease(rel, 'deb', '1.2.0').asset.sha256, 'a'.repeat(64));
  assert.equal(readRelease(rel, 'deb', '1.3.0'), null);
  assert.equal(readRelease(rel, 'exe', '1.2.0'), null);
  assert.equal(readRelease({ ...rel, prerelease: true }, 'deb', '1.2.0'), null);
  assert.equal(readRelease(rel, 'source', '1.2.0').asset, null);
});
