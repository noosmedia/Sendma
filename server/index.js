// Sendma – Server (nur lokal: 127.0.0.1)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { db, tx, getSettings, setSettings } from './db.js';
import { encrypt, decrypt, ACCESS_TOKEN } from './secrets.js';
import { APP_DIR, UPLOAD_DIR, DB_FILE, CACHE_DIR, PORT } from './paths.js';
import { detect } from './autoconfig.js';
import { account, accountStatus, stopAccount, syncAll, forMessages, setEmitter, testImap, sanitizeHtml, SPECIAL_NAMES } from './mail.js';
import { testSmtp, queue, processOutbox, setSendEmitter } from './send.js';
import * as cal from './calendar.js';
import { initUpdates, updateState, checkUpdate, installUpdate, updateModeChanged } from './update.js';
import { activity, activityMessages, midnight, RECEIVED, UNIFIED } from './activity.js';
import { initPlugins, pluginsReady, stopPlugins, list as pluginList, handle as pluginHandle, clientFile as pluginFile, remove as removePlugin, install as installPlugin } from './plugins.js';

const PUBLIC = path.join(APP_DIR, 'public');
const VERSION = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')).version;
const COLORS = ['#8b5cf6', '#22d3ee', '#f472b6', '#34d399', '#fbbf24', '#fb7185', '#60a5fa', '#a3e635'];

// ---------- Live-Ereignisse an die Oberfläche ----------
const clients = new Set();
function emit(type, data) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data ?? {})}\n\n`;
  for (const res of clients) { try { res.write(msg); } catch {} }
}
setEmitter(emit);
setSendEmitter(emit);
cal.setCalEmitter(emit);
setInterval(() => { for (const res of clients) { try { res.write(': ping\n\n'); } catch {} } }, 25000);

// ---------- Helfer ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
};
function send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
const json = (res, data, code = 200) => send(res, code, data);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const sec = (v) => (v === true ? 1 : v === false ? 0 : [0, 1, 2].includes(Number(v)) ? Number(v) : 1);
const fail = (res, msg, code = 400) => send(res, code, { error: msg });

function readBody(req, max = 60 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > max) { reject(new Error('Datei zu groß')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req) { const b = await readBody(req, 5 * 1024 * 1024); return b.length ? JSON.parse(b.toString('utf8')) : {}; }

function cookies(req) {
  const out = {};
  for (const p of (req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }
  return out;
}
const safeEq = (a, b) => a && b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

function downloadsDir() {
  try { const d = execFileSync('xdg-user-dir', ['DOWNLOAD'], { encoding: 'utf8' }).trim(); if (d && d !== os.homedir()) return d; } catch {}
  for (const n of ['Downloads', 'Download']) { const d = path.join(os.homedir(), n); if (fs.existsSync(d)) return d; }
  return os.homedir();
}
function uniquePath(dir, name) {
  name = name.replace(/[/\\\0]/g, '_').replace(/^\.+/, '') || 'Anhang';
  let p = path.join(dir, name);
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}

const LIST_COLS = `m.id, m.account_id, m.folder_id, m.thread_id, m.subject, m.from_name, m.from_addr, m.to_json, m.date, m.seen, m.flagged,
  m.answered, m.draft, m.has_attach, m.snippet, m.priority, m.snooze_until, m.size, f.special AS folder_special, f.name AS folder_name`;

function parseQuery(q) {
  const out = { fts: [], terms: [], where: [], params: [], folderName: null };
  const re = /(-?)([a-zäöü]+):("([^"]*)"|\S+)|"([^"]*)"|(\S+)/gi;
  const esc = (s) => s.replace(/"/g, ' ').trim();
  let m;
  while ((m = re.exec(q))) {
    if (m[2]) {
      const key = m[2].toLowerCase(); const val = (m[4] ?? m[3]).trim();
      if (!val) continue;
      if (['from', 'von'].includes(key)) { out.fts.push(`sender : "${esc(val)}"*`); }
      else if (['to', 'an'].includes(key)) { out.fts.push(`recipients : "${esc(val)}"*`); }
      else if (['subject', 'betreff'].includes(key)) { out.fts.push(`subject : "${esc(val)}"*`); out.terms.push(val); }
      else if (['anhang', 'datei', 'file'].includes(key)) { out.fts.push(`attachments : "${esc(val)}"*`); out.terms.push(val); }
      else if (['has', 'hat'].includes(key) && /^(attachment|anhang)$/i.test(val)) out.where.push('m.has_attach = 1');
      else if (['is', 'ist'].includes(key)) {
        if (/^(unread|ungelesen)$/i.test(val)) out.where.push('m.seen = 0');
        else if (/^(read|gelesen)$/i.test(val)) out.where.push('m.seen = 1');
        else if (/^(flagged|starred|markiert|wichtig)$/i.test(val)) out.where.push('m.flagged = 1');
        else if (/^(answered|beantwortet)$/i.test(val)) out.where.push('m.answered = 1');
      } else if (['before', 'vor', 'bis'].includes(key) || ['after', 'nach', 'ab', 'seit'].includes(key)) {
        const d = parseDate(val);
        if (d) {
          if (['before', 'vor', 'bis'].includes(key)) { out.where.push('m.date < ?'); out.params.push(d + (key === 'bis' ? 86400000 : 0)); }
          else { out.where.push('m.date >= ?'); out.params.push(d); }
        }
      } else if (['in', 'ordner'].includes(key)) out.folderName = val.toLowerCase();
      else { out.fts.push(`"${esc(m[0])}"`); out.terms.push(m[0]); }
    } else if (m[5] !== undefined) {
      if (esc(m[5])) { out.fts.push(`"${esc(m[5])}"`); out.terms.push(m[5].trim()); }
    } else if (m[6]) {
      const t = esc(m[6]).replace(/[()*:^{}\[\]+]/g, ' ').trim();
      if (!t) continue;
      if (/^(and|und)$/i.test(t)) continue;
      if (/^(or|oder)$/i.test(t) && out.fts.length) { out.fts.push('OR'); continue; }
      for (const piece of t.split(/\s+/)) { out.fts.push(`"${piece}"*`); out.terms.push(piece); }
    }
  }
  while (out.fts[out.fts.length - 1] === 'OR') out.fts.pop();
  return out;
}
function parseDate(s) {
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]).getTime();
  m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})?$/);
  if (m) { const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : new Date().getFullYear(); return new Date(y, +m[2] - 1, +m[1]).getTime(); }
  const now = new Date(); now.setHours(0, 0, 0, 0);
  if (/^heute$/i.test(s)) return now.getTime();
  if (/^gestern$/i.test(s)) return now.getTime() - 86400000;
  m = s.match(/^(\d+)(t|d|w|m|j|y)$/i);
  if (m) { const n = +m[1]; const u = m[2].toLowerCase(); const days = u === 't' || u === 'd' ? n : u === 'w' ? n * 7 : u === 'm' ? n * 30 : n * 365; return Date.now() - days * 86400000; }
  return null;
}

function withThreads(baseSql, params, limit, offset) {
  return db.prepare(`WITH base AS (${baseSql}),
    g AS (SELECT base.*, COUNT(*) OVER w AS tcount, SUM(seen = 0) OVER w AS tunread, MAX(flagged) OVER w AS tflag, MAX(has_attach) OVER w AS tatt,
      ROW_NUMBER() OVER (PARTITION BY account_id, thread_id ORDER BY date DESC) AS rn FROM base WINDOW w AS (PARTITION BY account_id, thread_id))
    SELECT * FROM g WHERE rn = 1 ORDER BY date DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
}

