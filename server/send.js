// Sendma – E-Mails senden (SMTP) mit Postausgang für „Rückgängig“ und „Später senden“
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.js';
import { decrypt } from './secrets.js';
import { UPLOAD_DIR } from './paths.js';
import { account, friendlyError, htmlToText } from './mail.js';

let emit = () => {};
export function setSendEmitter(fn) { emit = fn; }

export function transportFor(cfg, pass) {
  return nodemailer.createTransport({
    // smtp_secure: 1 = SSL/TLS, 0 = STARTTLS (Pflicht), 2 = unverschlüsselt
    host: cfg.smtp_host, port: Number(cfg.smtp_port), secure: Number(cfg.smtp_secure) === 1,
    requireTLS: Number(cfg.smtp_secure) === 0,
    auth: { user: cfg.username || cfg.email, pass },
    tls: { rejectUnauthorized: !process.env.SENDMA_INSECURE_TLS },
    connectionTimeout: 20000, greetingTimeout: 15000, socketTimeout: 60000,
  });
}

export async function testSmtp(cfg) {
  const t = transportFor(cfg, cfg.password);
  try { await t.verify(); return true; }
  catch (e) { throw new Error(friendlyError(e)); }
  finally { t.close(); }
}

const fmt = (a) => (a.name ? { name: a.name, address: a.address } : a.address);

async function buildRaw(acc, d) {
  const domain = (acc.email.split('@')[1] || 'sendma.local');
  const messageId = `<${crypto.randomUUID()}@${domain}>`;
  const attachments = [];
  for (const a of d.attachments || []) {
    if (a.uploadId) {
      const file = path.join(UPLOAD_DIR, path.basename(a.uploadId));
      if (fs.existsSync(file)) attachments.push({ filename: a.filename, content: fs.readFileSync(file), contentType: a.type || undefined });
    } else if (a.messageId && a.part) {
      const m = db.prepare('SELECT account_id FROM messages WHERE id = ?').get(a.messageId);
      if (m) attachments.push({ filename: a.filename, content: await account(m.account_id).partBuffer(a.messageId, a.part), contentType: a.type || undefined });
    }
  }
  const html = d.format === 'text' ? undefined : d.html;
  const text = d.format === 'text' ? (d.text || '') : htmlToText(d.html || '');
  const headers = {};
  if (d.readReceipt) headers['Disposition-Notification-To'] = acc.email;
  const opts = {
    from: { name: acc.display_name || acc.name || '', address: acc.email },
    to: (d.to || []).map(fmt), cc: (d.cc || []).map(fmt), bcc: (d.bcc || []).map(fmt),
    subject: d.subject || '',
    text, html, attachments, messageId,
    inReplyTo: d.inReplyTo || undefined,
    references: d.references || undefined,
    priority: d.priority ? 'high' : 'normal',
    headers,
    date: new Date(),
  };
  const raw = await new Promise((res, rej) => new MailComposer(opts).compile().build((e, m) => (e ? rej(e) : res(m))));
  return { raw, messageId, opts };
}

export async function sendNow(row) {
  const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(row.account_id);
  if (!acc) throw new Error('Konto nicht gefunden');
  const d = JSON.parse(row.data);
  const { raw, messageId } = await buildRaw(acc, d);
  const rcpt = [...(d.to || []), ...(d.cc || []), ...(d.bcc || [])].map((a) => a.address).filter(Boolean);
  if (!rcpt.length) throw new Error('Kein Empfänger angegeben');
  const t = transportFor(acc, decrypt(acc.secret));
  try { await t.sendMail({ envelope: { from: acc.email, to: rcpt }, raw }); }
  catch (e) { throw new Error(friendlyError(e)); }
  finally { t.close(); }

  db.prepare('INSERT INTO sent_log(account_id, date, recipients) VALUES(?, ?, ?)').run(acc.id, Date.now(), rcpt.length);
  for (const a of [...(d.to || []), ...(d.cc || []), ...(d.bcc || [])]) {
    db.prepare(`INSERT INTO contacts(email, name, sent, last) VALUES(?, ?, 1, ?)
      ON CONFLICT(email) DO UPDATE SET sent = sent + 1, last = excluded.last,
      name = CASE WHEN contacts.manual = 1 OR excluded.name = '' THEN contacts.name ELSE excluded.name END`).run(a.address.toLowerCase(), a.name || '', Date.now());
  }
  const sync = account(acc.id);
  // Google legt gesendete Mails selbst ab – sonst eine Kopie in „Gesendet“
  if (!/gmail\.com$|googlemail\.com$/i.test(acc.smtp_host)) {
    try { await sync.appendTo('sent', raw, ['\\Seen']); } catch (e) { console.error('Ablage Gesendet', e.message); }
  } else setTimeout(() => sync.sync(), 4000);
  if (d.replyToId) { try { await sync.setFlags([d.replyToId], { answered: true }); } catch {} }
  if (d.draftId) db.prepare('DELETE FROM drafts WHERE id = ?').run(d.draftId);
  // hochgeladene Dateien aufräumen
  for (const a of d.attachments || []) if (a.uploadId) { try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(a.uploadId))); } catch {} }
  return messageId;
}

let busy = false;
export async function processOutbox() {
  if (busy) return;
  busy = true;
  try {
    const due = db.prepare("SELECT * FROM outbox WHERE status = 'wartet' AND send_at <= ? ORDER BY send_at").all(Date.now());
    for (const row of due) {
      const ok = db.prepare("UPDATE outbox SET status = 'sendet' WHERE id = ? AND status = 'wartet'").run(row.id);
      if (!ok.changes) continue;
      emit('outbox', { id: row.id, status: 'sendet' });
      try {
        await sendNow(row);
        db.prepare('DELETE FROM outbox WHERE id = ?').run(row.id);
        emit('outbox', { id: row.id, status: 'gesendet', subject: JSON.parse(row.data).subject });
      } catch (e) {
        db.prepare("UPDATE outbox SET status = 'fehler', error = ? WHERE id = ?").run(e.message, row.id);
        emit('outbox', { id: row.id, status: 'fehler', error: e.message });
      }
    }
  } finally { busy = false; }
}

export function queue(accountId, data, sendAt) {
  const r = db.prepare('INSERT INTO outbox(account_id, data, send_at, created) VALUES(?, ?, ?, ?)').run(accountId, JSON.stringify(data), sendAt, Date.now());
  emit('outbox', { id: Number(r.lastInsertRowid), status: 'wartet' });
  return Number(r.lastInsertRowid);
}
