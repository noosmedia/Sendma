// Sendma – Suchleiste mit Vorschlägen
import { $, h, esc, icon, api, avatar, debounce, modal } from './ui.js';

let goFn;
const input = () => $('#search-input');
const RECENT_KEY = 'sendma.recentSearches';
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; } };
function remember(q) {
  if (!q || q.length < 2) return;
  const r = [q, ...recent().filter((x) => x !== q)].slice(0, 8);
  localStorage.setItem(RECENT_KEY, JSON.stringify(r));
}

export function setSearchText(q) { const i = input(); if (i && document.activeElement !== i) i.value = q; }

let box = null; let selIdx = -1; let items = [];
function closeBox() { box?.remove(); box = null; selIdx = -1; }

const OPS = [
  ['von:', 'Absender', 'von:anna'], ['an:', 'Empfänger', 'an:max'], ['betreff:', 'nur im Betreff', 'betreff:rechnung'],
  ['anhang:', 'Dateiname eines Anhangs', 'anhang:pdf'], ['hat:anhang', 'nur Mails mit Anhang', ''], ['ist:ungelesen', 'nur ungelesene', ''],
  ['ist:markiert', 'nur markierte', ''], ['nach:', 'ab Datum (TT.MM.JJJJ, heute, 7t, 3m)', 'nach:1.12.2026'], ['vor:', 'vor Datum', 'vor:heute'], ['in:', 'Ordner', 'in:archiv'],
];

async function suggest() {
  const q = input().value;
  const last = q.split(/\s+/).pop() || '';
  const html = [];
  items = [];
  if (!q.trim()) {
    const r = recent();
    if (r.length) {
      html.push('<h6>Letzte Suchen</h6>');
      for (const x of r) { items.push({ q: x }); html.push(`<div class="sg">${icon('clock')}<span>${esc(x)}</span></div>`); }
    }
    html.push('<h6>Suchbefehle</h6>');
    for (const [op, d] of OPS.slice(0, 6)) { items.push({ insert: op }); html.push(`<div class="sg">${icon('filter')}<b>${esc(op)}</b><small>${esc(d)}</small></div>`); }
  } else {
    const opMatch = OPS.filter(([op]) => last.length >= 1 && op.startsWith(last.toLowerCase()) && op !== last.toLowerCase());
    if (opMatch.length) {
      html.push('<h6>Suchbefehle</h6>');
      for (const [op, d] of opMatch.slice(0, 4)) { items.push({ replaceLast: op }); html.push(`<div class="sg">${icon('filter')}<b>${esc(op)}</b><small>${esc(d)}</small></div>`); }
    }
    const term = last.replace(/^(von|an|from|to):/i, '');
    if (term.length >= 2) {
      try {
        const cs = await api(`/contacts?q=${encodeURIComponent(term)}&limit=5`);
        if (input().value !== q) return;
        if (cs.length) {
          html.push('<h6>Personen</h6>');
          for (const c of cs) { items.push({ replaceLast: `von:${c.email}` }); html.push(`<div class="sg">${avatar(c.name, c.email, 'sm')}<span>${esc(c.name || c.email)}</span><small>${esc(c.email)}</small></div>`); }
        }
      } catch {}
    }
  }
  if (!html.length) { closeBox(); return; }
  if (!box) { box = h('<div class="search-suggest"></div>'); $('#search').appendChild(box); }
  box.innerHTML = html.join('');
  selIdx = -1;
  [...box.querySelectorAll('.sg')].forEach((el, i) => { el.onmousedown = (e) => { e.preventDefault(); pick(i); }; });
}

function pick(i) {
  const it = items[i]; if (!it) return;
  const inp = input();
  if (it.q) { inp.value = it.q; run(true); closeBox(); return; }
  if (it.insert) inp.value = (inp.value.trim() ? inp.value.trim() + ' ' : '') + it.insert;
  if (it.replaceLast) { const parts = inp.value.split(/\s+/); parts[parts.length - 1] = it.replaceLast; inp.value = parts.join(' ') + (it.replaceLast.endsWith(':') ? '' : ' '); }
  inp.focus();
  if (!it.insert?.endsWith(':') && !it.replaceLast?.endsWith(':')) run(false);
  suggest();
}

function run(store) {
  const q = input().value.trim();
  if (store) remember(q);
  if (!q) { if (location.hash.startsWith('#/search')) history.back(); return; }
  const target = `#/search?q=${encodeURIComponent(q)}`;
  if (location.hash.startsWith('#/search')) history.replaceState(null, '', target), dispatchEvent(new HashChangeEvent('hashchange'));
  else goFn(target);
}
const runLater = debounce(() => run(false), 280);

export function initSearch(go) {
  goFn = go;
  const inp = input();
  inp.addEventListener('input', () => { runLater(); suggest(); });
  inp.addEventListener('focus', suggest);
  inp.addEventListener('blur', () => setTimeout(closeBox, 120));
  inp.addEventListener('keydown', (e) => {
    const rows = box ? [...box.querySelectorAll('.sg')] : [];
    if (e.key === 'ArrowDown' && rows.length) { e.preventDefault(); selIdx = (selIdx + 1) % rows.length; rows.forEach((r, i) => r.classList.toggle('sel', i === selIdx)); return; }
    if (e.key === 'ArrowUp' && rows.length) { e.preventDefault(); selIdx = (selIdx - 1 + rows.length) % rows.length; rows.forEach((r, i) => r.classList.toggle('sel', i === selIdx)); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (selIdx >= 0) pick(selIdx); else { run(true); closeBox(); inp.blur(); document.querySelector('.msglist')?.focus(); } return; }
    if (e.key === 'Escape') { e.preventDefault(); if (box) closeBox(); else { inp.value = ''; inp.blur(); run(false); } }
  });
  inp.addEventListener('search', () => { if (!inp.value) run(false); });
}

export function showSearchHelp() {
  modal(`<h2>Suchen in Sendma</h2><p class="sub">Die Volltextsuche durchsucht Betreff, Absender, Empfänger, den ganzen Text und die Namen der Anhänge – in allen Konten. Groß-/Kleinschreibung und Akzente spielen keine Rolle. Wörter werden auch als Wortanfang gefunden („rech“ findet „Rechnung“).</p>
    <div class="kbd-grid">
      ${[['rechnung dezember', 'beide Wörter'], ['"viele grüße"', 'genau diese Wortfolge'], ['urlaub oder reise', 'eines der Wörter'], ...OPS.map(([op, d, ex]) => [ex || op, d])]
        .map(([a, b]) => `<div><kbd>${esc(a)}</kbd><span class="muted small">${esc(b)}</span></div>`).join('')}
    </div>
    <p class="sub" style="margin-top:16px">Beim Öffnen eines Treffers werden alle Suchwörter farbig markiert und Sendma springt direkt zur ersten Fundstelle. Mit <kbd>Enter</kbd> / <kbd>Umschalt+Enter</kbd> oder <kbd>F3</kbd> geht es zur nächsten bzw. vorherigen Stelle.</p>
    <div class="actions"><button class="btn primary" data-close>Verstanden</button></div>`, { wide: true });
}
