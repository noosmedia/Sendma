// Passwörter verschlüsselt ablegen (AES-256-GCM). Der Schlüssel liegt in einer Datei,
// die nur der Benutzer lesen darf (~/.config/sendma/secret.key, Rechte 600).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { KEY_FILE, TOKEN_FILE } from './paths.js';

function readOrCreate(file, bytes) {
  try {
    const b = fs.readFileSync(file);
    if (b.length >= bytes) return b;
  } catch {}
  const b = crypto.randomBytes(bytes);
  fs.writeFileSync(file, b, { mode: 0o600 });
  return b;
}

const KEY = readOrCreate(KEY_FILE, 32).subarray(0, 32);

export function encrypt(text) {
  if (text == null || text === '') return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}

export function decrypt(b64) {
  if (!b64) return '';
  const b = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

// Zugangsschlüssel für die Oberfläche (nur wer die Datei lesen kann, kommt an die Daten)
export const ACCESS_TOKEN = (() => {
  try {
    const t = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    if (t.length >= 32) return t;
  } catch {}
  const t = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(TOKEN_FILE, t, { mode: 0o600 });
  return t;
})();
