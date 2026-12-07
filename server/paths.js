// Sendma – Speicherorte
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONFIG_DIR = process.env.SENDMA_CONFIG || path.join(os.homedir(), '.config', 'sendma');
export const CACHE_DIR = process.env.SENDMA_CACHE || path.join(os.homedir(), '.cache', 'sendma');
export const UPLOAD_DIR = path.join(CACHE_DIR, 'uploads');
export const DB_FILE = path.join(CONFIG_DIR, 'sendma.db');
export const TOKEN_FILE = path.join(CONFIG_DIR, 'token');
export const KEY_FILE = path.join(CONFIG_DIR, 'secret.key');
export const PORT = Number(process.env.SENDMA_PORT || 7796);

for (const d of [CONFIG_DIR, CACHE_DIR, UPLOAD_DIR]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
try { fs.chmodSync(CONFIG_DIR, 0o700); } catch {}
