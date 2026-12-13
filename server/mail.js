// Sendma – IMAP-Abgleich und Aktionen je Konto
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { db, tx, getSettings } from './db.js';
import { decrypt } from './secrets.js';
import { APP_DIR, CACHE_DIR } from './paths.js';

const PART_CACHE = path.join(CACHE_DIR, 'parts');
fs.mkdirSync(PART_CACHE, { recursive: true, mode: 0o700 });

let emit = () => {};
export function setEmitter(fn) { emit = fn; }

export const SPECIAL_NAMES = {
  inbox: 'Posteingang', sent: 'Gesendet', drafts: 'Entwürfe', trash: 'Papierkorb', junk: 'Spam', archive: 'Archiv',
};
const SPECIAL_ORDER = { inbox: 0, drafts: 1, sent: 2, archive: 3, junk: 4, trash: 5 };
const SPECIAL_USE = { '\\Inbox': 'inbox', '\\Sent': 'sent', '\\Drafts': 'drafts', '\\Trash': 'trash', '\\Junk': 'junk', '\\Archive': 'archive', '\\All': 'all', '\\Flagged': 'flagged', '\\Important': 'important' };
const NAME_GUESS = [
  ['sent', /^(sent|sent items|sent messages|sent mail|gesendet|gesendete( elemente| objekte| nachrichten)?|postausgang)$/i],
  ['drafts', /^(drafts?|entw(ü|ue)rfe)$/i],
  ['trash', /^(trash|deleted( items| messages)?|papierkorb|gel(ö|oe)scht(e)?( elemente| objekte)?|bin)$/i],
  ['junk', /^(junk( e-?mail)?|spam|bulk mail|unerw(ü|ue)nscht)$/i],
  ['archive', /^(archives?|archiv)$/i],
];

// ---------- kleine Helfer ----------
const addrList = (l) => (l || []).filter((a) => a && (a.address || a.name)).map((a) => ({ name: a.name || '', address: (a.address || '').toLowerCase() }));
const cleanId = (s) => (s || '').trim().replace(/^<|>$/g, '');

