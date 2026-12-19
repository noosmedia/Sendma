import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { activity, activityMessages, midnight } from '../server/activity.js';

process.env.TZ = 'Europe/Berlin';
const now = new Date('2026-10-26T14:00:00+01:00');

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE accounts(id INTEGER PRIMARY KEY, unified DEFAULT 1);
    CREATE TABLE folders(id INTEGER PRIMARY KEY, special TEXT);
    INSERT INTO folders VALUES (1,'inbox'),(2,'sent'),(3,'junk'),(4,'trash'),(5,'drafts'),(6,NULL);
    CREATE TABLE messages(id INTEGER PRIMARY KEY, folder_id, account_id, date, subject, from_name, from_addr, to_json, seen DEFAULT 0);`);
  const insert = db.prepare('INSERT INTO messages(folder_id,date) VALUES (?,?)');
  const add = (folder, date) => insert.run(folder, new Date(date).getTime());
  return { db, add, get: (query) => activityMessages(db, new URLSearchParams(query), now) };
}

test('Sommer- und Winterzeit behalten lokale Tagesgrenzen', () => {
  for (const [month, day, hours] of [[2, 29, 23], [9, 25, 25]]) {
    const date = new Date(2026, month, day, 12);
    assert.equal(midnight(date, 1) - midnight(date), hours * 3600000);
  }
});

test('Verlauf, Zeitfenster und Details stimmen an der doppelten Stunde überein', (t) => {
  const { db, add, get } = fixture(t);
  add(1, '2026-10-25T02:23:00+02:00');
  add(6, '2026-10-25T02:23:00+01:00');
  for (const id of [2, 3, 4, 5]) add(id, '2026-10-25T02:45:00+01:00');
  add(1, midnight(now));
  add(1, midnight(now, 1));
  add(1, midnight(now, -90));
  const { days, heat } = activity(db, now);
  assert.equal(new Set(days.map((d) => d.d)).size, 30);
  assert.equal(days.at(-1).recv, 1);
  assert.deepEqual({ ...days.at(-2) }, { d: '2026-10-25', recv: 2, sent: 1 });
  assert.equal(heat.find((r) => r.wd === 0 && r.h === 2).n, 2);
  assert.equal(heat.reduce((sum, r) => sum + r.n, 0), 3);
  assert.deepEqual(get({ slot: '0-2' }).items.map((m) => m.id), [2, 1]);
  assert.deepEqual(get({ day: '2026-10-25' }).items.map((m) => m.id), [3, 2, 1]);
  assert.equal(db.prepare('SELECT sum(seen) n FROM messages').get().n, 0);
});

test('50er-Seiten bei gleichem Zeitstempel ohne doppelte Einträge', (t) => {
  const { add, get } = fixture(t);
  for (let i = 0; i < 51; i++) add(1, now);
  const a = get({ slot: '1-14' }), b = get({ slot: '1-14', offset: '50' });
  assert.equal(a.more, true);
  assert.equal(b.more, false);
  assert.equal(b.items.length, 1);
  assert.equal(new Set([...a.items, ...b.items].map((m) => m.id)).size, 51);
});

test('Ungültige oder nicht angezeigte Zeiträume werden verworfen', (t) => {
  const { get } = fixture(t);
  for (const q of [{}, { slot: '1-24' }, { slot: '7-5' }, { day: '2026-10-27' },
    { day: '2026-09-31' }, { day: '2026-08-31' }, { slot: '0-0', offset: '-1' }]) {
    assert.equal(get(q), null);
  }
});