function listMessages(q) {
  const where = []; const params = [];
  const now = Date.now();
  const view = q.get('view') || 'inbox';
  const acc = Number(q.get('account')) || null;
  if (acc) { where.push('m.account_id = ?'); params.push(acc); }
  else if (view !== 'folder') where.push(UNIFIED);
  const notSnoozed = '(m.snooze_until IS NULL OR m.snooze_until <= ' + now + ')';
  switch (view) {
    case 'folder': where.push('m.folder_id = ?'); params.push(Number(q.get('folder'))); where.push(notSnoozed); break;
    case 'inbox': where.push("f.special = 'inbox'"); where.push(notSnoozed); break;
    case 'unread': where.push("m.seen = 0 AND COALESCE(f.special,'') NOT IN ('trash','junk','sent','drafts')"); break;
    case 'flagged': where.push("m.flagged = 1 AND COALESCE(f.special,'') NOT IN ('trash','junk')"); break;
    case 'snoozed': where.push('m.snooze_until > ?'); params.push(now); break;
    case 'attachments': where.push("m.has_attach = 1 AND COALESCE(f.special,'') NOT IN ('trash','junk')"); break;
    case 'sent': where.push("f.special = 'sent'"); break;
    case 'spam': where.push("f.special = 'junk'"); break;
    case 'trash': where.push("f.special = 'trash'"); break;
    case 'archive': where.push("f.special = 'archive'"); break;
    default: where.push("f.special = 'inbox'");
  }
  if (q.get('unread') === '1') where.push('m.seen = 0');
  if (q.get('flagged') === '1') where.push('m.flagged = 1');
  if (q.get('attach') === '1') where.push('m.has_attach = 1');
  const limit = Math.min(Number(q.get('limit')) || 80, 500);
  const offset = Number(q.get('offset')) || 0;
  const base = `SELECT ${LIST_COLS} FROM messages m JOIN folders f ON f.id = m.folder_id WHERE ${where.join(' AND ')}`;
  const threads = q.get('threads') === '1' && !['snoozed'].includes(view);
  const items = threads
    ? withThreads(base, params, limit, offset)
    : db.prepare(`${base} ORDER BY m.date DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
  const total = threads
    ? db.prepare(`SELECT COUNT(*) n FROM (SELECT 1 FROM messages m JOIN folders f ON f.id = m.folder_id WHERE ${where.join(' AND ')} GROUP BY m.account_id, m.thread_id)`).get(...params).n
    : db.prepare(`SELECT COUNT(*) n FROM messages m JOIN folders f ON f.id = m.folder_id WHERE ${where.join(' AND ')}`).get(...params).n;
  return { items, total, offset, limit };
}

function search(q) {
  const text = (q.get('q') || '').trim();
  const p = parseQuery(text);
  const where = [...p.where]; const params = [...p.params];
  const acc = Number(q.get('account')) || null;
  if (acc) { where.push('m.account_id = ?'); params.push(acc); }
  if (q.get('folder')) { where.push('m.folder_id = ?'); params.push(Number(q.get('folder'))); }
  if (p.folderName) { where.push("(LOWER(f.name) LIKE ? OR LOWER(f.path) LIKE ? OR f.special = ?)"); const map = Object.entries(SPECIAL_NAMES).find(([, v]) => v.toLowerCase() === p.folderName)?.[0]; params.push(`%${p.folderName}%`, `%${p.folderName}%`, map || p.folderName); }
  if (q.get('trash') !== '1') where.push("COALESCE(f.special,'') NOT IN ('trash','junk')");
  const sort = q.get('sort') === 'date' ? 'm.date DESC' : 'score, m.date DESC';
  const limit = Math.min(Number(q.get('limit')) || 200, 1000);
  const t0 = performance.now();
  let items = [], total = 0;
  if (p.fts.length) {
    const match = p.fts.join(' ');
    const sql = `FROM messages_fts JOIN messages m ON m.id = messages_fts.rowid JOIN folders f ON f.id = m.folder_id
      WHERE messages_fts MATCH ? ${where.length ? 'AND ' + where.join(' AND ') : ''}`;
    try {
      items = db.prepare(`SELECT ${LIST_COLS}, snippet(messages_fts, 3, char(1), char(2), '…', 28) AS hit,
        highlight(messages_fts, 0, char(1), char(2)) AS subject_hl, bm25(messages_fts, 10.0, 5.0, 2.0, 1.0, 3.0) AS score ${sql}
        ORDER BY ${sort} LIMIT ?`).all(match, ...params, limit);
      total = db.prepare(`SELECT COUNT(*) n ${sql}`).get(match, ...params).n;
    } catch (e) { return { items: [], total: 0, terms: p.terms, error: 'Suchausdruck nicht verständlich' }; }
  } else if (where.length) {
    const sql = `FROM messages m JOIN folders f ON f.id = m.folder_id WHERE ${where.join(' AND ')}`;
    items = db.prepare(`SELECT ${LIST_COLS} ${sql} ORDER BY m.date DESC LIMIT ?`).all(...params, limit);
    total = db.prepare(`SELECT COUNT(*) n ${sql}`).get(...params).n;
  }
  const pending = db.prepare('SELECT COUNT(*) n FROM messages WHERE has_body = 0').get().n;
  return { items, total, terms: p.terms, ms: Math.round(performance.now() - t0), pending };
}

function messageBody(m) {
  const body = db.prepare('SELECT body FROM messages_fts WHERE rowid = ?').get(m.id)?.body || '';
  let html = m.body_html ? sanitizeHtml(m.body_html) : '';
  if (html) html = html.replace(/(["'(])cid:([^"')\s>]+)/gi, (_, q, cid) => `${q}/api/messages/${m.id}/cid/${encodeURIComponent(cid)}`);
  const hasRemote = /<img[^>]+src\s*=\s*["']?\s*https?:|url\(\s*["']?https?:|background\s*=\s*["']?https?:/i.test(html);
  const f = db.prepare('SELECT id, name, special, path FROM folders WHERE id = ?').get(m.folder_id);
  const atts = JSON.parse(m.attach_json || '[]');
  const usedCids = new Set([...(m.body_html || '').matchAll(/cid:([^"')\s>]+)/gi)].map((x) => x[1]));
  return {
    id: m.id, account_id: m.account_id, folder_id: m.folder_id, folder: f, thread_id: m.thread_id, msgid: m.msgid, refs: m.refs, in_reply_to: m.in_reply_to,
    subject: m.subject, from_name: m.from_name, from_addr: m.from_addr,
    to: JSON.parse(m.to_json || '[]'), cc: JSON.parse(m.cc_json || '[]'), bcc: JSON.parse(m.bcc_json || '[]'), reply_to: JSON.parse(m.reply_to || '[]'),
    date: m.date, size: m.size, seen: m.seen, flagged: m.flagged, answered: m.answered, priority: m.priority, snooze_until: m.snooze_until,
    text: body, html, hasRemote, list_unsub: m.list_unsub, has_body: m.has_body,
    attachments: atts.map((a) => ({ ...a, inline: !!(a.cid && usedCids.has(a.cid)) })),
  };
}

async function getMessage(id, full = true) {
  let m = db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
  if (!m) return null;
  if (full && m.has_body !== 1) { try { m = await account(m.account_id).ensureBody(id); } catch (e) { m.loadError = e.message; } }
  const out = messageBody(m);
  if (m.loadError) out.loadError = m.loadError;
  return out;
}

function overview() {
  const now = new Date();
  const { days, heat } = activity(db, now);
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const stats = {
    unread: one(`SELECT COUNT(*) n FROM messages m JOIN folders f ON f.id=m.folder_id WHERE ${UNIFIED} AND m.seen=0 AND ${RECEIVED}`).n,
    today: days.at(-1).recv,
    week: days.slice(-7).reduce((sum, d) => sum + d.recv, 0),
    flagged: one(`SELECT COUNT(*) n FROM messages m JOIN folders f ON f.id=m.folder_id WHERE ${UNIFIED} AND m.flagged=1 AND COALESCE(f.special,'') NOT IN ('trash','junk')`).n,
    sent30: days.reduce((sum, d) => sum + d.sent, 0),
    total: one('SELECT COUNT(*) n FROM messages').n,
    attachments: one(`SELECT COUNT(*) n FROM messages m JOIN folders f ON f.id=m.folder_id WHERE ${UNIFIED} AND m.has_attach=1 AND ${RECEIVED}`).n,
    contacts: one('SELECT COUNT(*) n FROM contacts').n,
    outbox: one('SELECT COUNT(*) n FROM outbox').n,
    snoozed: one(`SELECT COUNT(*) n FROM messages m WHERE ${UNIFIED} AND m.snooze_until > ?`, Date.now()).n,
    pending: one('SELECT COUNT(*) n FROM messages WHERE has_body = 0').n,
    dbSize: (() => { try { return fs.statSync(DB_FILE).size + (fs.existsSync(DB_FILE + '-wal') ? fs.statSync(DB_FILE + '-wal').size : 0); } catch { return 0; } })(),
  };
  const senders = db.prepare(`SELECT m.from_addr addr, MAX(m.from_name) name, COUNT(*) n, SUM(m.seen=0) unread FROM messages m JOIN folders f ON f.id=m.folder_id
    WHERE ${UNIFIED} AND m.date>=? AND ${RECEIVED} AND m.from_addr != '' GROUP BY m.from_addr ORDER BY n DESC LIMIT 8`).all(midnight(now, -89));
  const accounts = db.prepare(`SELECT a.id, a.name, a.email, a.color, a.quota_used, a.quota_total, a.last_sync, a.sync_error,
    (SELECT COUNT(*) FROM messages m JOIN folders f ON f.id=m.folder_id WHERE m.account_id=a.id AND m.seen=0 AND f.special='inbox') unread,
    (SELECT COUNT(*) FROM messages m WHERE m.account_id=a.id) total FROM accounts a ORDER BY a.sort, a.id`).all().map((a) => ({ ...a, ...accountStatus(a.id) }));
  const folders = db.prepare(`SELECT f.id, f.name, f.special, f.total, f.unread, f.account_id FROM folders f WHERE f.total > 0 AND f.account_id NOT IN (SELECT id FROM accounts WHERE unified = 0) ORDER BY f.total DESC LIMIT 8`).all();
  const recent = db.prepare(`SELECT ${LIST_COLS} FROM messages m JOIN folders f ON f.id=m.folder_id WHERE ${UNIFIED} AND m.seen=0 AND ${RECEIVED} ORDER BY m.date DESC LIMIT 6`).all();
  const flaggedList = db.prepare(`SELECT ${LIST_COLS} FROM messages m JOIN folders f ON f.id=m.folder_id WHERE ${UNIFIED} AND m.flagged=1 AND COALESCE(f.special,'') NOT IN ('trash','junk') ORDER BY m.date DESC LIMIT 5`).all();
  const bigAtt = db.prepare(`SELECT ${LIST_COLS} FROM messages m JOIN folders f ON f.id=m.folder_id WHERE ${UNIFIED} AND m.has_attach=1 AND COALESCE(f.special,'') NOT IN ('trash','junk') ORDER BY m.size DESC LIMIT 5`).all();
  return { stats, days, heat, senders, accounts, folders, recent, flaggedList, bigAtt };
}

function state() {
  const accounts = db.prepare('SELECT id, name, email, display_name, color, imap_host, imap_port, imap_secure, smtp_host, smtp_port, smtp_secure, username, signature, sort, unified, sync_error, last_sync, quota_used, quota_total FROM accounts ORDER BY sort, id').all()
    .map((a) => ({ ...a, ...accountStatus(a.id) }));
  const folders = db.prepare('SELECT id, account_id, path, name, delimiter, special, parent_path, total, unread, sort, noselect FROM folders ORDER BY account_id, sort, path').all();
  const now = Date.now();
  const counts = {
    inbox: db.prepare(`SELECT COUNT(*) n FROM messages m JOIN folders f ON f.id=m.folder_id WHERE ${UNIFIED} AND f.special='inbox' AND m.seen=0 AND (m.snooze_until IS NULL OR m.snooze_until <= ?)`).get(now).n,
    unread: db.prepare(`SELECT COUNT(*) n FROM messages m JOIN folders f ON f.id=m.folder_id WHERE ${UNIFIED} AND m.seen=0 AND COALESCE(f.special,'') NOT IN ('trash','junk','sent','drafts')`).get().n,
    flagged: db.prepare(`SELECT COUNT(*) n FROM messages m JOIN folders f ON f.id=m.folder_id WHERE ${UNIFIED} AND m.flagged=1 AND COALESCE(f.special,'') NOT IN ('trash','junk')`).get().n,
    snoozed: db.prepare(`SELECT COUNT(*) n FROM messages m WHERE ${UNIFIED} AND m.snooze_until > ?`).get(now).n,
    drafts: db.prepare('SELECT COUNT(*) n FROM drafts').get().n,
    outbox: db.prepare('SELECT COUNT(*) n FROM outbox').get().n,
    spam: db.prepare(`SELECT COUNT(*) n FROM messages m JOIN folders f ON f.id=m.folder_id WHERE ${UNIFIED} AND f.special='junk' AND m.seen=0`).get().n,
    trash: db.prepare(`SELECT COUNT(*) n FROM messages m JOIN folders f ON f.id=m.folder_id WHERE ${UNIFIED} AND f.special='trash' AND m.seen=0`).get().n,
  };
  return { version: VERSION, accounts, folders, counts, settings: getSettings(), colors: COLORS, update: updateState() };
}

// Autostart-Eintrag: Sendma beim Anmelden im Hintergrund (nur Symbol neben der Uhr)
function writeAutostart(on) {
  // Windows, macOS und AppImage: das Electron-Fenster trägt den Autostart selbst ein
  if (process.platform === 'win32' || process.env.SENDMA_DESKTOP === 'electron') return;
  const f = path.join(os.homedir(), '.config', 'autostart', 'sendma-tray.desktop');
  try {
    if (on) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, `[Desktop Entry]\nType=Application\nName=Sendma\nComment=E-Mail-Programm im Hintergrund\nExec=${path.join(APP_DIR, 'bin', 'sendma')} --tray\nIcon=sendma\nX-GNOME-Autostart-enabled=true\nX-GNOME-Autostart-Delay=15\n`);
    } else fs.rmSync(f, { force: true });
  } catch (e) { console.error('Autostart', e.message); }
}

// Der Dienst startet oft vor der Anmeldung und hat dann kein DISPLAY/DBUS.
// Deshalb die aktuelle Umgebung des Benutzer-Dienstverwalters holen und das
// Programm in einem eigenen Bereich (scope) starten, damit es den Server überlebt.
function sessionEnv() {
  const env = { ...process.env };
  try {
    const out = execFileSync('systemctl', ['--user', 'show-environment'], { encoding: 'utf8', timeout: 3000 });
    for (const line of out.split('\n')) {
      const m = line.match(/^(DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|DBUS_SESSION_BUS_ADDRESS|XDG_CURRENT_DESKTOP|XDG_SESSION_TYPE)=(.*)$/);
      if (m) env[m[1]] = m[2];
    }
  } catch {}
  return env;
}
function openExternal(target) {
  // Windows: Explorer öffnet Dateien mit dem zugeordneten Programm und Adressen im Browser
  if (process.platform === 'win32') { const w = spawn('explorer.exe', [target], { stdio: 'ignore', detached: true }); w.on('error', () => {}); w.unref(); return; }
  // macOS: open öffnet Dateien mit dem zugeordneten Programm und Adressen im Browser
  if (process.platform === 'darwin') { const o = spawn('open', [target], { stdio: 'ignore', detached: true }); o.on('error', () => {}); o.unref(); return; }
  const p = spawn('systemd-run', ['--user', '--scope', '--collect', '--quiet', 'xdg-open', target], { stdio: 'ignore', detached: true, env: sessionEnv() });
  p.on('error', () => { const q = spawn('xdg-open', [target], { stdio: 'ignore', detached: true, env: sessionEnv() }); q.on('error', () => {}); q.unref(); });
  p.unref();
}

// ---------- API ----------
async function api(req, res, url) {
  const p = url.pathname.slice(4); // ohne /api
  const q = url.searchParams;
  const M = req.method;
  let m;

  if (p === '/state' && M === 'GET') return json(res, state());
  if (p === '/events' && M === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (p === '/overview' && M === 'GET') return json(res, overview());
  if (p === '/overview/messages' && M === 'GET') {
    const data = activityMessages(db, q);
    return data ? json(res, data) : fail(res, 'Ungültiger Zeitraum', 400);
  }
  if (p === '/messages' && M === 'GET') return json(res, listMessages(q));
  if (p === '/search' && M === 'GET') return json(res, search(q));

  if ((m = p.match(/^\/messages\/(\d+)$/)) && M === 'GET') {
    const msg = await getMessage(Number(m[1]));
    return msg ? json(res, msg) : fail(res, 'Nachricht nicht gefunden', 404);
  }
  if ((m = p.match(/^\/thread\/(\d+)$/)) && M === 'GET') {
    const base = db.prepare('SELECT account_id, thread_id FROM messages WHERE id = ?').get(Number(m[1]));
    if (!base) return fail(res, 'Nachricht nicht gefunden', 404);
    const ids = db.prepare(`SELECT m.id FROM messages m JOIN folders f ON f.id = m.folder_id WHERE m.account_id = ? AND m.thread_id = ?
      AND (COALESCE(f.special,'') NOT IN ('trash','junk') OR m.id = ?) ORDER BY m.date ASC LIMIT 60`).all(base.account_id, base.thread_id, Number(m[1])).map((r) => r.id);
    // doppelte Nachrichten (gleiche Message-ID in mehreren Ordnern) nur einmal
    const out = []; const seenIds = new Set();
    for (const id of ids) {
      const msg = await getMessage(id);
      if (!msg) continue;
      const key = msg.msgid || `x${id}`;
      if (seenIds.has(key) && msg.id !== Number(m[1])) continue;
      seenIds.add(key);
      out.push(msg);
    }
    return json(res, { items: out });
  }
  if (p === '/messages/action' && M === 'POST') {
    const b = await readJson(req);
    const ids = (b.ids || []).map(Number).filter(Boolean);
    if (!ids.length) return fail(res, 'Keine Nachrichten ausgewählt');
    const groups = forMessages(ids);
    if (b.action === 'snooze' || b.action === 'unsnooze') {
      const until = b.action === 'snooze' ? Number(b.until) : null;
      db.prepare(`UPDATE messages SET snooze_until = ? WHERE id IN (${ids.join(',')})`).run(until);
      if (b.action === 'snooze') await Promise.all([...groups].map(([aid, list]) => account(aid).setFlags(list, { seen: true }).catch(() => {})));
      emit('changed', {});
      return json(res, { ok: true });
    }
    if (b.action === 'move') {
      const target = db.prepare('SELECT * FROM folders WHERE id = ?').get(Number(b.folderId));
      if (!target) return fail(res, 'Zielordner fehlt');
      const wrong = [...groups.keys()].filter((aid) => aid !== target.account_id);
      if (wrong.length) return fail(res, 'Nachrichten können nur innerhalb desselben Kontos verschoben werden');
    }
    const errors = [];
    for (const [aid, list] of groups) {
      const s = account(aid);
      try {
        switch (b.action) {
          case 'read': await s.setFlags(list, { seen: true }); break;
          case 'unread': await s.setFlags(list, { seen: false }); break;
          case 'flag': await s.setFlags(list, { flagged: true }); break;
          case 'unflag': await s.setFlags(list, { flagged: false }); break;
          case 'delete': await s.remove(list); break;
          case 'archive': await s.archive(list); break;
          case 'spam': await s.spam(list); break;
          case 'notspam': { const inbox = s.special('inbox'); if (inbox) await s.move(list, inbox.id); break; }
          case 'move': await s.move(list, Number(b.folderId)); break;
          default: return fail(res, 'Unbekannte Aktion');
        }
      } catch (e) { errors.push(e.message); }
    }
    return errors.length ? fail(res, errors.join('; '), 500) : json(res, { ok: true });
  }
  if ((m = p.match(/^\/messages\/(\d+)\/(attachment|cid)\/(.+)$/)) && M === 'GET') {
    const id = Number(m[1]);
    const row = db.prepare('SELECT account_id, attach_json FROM messages WHERE id = ?').get(id);
    if (!row) return fail(res, 'Nachricht nicht gefunden', 404);
    const key = decodeURIComponent(m[3]);
    const att = JSON.parse(row.attach_json || '[]').find((a) => (m[2] === 'cid' ? a.cid === key : a.part === key));
    if (!att) return fail(res, 'Anhang nicht gefunden', 404);
    try {
      const buf = await account(row.account_id).partBuffer(id, att.part);
      const dl = q.get('download') === '1';
      const safeType = /^(image\/(png|jpe?g|gif|webp|bmp)|application\/pdf|text\/plain|audio\/|video\/)/i.test(att.type) ? att.type : 'application/octet-stream';
      return send(res, 200, buf, safeType, {
        'Content-Disposition': `${dl ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(att.filename)}`,
        'Cache-Control': 'private, max-age=86400',
        // Der eingebaute PDF-Betrachter von WebKit braucht Skripte – bei PDF kein „sandbox“.
        'Content-Security-Policy': /^application\/pdf/i.test(safeType) ? "default-src 'none'; img-src data:; style-src 'unsafe-inline'" : "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
      });
    } catch (e) { return fail(res, e.message, 500); }
  }
  if ((m = p.match(/^\/messages\/(\d+)\/attachment\/(.+)\/(save|open)$/)) && M === 'POST') {
    const id = Number(m[1]);
    const row = db.prepare('SELECT account_id, attach_json FROM messages WHERE id = ?').get(id);
    const att = row && JSON.parse(row.attach_json || '[]').find((a) => a.part === decodeURIComponent(m[2]));
    if (!att) return fail(res, 'Anhang nicht gefunden', 404);
    const buf = await account(row.account_id).partBuffer(id, att.part);
    const dir = m[3] === 'save' ? downloadsDir() : path.join(CACHE_DIR, 'open');
    fs.mkdirSync(dir, { recursive: true });
    const file = uniquePath(dir, att.filename);
    fs.writeFileSync(file, buf);
    if (m[3] === 'open') openExternal(file);
    return json(res, { ok: true, path: file });
  }
  if ((m = p.match(/^\/messages\/(\d+)\/source$/)) && M === 'GET') {
    const row = db.prepare('SELECT account_id, subject FROM messages WHERE id = ?').get(Number(m[1]));
    if (!row) return fail(res, 'Nachricht nicht gefunden', 404);
    const buf = await account(row.account_id).partBuffer(Number(m[1]), null);
    if (q.get('save') === '1') {
      const file = uniquePath(downloadsDir(), `${(row.subject || 'Nachricht').slice(0, 80)}.eml`);
      fs.writeFileSync(file, buf);
      return json(res, { ok: true, path: file });
    }
    return send(res, 200, buf, 'text/plain; charset=utf-8');
  }

  // ----- Ordner -----
  if (p === '/folders' && M === 'POST') {
    const b = await readJson(req);
    await account(b.accountId).createFolder(String(b.name || '').trim(), b.parentPath || null);
    return json(res, { ok: true });
  }
  if ((m = p.match(/^\/folders\/(\d+)$/)) && (M === 'PUT' || M === 'DELETE')) {
    const f = db.prepare('SELECT * FROM folders WHERE id = ?').get(Number(m[1]));
    if (!f) return fail(res, 'Ordner nicht gefunden', 404);
    if (M === 'PUT') { const b = await readJson(req); await account(f.account_id).renameFolder(f.id, String(b.name || '').trim()); }
    else await account(f.account_id).deleteFolder(f.id);
    return json(res, { ok: true });
  }
  if ((m = p.match(/^\/folders\/(\d+)\/(empty|sync|readall)$/)) && M === 'POST') {
    const f = db.prepare('SELECT * FROM folders WHERE id = ?').get(Number(m[1]));
    if (!f) return fail(res, 'Ordner nicht gefunden', 404);
    const s = account(f.account_id);
    if (m[2] === 'empty') await s.emptyFolder(f.id);
    else if (m[2] === 'readall') {
      const ids = db.prepare('SELECT id FROM messages WHERE folder_id = ? AND seen = 0').all(f.id).map((r) => r.id);
      if (ids.length) await s.setFlags(ids, { seen: true });
    } else { await s.syncFolder(f.id); s.loadBodies().catch(() => {}); }
    return json(res, { ok: true });
  }

  // ----- Konten -----
  if (p === '/accounts/detect' && M === 'POST') { const b = await readJson(req); return json(res, await detect(b.email)); }
  if (p === '/accounts/test' && M === 'POST') {
    const b = await readJson(req);
    if (!b.password && b.id) { const a = db.prepare('SELECT secret FROM accounts WHERE id = ?').get(b.id); if (a) b.password = (await import('./secrets.js')).decrypt(a.secret); }
    const out = { imap: null, smtp: null };
    try { await testImap(b); out.imap = 'ok'; } catch (e) { out.imap = e.message; }
    try { await testSmtp(b); out.smtp = 'ok'; } catch (e) { out.smtp = e.message; }
    return json(res, out);
  }
  if (p === '/accounts' && M === 'POST') {
    const b = await readJson(req);
    if (!b.email || !b.password || !b.imap_host || !b.smtp_host) return fail(res, 'Bitte alle Pflichtfelder ausfüllen');
    const n = db.prepare('SELECT COUNT(*) n FROM accounts').get().n;
    const r = db.prepare(`INSERT INTO accounts(name, email, display_name, color, imap_host, imap_port, imap_secure, smtp_host, smtp_port, smtp_secure, username, secret, signature, sort, created)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(b.name || b.email, b.email.trim().toLowerCase(), b.display_name || '', b.color || COLORS[n % COLORS.length],
      b.imap_host.trim(), Number(b.imap_port) || 993, sec(b.imap_secure), b.smtp_host.trim(), Number(b.smtp_port) || 465, sec(b.smtp_secure),
      (b.username || b.email).trim(), encrypt(b.password), b.signature || '', db.prepare('SELECT COALESCE(MAX(sort), -1) + 1 s FROM accounts').get().s, Date.now());
    const id = Number(r.lastInsertRowid);
    account(id).sync().catch(() => {});
    return json(res, { ok: true, id });
  }
  // Reihenfolge der Konten (Einstellungen → Konten, Seitenleiste, Absenderauswahl)
  if (p === '/accounts/order' && M === 'PUT') {
    const b = await readJson(req);
    const known = db.prepare('SELECT id FROM accounts ORDER BY sort, id').all().map((a) => a.id);
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(Number))].filter((id) => known.includes(id));
    const upd = db.prepare('UPDATE accounts SET sort = ? WHERE id = ?');
    tx(() => [...ids, ...known.filter((id) => !ids.includes(id))].forEach((id, i) => upd.run(i, id)));
    emit('folders', {});
    return json(res, { ok: true });
  }
  if ((m = p.match(/^\/accounts\/(\d+)$/)) && M === 'PUT') {
    const id = Number(m[1]); const b = await readJson(req);
    const a = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
    if (!a) return fail(res, 'Konto nicht gefunden', 404);
    const fields = ['name', 'display_name', 'color', 'imap_host', 'imap_port', 'imap_secure', 'smtp_host', 'smtp_port', 'smtp_secure', 'username', 'signature', 'unified'];
    const conn = ['imap_host', 'imap_port', 'imap_secure', 'username'];
    let reconnect = !!b.password;
    for (const k of fields) {
      if (!(k in b)) continue;
      let v = b[k];
      if (k.endsWith('_secure')) v = [0, 1, 2].includes(Number(v)) ? Number(v) : 1;
      if (k.endsWith('_port')) v = Number(v);
      if (k === 'unified') v = v ? 1 : 0;
      if (conn.includes(k) && v !== a[k]) reconnect = true;
      db.prepare(`UPDATE accounts SET ${k} = ? WHERE id = ?`).run(v, id);
    }
    if (b.password) db.prepare('UPDATE accounts SET secret = ? WHERE id = ?').run(encrypt(b.password), id);
    if (reconnect) { stopAccount(id); account(id).sync().catch(() => {}); }
    emit('folders', { accountId: id });
    if ('unified' in b && (b.unified ? 1 : 0) !== a.unified) emit('changed', { accountId: id });
    return json(res, { ok: true });
  }
  if ((m = p.match(/^\/accounts\/(\d+)$/)) && M === 'DELETE') {
    const id = Number(m[1]);
    stopAccount(id);
    tx(() => {
      db.prepare('DELETE FROM messages_fts WHERE rowid IN (SELECT id FROM messages WHERE account_id = ?)').run(id);
      db.prepare('DELETE FROM outbox WHERE account_id = ?').run(id);
      db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
    });
    emit('folders', { accountId: id });
    return json(res, { ok: true });
  }
  if ((m = p.match(/^\/accounts\/(\d+)\/sync$/)) && M === 'POST') { account(Number(m[1])).sync().catch(() => {}); return json(res, { ok: true }); }
  if (p === '/sync' && M === 'POST') { syncAll(); return json(res, { ok: true }); }

  // ----- Senden, Postausgang, Entwürfe, Uploads -----
  if (p === '/upload' && M === 'POST') {
    const buf = await readBody(req, 50 * 1024 * 1024);
    const id = crypto.randomUUID();
    fs.writeFileSync(path.join(UPLOAD_DIR, id), buf, { mode: 0o600 });
    return json(res, { uploadId: id, filename: decodeURIComponent(req.headers['x-filename'] || 'Datei'), size: buf.length, type: req.headers['content-type'] || 'application/octet-stream' });
  }
  // Datei vom eigenen Rechner per Pfad übernehmen (Ziehen & Ablegen aus dem Dateimanager ins Schreibfenster:
  // das Programmfenster liefert dabei nur file://-Adressen, nicht den Dateiinhalt)
  if (p === '/upload-local' && M === 'POST') {
    const b = await readJson(req);
    let file;
    try { file = decodeURIComponent(new URL(String(b.uri || '')).pathname); } catch { return fail(res, 'Ungültige Datei'); }
    if (!String(b.uri || '').startsWith('file://')) return fail(res, 'Nur Dateien vom eigenen Rechner');
    let st;
    try { st = fs.statSync(file); } catch { return fail(res, 'Datei nicht gefunden', 404); }
    if (!st.isFile()) return fail(res, 'Ordner können nicht angehängt werden');
    if (st.size > 50 * 1024 * 1024) return fail(res, 'Datei ist größer als 50 MB');
    const id = crypto.randomUUID();
    fs.copyFileSync(file, path.join(UPLOAD_DIR, id));
    fs.chmodSync(path.join(UPLOAD_DIR, id), 0o600);
    let type = 'application/octet-stream';
    try { type = execFileSync('file', ['--mime-type', '-b', file], { encoding: 'utf8' }).trim() || type; } catch {}
    return json(res, { uploadId: id, filename: path.basename(file), size: st.size, type });
  }
  if (p === '/send' && M === 'POST') {
    const b = await readJson(req);
    const acc = db.prepare('SELECT id FROM accounts WHERE id = ?').get(Number(b.accountId));
    if (!acc) return fail(res, 'Bitte ein Absender-Konto wählen');
    if (![...(b.to || []), ...(b.cc || []), ...(b.bcc || [])].length) return fail(res, 'Bitte mindestens einen Empfänger angeben');
    const s = getSettings();
    const sendAt = b.sendAt ? Number(b.sendAt) : Date.now() + Math.max(0, Number(s.undoSeconds) || 0) * 1000;
    const id = queue(acc.id, b, sendAt);
    if (b.draftId) db.prepare('DELETE FROM drafts WHERE id = ?').run(Number(b.draftId));
    setTimeout(processOutbox, Math.max(50, sendAt - Date.now() + 20));
    return json(res, { ok: true, id, sendAt });
  }
  if (p === '/outbox' && M === 'GET') {
    return json(res, db.prepare('SELECT o.*, a.email FROM outbox o LEFT JOIN accounts a ON a.id = o.account_id ORDER BY send_at').all()
      .map((o) => ({ ...o, data: JSON.parse(o.data) })));
  }
  if ((m = p.match(/^\/outbox\/(\d+)\/(cancel|retry|now)$/)) && M === 'POST') {
    const o = db.prepare('SELECT * FROM outbox WHERE id = ?').get(Number(m[1]));
    if (!o) return fail(res, 'Nicht mehr im Postausgang (bereits gesendet?)', 404);
    if (m[2] === 'cancel') {
      if (o.status === 'sendet') return fail(res, 'Wird gerade gesendet – zu spät zum Zurückholen', 409);
      db.prepare('DELETE FROM outbox WHERE id = ?').run(o.id);
      emit('outbox', { id: o.id, status: 'zurück' });
      return json(res, { ok: true, data: JSON.parse(o.data), accountId: o.account_id });
    }
    db.prepare("UPDATE outbox SET status = 'wartet', error = NULL, send_at = ? WHERE id = ?").run(Date.now(), o.id);
    processOutbox();
    return json(res, { ok: true });
  }
  if (p === '/drafts' && M === 'GET') return json(res, db.prepare('SELECT * FROM drafts ORDER BY updated DESC').all().map((d) => ({ ...d, data: JSON.parse(d.data) })));
  if (p === '/drafts' && M === 'POST') {
    const b = await readJson(req);
    if (b.id) { db.prepare('UPDATE drafts SET data = ?, account_id = ?, updated = ? WHERE id = ?').run(JSON.stringify(b.data), b.data?.accountId || null, Date.now(), Number(b.id)); return json(res, { id: Number(b.id) }); }
    const r = db.prepare('INSERT INTO drafts(account_id, data, updated) VALUES(?, ?, ?)').run(b.data?.accountId || null, JSON.stringify(b.data), Date.now());
    emit('drafts', {});
    return json(res, { id: Number(r.lastInsertRowid) });
  }
  if ((m = p.match(/^\/drafts\/(\d+)$/)) && M === 'DELETE') { db.prepare('DELETE FROM drafts WHERE id = ?').run(Number(m[1])); emit('drafts', {}); return json(res, { ok: true }); }

  // ----- Kontakte -----
  if (p === '/contacts/counts' && M === 'GET') {
    return json(res, db.prepare('SELECT SUM(manual = 1) mine, SUM(manual = 0) auto, COUNT(*) total FROM contacts').get());
  }
  if (p === '/contacts' && M === 'GET') {
    const s = (q.get('q') || '').trim().toLowerCase();
    const limit = Math.min(Number(q.get('limit')) || 1000, 5000);
    const scope = q.get('scope') || 'all';
    const where = []; const params = [];
    if (scope === 'mine') where.push('manual = 1');
    if (scope === 'auto') where.push('manual = 0');
    if (s) { where.push("(LOWER(email) LIKE ? OR LOWER(COALESCE(name,'')) LIKE ? OR LOWER(COALESCE(company,'')) LIKE ? OR COALESCE(phone,'') LIKE ? OR COALESCE(mobile,'') LIKE ?)"); params.push(`%${s}%`, `%${s}%`, `%${s}%`, `%${s}%`, `%${s}%`); }
    const order = scope === 'mine' ? "favorite DESC, LOWER(COALESCE(NULLIF(name,''), email))" : 'manual DESC, favorite DESC, (sent * 4 + received) DESC';
    return json(res, db.prepare(`SELECT * FROM contacts ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ?`).all(...params, limit));
  }
  if (p === '/contacts' && M === 'POST') {
    const b = await readJson(req);
    const email = String(b.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 'Bitte eine gültige E-Mail-Adresse eingeben');
    const old = String(b.oldEmail || '').trim().toLowerCase();
    if (old && old !== email) {
      if (db.prepare('SELECT 1 FROM contacts WHERE email = ?').get(email)) db.prepare('DELETE FROM contacts WHERE email = ?').run(old);
      else db.prepare('UPDATE contacts SET email = ? WHERE email = ?').run(email, old);
    }
    const f = ['name', 'phone', 'mobile', 'company', 'position', 'address', 'website', 'birthday', 'note'];
    const v = f.map((k) => String(b[k] ?? '').trim());
    db.prepare(`INSERT INTO contacts(email, ${f.join(', ')}, favorite, manual, last) VALUES(?, ${f.map(() => '?').join(', ')}, ?, 1, ?)
      ON CONFLICT(email) DO UPDATE SET ${f.map((k) => `${k} = excluded.${k}`).join(', ')}, favorite = excluded.favorite, manual = 1`)
      .run(email, ...v, b.favorite ? 1 : 0, Date.now());
    return json(res, { ok: true });
  }
  if ((m = p.match(/^\/contacts\/(.+)\/mine$/)) && M === 'POST') {
    const b = await readJson(req);
    db.prepare('UPDATE contacts SET manual = ? WHERE email = ?').run(b.mine === false ? 0 : 1, decodeURIComponent(m[1]));
    return json(res, { ok: true });
  }
  if ((m = p.match(/^\/contacts\/(.+)$/)) && M === 'GET') {
    return json(res, db.prepare('SELECT * FROM contacts WHERE lower(email) = lower(?)').get(decodeURIComponent(m[1])) || null);
  }
  if ((m = p.match(/^\/contacts\/(.+)$/)) && M === 'DELETE') { db.prepare('DELETE FROM contacts WHERE email = ?').run(decodeURIComponent(m[1])); return json(res, { ok: true }); }

  // ----- Regeln -----
  if (p === '/rules' && M === 'GET') return json(res, db.prepare('SELECT * FROM rules ORDER BY sort, id').all());
  if (p === '/rules' && M === 'POST') {
    const b = await readJson(req);
    const vals = [b.account_id || null, b.name || '', b.field || 'from', b.op || 'contains', b.value || '', b.action || 'move', b.target || '', b.enabled === false ? 0 : 1];
    if (b.id) db.prepare('UPDATE rules SET account_id=?, name=?, field=?, op=?, value=?, action=?, target=?, enabled=? WHERE id=?').run(...vals, Number(b.id));
    else db.prepare('INSERT INTO rules(account_id, name, field, op, value, action, target, enabled) VALUES(?,?,?,?,?,?,?,?)').run(...vals);
    return json(res, { ok: true });
  }
  if ((m = p.match(/^\/rules\/(\d+)$/)) && M === 'DELETE') { db.prepare('DELETE FROM rules WHERE id = ?').run(Number(m[1])); return json(res, { ok: true }); }
  if ((m = p.match(/^\/rules\/(\d+)\/run$/)) && M === 'POST') {
    // Regel auf den vorhandenen Posteingang anwenden
    const r = db.prepare('SELECT * FROM rules WHERE id = ?').get(Number(m[1]));
    if (!r) return fail(res, 'Regel nicht gefunden', 404);
    const { ruleMatches } = await import('./mail.js');
    const rows = db.prepare(`SELECT m.* FROM messages m JOIN folders f ON f.id = m.folder_id WHERE f.special = 'inbox' ${r.account_id ? 'AND m.account_id = ' + Number(r.account_id) : ''}`).all()
      .filter((x) => ruleMatches(r, x));
    let n = 0;
    for (const [aid, list] of forMessages(rows.map((x) => x.id))) {
      const s = account(aid);
      if (r.action === 'read') await s.setFlags(list, { seen: true });
      else if (r.action === 'flag') await s.setFlags(list, { flagged: true });
      else if (r.action === 'delete') await s.remove(list);
      else if (r.action === 'move') { const t = db.prepare('SELECT id FROM folders WHERE account_id = ? AND path = ?').get(aid, r.target); if (t) await s.move(list, t.id); else continue; }
      n += list.length;
    }
    return json(res, { ok: true, count: n });
  }

  // ----- Kalender -----
  if (p.startsWith('/cal/')) return calApi(req, res, p.slice(4), q, M);

  // ----- Einstellungen & Sonstiges -----
  if (p === '/settings' && M === 'GET') return json(res, getSettings());
  if (p === '/settings' && M === 'PUT') { const b = await readJson(req); const s = setSettings(b); if ('trayAutostart' in b) writeAutostart(s.trayAutostart); if ('updates' in b) updateModeChanged(); emit('settings', s); return json(res, s); }
  // ----- Updates (siehe update.js) -----
  if (p === '/update' && M === 'GET') return json(res, updateState());
  if (p === '/update/check' && M === 'POST') return json(res, await checkUpdate());
  if (p === '/update/install' && M === 'POST') { installUpdate(); return json(res, updateState()); }
  if (p === '/update/restart' && M === 'POST') {
    if (!updateState().ready) return fail(res, 'Es ist kein Update bereit');
    emit('updateRestart', {}); // das Programmfenster startet Sendma neu
    setTimeout(shutdown, 1500); // der Server beendet sich, damit die neue Version startet
    return json(res, { ok: true });
  }
  // ----- Plugins (siehe plugins.js) -----
  if (p.startsWith('/plugins')) await pluginsReady();
  if (p === '/plugins' && M === 'GET') return json(res, pluginList());
  if (p === '/plugins' && M === 'POST') return json(res, await installPlugin(await readBody(req, 50 * 1024 * 1024)));
  if ((m = p.match(/^\/plugins\/([a-z0-9-]+)$/)) && M === 'DELETE') { await removePlugin(m[1]); return json(res, { ok: true }); }
  if ((m = p.match(/^\/plugins\/([a-z0-9-]+)(\/.*)$/))) {
    return pluginHandle(m[1], req, res, m[2], q, { json: (r, d, c) => json(r, d, c), fail: (r, msg, c) => fail(r, msg, c), send, readJson, readBody });
  }
  if (p === '/open-external' && M === 'POST') {
    const b = await readJson(req);
    if (/^(https?:|mailto:)/i.test(b.url || '')) openExternal(b.url);
    return json(res, { ok: true });
  }
  return fail(res, 'Unbekannte Adresse', 404);
}

