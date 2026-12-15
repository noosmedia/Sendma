// Sendma – Kalender: eigene Kalender, CalDAV-Abgleich (Nextcloud, iCloud, mailbox.org, Posteo …) und Google Kalender
import ICAL from 'ical.js';
import { DAVClient } from 'tsdav';
import crypto from 'node:crypto';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { db, tx } from './db.js';
import { encrypt, decrypt } from './secrets.js';
import { APP_DIR, PORT } from './paths.js';

let emit = () => {};
export function setCalEmitter(fn) { emit = fn; }

const PALETTE = ['#8b5cf6', '#22d3ee', '#f472b6', '#34d399', '#fbbf24', '#fb7185', '#60a5fa', '#a3e635', '#f97316', '#c084fc'];
const GOOGLE_DAV = 'https://apidata.googleusercontent.com/caldav/v2/';
const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_SCOPE = 'openid email https://www.googleapis.com/auth/calendar';

db.exec(`
CREATE TABLE IF NOT EXISTS cal_accounts (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL,            -- caldav | google
  name TEXT,
  server_url TEXT,
  username TEXT,
  secret TEXT,                   -- verschlüsselt: Passwort (CalDAV) bzw. Refresh-Token (Google)
  client_id TEXT,
  client_secret TEXT,            -- verschlüsselt
  access_token TEXT,
  token_expires INTEGER,
  last_sync INTEGER,
  sync_error TEXT,
  created INTEGER
);
CREATE TABLE IF NOT EXISTS calendars (
  id INTEGER PRIMARY KEY,
  account_id INTEGER REFERENCES cal_accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT,
  remote_url TEXT,
  ctag TEXT,
  enabled INTEGER DEFAULT 1,
  readonly INTEGER DEFAULT 0,
  sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  calendar_id INTEGER NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
  uid TEXT,
  href TEXT,
  etag TEXT,
  ics TEXT NOT NULL,
  summary TEXT,
  location TEXT,
  start INTEGER,
  end INTEGER,
  all_day INTEGER DEFAULT 0,
  recurring INTEGER DEFAULT 0,
  until INTEGER,
  pending TEXT,                  -- NULL | put | delete (noch nicht zum Server übertragen)
  updated INTEGER
);
CREATE INDEX IF NOT EXISTS ix_ev_cal ON events(calendar_id);
CREATE INDEX IF NOT EXISTS ix_ev_range ON events(start, end);
CREATE TABLE IF NOT EXISTS cal_fired (key TEXT PRIMARY KEY, at INTEGER);
`);

if (!db.prepare('SELECT COUNT(*) n FROM calendars').get().n) {
  db.prepare('INSERT INTO calendars(account_id, name, color, sort) VALUES(NULL, ?, ?, 0)').run('Mein Kalender', '#8b5cf6');
}

// ---------- Zeitzone ----------
const LOCAL_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const CET_ZONES = /^Europe\/(Berlin|Vienna|Zurich|Amsterdam|Brussels|Paris|Rome|Madrid|Luxembourg|Copenhagen|Oslo|Stockholm|Prague|Warsaw|Budapest|Ljubljana|Zagreb|Bratislava|Vaduz|Monaco|Andorra|Malta|Belgrade|San_Marino|Vatican|Busingen|Tirane|Sarajevo|Skopje|Podgorica|Gibraltar)$/;
const TZID = CET_ZONES.test(LOCAL_TZ) ? LOCAL_TZ : null;
const VTZ = TZID ? `BEGIN:VCALENDAR\r\nBEGIN:VTIMEZONE\r\nTZID:${TZID}\r\nBEGIN:DAYLIGHT\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0200\r\nTZNAME:CEST\r\nDTSTART:19700329T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\r\nEND:DAYLIGHT\r\nBEGIN:STANDARD\r\nTZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nTZNAME:CET\r\nDTSTART:19701025T030000\r\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\nEND:VCALENDAR` : null;
let localZone = ICAL.Timezone.utcTimezone;
if (VTZ) { localZone = new ICAL.Timezone(new ICAL.Component(ICAL.parse(VTZ)).getFirstSubcomponent('vtimezone')); ICAL.TimezoneService.register(localZone); }

function icalTime(ms, allDay) {
  const d = new Date(ms);
  if (allDay) return ICAL.Time.fromData({ year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), isDate: true });
  if (!TZID) return ICAL.Time.fromJSDate(d, true);
  return ICAL.Time.fromData({ year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes(), second: 0 }, localZone);
}
function setTimeProp(vevent, name, ms, allDay) {
  vevent.removeAllProperties(name);
  const p = new ICAL.Property(name);
  const t = icalTime(ms, allDay);
  p.setValue(t);
  if (!allDay && TZID) p.setParameter('tzid', TZID);
  vevent.addProperty(p);
}

// ---------- ICS lesen ----------
function parseIcs(ics) {
  const comp = new ICAL.Component(ICAL.parse(ics));
  for (const vtz of comp.getAllSubcomponents('vtimezone')) {
    try { const tz = new ICAL.Timezone(vtz); if (!ICAL.TimezoneService.has(tz.tzid)) ICAL.TimezoneService.register(tz); } catch {}
  }
  const vevents = comp.getAllSubcomponents('vevent');
  const master = vevents.find((v) => !v.hasProperty('recurrence-id')) || vevents[0];
  if (!master) return null;
  const ev = new ICAL.Event(master);
  for (const ex of vevents) if (ex !== master && ex.hasProperty('recurrence-id')) { try { ev.relateException(ex); } catch {} }
  return { comp, master, ev };
}

