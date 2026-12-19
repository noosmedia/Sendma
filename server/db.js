// Sendma – lokale Datenbank (SQLite, in Node eingebaut) mit Volltextindex (FTS5)
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { DEFAULT_ZOOM } from '../public/js/zoom.js';
import { DB_FILE } from './paths.js';

export const db = new DatabaseSync(DB_FILE);
try { fs.chmodSync(DB_FILE, 0o600); } catch {}

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 4000;

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  display_name TEXT,
  color TEXT,
  imap_host TEXT, imap_port INTEGER, imap_secure INTEGER,
  smtp_host TEXT, smtp_port INTEGER, smtp_secure INTEGER,
  username TEXT,
  secret TEXT,
  signature TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  unified INTEGER DEFAULT 1,
  sync_error TEXT,
  last_sync INTEGER,
  quota_used INTEGER, quota_total INTEGER,
  created INTEGER
);

CREATE TABLE IF NOT EXISTS folders (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  name TEXT NOT NULL,
  delimiter TEXT,
  special TEXT,
  parent_path TEXT,
  uidvalidity TEXT,
  last_uid INTEGER DEFAULT 0,
  total INTEGER DEFAULT 0,
  unread INTEGER DEFAULT 0,
  sort INTEGER DEFAULT 0,
  noselect INTEGER DEFAULT 0,
  UNIQUE(account_id, path)
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  folder_id INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  uid INTEGER NOT NULL,
  msgid TEXT,
  thread_id TEXT,
  in_reply_to TEXT,
  refs TEXT,
  subject TEXT,
  from_name TEXT, from_addr TEXT,
  to_json TEXT, cc_json TEXT, bcc_json TEXT, reply_to TEXT,
  date INTEGER,
  size INTEGER,
  seen INTEGER DEFAULT 0, flagged INTEGER DEFAULT 0, answered INTEGER DEFAULT 0, draft INTEGER DEFAULT 0,
  has_attach INTEGER DEFAULT 0,
  attach_json TEXT,
  text_part TEXT, html_part TEXT,
  snippet TEXT,
  body_html TEXT,
  has_body INTEGER DEFAULT 0,
  list_unsub TEXT,
  priority INTEGER DEFAULT 0,
  snooze_until INTEGER,
  UNIQUE(folder_id, uid)
);
CREATE INDEX IF NOT EXISTS ix_msg_folder_date ON messages(folder_id, date DESC);
CREATE INDEX IF NOT EXISTS ix_msg_date ON messages(date DESC);
CREATE INDEX IF NOT EXISTS ix_msg_thread ON messages(account_id, thread_id);
CREATE INDEX IF NOT EXISTS ix_msg_msgid ON messages(account_id, msgid);
CREATE INDEX IF NOT EXISTS ix_msg_body ON messages(has_body);

CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
  subject, sender, recipients, body, attachments,
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '2 3'
);

CREATE TABLE IF NOT EXISTS contacts (
  email TEXT PRIMARY KEY,
  name TEXT,
  sent INTEGER DEFAULT 0,
  received INTEGER DEFAULT 0,
  last INTEGER,
  favorite INTEGER DEFAULT 0,
  note TEXT,
  phone TEXT,
  company TEXT,
  manual INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS drafts (
  id INTEGER PRIMARY KEY,
  account_id INTEGER,
  data TEXT NOT NULL,
  updated INTEGER
);

CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL,
  data TEXT NOT NULL,
  send_at INTEGER NOT NULL,
  status TEXT DEFAULT 'wartet',
  error TEXT,
  created INTEGER
);

CREATE TABLE IF NOT EXISTS sent_log (
  id INTEGER PRIMARY KEY,
  account_id INTEGER,
  date INTEGER,
  recipients INTEGER
);

CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY,
  account_id INTEGER,
  name TEXT,
  field TEXT,
  op TEXT,
  value TEXT,
  action TEXT,
  target TEXT,
  enabled INTEGER DEFAULT 1,
  sort INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
`);

// neue Kontaktfelder (eigenes Adressbuch) bei bestehenden Datenbanken nachrüsten
{
  const have = new Set(db.prepare('PRAGMA table_info(contacts)').all().map((c) => c.name));
  for (const col of ['mobile', 'position', 'address', 'website', 'birthday']) if (!have.has(col)) db.exec(`ALTER TABLE contacts ADD COLUMN ${col} TEXT`);
}

// Auswahl für die gemeinsamen Ansichten nachrüsten: bisherige Konten bleiben alle sichtbar
if (!db.prepare('PRAGMA table_info(accounts)').all().some((c) => c.name === 'unified')) db.exec('ALTER TABLE accounts ADD COLUMN unified INTEGER DEFAULT 1');

export const DEFAULT_SETTINGS = {
  theme: 'aurora',            // Farbwelt
  mode: 'dark',               // dark | light | system
  animatedBg: true,
  layout: 'columns',          // columns | bottom | list | cards
  density: 'comfortable',     // comfortable | compact
  zoom: DEFAULT_ZOOM,
  contactsView: 'cards',      // cards | list | az
  contactsScope: 'mine',      // mine | auto | all
  previewLines: 1,            // Vorschautext in der Liste: 0 = aus, 1–3 Zeilen
  showAccountChip: true,      // Konto-Etikett in der Liste
  threads: true,              // Konversationen gruppieren
  remoteImages: 'ask',        // ask | always
  trustedSenders: [],
  markReadDelay: 1,           // Sekunden, -1 = nie automatisch
  undoSeconds: 10,
  composeFormat: 'html',      // html | text
  notify: true,
  notifySound: true,
  syncMinutes: 5,
  templates: [
    { name: 'Danke', html: '<p>Vielen Dank für Ihre Nachricht!</p><p>Ich melde mich in Kürze ausführlich.</p>' },
    { name: 'Termin bestätigen', html: '<p>Hallo,</p><p>hiermit bestätige ich den Termin am <b>…</b> um <b>…</b> Uhr.</p><p>Viele Grüße</p>' },
  ],
  sidebarCollapsed: false,
  tray: true,                 // Symbol neben der Uhr
  closeToTray: true,          // Schließen = ins Symbol verkleinern
  updates: 'notify',          // notify = Bescheid sagen | auto | off
  trayAutostart: false,       // beim Anmelden im Hintergrund starten
};

export function getSettings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) {
    try { out[r.key] = JSON.parse(r.value); } catch {}
  }
  return out;
}

export function setSettings(patch) {
  const st = db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(patch || {})) {
    if (!(k in DEFAULT_SETTINGS)) continue;
    st.run(k, JSON.stringify(v));
  }
  return getSettings();
}

export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
}