// ---------- Kalender-API ----------
async function calApi(req, res, p, q, M) {
  let m;
  if (p === '/calendars' && M === 'GET') return json(res, cal.listCalendars());
  if (p === '/calendars' && M === 'POST') { const b = await readJson(req); return json(res, { id: cal.createCalendar(b) }); }
  if ((m = p.match(/^\/calendars\/(\d+)$/))) {
    if (M === 'PUT') { cal.updateCalendar(Number(m[1]), await readJson(req)); return json(res, { ok: true }); }
    if (M === 'DELETE') { cal.deleteCalendar(Number(m[1])); return json(res, { ok: true }); }
  }
  if (p === '/events' && M === 'GET') {
    const from = Number(q.get('from')), to = Number(q.get('to'));
    if (!from || !to || to - from > 400 * 86400000) return fail(res, 'Zeitraum ungültig');
    return json(res, cal.occurrences(from, to));
  }
  if (p === '/events' && M === 'POST') { const b = await readJson(req); return json(res, { id: await cal.createEvent(b) }); }
  if ((m = p.match(/^\/events\/(\d+)$/))) {
    const id = Number(m[1]);
    if (M === 'GET') { const e = cal.getEvent(id); return e ? json(res, e) : fail(res, 'Termin nicht gefunden', 404); }
    if (M === 'PUT') { const b = await readJson(req); return json(res, { id: await cal.updateEvent(id, b) }); }
    if (M === 'DELETE') {
      if (q.get('occurrence')) await cal.deleteOccurrence(id, Number(q.get('occurrence')));
      else await cal.deleteEvent(id);
      return json(res, { ok: true });
    }
  }
  if ((m = p.match(/^\/events\/(\d+)\/move$/)) && M === 'POST') { const b = await readJson(req); return json(res, { id: await cal.moveEvent(Number(m[1]), Number(b.delta) || 0, b.allDay) }); }
  if (p === '/upcoming' && M === 'GET') return json(res, cal.upcoming(Number(q.get('days')) || 7, Number(q.get('limit')) || 8));
  // Einladungen / .ics-Anhänge aus Mails
  if ((p === '/preview' && M === 'GET') || (p === '/import' && M === 'POST')) {
    const b = M === 'POST' ? await readJson(req) : { messageId: q.get('messageId'), part: q.get('part') };
    const row = db.prepare('SELECT account_id, attach_json FROM messages WHERE id = ?').get(Number(b.messageId));
    const att = row && JSON.parse(row.attach_json || '[]').find((a) => a.part === b.part);
    if (!att) return fail(res, 'Anhang nicht gefunden', 404);
    const buf = await account(row.account_id).partBuffer(Number(b.messageId), att.part);
    if (M === 'GET') return json(res, cal.previewIcs(buf));
    return json(res, { ids: await cal.importIcs(buf, Number(b.calendarId)) });
  }
  // Konten
  if (p === '/accounts/test' && M === 'POST') return json(res, await cal.testCaldav(await readJson(req)));
  if (p === '/accounts' && M === 'POST') {
    const b = await readJson(req);
    if (!b.server_url || !b.username || !b.password) return fail(res, 'Bitte Adresse, Benutzername und Passwort angeben');
    return json(res, { id: await cal.addCaldavAccount(b) });
  }
  if ((m = p.match(/^\/accounts\/(\d+)$/)) && M === 'DELETE') { cal.removeAccount(Number(m[1])); return json(res, { ok: true }); }
  if ((m = p.match(/^\/accounts\/(\d+)\/sync$/)) && M === 'POST') { await cal.syncAccount(Number(m[1])); return json(res, { ok: true }); }
  if (p === '/sync' && M === 'POST') { cal.syncAllCalendars(); return json(res, { ok: true }); }
  if (p === '/google/start' && M === 'POST') { const b = await readJson(req); return json(res, { url: cal.googleStart(b), redirect: cal.GOOGLE_REDIRECT }); }
  return fail(res, 'Unbekannte Adresse', 404);
}