const cache = new Map(); // id → { ics, parsed }
function parsedFor(row) {
  const c = cache.get(row.id);
  if (c && c.ics === row.ics) return c.parsed;
  let parsed = null;
  try { parsed = parseIcs(row.ics); } catch (e) { console.error('ICS', row.id, e.message); }
  cache.set(row.id, { ics: row.ics, parsed });
  return parsed;
}

function reminderMinutes(vevent) {
  const out = [];
  for (const a of vevent.getAllSubcomponents('valarm')) {
    const trg = a.getFirstPropertyValue('trigger');
    if (trg && typeof trg.toSeconds === 'function') out.push(Math.round(-trg.toSeconds() / 60));
  }
  return out.filter((m) => m >= 0).sort((x, y) => x - y);
}

function rowFields(ics) {
  const p = parseIcs(ics);
  if (!p) throw new Error('Kein Termin in der Datei');
  const { ev, master } = p;
  const allDay = ev.startDate.isDate;
  const start = ev.startDate.toJSDate().getTime();
  let end = ev.endDate ? ev.endDate.toJSDate().getTime() : start + (allDay ? 86400000 : 3600000);
  if (end <= start) end = start + (allDay ? 86400000 : 0);
  let until = null;
  const recurring = ev.isRecurring() ? 1 : 0;
  if (recurring) {
    const rr = master.getFirstPropertyValue('rrule');
    if (rr?.until) until = rr.until.toJSDate().getTime() + 86400000;
    else if (rr?.count) {
      // letzte Wiederholung ermitteln
      const it = ev.iterator(); let n, last = null, i = 0;
      while ((n = it.next()) && i++ < 5000) last = n;
      if (last) until = ev.getOccurrenceDetails(last).endDate.toJSDate().getTime();
    }
  }
  return { uid: ev.uid, summary: ev.summary || '', location: ev.location || '', start, end, all_day: allDay ? 1 : 0, recurring, until };
}

// ---------- ICS schreiben ----------
function freshCalendar() {
  const cal = new ICAL.Component(['vcalendar', [], []]);
  cal.updatePropertyWithValue('prodid', '-//Sendma//Kalender//DE');
  cal.updatePropertyWithValue('version', '2.0');
  if (VTZ) cal.addSubcomponent(new ICAL.Component(ICAL.parse(VTZ)).getFirstSubcomponent('vtimezone'));
  return cal;
}