function parseHeaders(buf) {
  const out = {};
  if (!buf) return out;
  const txt = buf.toString('utf8').replace(/\r?\n[ \t]+/g, ' ');
  for (const line of txt.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) out[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return out;
}

export function htmlToText(html) {
  return String(html || '')
    .replace(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/[ \t\f\v]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim();
}

function makeSnippet(text) {
  return String(text || '')
    .split('\n').filter((l) => !/^\s*>/.test(l)).join(' ')
    .replace(/\s+/g, ' ').trim().slice(0, 220);
}

function walkStructure(node, out = { text: null, html: null, att: [] }) {
  if (!node) return out;
  if (node.childNodes && node.childNodes.length) {
    for (const c of node.childNodes) walkStructure(c, out);
    return out;
  }
  const type = (node.type || 'text/plain').toLowerCase();
  const filename = node.dispositionParameters?.filename || node.parameters?.name || '';
  const disp = (node.disposition || '').toLowerCase();
  const part = node.part || '1';
  if (!filename && disp !== 'attachment') {
    if (type === 'text/plain' && !out.text) { out.text = part; return out; }
    if (type === 'text/html' && !out.html) { out.html = part; return out; }
  }
  if (type.startsWith('multipart/')) return out;
  out.att.push({
    part, type,
    filename: filename || (type === 'message/rfc822' ? 'Nachricht.eml' : type.startsWith('image/') ? `Bild.${type.split('/')[1]}` : 'Anhang'),
    size: node.encoding === 'base64' ? Math.round((node.size || 0) * 0.74) : node.size || 0,
    cid: cleanId(node.id),
    disposition: disp,
  });
  return out;
}

function upsertContact(name, email, field, date) {
  if (!email || !email.includes('@')) return;
  db.prepare(`INSERT INTO contacts(email, name, ${field}, last) VALUES(?, ?, 1, ?)
    ON CONFLICT(email) DO UPDATE SET ${field} = ${field} + 1, last = MAX(COALESCE(last,0), excluded.last),
    name = CASE WHEN contacts.manual = 1 OR excluded.name = '' THEN contacts.name ELSE COALESCE(NULLIF(excluded.name,''), contacts.name) END`).run(email, name || '', date || Date.now());
}

function notifyDesktop(title, body) {
  try {
    const icon = path.join(APP_DIR, 'assets', 'sendma-icon.svg');
    const p = spawn('notify-send', ['-a', 'Sendma', '-i', icon, title, body], { stdio: 'ignore', detached: true });
    p.on('error', () => {});
    p.unref();
  } catch {}
}

function streamToBuffer(stream, max = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    stream.on('data', (c) => { n += c.length; if (n <= max) chunks.push(c); });
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

export function sanitizeHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<(iframe|object|embed|applet|frameset|frame)[\s\S]*?(<\/\1\s*>|\/>)/gi, '')
    .replace(/<(base|meta[^>]*http-equiv)[^>]*>/gi, '')
    .replace(/<link[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src|action|formaction)\s*=\s*(["'])\s*(javascript|vbscript|data:text\/html)[^"']*\2/gi, '$1="#"');
}

// ---------- Konto-Abgleich ----------
class AccountSync {
  constructor(id) {
    this.id = id;
    this.client = null;
    this.connecting = null;
    this.syncing = false;
    this.syncQueued = false;
    this.bodyLoop = false;
    this.backoff = 2000;
    this.stopped = false;
    this.status = 'getrennt';
    this.progress = null;
    this.existsTimer = null;
    this.firstSyncDone = false;
  }

  acc() { return db.prepare('SELECT * FROM accounts WHERE id = ?').get(this.id); }

  setStatus(status, extra = {}) {
    this.status = status;
    Object.assign(this, extra);
    emit('account', { id: this.id, status, progress: this.progress, error: this.error || null });
  }

  async getClient() {
    if (this.client && this.client.usable) return this.client;
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      const a = this.acc();
      if (!a) throw new Error('Konto nicht gefunden');
      const c = new ImapFlow({
        host: a.imap_host, port: a.imap_port, secure: Number(a.imap_secure) === 1,
        doSTARTTLS: Number(a.imap_secure) === 0 ? true : undefined,
        auth: { user: a.username || a.email, pass: decrypt(a.secret) },
        logger: false, emitLogs: false,
        tls: { rejectUnauthorized: !process.env.SENDMA_INSECURE_TLS },
        connectionTimeout: 20000, greetingTimeout: 15000, socketTimeout: 5 * 60 * 1000,
        maxIdleTime: 4 * 60 * 1000,
      });
      c.on('error', (e) => { this.error = e.message; });
      c.on('close', () => {
        if (this.client === c) this.client = null;
        if (!this.stopped) {
          this.setStatus('getrennt');
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => this.sync().catch(() => {}), this.backoff);
          this.backoff = Math.min(this.backoff * 2, 5 * 60 * 1000);
        }
      });
      c.on('exists', (d) => {
        clearTimeout(this.existsTimer);
        this.existsTimer = setTimeout(() => this.syncFolderByPath(d.path).catch(() => {}), 400);
      });
      c.on('expunge', (d) => {
        clearTimeout(this.existsTimer);
        this.existsTimer = setTimeout(() => this.syncFolderByPath(d.path).catch(() => {}), 400);
      });
      c.on('flags', (d) => {
        if (!d.uid) return;
        const f = db.prepare('SELECT id FROM folders WHERE account_id = ? AND path = ?').get(this.id, d.path);
        if (!f) return;
        const fl = d.flags || new Set();
        db.prepare('UPDATE messages SET seen = ?, flagged = ?, answered = ? WHERE folder_id = ? AND uid = ?')
          .run(fl.has('\\Seen') ? 1 : 0, fl.has('\\Flagged') ? 1 : 0, fl.has('\\Answered') ? 1 : 0, f.id, d.uid);
        this.updateCounts(f.id);
        emit('changed', { accountId: this.id, folders: [f.id] });
      });
      await c.connect();
      this.client = c;
      this.backoff = 2000;
      this.error = null;
      db.prepare('UPDATE accounts SET sync_error = NULL WHERE id = ?').run(this.id);
      return c;
    })();
    try { return await this.connecting; }
    catch (e) {
      const msg = friendlyError(e);
      this.error = msg;
      db.prepare('UPDATE accounts SET sync_error = ? WHERE id = ?').run(msg, this.id);
      this.setStatus('fehler');
      if (!this.stopped) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => this.sync().catch(() => {}), this.backoff);
        this.backoff = Math.min(this.backoff * 2, 5 * 60 * 1000);
      }
      throw new Error(msg);
    } finally { this.connecting = null; }
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    try { this.client?.logout(); } catch {}
    this.client = null;
  }

  // Ordnerliste abgleichen
  async syncFolders() {
    const c = await this.getClient();
    const list = await c.list();
    const seen = new Set();
    const usedSpecial = new Set();
    // zuerst echte Sonderordner-Kennzeichen, danach Namensraten
    const rows = list.map((m) => {
      let special = SPECIAL_USE[m.specialUse] || null;
      if (m.path.toUpperCase() === 'INBOX') special = 'inbox';
      return { m, special };
    });
    for (const r of rows) if (r.special) usedSpecial.add(r.special);
    for (const r of rows) {
      if (r.special) continue;
      for (const [sp, re] of NAME_GUESS) {
        if (!usedSpecial.has(sp) && re.test(r.m.name)) { r.special = sp; usedSpecial.add(sp); break; }
      }
    }
    tx(() => {
      for (const { m, special } of rows) {
        seen.add(m.path);
        const noselect = m.flags?.has('\\Noselect') || m.flags?.has('\\NonExistent') ? 1 : 0;
        const parent = m.parentPath || (m.delimiter && m.path.includes(m.delimiter) ? m.path.slice(0, m.path.lastIndexOf(m.delimiter)) : null);
        db.prepare(`INSERT INTO folders(account_id, path, name, delimiter, special, parent_path, noselect, sort)
          VALUES(?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(account_id, path) DO UPDATE SET name = excluded.name, delimiter = excluded.delimiter, special = excluded.special,
          parent_path = excluded.parent_path, noselect = excluded.noselect, sort = excluded.sort`)
          .run(this.id, m.path, m.name, m.delimiter || '/', special, parent, noselect, special in SPECIAL_ORDER ? SPECIAL_ORDER[special] : 10);
      }
      for (const f of db.prepare('SELECT id, path FROM folders WHERE account_id = ?').all(this.id)) {
        if (!seen.has(f.path)) {
          db.prepare('DELETE FROM messages_fts WHERE rowid IN (SELECT id FROM messages WHERE folder_id = ?)').run(f.id);
          db.prepare('DELETE FROM folders WHERE id = ?').run(f.id);
        }
      }
    });
    emit('folders', { accountId: this.id });
  }

  syncable() {
    return db.prepare(`SELECT * FROM folders WHERE account_id = ? AND noselect = 0 AND COALESCE(special,'') NOT IN ('all','important','flagged')
      ORDER BY CASE special WHEN 'inbox' THEN 0 WHEN 'sent' THEN 1 WHEN 'drafts' THEN 2 ELSE 3 END, path`).all(this.id);
  }

  // Gesamter Abgleich
  async sync() {
    if (this.stopped) return;
    if (this.syncing) { this.syncQueued = true; return; }
    this.syncing = true;
    try {
      this.setStatus('verbinde');
      await this.getClient();
      this.setStatus('abgleich', { progress: { step: 'Ordner' } });
      await this.syncFolders();
      const folders = this.syncable();
      let i = 0;
      for (const f of folders) {
        i++;
        this.progress = { step: f.special ? SPECIAL_NAMES[f.special] || f.name : f.name, done: i, total: folders.length };
        emit('account', { id: this.id, status: 'abgleich', progress: this.progress });
        try { await this.syncFolder(f.id); } catch (e) { console.error('Ordner', f.path, e.message); if (!this.client) throw e; }
      }
      await this.updateQuota().catch(() => {});
      db.prepare('UPDATE accounts SET last_sync = ?, sync_error = NULL WHERE id = ?').run(Date.now(), this.id);
      this.firstSyncDone = true;
      this.progress = null;
      this.setStatus('bereit');
      this.loadBodies().catch((e) => console.error('Inhalte', e.message));
      // Posteingang auswählen → der Server meldet neue Mails sofort (IDLE)
      try { const c = await this.getClient(); await c.mailboxOpen('INBOX'); } catch {}
    } catch (e) {
      this.error = friendlyError(e);
      db.prepare('UPDATE accounts SET sync_error = ? WHERE id = ?').run(this.error, this.id);
      this.setStatus('fehler');
    } finally {
      this.syncing = false;
      if (this.syncQueued) { this.syncQueued = false; setTimeout(() => this.sync(), 500); }
    }
  }

  async syncFolderByPath(p) {
    const f = db.prepare('SELECT id FROM folders WHERE account_id = ? AND path = ?').get(this.id, p);
    if (!f) return;
    await this.syncFolder(f.id);
    this.loadBodies().catch(() => {});
  }

  async syncFolder(folderId) {
    const f = db.prepare('SELECT * FROM folders WHERE id = ?').get(folderId);
    if (!f || f.noselect) return;
    const c = await this.getClient();
    const lock = await c.getMailboxLock(f.path);
    const newInbox = [];
    try {
      const mb = c.mailbox;
      const uv = String(mb.uidValidity);
      if (f.uidvalidity && f.uidvalidity !== uv) {
        db.prepare('DELETE FROM messages_fts WHERE rowid IN (SELECT id FROM messages WHERE folder_id = ?)').run(f.id);
        db.prepare('DELETE FROM messages WHERE folder_id = ?').run(f.id);
        f.last_uid = 0;
      }
      db.prepare('UPDATE folders SET uidvalidity = ? WHERE id = ?').run(uv, f.id);

      const remote = new Map();
      if (mb.exists > 0) {
        for await (const m of c.fetch('1:*', { uid: true, flags: true })) remote.set(m.uid, m.flags || new Set());
      }
      const local = db.prepare('SELECT id, uid, seen, flagged, answered FROM messages WHERE folder_id = ?').all(f.id);
      const localUids = new Set();
      const changed = [];
      tx(() => {
        for (const l of local) {
          localUids.add(l.uid);
          const fl = remote.get(l.uid);
          if (!fl) {
            db.prepare('DELETE FROM messages_fts WHERE rowid = ?').run(l.id);
            db.prepare('DELETE FROM messages WHERE id = ?').run(l.id);
            changed.push(l.id);
            continue;
          }
          const s = fl.has('\\Seen') ? 1 : 0, fg = fl.has('\\Flagged') ? 1 : 0, an = fl.has('\\Answered') ? 1 : 0;
          if (s !== l.seen || fg !== l.flagged || an !== l.answered) {
            db.prepare('UPDATE messages SET seen = ?, flagged = ?, answered = ? WHERE id = ?').run(s, fg, an, l.id);
            changed.push(l.id);
          }
        }
      });

      const newUids = [...remote.keys()].filter((u) => !localUids.has(u)).sort((a, b) => b - a);
      const isInitial = !f.last_uid;
      for (let i = 0; i < newUids.length; i += 200) {
        const batch = newUids.slice(i, i + 200);
        const items = [];
        for await (const m of c.fetch(batch.join(','), {
          uid: true, flags: true, envelope: true, bodyStructure: true, internalDate: true, size: true,
          headers: ['references', 'list-unsubscribe', 'x-priority', 'importance'],
        }, { uid: true })) items.push(m);
        tx(() => {
          for (const m of items) {
            const id = this.insertMessage(f, m);
            if (id && f.special === 'inbox' && !isInitial && !(m.flags || new Set()).has('\\Seen')) newInbox.push(id);
          }
        });
        if (newUids.length > 200) {
          this.progress = { ...(this.progress || {}), step: f.special ? SPECIAL_NAMES[f.special] : f.name, mails: Math.min(i + 200, newUids.length), mailsTotal: newUids.length };
          emit('account', { id: this.id, status: 'abgleich', progress: this.progress });
          emit('changed', { accountId: this.id, folders: [f.id] });
        }
      }
      const maxUid = Math.max(f.last_uid || 0, ...remote.keys(), 0);
      db.prepare('UPDATE folders SET last_uid = ? WHERE id = ?').run(maxUid, f.id);
      this.updateCounts(f.id);
      if (changed.length || newUids.length) emit('changed', { accountId: this.id, folders: [f.id] });
    } finally { lock.release(); }

    if (newInbox.length) await this.handleNewMail(newInbox);
  }

  insertMessage(f, m) {
    const env = m.envelope || {};
    const hd = parseHeaders(m.headers);
    const st = walkStructure(m.bodyStructure);
    const from = addrList(env.from)[0] || addrList(env.sender)[0] || { name: '', address: '' };
    const to = addrList(env.to), cc = addrList(env.cc), bcc = addrList(env.bcc);
    const msgid = cleanId(env.messageId);
    const irt = cleanId(env.inReplyTo);
    const refs = (hd.references || '').match(/<[^>]+>/g)?.map(cleanId) || [];
    let thread = null;
    const cands = [...refs, irt].filter(Boolean);
    if (cands.length) {
      const q = db.prepare(`SELECT thread_id FROM messages WHERE account_id = ? AND msgid IN (${cands.map(() => '?').join(',')}) LIMIT 1`).get(this.id, ...cands);
      thread = q?.thread_id || cands[0];
    }
    if (!thread && msgid) {
      // Antworten, die schon vor dieser Nachricht da waren, übernehmen
      const q = db.prepare('SELECT thread_id FROM messages WHERE account_id = ? AND (refs LIKE ? OR in_reply_to = ?) LIMIT 1').get(this.id, `%${msgid}%`, msgid);
      thread = q?.thread_id || msgid;
    }
    const fl = m.flags || new Set();
    const pr = /^[12]/.test(hd['x-priority'] || '') || /high/i.test(hd.importance || '') ? 1 : 0;
    const hasAttach = st.att.some((a) => a.disposition === 'attachment' || !a.cid) ? 1 : 0;
    const date = (env.date && !isNaN(new Date(env.date)) ? new Date(env.date) : m.internalDate ? new Date(m.internalDate) : new Date()).getTime();
    const r = db.prepare(`INSERT OR IGNORE INTO messages(account_id, folder_id, uid, msgid, thread_id, in_reply_to, refs, subject, from_name, from_addr,
      to_json, cc_json, bcc_json, reply_to, date, size, seen, flagged, answered, draft, has_attach, attach_json, text_part, html_part, list_unsub, priority)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      this.id, f.id, m.uid, msgid, thread || `u${f.id}-${m.uid}`, irt, refs.join(' '), env.subject || '', from.name, from.address,
      JSON.stringify(to), JSON.stringify(cc), JSON.stringify(bcc), JSON.stringify(addrList(env.replyTo)), date, m.size || 0,
      fl.has('\\Seen') ? 1 : 0, fl.has('\\Flagged') ? 1 : 0, fl.has('\\Answered') ? 1 : 0, fl.has('\\Draft') ? 1 : 0,
      hasAttach, JSON.stringify(st.att), st.text, st.html, hd['list-unsubscribe'] || null, pr);
    if (!r.changes) return null;
    const id = Number(r.lastInsertRowid);
    db.prepare('INSERT INTO messages_fts(rowid, subject, sender, recipients, body, attachments) VALUES(?,?,?,?,?,?)').run(
      id, env.subject || '', `${from.name} ${from.address}`, [...to, ...cc, ...bcc].map((a) => `${a.name} ${a.address}`).join(' '),
      '', st.att.filter((a) => !a.cid || a.disposition === 'attachment').map((a) => a.filename).join(' '));
    if (f.special === 'sent') for (const a of [...to, ...cc, ...bcc]) upsertContact(a.name, a.address, 'sent', date);
    else if (!['junk', 'trash', 'drafts'].includes(f.special)) upsertContact(from.name, from.address, 'received', date);
    return id;
  }

  updateCounts(folderId) {
    db.prepare(`UPDATE folders SET total = (SELECT COUNT(*) FROM messages WHERE folder_id = ?),
      unread = (SELECT COUNT(*) FROM messages WHERE folder_id = ? AND seen = 0) WHERE id = ?`).run(folderId, folderId, folderId);
  }

  async handleNewMail(ids) {
    const rules = db.prepare('SELECT * FROM rules WHERE enabled = 1 AND (account_id IS NULL OR account_id = ?) ORDER BY sort, id').all(this.id);
    const remaining = [];
    for (const id of ids) {
      const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
      if (!m) continue;
      let handled = false;
      for (const r of rules) {
        if (!ruleMatches(r, m)) continue;
        try {
          if (r.action === 'read') await this.setFlags([id], { seen: true });
          else if (r.action === 'flag') await this.setFlags([id], { flagged: true });
          else if (r.action === 'delete') { await this.remove([id]); handled = true; }
          else if (r.action === 'move' && r.target) {
            const t = db.prepare('SELECT id FROM folders WHERE account_id = ? AND path = ?').get(this.id, r.target);
            if (t) { await this.move([id], t.id); handled = true; }
          }
        } catch (e) { console.error('Regel', r.name, e.message); }
        if (handled) break;
      }
      if (!handled) remaining.push(m);
    }
    const unread = remaining.filter((m) => !m.seen);
    if (!unread.length) return;
    emit('newmail', { accountId: this.id, count: unread.length, items: unread.slice(0, 5).map((m) => ({ id: m.id, from: m.from_name || m.from_addr, subject: m.subject })) });
    const s = getSettings();
    if (s.notify) {
      if (unread.length === 1) notifyDesktop(unread[0].from_name || unread[0].from_addr || 'Neue E-Mail', unread[0].subject || '(kein Betreff)');
      else notifyDesktop(`${unread.length} neue E-Mails`, unread.slice(0, 3).map((m) => `${m.from_name || m.from_addr}: ${m.subject}`).join('\n'));
    }
  }

  async updateQuota() {
    const c = await this.getClient();
    if (!c.capabilities?.has('QUOTA')) return;
    const q = await c.getQuota('INBOX');
    if (q && q.storage) {
      db.prepare('UPDATE accounts SET quota_used = ?, quota_total = ? WHERE id = ?').run(q.storage.usage ?? q.storage.used ?? 0, q.storage.limit || 0, this.id);
    }
  }

  // Inhalte (Text/HTML) nachladen – neueste zuerst, im Hintergrund
  async loadBodies() {
    if (this.bodyLoop) return;
    this.bodyLoop = true;
    try {
      for (;;) {
        if (this.stopped) break;
        const rows = db.prepare(`SELECT m.id, m.folder_id FROM messages m JOIN folders f ON f.id = m.folder_id
          WHERE m.account_id = ? AND m.has_body = 0 ORDER BY m.date DESC LIMIT 40`).all(this.id);
        if (!rows.length) break;
        const byFolder = new Map();
        for (const r of rows) { if (!byFolder.has(r.folder_id)) byFolder.set(r.folder_id, []); byFolder.get(r.folder_id).push(r.id); }
        for (const [fid, ids] of byFolder) {
          for (const id of ids) {
            try { await this.ensureBody(id); }
            catch (e) {
              db.prepare('UPDATE messages SET has_body = -1 WHERE id = ?').run(id);
              if (!this.client) throw e;
            }
          }
          emit('bodies', { accountId: this.id, folder: fid });
        }
        const left = db.prepare('SELECT COUNT(*) n FROM messages WHERE account_id = ? AND has_body = 0').get(this.id).n;
        emit('progress', { id: this.id, progress: left ? { kind: 'index', left } : null });
        await new Promise((r) => setTimeout(r, 30));
      }
      emit('progress', { id: this.id, progress: null });
    } finally { this.bodyLoop = false; }
  }

  async ensureBody(id) {
    const m = db.prepare('SELECT m.*, f.path FROM messages m JOIN folders f ON f.id = m.folder_id WHERE m.id = ?').get(id);
    if (!m) throw new Error('Nachricht nicht gefunden');
    if (m.has_body === 1) return m;
    const c = await this.getClient();
    const lock = await c.getMailboxLock(m.path);
    let text = '', html = '';
    try {
      const big = (m.size || 0) > 25 * 1024 * 1024;
      if ((m.text_part || m.html_part) && big) {
        if (m.text_part) { const d = await c.download(String(m.uid), m.text_part, { uid: true }); text = (await streamToBuffer(d.content, 4 << 20)).toString('utf8'); }
        if (m.html_part) { const d = await c.download(String(m.uid), m.html_part, { uid: true }); html = (await streamToBuffer(d.content, 6 << 20)).toString('utf8'); }
      } else {
        // vollständig laden und mit mailparser auswerten (zuverlässig bei allen Zeichensätzen)
        const d = await c.download(String(m.uid), undefined, { uid: true });
        const raw = await streamToBuffer(d.content);
        const p = await simpleParser(raw, { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true });
        text = p.text || '';
        html = typeof p.html === 'string' ? p.html : '';
      }
    } finally { lock.release(); }
    if (!text && html) text = htmlToText(html);
    const snippet = makeSnippet(text);
    tx(() => {
      db.prepare('UPDATE messages SET body_html = ?, snippet = ?, has_body = 1 WHERE id = ?').run(html || null, snippet, id);
      db.prepare('UPDATE messages_fts SET body = ? WHERE rowid = ?').run(text.slice(0, 1_000_000), id);
    });
    return db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
  }

  // ---------- Aktionen ----------
  groupByFolder(ids) {
    const rows = db.prepare(`SELECT m.id, m.uid, m.folder_id, f.path, f.special FROM messages m JOIN folders f ON f.id = m.folder_id
      WHERE m.account_id = ? AND m.id IN (${ids.map(() => '?').join(',') || 'NULL'})`).all(this.id, ...ids);
    const g = new Map();
    for (const r of rows) { if (!g.has(r.folder_id)) g.set(r.folder_id, { path: r.path, special: r.special, rows: [] }); g.get(r.folder_id).rows.push(r); }
    return g;
  }

  async setFlags(ids, { seen, flagged, answered }) {
    const c = await this.getClient();
    for (const [fid, g] of this.groupByFolder(ids)) {
      const uids = g.rows.map((r) => r.uid).join(',');
      const lock = await c.getMailboxLock(g.path);
      try {
        const add = [], del = [];
        if (seen !== undefined) (seen ? add : del).push('\\Seen');
        if (flagged !== undefined) (flagged ? add : del).push('\\Flagged');
        if (answered !== undefined) (answered ? add : del).push('\\Answered');
        if (add.length) await c.messageFlagsAdd(uids, add, { uid: true });
        if (del.length) await c.messageFlagsRemove(uids, del, { uid: true });
      } finally { lock.release(); }
      const sets = [];
      if (seen !== undefined) sets.push(`seen = ${seen ? 1 : 0}`);
      if (flagged !== undefined) sets.push(`flagged = ${flagged ? 1 : 0}`);
      if (answered !== undefined) sets.push(`answered = ${answered ? 1 : 0}`);
      db.prepare(`UPDATE messages SET ${sets.join(', ')} WHERE id IN (${g.rows.map((r) => r.id).join(',')})`).run();
      this.updateCounts(fid);
    }
    emit('changed', { accountId: this.id });
  }

  dropLocal(rows) {
    tx(() => {
      for (const r of rows) {
        db.prepare('DELETE FROM messages_fts WHERE rowid = ?').run(r.id);
        db.prepare('DELETE FROM messages WHERE id = ?').run(r.id);
      }
    });
  }

  async move(ids, targetFolderId) {
    const t = db.prepare('SELECT * FROM folders WHERE id = ? AND account_id = ?').get(targetFolderId, this.id);
    if (!t) throw new Error('Zielordner gehört nicht zu diesem Konto');
    const c = await this.getClient();
    for (const [fid, g] of this.groupByFolder(ids)) {
      if (fid === t.id) continue;
      const lock = await c.getMailboxLock(g.path);
      try { await c.messageMove(g.rows.map((r) => r.uid).join(','), t.path, { uid: true }); }
      finally { lock.release(); }
      this.dropLocal(g.rows);
      this.updateCounts(fid);
    }
    emit('changed', { accountId: this.id });
    this.syncFolder(t.id).then(() => this.loadBodies()).catch(() => {});
  }

  special(sp) { return db.prepare('SELECT * FROM folders WHERE account_id = ? AND special = ?').get(this.id, sp); }

  async ensureSpecial(sp) {
    let f = this.special(sp);
    if (f) return f;
    const c = await this.getClient();
    const name = SPECIAL_NAMES[sp];
    try { await c.mailboxCreate(name); } catch {}
    await this.syncFolders();
    f = db.prepare('SELECT * FROM folders WHERE account_id = ? AND path = ?').get(this.id, name);
    if (f && !f.special) { db.prepare('UPDATE folders SET special = ? WHERE id = ?').run(sp, f.id); f.special = sp; }
    return f;
  }

  async remove(ids) {
    const groups = this.groupByFolder(ids);
    // Papierkorb anlegen, falls es keinen gibt – sonst wäre Löschen endgültig
    const needTrash = [...groups.values()].some((g) => g.special !== 'trash');
    const trash = needTrash ? await this.ensureSpecial('trash') : this.special('trash');
    const c = await this.getClient();
    for (const [fid, g] of groups) {
      const uids = g.rows.map((r) => r.uid).join(',');
      const lock = await c.getMailboxLock(g.path);
      try {
        if (!trash || g.special === 'trash') await c.messageDelete(uids, { uid: true });
        else await c.messageMove(uids, trash.path, { uid: true });
      } finally { lock.release(); }
      this.dropLocal(g.rows);
      this.updateCounts(fid);
    }
    emit('changed', { accountId: this.id });
    if (trash) this.syncFolder(trash.id).catch(() => {});
  }

  async archive(ids) { const a = await this.ensureSpecial('archive'); if (a) await this.move(ids, a.id); }
  async spam(ids) { const j = await this.ensureSpecial('junk'); if (j) await this.move(ids, j.id); }

  async emptyFolder(folderId) {
    const f = db.prepare('SELECT * FROM folders WHERE id = ? AND account_id = ?').get(folderId, this.id);
    if (!f) return;
    const c = await this.getClient();
    const lock = await c.getMailboxLock(f.path);
    try { if (c.mailbox.exists) await c.messageDelete('1:*'); } finally { lock.release(); }
    db.prepare('DELETE FROM messages_fts WHERE rowid IN (SELECT id FROM messages WHERE folder_id = ?)').run(f.id);
    db.prepare('DELETE FROM messages WHERE folder_id = ?').run(f.id);
    this.updateCounts(f.id);
    emit('changed', { accountId: this.id, folders: [f.id] });
  }

  async createFolder(name, parentPath) {
    const c = await this.getClient();
    let p = name;
    if (parentPath) {
      const parent = db.prepare('SELECT * FROM folders WHERE account_id = ? AND path = ?').get(this.id, parentPath);
      p = `${parentPath}${parent?.delimiter || '/'}${name}`;
    }
    await c.mailboxCreate(p);
    try { await c.mailboxSubscribe(p); } catch {}
    await this.syncFolders();
  }

  async renameFolder(folderId, newName) {
    const f = db.prepare('SELECT * FROM folders WHERE id = ? AND account_id = ?').get(folderId, this.id);
    if (!f || f.special === 'inbox') throw new Error('Dieser Ordner kann nicht umbenannt werden');
    const c = await this.getClient();
    const np = f.parent_path ? `${f.parent_path}${f.delimiter || '/'}${newName}` : newName;
    await c.mailboxRename(f.path, np);
    db.prepare('UPDATE folders SET path = ?, name = ? WHERE id = ?').run(np, newName, f.id);
    await this.syncFolders();
  }

  async deleteFolder(folderId) {
    const f = db.prepare('SELECT * FROM folders WHERE id = ? AND account_id = ?').get(folderId, this.id);
    if (!f || f.special) throw new Error('Sonderordner können nicht gelöscht werden');
    const c = await this.getClient();
    await c.mailboxDelete(f.path);
    await this.syncFolders();
  }

  async appendTo(special, raw, flags = ['\\Seen']) {
    const f = await this.ensureSpecial(special);
    if (!f) return;
    const c = await this.getClient();
    await c.append(f.path, raw, flags);
    this.syncFolder(f.id).then(() => this.loadBodies()).catch(() => {});
  }

  // Nachricht in einen bestimmten Ordner legen (z. B. aus einem Archiv zurücklegen)
  async appendToFolder(folderId, raw, flags = ['\\Seen']) {
    const f = db.prepare('SELECT * FROM folders WHERE id = ? AND account_id = ?').get(folderId, this.id);
    if (!f) throw new Error('Zielordner gehört nicht zu diesem Konto');
    const c = await this.getClient();
    await c.append(f.path, raw, flags);
    this.syncFolder(f.id).then(() => this.loadBodies()).catch(() => {});
  }

  // Endgültig auf dem Server löschen, ohne Papierkorb (nur für Nachrichten, die nachweislich archiviert sind)
  async purge(ids) {
    const c = await this.getClient();
    for (const [fid, g] of this.groupByFolder(ids)) {
      const lock = await c.getMailboxLock(g.path);
      try { await c.messageDelete(g.rows.map((r) => r.uid).join(','), { uid: true }); }
      finally { lock.release(); }
      this.dropLocal(g.rows);
      this.updateCounts(fid);
    }
    emit('changed', { accountId: this.id });
  }

  async findByMsgId(msgid) {
    return db.prepare('SELECT id FROM messages WHERE account_id = ? AND msgid = ?').all(this.id, cleanId(msgid)).map((r) => r.id);
  }

  async partBuffer(id, part) {
    const m = db.prepare('SELECT m.uid, m.size, f.path FROM messages m JOIN folders f ON f.id = m.folder_id WHERE m.id = ?').get(id);
    if (!m) throw new Error('Nachricht nicht gefunden');
    const cacheFile = path.join(PART_CACHE, `${id}_${String(part || 'full').replace(/[^0-9a-z.]/gi, '_')}`);
    try { return fs.readFileSync(cacheFile); } catch {}
    const c = await this.getClient();
    const lock = await c.getMailboxLock(m.path);
    let buf;
    try {
      const d = await c.download(String(m.uid), part || undefined, { uid: true });
      buf = await streamToBuffer(d.content, 200 * 1024 * 1024);
    } finally { lock.release(); }
    if (part && buf.length < 30 * 1024 * 1024) { try { fs.writeFileSync(cacheFile, buf, { mode: 0o600 }); } catch {} }
    return buf;
  }
}

export function ruleMatches(r, m) {
  const v = String(r.value || '').toLowerCase();
  if (!v) return false;
  let hay = '';
  if (r.field === 'from') hay = `${m.from_name} ${m.from_addr}`;
  else if (r.field === 'to') hay = `${m.to_json} ${m.cc_json}`;
  else if (r.field === 'subject') hay = m.subject || '';
  else hay = `${m.from_name} ${m.from_addr} ${m.subject} ${m.snippet || ''}`;
  hay = hay.toLowerCase();
  if (r.op === 'equals') return hay.trim() === v || hay.split(/[\s,"]+/).includes(v);
  if (r.op === 'starts') return hay.startsWith(v);
  if (r.op === 'not') return !hay.includes(v);
  return hay.includes(v);
}

export function friendlyError(e) {
  const m = String(e?.responseText || e?.message || e || '');
  const code = e?.code || '';
  if (e?.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials|authentication failed|LOGIN failed|535|Username and Password not accepted/i.test(m))
    return 'Anmeldung abgelehnt – Benutzername oder Passwort stimmt nicht (bei manchen Anbietern ist ein App-Passwort nötig).';
  if (code === 'ENOTFOUND' || /ENOTFOUND|getaddrinfo/i.test(m)) return 'Server nicht gefunden – Servername prüfen oder Internetverbindung fehlt.';
  if (code === 'ECONNREFUSED' || /ECONNREFUSED/.test(m)) return 'Verbindung abgelehnt – Port oder Verschlüsselung prüfen.';
  if (/ETIMEDOUT|timeout|Timed out/i.test(m) || code === 'ETIMEDOUT') return 'Zeitüberschreitung – der Server antwortet nicht.';
  if (/certificate|self.signed|SSL|wrong version number|EPROTO/i.test(m)) return 'Problem mit der Verschlüsselung (SSL/TLS) – Port und Verschlüsselungsart prüfen.';
  if (/ECONNRESET|socket hang up|Connection not available|closed/i.test(m)) return 'Verbindung zum Server wurde unterbrochen.';
  return m || 'Unbekannter Fehler';
}

// ---------- Verwaltung aller Konten ----------
const syncs = new Map();

export function account(id) {
  id = Number(id);
  if (!syncs.has(id)) syncs.set(id, new AccountSync(id));
  return syncs.get(id);
}
export function accountStatus(id) {
  const s = syncs.get(Number(id));
  return s ? { status: s.status, progress: s.progress, error: s.error || null } : { status: 'getrennt', progress: null, error: null };
}
export function stopAccount(id) {
  const s = syncs.get(Number(id));
  if (s) { s.stop(); syncs.delete(Number(id)); }
}
export function syncAll() {
  for (const a of db.prepare('SELECT id FROM accounts').all()) account(a.id).sync().catch(() => {});
}
export function forMessages(ids) {
  // Nachrichten nach Konto aufteilen
  const rows = db.prepare(`SELECT id, account_id FROM messages WHERE id IN (${ids.map(() => '?').join(',') || 'NULL'})`).all(...ids);
  const g = new Map();
  for (const r of rows) { if (!g.has(r.account_id)) g.set(r.account_id, []); g.get(r.account_id).push(r.id); }
  return g;
}

export async function testImap(cfg) {
  const c = new ImapFlow({
    host: cfg.imap_host, port: Number(cfg.imap_port), secure: Number(cfg.imap_secure) === 1,
    doSTARTTLS: Number(cfg.imap_secure) === 0 ? true : undefined,
    auth: { user: cfg.username || cfg.email, pass: cfg.password },
    logger: false, tls: { rejectUnauthorized: !process.env.SENDMA_INSECURE_TLS }, connectionTimeout: 15000, greetingTimeout: 12000,
  });
  c.on('error', () => {});
  try { await c.connect(); await c.logout(); return true; }
  catch (e) { throw new Error(friendlyError(e)); }
}

export function parseRaw(raw) { return simpleParser(raw); }