function oauthPage(ok, text) {
  return `<!doctype html><meta charset="utf-8"><title>Sendma</title><body style="background:#07061a;color:#f4f2ff;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center;max-width:520px;padding:20px"><h2 style="color:${ok ? '#34d399' : '#fb7185'}">${ok ? 'Google Kalender ist verbunden' : 'Verbindung fehlgeschlagen'}</h2><p style="opacity:.75">${text}</p></div>`;
}

// ---------- Dateien ----------
function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  let file;
  if (p === '/' || p === '/index.html') file = path.join(PUBLIC, 'index.html');
  else if (p === '/icon.svg') file = path.join(APP_DIR, 'assets', 'sendma-icon.svg');
  else if (p.startsWith('/plugins/')) {
    const [, , id, name] = p.split('/');
    const f = pluginFile(id, name || '');
    if (!f) return fail(res, 'Nicht gefunden', 404);
    return fs.readFile(f, (err, data) => (err ? fail(res, 'Nicht gefunden', 404) : send(res, 200, data, MIME[path.extname(f)] || 'application/octet-stream')));
  }
  else if (p.startsWith('/fonts/')) {
    const [, , fam, name] = p.split('/');
    if (!['inter', 'outfit'].includes(fam)) return fail(res, 'Nicht gefunden', 404);
    file = path.join(APP_DIR, 'node_modules', '@fontsource-variable', fam, 'files', path.basename(name));
  } else file = path.join(PUBLIC, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(PUBLIC) && !file.startsWith(path.join(APP_DIR, 'node_modules')) && !file.startsWith(path.join(APP_DIR, 'assets'))) return fail(res, 'Nicht gefunden', 404);
  fs.readFile(file, (err, data) => {
    if (err) return fail(res, 'Nicht gefunden', 404);
    const ext = path.extname(file);
    send(res, 200, data, MIME[ext] || 'application/octet-stream', p.startsWith('/fonts/') ? { 'Cache-Control': 'public, max-age=31536000' } : {});
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  // Nur Aufrufe an 127.0.0.1/localhost annehmen (Schutz vor DNS-Rebinding)
  const host = (req.headers.host || '').replace(/:\d+$/, '');
  if (!['127.0.0.1', 'localhost'].includes(host)) return fail(res, 'Nicht erlaubt', 403);
  // Anmeldung über den Zugangsschlüssel (?t=…) → Cookie
  const t = url.searchParams.get('t');
  if (t && safeEq(t, ACCESS_TOKEN)) {
    res.writeHead(302, { Location: '/', 'Set-Cookie': `sendma_t=${ACCESS_TOKEN}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` });
    return res.end();
  }
  const authed = safeEq(cookies(req).sendma_t, ACCESS_TOKEN);
  if (url.pathname === '/api/ping') return json(res, { ok: true, app: 'sendma' });
  if (url.pathname === '/oauth/google') {
    try { const email = await cal.googleCallback(url.searchParams); return send(res, 200, oauthPage(true, `${esc(email || 'Dein Konto')} – die Kalender werden jetzt in Sendma abgeglichen. Du kannst dieses Fenster schließen.`), 'text/html; charset=utf-8'); }
    catch (e) { return send(res, 400, oauthPage(false, esc(e.message)), 'text/html; charset=utf-8'); }
  }
  if (!authed) {
    if (url.pathname.startsWith('/fonts/') || url.pathname === '/icon.svg') return serveStatic(req, res, url);
    return send(res, 401, `<!doctype html><meta charset="utf-8"><title>Sendma</title><body style="background:#07061a;color:#f4f2ff;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><h2>Bitte Sendma über das Startmenü öffnen.</h2><p style="opacity:.6">Der Zugang ist geschützt.</p></div>`, 'text/html; charset=utf-8');
  }
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    console.error(new Date().toISOString(), req.method, url.pathname, e);
    if (!res.headersSent) fail(res, e.message || 'Fehler', 500);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`${new Date().toISOString()} Sendma ${VERSION} läuft auf http://127.0.0.1:${PORT}`);
  initUpdates({ version: VERSION, emit, sessionEnv, openExternal, mode: () => getSettings().updates });
  syncAll();
  processOutbox();
  cal.syncAllCalendars();
  initPlugins({
    db, encrypt, decrypt, emit, version: VERSION, uploadDir: UPLOAD_DIR,
    // Plugins dürfen Nachrichtenteile lesen und Nachrichten in einen Ordner legen – nicht mehr
    account: (id) => { const a = account(id); return { partBuffer: (mid, part) => a.partBuffer(mid, part), appendToFolder: (fid, raw, flags) => a.appendToFolder(fid, raw, flags) }; },
    saveToDownloads: (name, data) => { const f = uniquePath(downloadsDir(), name); fs.writeFileSync(f, data); return f; },
    openFile: (name, data) => { const dir = path.join(CACHE_DIR, 'open'); fs.mkdirSync(dir, { recursive: true }); const f = uniquePath(dir, name); fs.writeFileSync(f, data); openExternal(f); return f; },
  }).catch((e) => console.error('Plugins', e.message));
});
server.on('error', (e) => { console.error('Server-Fehler', e.message); process.exit(1); });

