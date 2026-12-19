// Alle Übersichtsabfragen verwenden dieselben Ordner und lokale Kalendertage.
// Ein Tag an der Zeitumstellung kann 23 oder 25 Stunden lang sein.
export const RECEIVED = "COALESCE(f.special,'') NOT IN ('trash','junk','sent','drafts')";
// Nur Konten, die in den gemeinsamen Ansichten erscheinen sollen (Einstellungen → Konten)
export const UNIFIED = 'm.account_id NOT IN (SELECT id FROM accounts WHERE unified = 0)';
const SENT = "f.special='sent'";
const SOURCE = 'FROM messages m JOIN folders f ON f.id=m.folder_id';
const WEEKDAY = "CAST(strftime('%w', m.date/1000,'unixepoch','localtime') AS INTEGER)";
const HOUR = "CAST(strftime('%H', m.date/1000,'unixepoch','localtime') AS INTEGER)";

export function midnight(date, offset = 0) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime();
}

function dateKey(d) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

export function activity(db, now) {
  const end = midnight(now, 1);
  const rows = db.prepare(`SELECT date(m.date/1000,'unixepoch','localtime') d,
    SUM(CASE WHEN ${RECEIVED} THEN 1 ELSE 0 END) recv,
    SUM(CASE WHEN ${SENT} THEN 1 ELSE 0 END) sent
    ${SOURCE} WHERE ${UNIFIED} AND m.date >= ? AND m.date < ? GROUP BY d`).all(midnight(now, -29), end);
  const byDay = new Map(rows.map((r) => [r.d, r]));
  const days = Array.from({ length: 30 }, (_, i) => {
    const d = dateKey(new Date(midnight(now, i - 29)));
    return byDay.get(d) || { d, recv: 0, sent: 0 };
  });
  const heat = db.prepare(`SELECT ${WEEKDAY} wd, ${HOUR} h, COUNT(*) n
    ${SOURCE} WHERE ${UNIFIED} AND m.date >= ? AND m.date < ? AND ${RECEIVED} GROUP BY wd, h`).all(midnight(now, -89), end);
  return { days, heat };
}

// Nur Kopfzeilen laden. Weder IMAP-Zugriff noch Änderung des Lesestatus.
export function activityMessages(db, query, now = new Date()) {
  const day = query.get('day');
  const slot = query.get('slot');
  const offset = Number(query.get('offset') || 0);
  if (!Number.isSafeInteger(offset) || offset < 0) return null;
  let filter, params;
  if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
    const date = new Date(day + 'T00:00:00');
    if (dateKey(date) !== day || date < midnight(now, -29) || date >= midnight(now, 1)) return null;
    filter = `(${RECEIVED} OR ${SENT})`;
    params = [date.getTime(), midnight(date, 1)];
  } else if (slot && /^[0-6]-(?:[01]?\d|2[0-3])$/.test(slot)) {
    filter = `${RECEIVED} AND ${WEEKDAY}=? AND ${HOUR}=?`;
    params = [midnight(now, -89), midnight(now, 1), ...slot.split('-').map(Number)];
  } else return null;
  const items = db.prepare(`SELECT m.id, m.folder_id, m.account_id, m.date, m.subject, m.from_name, m.from_addr, m.to_json, m.seen, f.special
    ${SOURCE} WHERE ${UNIFIED} AND m.date >= ? AND m.date < ? AND ${filter}
    ORDER BY m.date DESC, m.id DESC LIMIT 51 OFFSET ?`).all(...params, offset);
  return { items: items.slice(0, 50), more: items.length > 50 };
}