const RR_FREQ = { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY', weekdays: 'WEEKLY' };

function applyData(vevent, d) {
  const set = (name, v) => { vevent.removeAllProperties(name); if (v !== undefined && v !== null && v !== '') vevent.addPropertyWithValue(name, v); };
  set('summary', d.summary || '(ohne Titel)');
  set('location', d.location || '');
  set('description', d.description || '');
  set('url', d.url || '');
  const allDay = !!d.all_day;
  let start = Number(d.start), end = Number(d.end);
  if (allDay) { const s = new Date(start); s.setHours(0, 0, 0, 0); start = s.getTime(); const e = new Date(end); e.setHours(0, 0, 0, 0); end = Math.max(e.getTime(), start) + 86400000; }
  if (!(end > start)) end = start + 3600000;
  setTimeProp(vevent, 'dtstart', start, allDay);
  vevent.removeAllProperties('duration');
  setTimeProp(vevent, 'dtend', end, allDay);
  set('dtstamp', ICAL.Time.now());
  vevent.updatePropertyWithValue('last-modified', ICAL.Time.fromJSDate(new Date(), true));
  const seq = Number(vevent.getFirstPropertyValue('sequence') || 0);
  vevent.updatePropertyWithValue('sequence', seq + 1);
  // Wiederholung
  if (d.rrule !== undefined) {
    vevent.removeAllProperties('rrule');
    if (d.rrule && d.rrule.freq && d.rrule.freq !== 'none') {
      const data = { freq: RR_FREQ[d.rrule.freq] || 'WEEKLY', interval: Math.max(1, Number(d.rrule.interval) || 1) };
      if (d.rrule.freq === 'weekdays') data.byday = ['MO', 'TU', 'WE', 'TH', 'FR'];
      if (d.rrule.until) data.until = icalTime(Number(d.rrule.until), true);
      else if (d.rrule.count) data.count = Number(d.rrule.count);
      vevent.addPropertyWithValue('rrule', ICAL.Recur.fromData(data));
    } else vevent.removeAllProperties('exdate');
  }
  // Erinnerungen
  if (Array.isArray(d.reminders)) {
    for (const a of vevent.getAllSubcomponents('valarm')) vevent.removeSubcomponent(a);
    for (const m of [...new Set(d.reminders.map(Number))].filter((x) => x >= 0)) {
      const a = new ICAL.Component('valarm');
      a.addPropertyWithValue('action', 'DISPLAY');
      a.addPropertyWithValue('description', d.summary || 'Erinnerung');
      const t = new ICAL.Property('trigger'); t.setValue(ICAL.Duration.fromSeconds(-m * 60)); a.addProperty(t);
      vevent.addSubcomponent(a);
    }
  }
}

function buildIcs(d, existingIcs) {
  let cal, vevent;
  if (existingIcs) {
    cal = new ICAL.Component(ICAL.parse(existingIcs));
    const vs = cal.getAllSubcomponents('vevent');
    vevent = vs.find((v) => !v.hasProperty('recurrence-id')) || vs[0];
    // Änderungen der Serie überschreiben Einzel-Ausnahmen nicht automatisch – bei geänderter Wiederholung entfernen
    if (d.rrule !== undefined) for (const v of vs) if (v !== vevent && v.hasProperty('recurrence-id') && (!d.rrule || d.rrule.freq === 'none')) cal.removeSubcomponent(v);
    if (VTZ && TZID && !cal.getAllSubcomponents('vtimezone').some((z) => z.getFirstPropertyValue('tzid') === TZID)) cal.addSubcomponent(new ICAL.Component(ICAL.parse(VTZ)).getFirstSubcomponent('vtimezone'));
  } else {
    cal = freshCalendar();
    vevent = new ICAL.Component('vevent');
    vevent.addPropertyWithValue('uid', `${crypto.randomUUID()}@sendma`);
    vevent.addPropertyWithValue('created', ICAL.Time.fromJSDate(new Date(), true));
    cal.addSubcomponent(vevent);
  }
  applyData(vevent, d);
  return cal.toString();
}

// ---------- Abfragen ----------
export function listCalendars() {
  const cals = db.prepare('SELECT c.*, a.type AS account_type, a.name AS account_name FROM calendars c LEFT JOIN cal_accounts a ON a.id = c.account_id ORDER BY c.account_id IS NOT NULL, c.account_id, c.sort, c.name').all();
  const accounts = db.prepare('SELECT id, type, name, server_url, username, client_id, last_sync, sync_error FROM cal_accounts ORDER BY id').all();
  return { calendars: cals, accounts, timezone: LOCAL_TZ, tzid: TZID };
}

export function occurrences(from, to, { onlyEnabled = true } = {}) {
  const rows = db.prepare(`SELECT e.*, c.color, c.name AS cal_name, c.readonly FROM events e JOIN calendars c ON c.id = e.calendar_id
    WHERE ${onlyEnabled ? 'c.enabled = 1 AND' : ''} COALESCE(e.pending,'') != 'delete'
    AND ((e.recurring = 0 AND e.start < ? AND e.end > ?) OR (e.recurring = 1 AND e.start < ? AND (e.until IS NULL OR e.until >= ?)))`).all(to, from, to, from);
  const out = [];
  for (const r of rows) {
    const base = { id: r.id, calendar_id: r.calendar_id, color: r.color, cal_name: r.cal_name, readonly: r.readonly, all_day: r.all_day, recurring: r.recurring };
    if (!r.recurring) { out.push({ ...base, summary: r.summary, location: r.location, start: r.start, end: r.end, occ: r.start }); continue; }
    const p = parsedFor(r); if (!p) continue;
    const it = p.ev.iterator(); let n, i = 0;
    while ((n = it.next()) && i++ < 20000) {
      const det = p.ev.getOccurrenceDetails(n);
      const s = det.startDate.toJSDate().getTime();
      if (s >= to) break;
      const e = det.endDate.toJSDate().getTime();
      if (e > from || (e === s && s >= from)) out.push({ ...base, summary: det.item.summary || r.summary, location: det.item.location || r.location, start: s, end: e, occ: n.toJSDate().getTime(), all_day: det.startDate.isDate ? 1 : 0 });
    }
  }
  return out.sort((a, b) => a.start - b.start || b.all_day - a.all_day);
}

export function getEvent(id) {
  const r = db.prepare('SELECT e.*, c.readonly, c.name AS cal_name, c.color FROM events e JOIN calendars c ON c.id = e.calendar_id WHERE e.id = ?').get(id);
  if (!r) return null;
  const p = parseIcs(r.ics);
  const v = p.master;
  const rr = v.getFirstPropertyValue('rrule');
  let rrule = null;
  if (rr) {
    const days = rr.parts?.BYDAY || [];
    rrule = {
      freq: rr.freq === 'WEEKLY' && days.length === 5 && ['MO', 'TU', 'WE', 'TH', 'FR'].every((x) => days.includes(x)) ? 'weekdays' : (rr.freq || '').toLowerCase(),
      interval: rr.interval || 1, until: rr.until ? rr.until.toJSDate().getTime() : null, count: rr.count || null,
    };
  }
  const attendees = v.getAllProperties('attendee').map((a) => ({ email: String(a.getFirstValue() || '').replace(/^mailto:/i, ''), name: a.getParameter('cn') || '', status: a.getParameter('partstat') || '' }));
  const org = v.getFirstProperty('organizer');
  return {
    id: r.id, calendar_id: r.calendar_id, readonly: r.readonly, cal_name: r.cal_name, color: r.color, uid: r.uid,
    summary: p.ev.summary || '', location: p.ev.location || '', description: p.ev.description || '', url: v.getFirstPropertyValue('url') || '',
    start: r.start, end: r.end, all_day: r.all_day, rrule, reminders: reminderMinutes(v), attendees,
    organizer: org ? { email: String(org.getFirstValue() || '').replace(/^mailto:/i, ''), name: org.getParameter('cn') || '' } : null,
    pending: r.pending,
  };
}

export function upcoming(days = 7, limit = 8) {
  const now = Date.now();
  return occurrences(now - 3600000, now + days * 86400000).filter((o) => o.end > now).slice(0, limit);
}

// ---------- Ändern ----------
function calendarOf(id) {
  const c = db.prepare('SELECT * FROM calendars WHERE id = ?').get(Number(id));
  if (!c) throw new Error('Kalender nicht gefunden');
  return c;
}

export async function createEvent(d) {
  const cal = calendarOf(d.calendar_id);
  if (cal.readonly) throw new Error('In diesen Kalender kann nicht geschrieben werden');
  const ics = buildIcs(d);
  const f = rowFields(ics);
  const r = db.prepare(`INSERT INTO events(calendar_id, uid, ics, summary, location, start, end, all_day, recurring, until, pending, updated)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(cal.id, f.uid, ics, f.summary, f.location, f.start, f.end, f.all_day, f.recurring, f.until, cal.account_id ? 'put' : null, Date.now());
  const id = Number(r.lastInsertRowid);
  emit('calendar', {});
  if (cal.account_id) pushAccount(cal.account_id).catch(() => {});
  return id;
}

export async function updateEvent(id, d) {
  const row = db.prepare('SELECT * FROM events WHERE id = ?').get(Number(id));
  if (!row) throw new Error('Termin nicht gefunden');
  const oldCal = calendarOf(row.calendar_id);
  if (oldCal.readonly) throw new Error('Dieser Termin kann nicht geändert werden (nur lesbarer Kalender)');
  const newCalId = Number(d.calendar_id || row.calendar_id);
  if (newCalId !== row.calendar_id) {
    // Kalender gewechselt: im alten löschen, im neuen anlegen (behält die UID)
    const ics = buildIcs(d, row.ics);
    await deleteEvent(row.id);
    const cal = calendarOf(newCalId);
    const f = rowFields(ics);
    const r = db.prepare(`INSERT INTO events(calendar_id, uid, ics, summary, location, start, end, all_day, recurring, until, pending, updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(cal.id, f.uid, ics, f.summary, f.location, f.start, f.end, f.all_day, f.recurring, f.until, cal.account_id ? 'put' : null, Date.now());
    emit('calendar', {});
    if (cal.account_id) pushAccount(cal.account_id).catch(() => {});
    return Number(r.lastInsertRowid);
  }
  const ics = buildIcs(d, row.ics);
  const f = rowFields(ics);
  db.prepare(`UPDATE events SET ics=?, summary=?, location=?, start=?, end=?, all_day=?, recurring=?, until=?, pending=?, updated=? WHERE id=?`)
    .run(ics, f.summary, f.location, f.start, f.end, f.all_day, f.recurring, f.until, oldCal.account_id ? 'put' : null, Date.now(), row.id);
  emit('calendar', {});
  if (oldCal.account_id) pushAccount(oldCal.account_id).catch(() => {});
  return row.id;
}

// Termin verschieben (Ziehen im Kalender); Serien werden als Ganzes verschoben
export async function moveEvent(id, deltaMs, newAllDay) {
  const ev = getEvent(Number(id));
  if (!ev) throw new Error('Termin nicht gefunden');
  const d = { ...ev, start: ev.start + deltaMs, end: ev.end + deltaMs };
  if (newAllDay !== undefined && !!newAllDay !== !!ev.all_day) {
    d.all_day = newAllDay ? 1 : 0;
    if (!newAllDay) { d.end = d.start + 3600000; }
  }
  if (ev.all_day && d.all_day) d.end = d.end - 86400000; // applyData rechnet das Ende ganztägig wieder exklusiv
  delete d.rrule; delete d.reminders;
  return updateEvent(id, d);
}

// einzelnen Termin einer Serie entfernen (EXDATE)
export async function deleteOccurrence(id, occMs) {
  const row = db.prepare('SELECT * FROM events WHERE id = ?').get(Number(id));
  if (!row) throw new Error('Termin nicht gefunden');
  const cal = calendarOf(row.calendar_id);
  if (cal.readonly) throw new Error('Dieser Termin kann nicht gelöscht werden (nur lesbarer Kalender)');
  const p = parseIcs(row.ics);
  const t = icalTime(Number(occMs), !!row.all_day);
  const prop = new ICAL.Property('exdate'); prop.setValue(t);
  if (!row.all_day && TZID) prop.setParameter('tzid', TZID);
  p.master.addProperty(prop);
  const ics = p.comp.toString();
  db.prepare('UPDATE events SET ics = ?, pending = ?, updated = ? WHERE id = ?').run(ics, cal.account_id ? 'put' : null, Date.now(), row.id);
  emit('calendar', {});
  if (cal.account_id) pushAccount(cal.account_id).catch(() => {});
}

export async function deleteEvent(id) {
  const row = db.prepare('SELECT e.*, c.account_id, c.readonly FROM events e JOIN calendars c ON c.id = e.calendar_id WHERE e.id = ?').get(Number(id));
  if (!row) return;
  if (row.readonly) throw new Error('Dieser Termin kann nicht gelöscht werden (nur lesbarer Kalender)');
  if (row.account_id && row.href) {
    db.prepare("UPDATE events SET pending = 'delete' WHERE id = ?").run(row.id);
    pushAccount(row.account_id).catch(() => {});
  } else db.prepare('DELETE FROM events WHERE id = ?').run(row.id);
  cache.delete(row.id);
  emit('calendar', {});
}

// Termine aus einer .ics-Datei (z. B. Einladung in einer Mail)
export function previewIcs(buf) {
  const text = buf.toString('utf8');
  const comp = new ICAL.Component(ICAL.parse(text));
  const method = comp.getFirstPropertyValue('method') || '';
  return comp.getAllSubcomponents('vevent').filter((v) => !v.hasProperty('recurrence-id')).map((v) => {
    const e = new ICAL.Event(v);
    const exists = db.prepare('SELECT id, calendar_id FROM events WHERE uid = ? AND COALESCE(pending,\'\') != \'delete\'').get(e.uid);
    return { uid: e.uid, summary: e.summary || '', location: e.location || '', start: e.startDate?.toJSDate().getTime(), end: e.endDate?.toJSDate().getTime(), all_day: e.startDate?.isDate ? 1 : 0, recurring: e.isRecurring(), method, organizer: String(v.getFirstPropertyValue('organizer') || '').replace(/^mailto:/i, ''), existing: exists?.id || null };
  });
}

export async function importIcs(buf, calendarId) {
  const cal = calendarOf(calendarId);
  if (cal.readonly) throw new Error('In diesen Kalender kann nicht geschrieben werden');
  const src = new ICAL.Component(ICAL.parse(buf.toString('utf8')));
  const tzs = src.getAllSubcomponents('vtimezone');
  const byUid = new Map();
  for (const v of src.getAllSubcomponents('vevent')) {
    const uid = v.getFirstPropertyValue('uid') || `${crypto.randomUUID()}@sendma`;
    if (!v.hasProperty('uid')) v.addPropertyWithValue('uid', uid);
    if (!byUid.has(uid)) byUid.set(uid, []);
    byUid.get(uid).push(v);
  }
  const ids = [];
  for (const [uid, vs] of byUid) {
    const out = new ICAL.Component(['vcalendar', [], []]);
    out.updatePropertyWithValue('prodid', '-//Sendma//Kalender//DE');
    out.updatePropertyWithValue('version', '2.0');
    for (const z of tzs) out.addSubcomponent(new ICAL.Component(z.toJSON()));
    for (const v of vs) { const c = new ICAL.Component(v.toJSON()); c.removeAllProperties('method'); out.addSubcomponent(c); }
    const ics = out.toString();
    const f = rowFields(ics);
    const existing = db.prepare('SELECT id FROM events WHERE uid = ? AND calendar_id = ?').get(uid, cal.id);
    if (existing) {
      db.prepare('UPDATE events SET ics=?, summary=?, location=?, start=?, end=?, all_day=?, recurring=?, until=?, pending=?, updated=? WHERE id=?')
        .run(ics, f.summary, f.location, f.start, f.end, f.all_day, f.recurring, f.until, cal.account_id ? 'put' : null, Date.now(), existing.id);
      ids.push(existing.id);
    } else {
      const r = db.prepare('INSERT INTO events(calendar_id, uid, ics, summary, location, start, end, all_day, recurring, until, pending, updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(cal.id, uid, ics, f.summary, f.location, f.start, f.end, f.all_day, f.recurring, f.until, cal.account_id ? 'put' : null, Date.now());
      ids.push(Number(r.lastInsertRowid));
    }
  }
  emit('calendar', {});
  if (cal.account_id) pushAccount(cal.account_id).catch(() => {});
  return ids;
}

// ---------- Kalender verwalten ----------
export function createCalendar({ name, color }) {
  const n = db.prepare('SELECT COUNT(*) n FROM calendars').get().n;
  const r = db.prepare('INSERT INTO calendars(account_id, name, color, sort) VALUES(NULL, ?, ?, ?)').run(name || 'Kalender', color || PALETTE[n % PALETTE.length], n);
  emit('calendar', {});
  return Number(r.lastInsertRowid);
}
export function updateCalendar(id, { name, color, enabled }) {
  const c = calendarOf(id);
  db.prepare('UPDATE calendars SET name = ?, color = ?, enabled = ? WHERE id = ?').run(name ?? c.name, color ?? c.color, enabled === undefined ? c.enabled : enabled ? 1 : 0, c.id);
  emit('calendar', {});
}
export function deleteCalendar(id) {
  const c = calendarOf(id);
  if (c.account_id) throw new Error('Kalender eines verbundenen Kontos werden über das Konto entfernt (oder einfach ausgeblendet).');
  if (db.prepare('SELECT COUNT(*) n FROM calendars WHERE account_id IS NULL').get().n <= 1) throw new Error('Der letzte eigene Kalender kann nicht gelöscht werden.');
  db.prepare('DELETE FROM calendars WHERE id = ?').run(c.id);
  emit('calendar', {});
}

// ---------- CalDAV / Google ----------
async function googleAccessToken(acc) {
  if (acc.access_token && acc.token_expires && acc.token_expires > Date.now() + 60000) return acc.access_token;
  const r = await fetch(GOOGLE_TOKEN, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: acc.client_id, client_secret: decrypt(acc.client_secret), refresh_token: decrypt(acc.secret), grant_type: 'refresh_token' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Google-Anmeldung abgelaufen oder widerrufen (${j.error_description || j.error || r.status}) – bitte neu verbinden.`);
  acc.access_token = j.access_token; acc.token_expires = Date.now() + (j.expires_in || 3600) * 1000;
  db.prepare('UPDATE cal_accounts SET access_token = ?, token_expires = ? WHERE id = ?').run(acc.access_token, acc.token_expires, acc.id);
  return acc.access_token;
}

async function davClient(acc) {
  let client;
  if (acc.type === 'google') {
    client = new DAVClient({
      serverUrl: GOOGLE_DAV, credentials: { username: acc.username }, authMethod: 'Custom', defaultAccountType: 'caldav',
      authFunction: async () => ({ authorization: `Bearer ${await googleAccessToken(acc)}` }),
    });
  } else {
    client = new DAVClient({ serverUrl: acc.server_url, credentials: { username: acc.username, password: acc.password ?? decrypt(acc.secret) }, authMethod: 'Basic', defaultAccountType: 'caldav' });
  }
  await client.login();
  return client;
}

function davError(e) {
  const m = String(e?.message || e);
  if (/401|unauthori[sz]ed/i.test(m)) return 'Anmeldung abgelehnt – Benutzername oder Passwort stimmt nicht (bei iCloud ist ein app-spezifisches Passwort nötig).';
  if (/ENOTFOUND|getaddrinfo/i.test(m)) return 'Server nicht gefunden – Adresse prüfen.';
  if (/ECONNREFUSED/.test(m)) return 'Verbindung abgelehnt – Adresse oder Port prüfen.';
  if (/cannot find homeUrl|principal|404/i.test(m)) return 'Unter dieser Adresse wurde kein CalDAV-Kalender gefunden – Adresse prüfen.';
  return m;
}

// Adressen von Terminen einheitlich vergleichen (%40 vs. @, absolute vs. relative Angabe)
function hrefKey(href, base) {
  try { return decodeURIComponent(new URL(href, base).pathname).replace(/\/+$/, ''); } catch { return String(href); }
}

const isEventCal = (c) => !c.components || c.components.includes('VEVENT');

export async function testCaldav({ server_url, username, password }) {
  try {
    const client = await davClient({ type: 'caldav', server_url, username, password });
    const cals = (await client.fetchCalendars()).filter(isEventCal);
    return { ok: true, calendars: cals.map((c) => (typeof c.displayName === 'string' ? c.displayName : c.url)) };
  } catch (e) { return { ok: false, error: davError(e) }; }
}

export async function addCaldavAccount({ name, server_url, username, password }) {
  const t = await testCaldav({ server_url, username, password });
  if (!t.ok) throw new Error(t.error);
  const r = db.prepare('INSERT INTO cal_accounts(type, name, server_url, username, secret, created) VALUES(?,?,?,?,?,?)')
    .run('caldav', name || server_url, server_url.trim(), username, encrypt(password), Date.now());
  const id = Number(r.lastInsertRowid);
  await syncAccount(id).catch(() => {});
  return id;
}

export function removeAccount(id) {
  db.prepare('DELETE FROM cal_accounts WHERE id = ?').run(Number(id));
  emit('calendar', {});
}

const syncing = new Set();
export async function syncAccount(id) {
  id = Number(id);
  if (syncing.has(id)) return;
  syncing.add(id);
  const acc = db.prepare('SELECT * FROM cal_accounts WHERE id = ?').get(id);
  try {
    if (!acc) return;
    const client = await davClient(acc);
    await pushPending(acc, client);
    const remote = (await client.fetchCalendars()).filter(isEventCal);
    const seenUrls = new Set();
    let n = db.prepare('SELECT COUNT(*) n FROM calendars').get().n;
    for (const rc of remote) {
      seenUrls.add(rc.url);
      let cal = db.prepare('SELECT * FROM calendars WHERE account_id = ? AND remote_url = ?').get(id, rc.url);
      const name = typeof rc.displayName === 'string' && rc.displayName ? rc.displayName : decodeURIComponent(rc.url.split('/').filter(Boolean).pop() || 'Kalender');
      const color = typeof rc.calendarColor === 'string' && /^#[0-9a-f]{6}/i.test(rc.calendarColor) ? rc.calendarColor.slice(0, 7) : null;
      if (!cal) {
        const r = db.prepare('INSERT INTO calendars(account_id, name, color, remote_url, sort) VALUES(?,?,?,?,?)').run(id, name, color || PALETTE[n++ % PALETTE.length], rc.url, n);
        cal = db.prepare('SELECT * FROM calendars WHERE id = ?').get(Number(r.lastInsertRowid));
      }
      const ctag = rc.ctag || rc.syncToken || null;
      if (ctag && cal.ctag === ctag) continue;
      const objs = await client.fetchCalendarObjects({ calendar: rc });
      const byHref = new Map(objs.filter((o) => o.data).map((o) => [hrefKey(o.url, rc.url), o]));
      tx(() => {
        const local = db.prepare('SELECT id, uid, href, etag, pending FROM events WHERE calendar_id = ?').all(cal.id);
        const localByHref = new Map(local.filter((l) => l.href).map((l) => [hrefKey(l.href, rc.url), l]));
        const localByUid = new Map(local.filter((l) => l.uid).map((l) => [l.uid, l]));
        for (const [key, o] of byHref) {
          const href = o.url;
          let l = localByHref.get(key);
          if (!l) {
            // gleicher Termin (UID), aber anders geschriebene Adresse → zuordnen statt doppelt anlegen
            const uid = (o.data.match(/^UID:(.+)$/m) || [])[1]?.trim();
            const byUid = uid && localByUid.get(uid);
            if (byUid) { l = byUid; db.prepare('UPDATE events SET href = ? WHERE id = ?').run(href, l.id); l.href = href; localByHref.set(key, l); }
          }
          if (l && l.pending) continue; // lokale Änderung hat Vorrang, wird beim nächsten Übertragen gesendet
          if (l && l.etag && o.etag && l.etag === o.etag) continue;
          let f;
          try { f = rowFields(o.data); } catch { continue; }
          if (l) db.prepare('UPDATE events SET ics=?, etag=?, uid=?, summary=?, location=?, start=?, end=?, all_day=?, recurring=?, until=?, updated=? WHERE id=?')
            .run(o.data, o.etag || null, f.uid, f.summary, f.location, f.start, f.end, f.all_day, f.recurring, f.until, Date.now(), l.id);
          else db.prepare('INSERT INTO events(calendar_id, uid, href, etag, ics, summary, location, start, end, all_day, recurring, until, updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
            .run(cal.id, f.uid, href, o.etag || null, o.data, f.summary, f.location, f.start, f.end, f.all_day, f.recurring, f.until, Date.now());
        }
        for (const l of local) if (l.href && !l.pending && !byHref.has(hrefKey(l.href, rc.url))) db.prepare('DELETE FROM events WHERE id = ?').run(l.id);
        db.prepare('UPDATE calendars SET ctag = ?, name = ? WHERE id = ?').run(ctag, cal.name || name, cal.id);
      });
    }
    for (const c of db.prepare('SELECT id, remote_url FROM calendars WHERE account_id = ?').all(id)) if (!seenUrls.has(c.remote_url)) db.prepare('DELETE FROM calendars WHERE id = ?').run(c.id);
    db.prepare('UPDATE cal_accounts SET last_sync = ?, sync_error = NULL WHERE id = ?').run(Date.now(), id);
  } catch (e) {
    console.error('Kalender-Abgleich', id, e.message);
    db.prepare('UPDATE cal_accounts SET sync_error = ? WHERE id = ?').run(davError(e), id);
  } finally {
    syncing.delete(id);
    emit('calendar', {});
  }
}

async function pushPending(acc, client) {
  const rows = db.prepare(`SELECT e.*, c.remote_url FROM events e JOIN calendars c ON c.id = e.calendar_id WHERE c.account_id = ? AND e.pending IS NOT NULL`).all(acc.id);
  for (const r of rows) {
    try {
      if (r.pending === 'delete') {
        if (r.href) await check(client.deleteCalendarObject({ calendarObject: { url: r.href, etag: r.etag || undefined } }), [404, 410]);
        db.prepare('DELETE FROM events WHERE id = ?').run(r.id);
      } else if (r.href) {
        const res = await check(client.updateCalendarObject({ calendarObject: { url: r.href, data: r.ics, etag: r.etag || undefined } }));
        db.prepare('UPDATE events SET pending = NULL, etag = ? WHERE id = ?').run(res.headers?.get?.('etag') || null, r.id);
      } else {
        const filename = `${(r.uid || crypto.randomUUID()).replace(/[^a-z0-9._-]/gi, '-')}.ics`;
        const res = await check(client.createCalendarObject({ calendar: { url: r.remote_url }, filename, iCalString: r.ics }));
        const href = new URL(filename, r.remote_url.endsWith('/') ? r.remote_url : r.remote_url + '/').toString();
        db.prepare('UPDATE events SET pending = NULL, href = ?, etag = ? WHERE id = ?').run(href, res.headers?.get?.('etag') || null, r.id);
      }
      db.prepare('UPDATE calendars SET ctag = NULL WHERE id = ?').run(r.calendar_id);
    } catch (e) {
      console.error('Kalender übertragen', r.id, e.message);
      db.prepare('UPDATE cal_accounts SET sync_error = ? WHERE id = ?').run(`Übertragen fehlgeschlagen: ${davError(e)}`, acc.id);
    }
  }
}
async function check(p, okExtra = []) {
  const res = await p;
  if (res && typeof res.ok === 'boolean' && !res.ok && !okExtra.includes(res.status)) throw new Error(`Server meldet ${res.status} ${res.statusText || ''}`.trim());
  return res;
}

const pushing = new Map();
export async function pushAccount(id) {
  if (pushing.get(id)) return pushing.get(id);
  const p = (async () => {
    const acc = db.prepare('SELECT * FROM cal_accounts WHERE id = ?').get(Number(id));
    if (!acc) return;
    try { const client = await davClient(acc); await pushPending(acc, client); }
    catch (e) { db.prepare('UPDATE cal_accounts SET sync_error = ? WHERE id = ?').run(davError(e), acc.id); }
    emit('calendar', {});
    // gleich danach frisch abgleichen (neue ETags)
    setTimeout(() => syncAccount(acc.id).catch(() => {}), 500);
  })().finally(() => pushing.delete(id));
  pushing.set(id, p);
  return p;
}

export function syncAllCalendars() {
  for (const a of db.prepare('SELECT id FROM cal_accounts').all()) syncAccount(a.id).catch(() => {});
}

// ---------- Google-Anmeldung (OAuth, eigene Client-ID) ----------
const oauthStates = new Map();
export const GOOGLE_REDIRECT = `http://127.0.0.1:${PORT}/oauth/google`;

export function googleStart({ clientId, clientSecret, name, accountId }) {
  if (!clientId || !clientSecret) throw new Error('Bitte Client-ID und Client-Secret eintragen');
  const state = crypto.randomBytes(16).toString('hex');
  oauthStates.set(state, { clientId: clientId.trim(), clientSecret: clientSecret.trim(), name, accountId, at: Date.now() });
  const url = `${GOOGLE_AUTH}?${new URLSearchParams({ client_id: clientId.trim(), redirect_uri: GOOGLE_REDIRECT, response_type: 'code', scope: GOOGLE_SCOPE, access_type: 'offline', prompt: 'consent', state })}`;
  try { const p = spawn(process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore', detached: true }); p.on('error', () => {}); p.unref(); } catch {}
  return url;
}

export async function googleCallback(params) {
  const st = oauthStates.get(params.get('state') || '');
  if (!st || Date.now() - st.at > 15 * 60000) throw new Error('Die Anmeldung ist abgelaufen oder ungültig. Bitte in Sendma erneut „Mit Google verbinden“ wählen.');
  oauthStates.delete(params.get('state'));
  if (params.get('error')) throw new Error(`Google hat die Anmeldung abgebrochen: ${params.get('error')}`);
  const r = await fetch(GOOGLE_TOKEN, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: params.get('code') || '', client_id: st.clientId, client_secret: st.clientSecret, redirect_uri: GOOGLE_REDIRECT, grant_type: 'authorization_code' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.refresh_token) throw new Error(`Google hat keinen Zugang erteilt (${j.error_description || j.error || r.status}).`);
  let email = '';
  try { email = JSON.parse(Buffer.from((j.id_token || '').split('.')[1], 'base64url').toString()).email || ''; } catch {}
  const vals = [st.name || (email ? `Google (${email})` : 'Google Kalender'), email, encrypt(j.refresh_token), st.clientId, encrypt(st.clientSecret), j.access_token, Date.now() + (j.expires_in || 3600) * 1000];
  let id = st.accountId;
  if (id) db.prepare('UPDATE cal_accounts SET name=?, username=?, secret=?, client_id=?, client_secret=?, access_token=?, token_expires=?, sync_error=NULL WHERE id=?').run(...vals, id);
  else id = Number(db.prepare('INSERT INTO cal_accounts(type, name, username, secret, client_id, client_secret, access_token, token_expires, server_url, created) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run('google', ...vals, GOOGLE_DAV, Date.now()).lastInsertRowid);
  syncAccount(id).catch(() => {});
  emit('calendar', {});
  return email;
}

// ---------- Erinnerungen ----------
function notifyDesktop(title, body) {
  if (process.platform === 'win32' || process.env.SENDMA_DESKTOP === 'electron') { emit('desktopNotify', { title, body, urgent: true }); return; }
  try {
    const p = spawn('notify-send', ['-a', 'Sendma', '-i', path.join(APP_DIR, 'assets', 'sendma-icon.svg'), '-u', 'critical', title, body], { stdio: 'ignore', detached: true });
    p.on('error', () => {}); p.unref();
  } catch {}
}

export function checkReminders() {
  const now = Date.now();
  const occ = occurrences(now - 10 * 60000, now + 8 * 86400000);
  for (const o of occ) {
    const row = db.prepare('SELECT ics FROM events WHERE id = ?').get(o.id);
    if (!row) continue;
    const p = parsedFor({ id: o.id, ics: row.ics });
    if (!p) continue;
    for (const m of reminderMinutes(p.master)) {
      const at = o.start - m * 60000;
      if (at > now || at < now - 10 * 60000) continue;
      const key = `${o.id}:${o.start}:${m}`;
      if (db.prepare('SELECT 1 FROM cal_fired WHERE key = ?').get(key)) continue;
      db.prepare('INSERT INTO cal_fired(key, at) VALUES(?, ?)').run(key, now);
      const when = o.all_day ? 'ganztägig' : new Date(o.start).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      notifyDesktop(`Termin: ${o.summary || 'ohne Titel'}`, `${when}${o.location ? ` · ${o.location}` : ''}`);
      emit('reminder', { id: o.id, summary: o.summary, start: o.start, location: o.location, all_day: o.all_day });
    }
  }
  db.prepare('DELETE FROM cal_fired WHERE at < ?').run(now - 30 * 86400000);
}