// ---------- Zeitgesteuertes ----------
let lastFull = Date.now();
setInterval(() => {
  const s = getSettings();
  const mins = Math.max(1, Number(s.syncMinutes) || 5);
  if (Date.now() - lastFull >= mins * 60000) { lastFull = Date.now(); syncAll(); }
}, 30000);
setInterval(processOutbox, 3000);
setInterval(() => { try { cal.checkReminders(); } catch (e) { console.error('Erinnerungen', e.message); } }, 30000);
setTimeout(() => { try { cal.checkReminders(); } catch {} }, 5000);
setInterval(() => cal.syncAllCalendars(), 10 * 60000);
setInterval(() => {
  // zurückgestellte Mails wieder anzeigen
  const due = db.prepare('SELECT id, subject, from_name, from_addr FROM messages WHERE snooze_until IS NOT NULL AND snooze_until <= ?').all(Date.now());
  if (!due.length) return;
  db.prepare(`UPDATE messages SET snooze_until = NULL, seen = 0 WHERE id IN (${due.map((d) => d.id).join(',')})`).run();
  for (const [aid, list] of forMessages(due.map((d) => d.id))) account(aid).setFlags(list, { seen: false }).catch(() => {});
  emit('newmail', { count: due.length, snoozed: true, items: due.slice(0, 5).map((m) => ({ id: m.id, from: m.from_name || m.from_addr, subject: m.subject })) });
}, 30000);
// alte Uploads (älter als 2 Tage) und geöffnete Anhänge aufräumen
setInterval(() => {
  for (const dir of [UPLOAD_DIR, path.join(CACHE_DIR, 'open')]) {
    try { for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); if (Date.now() - fs.statSync(p).mtimeMs > 2 * 86400000) fs.rmSync(p, { force: true }); } } catch {}
  }
}, 3600000);

function shutdown() {
  // Plugins kurz Gelegenheit geben, sauber zu beenden
  Promise.race([stopPlugins(), new Promise((r) => setTimeout(r, 3000))]).finally(() => { try { db.close(); } catch {} process.exit(0); });
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, shutdown);
process.on('unhandledRejection', (e) => console.error('unhandledRejection', e?.message || e));
process.on('uncaughtException', (e) => console.error('uncaughtException', e?.message || e));
