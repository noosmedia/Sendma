// Sendma – eigene Bedienelemente im App-Design (wie Medina): ersetzen automatisch alle Standardflächen
// von Browser/WebKit: Auswahlfelder, Zahlenfelder, Datum, Uhrzeit, Farbe, Such-Löschknopf,
// Standard-Tooltips (title) und das Rechtsklickmenü.
import { $, $$, h, esc, icon, menu, closeMenu, toast } from './ui.js';

// ---------------------------------------------------------------- Hilfen
const pad = (n) => String(n).padStart(2, '0');
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

// Wert-Eigenschaft eines Feldes überwachen, damit auch per Code gesetzte Werte angezeigt werden
function watchValue(el, proto, sync) {
  const d = Object.getOwnPropertyDescriptor(proto, 'value');
  Object.defineProperty(el, 'value', { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); sync(); } });
}

// ---------------------------------------------------------------- Aufklappfläche (gemeinsam genutzt)
const Pop = {
  el: null, anchor: null, keys: null, outside: null,
  open(anchor, content, { cls = '', minWidth = true, onKey } = {}) {
    if (this.anchor === anchor) { this.close(); return null; }
    this.close();
    closeMenu();
    const m = h(`<div class="pop ${cls}"></div>`);
    if (typeof content === 'string') m.innerHTML = content; else m.appendChild(content);
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    if (minWidth) m.style.minWidth = `${r.width}px`;
    const hh = Math.min(m.offsetHeight, 360);
    m.style.left = `${Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8))}px`;
    m.style.top = `${r.bottom + hh + 8 > innerHeight ? Math.max(8, r.top - hh - 6) : r.bottom + 6}px`;
    anchor.classList.add('open');
    this.el = m; this.anchor = anchor;
    this.keys = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); anchor.focus?.(); return; }
      if (e.key === 'Tab') { this.close(); return; }
      onKey?.(e);
    };
    document.addEventListener('keydown', this.keys, true);
    // Klicks auf Elemente, die gerade ersetzt wurden (z. B. Blättern im Datumswähler), zählen nicht als „außerhalb“
    this.outside = (e) => { if (e.target.isConnected && !m.contains(e.target) && !anchor.contains(e.target)) this.close(); };
    setTimeout(() => document.addEventListener('mousedown', this.outside), 0);
    return m;
  },
  close() {
    if (!this.el) return;
    this.el.remove();
    this.anchor?.classList.remove('open');
    document.removeEventListener('keydown', this.keys, true);
    document.removeEventListener('mousedown', this.outside);
    this.el = this.anchor = null;
  },
};

// ---------------------------------------------------------------- Auswahlfeld
function enhanceSelect(sel) {
  sel.dataset.enh = '1';
  const box = h(`<div class="csel ${sel.className}" tabindex="0" role="combobox"><span class="sel-val"></span>${icon('chevDown', 'sel-chev')}</div>`);
  box.style.cssText = sel.getAttribute('style') || '';
  sel.style.display = 'none';
  sel.after(box);
  if (sel.dataset.tip) box.dataset.tip = sel.dataset.tip;
  const sync = () => {
    const o = sel.options[sel.selectedIndex];
    box.querySelector('.sel-val').textContent = o ? o.textContent : '';
    box.hidden = sel.hidden;
    box.classList.toggle('disabled', sel.disabled);
  };
  watchValue(sel, HTMLSelectElement.prototype, sync);
  const di = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
  Object.defineProperty(sel, 'selectedIndex', { configurable: true, get() { return di.get.call(this); }, set(v) { di.set.call(this, v); sync(); } });
  sel.addEventListener('change', sync);
  new MutationObserver(sync).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'disabled'] });
  sync();
  const open = () => {
    if (sel.disabled) return;
    const opts = [...sel.options];
    let idx = sel.selectedIndex;
    const list = h(`<div class="sel-list" role="listbox">${opts.map((o, i) => `<div class="sel-opt ${i === idx ? 'on' : ''}" data-i="${i}" role="option"><span>${esc(o.textContent)}</span>${i === idx ? icon('check', 'icon-sm') : ''}</div>`).join('')}</div>`);
    const mark = () => $$('.sel-opt', list).forEach((o, i) => { o.classList.toggle('hover', i === idx); if (i === idx) o.scrollIntoView({ block: 'nearest' }); });
    const pick = (i) => { Pop.close(); box.focus(); if (i !== sel.selectedIndex) { sel.selectedIndex = i; sel.dispatchEvent(new Event('change', { bubbles: true })); } };
    const m = Pop.open(box, list, {
      cls: 'sel-pop',
      onKey: (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); idx = Math.min(opts.length - 1, idx + 1); mark(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); idx = Math.max(0, idx - 1); mark(); }
        else if (e.key === 'Enter' && idx >= 0) { e.preventDefault(); e.stopPropagation(); pick(idx); }
      },
    });
    if (!m) return;
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    list.addEventListener('mousedown', (e) => { e.preventDefault(); const o = e.target.closest('.sel-opt'); if (o) pick(Number(o.dataset.i)); });
  };
  box.addEventListener('click', open);
  box.addEventListener('keydown', (e) => { if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key) && !Pop.el) { e.preventDefault(); e.stopPropagation(); open(); } });
}

// ---------------------------------------------------------------- Zahlenfeld
function enhanceNumber(inp) {
  inp.dataset.enh = '1';
  const wrap = h(`<div class="num"></div>`);
  wrap.style.cssText = inp.getAttribute('style') || '';
  inp.removeAttribute('style');
  inp.after(wrap);
  wrap.appendChild(inp);
  wrap.insertAdjacentHTML('beforeend', `<span class="num-btns"><button type="button" tabindex="-1" data-d="1">${icon('chevUp', 'icon-sm')}</button><button type="button" tabindex="-1" data-d="-1">${icon('chevDown', 'icon-sm')}</button></span>`);
  wrap.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
    const step = Number(inp.step) || 1;
    let v = (Number(inp.value) || 0) + step * Number(b.dataset.d);
    if (inp.min !== '') v = Math.max(Number(inp.min), v);
    if (inp.max !== '') v = Math.min(Number(inp.max), v);
    inp.value = v;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }));
}

// ---------------------------------------------------------------- Datum
function parseDateVal(v) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
const toDateVal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function enhanceDate(inp) {
  inp.dataset.enh = '1';
  const box = h(`<div class="csel datepick ${inp.className}" tabindex="0" role="button">${icon('calendar', 'icon-sm')}<span class="sel-val"></span>${icon('chevDown', 'sel-chev')}</div>`);
  box.style.cssText = inp.getAttribute('style') || '';
  inp.style.display = 'none';
  inp.after(box);
  const sync = () => {
    const d = parseDateVal(inp.value);
    box.querySelector('.sel-val').textContent = d ? d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }) : 'Datum wählen';
    box.hidden = inp.hidden;
  };
  watchValue(inp, HTMLInputElement.prototype, sync);
  inp.addEventListener('change', sync);
  sync();
  const open = () => {
    const cur = parseDateVal(inp.value) || new Date();
    let month = new Date(cur.getFullYear(), cur.getMonth(), 1);
    let picking = false;
    const el = h('<div class="dp"></div>');
    const draw = () => {
      const first = new Date(month); const wd = (first.getDay() + 6) % 7;
      const start = new Date(first); start.setDate(1 - wd);
      const today = toDateVal(new Date()); const sel = inp.value;
      if (picking) {
        const y0 = new Date().getFullYear();
        const years = []; for (let y = y0 + 10; y >= y0 - 100; y--) years.push(y);
        el.innerHTML = `<div class="dp-head"><b>Monat und Jahr</b><button type="button" class="icon-btn sm" data-back>${icon('x')}</button></div>
          <div class="dp-months">${['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'].map((n, i) => `<button type="button" data-pm="${i}" class="${i === month.getMonth() ? 'on' : ''}">${n}</button>`).join('')}</div>
          <div class="dp-years">${years.map((y) => `<button type="button" data-py="${y}" class="${y === month.getFullYear() ? 'on' : ''}">${y}</button>`).join('')}</div>`;
        const on = el.querySelector('.dp-years .on'); if (on) setTimeout(() => { const box = on.parentElement; box.scrollTop = on.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - box.clientHeight / 2 + on.offsetHeight / 2; }, 0);
        return;
      }
      let html = `<div class="dp-head"><button type="button" class="icon-btn sm" data-m="-1">${icon('chevLeft')}</button><button type="button" class="dp-title" data-pick data-tip="Monat und Jahr wählen">${month.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })} ${icon('chevDown', 'icon-sm')}</button><button type="button" class="icon-btn sm" data-m="1">${icon('chevRight')}</button></div><div class="dp-grid">${WD.map((w) => `<span class="wd">${w}</span>`).join('')}`;
      for (let i = 0; i < 42; i++) {
        const d = new Date(start); d.setDate(start.getDate() + i);
        const v = toDateVal(d);
        html += `<button type="button" class="dp-day ${d.getMonth() !== month.getMonth() ? 'out' : ''} ${v === today ? 'today' : ''} ${v === sel ? 'on' : ''}" data-v="${v}">${d.getDate()}</button>`;
      }
      el.innerHTML = html + `</div><div class="dp-foot"><button type="button" class="btn sm ghost" data-today>Heute</button></div>`;
    };
    draw();
    const set = (v) => { Pop.close(); box.focus(); if (v !== inp.value) { inp.value = v; inp.dispatchEvent(new Event('change', { bubbles: true })); } };
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (e.target.closest('[data-pick]')) { picking = true; draw(); return; }
      if (e.target.closest('[data-back]')) { picking = false; draw(); return; }
      const pm = e.target.closest('[data-pm]'); if (pm) { month.setMonth(Number(pm.dataset.pm)); draw(); return; }
      const py = e.target.closest('[data-py]'); if (py) { month.setFullYear(Number(py.dataset.py)); picking = false; draw(); return; }
      const m = e.target.closest('[data-m]');
      if (m) { month.setMonth(month.getMonth() + Number(m.dataset.m)); draw(); return; }
      const d = e.target.closest('[data-v]'); if (d) { set(d.dataset.v); return; }
      if (e.target.closest('[data-today]')) set(toDateVal(new Date()));
    });
    Pop.open(box, el, { cls: 'dp-pop', minWidth: false });
  };
  box.addEventListener('click', open);
  box.addEventListener('keydown', (e) => { if (['Enter', ' ', 'ArrowDown'].includes(e.key) && !Pop.el) { e.preventDefault(); e.stopPropagation(); open(); } });
}

// ---------------------------------------------------------------- Uhrzeit (Eingabe + Auswahlliste)
function enhanceTime(inp) {
  inp.dataset.enh = '1';
  const wrap = h(`<div class="timepick"></div>`);
  wrap.style.cssText = inp.getAttribute('style') || '';
  const txt = h(`<input class="${inp.className}" inputmode="numeric" maxlength="5" placeholder="--:--" autocomplete="off">`);
  wrap.innerHTML = icon('clock', 'icon-sm tp-ico');
  wrap.appendChild(txt);
  inp.style.display = 'none';
  inp.after(wrap);
  const sync = () => { txt.value = inp.value || ''; wrap.hidden = inp.hidden; };
  watchValue(inp, HTMLInputElement.prototype, sync);
  sync();
  const commit = () => {
    const m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(txt.value.trim().replace('.', ':'));
    if (!m || +m[1] > 23 || +(m[2] || 0) > 59) { txt.value = inp.value; return; }
    const v = `${pad(+m[1])}:${pad(+(m[2] || 0))}`;
    txt.value = v;
    if (v !== inp.value) { inp.value = v; inp.dispatchEvent(new Event('change', { bubbles: true })); }
  };
  const open = () => {
    if (Pop.anchor === wrap) return;
    const times = []; for (let hh = 0; hh < 24; hh++) for (let mm = 0; mm < 60; mm += 15) times.push(`${pad(hh)}:${pad(mm)}`);
    const list = h(`<div class="sel-list">${times.map((t) => `<div class="sel-opt ${t === inp.value ? 'on' : ''}" data-t="${t}">${t}</div>`).join('')}</div>`);
    const m = Pop.open(wrap, list, { cls: 'sel-pop', onKey: (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); Pop.close(); } } });
    if (!m) return;
    const near = list.querySelector('.on') || list.querySelector(`[data-t^="${(inp.value || '08').slice(0, 2)}"]`);
    if (near) list.scrollTop = near.offsetTop - 60;
    list.addEventListener('mousedown', (e) => { e.preventDefault(); const o = e.target.closest('[data-t]'); if (o) { txt.value = o.dataset.t; commit(); Pop.close(); } });
  };
  txt.addEventListener('focus', open);
  txt.addEventListener('click', open);
  txt.addEventListener('blur', () => setTimeout(() => { commit(); if (Pop.anchor === wrap && !Pop.el?.matches(':hover')) Pop.close(); }, 120));
  txt.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); Pop.close(); } });
}

// ---------------------------------------------------------------- Farbe
const COLORS = ['#1f2937', '#6b7280', '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#d946ef', '#ec4899', '#7f1d1d', '#14532d', '#1e3a8a'];
function enhanceColor(inp) {
  inp.dataset.enh = '1';
  const btn = h(`<button type="button" class="icon-btn colorpick" data-tip="${esc(inp.dataset.tip || 'Farbe')}"><span class="cp-swatch"></span></button>`);
  inp.style.display = 'none';
  inp.after(btn);
  const sync = () => { btn.querySelector('.cp-swatch').style.background = inp.value; };
  watchValue(inp, HTMLInputElement.prototype, sync);
  sync();
  btn.addEventListener('mousedown', (e) => e.preventDefault()); // Markierung im Editor nicht verlieren
  btn.addEventListener('click', () => {
    const el = h(`<div class="cp-grid">${COLORS.map((c) => `<button type="button" data-c="${c}" style="background:${c}" class="${c === inp.value ? 'on' : ''}"></button>`).join('')}</div>`);
    const m = Pop.open(btn, el, { cls: 'cp-pop', minWidth: false });
    if (!m) return;
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const c = e.target.closest('[data-c]'); if (!c) return;
      inp.value = c.dataset.c; Pop.close();
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
}

// ---------------------------------------------------------------- Tooltips statt title
function convertTitle(n) {
  if (!n.hasAttribute || !n.hasAttribute('title') || n.tagName === 'IFRAME') return;
  const v = n.getAttribute('title');
  n.removeAttribute('title');
  if (v && !n.dataset.tip) n.dataset.tip = v;
}

// ---------------------------------------------------------------- Suchfeld: eigener Löschknopf
function enhanceSearch(inp) {
  inp.dataset.enh = '1';
  const b = h(`<button type="button" class="icon-btn sm search-clear" data-tip="Suche leeren" hidden>${icon('x')}</button>`);
  inp.after(b);
  const sync = () => { b.hidden = !inp.value; };
  watchValue(inp, HTMLInputElement.prototype, sync);
  inp.addEventListener('input', sync);
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', () => { inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('search', { bubbles: true })); inp.focus(); });
}

// ---------------------------------------------------------------- Passwortfeld: Auge zum Anzeigen
function enhancePassword(inp) {
  inp.dataset.enh = '1';
  const wrap = h('<span class="pw-wrap"></span>');
  const b = h(`<button type="button" class="icon-btn sm pw-eye"></button>`);
  inp.replaceWith(wrap);
  wrap.append(inp, b);
  const sync = () => {
    const shown = inp.type === 'text';
    b.innerHTML = icon(shown ? 'eyeOff' : 'eye');
    b.dataset.tip = shown ? 'Passwort verbergen' : 'Passwort anzeigen';
    b.setAttribute('aria-label', b.dataset.tip);
  };
  b.addEventListener('mousedown', (e) => e.preventDefault()); // Schreibmarke im Feld behalten
  b.addEventListener('click', () => {
    const { selectionStart: from, selectionEnd: to } = inp;
    inp.type = inp.type === 'password' ? 'text' : 'password';
    inp.setSelectionRange(from, to);
    sync();
  });
  sync();
}

// ---------------------------------------------------------------- Rechtsklickmenü
export function copyText(t) {
  const done = () => toast('In die Zwischenablage kopiert', { type: 'ok', ms: 1600 });
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(t).then(done, () => fallbackCopy(t, done));
  else fallbackCopy(t, done);
}
function fallbackCopy(t, done) {
  const ta = document.createElement('textarea'); ta.value = t; ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); } catch { toast('Kopieren nicht möglich', { type: 'err' }); }
  ta.remove();
}
export function contextItemsFor(target, selText, doc = document) {
  const out = [];
  const field = target.closest?.('input:not([type=checkbox]):not([type=file]), textarea, [contenteditable="true"]');
  if (field) {
    const ro = field.readOnly || field.disabled;
    if (!ro) out.push({ label: 'Ausschneiden', icon: 'scissors', hint: 'Strg+X', action: () => { field.focus(); doc.execCommand('cut'); } });
    out.push({ label: 'Kopieren', icon: 'copy', hint: 'Strg+C', action: () => { field.focus(); doc.execCommand('copy'); } });
    if (!ro) out.push({ label: 'Einfügen', icon: 'clipboard', hint: 'Strg+V', action: async () => {
      field.focus();
      try {
        const t = await navigator.clipboard.readText();
        if (field.isContentEditable) doc.execCommand('insertText', false, t);
        else { field.setRangeText(t, field.selectionStart, field.selectionEnd, 'end'); field.dispatchEvent(new Event('input', { bubbles: true })); }
      } catch { toast('Einfügen bitte mit Strg+V', { type: 'err' }); }
    } });
    out.push({ label: 'Alles auswählen', icon: 'check', hint: 'Strg+A', action: () => { field.focus(); if (field.select) field.select(); else doc.execCommand('selectAll'); } });
    return out;
  }
  const link = target.closest?.('a[href]');
  if (link && /^(https?:|mailto:)/i.test(link.getAttribute('href') || '')) {
    const href = link.getAttribute('href');
    out.push({ label: /^mailto:/i.test(href) ? 'Adresse kopieren' : 'Link kopieren', icon: 'link', action: () => copyText(href.replace(/^mailto:/i, '')) });
  }
  if (selText.trim()) out.push({ label: 'Kopieren', icon: 'copy', hint: 'Strg+C', action: () => copyText(selText) });
  return out;
}
function generalItems() {
  const light = document.documentElement.dataset.mode === 'light';
  return [
    { label: 'Zurück', icon: 'chevLeft', hint: 'Alt+←', action: () => history.back() },
    { label: 'Seite neu laden', icon: 'refresh', hint: 'F5', action: () => location.reload() },
    { label: light ? 'Dunkles Design' : 'Helles Design', icon: light ? 'moon' : 'sun', action: () => document.getElementById('mode-btn')?.click() },
    { label: 'Seitenleiste ein-/ausklappen', icon: 'columns', hint: 'Strg+B', action: () => document.getElementById('side-toggle')?.click() },
    { label: document.fullscreenElement ? 'Vollbild beenden' : 'Vollbild', icon: document.fullscreenElement ? 'shrink' : 'expand', hint: 'F11', action: () => document.getElementById('full-btn')?.click() },
  ];
}
function initContextMenu() {
  document.addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented) return; // Liste, Ordner usw. haben schon ein eigenes Menü geöffnet
    e.preventDefault();
    Pop.close();
    const items = contextItemsFor(e.target, String(getSelection() || ''));
    const field = items.length && e.target.closest('input, textarea, [contenteditable="true"]');
    menu(field ? items : [...items, ...(items.length ? ['-'] : []), ...generalItems()], { x: e.clientX, y: e.clientY });
  });
}

// ---------------------------------------------------------------- Start
const enhancers = { number: enhanceNumber, date: enhanceDate, time: enhanceTime, color: enhanceColor, search: enhanceSearch, password: enhancePassword };

function enhanceField(el) {
  if (el.hasAttribute('title')) convertTitle(el);
  if (el.hasAttribute('data-enh')) return;
  if (el.tagName === 'SELECT') enhanceSelect(el);
  if (el.tagName === 'INPUT') enhancers[el.type]?.(el);
}

export function enhance(root = document) {
  if (root.nodeType === Node.ELEMENT_NODE) enhanceField(root);
  root.querySelectorAll('select, input, [title]').forEach(enhanceField);
}

export function initControls() {
  enhance();
  // Zahlen, Diagramme und Uhr aktualisieren häufig nur Text. Dafür müssen
  // nicht alle Felder der gesamten Anwendung erneut durchsucht werden.
  new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'attributes') convertTitle(change.target);
      for (const node of change.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE && node.isConnected) enhance(node);
      }
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });
  document.addEventListener('scroll', (e) => { if (!Pop.el?.contains(e.target)) Pop.close(); }, true);
  addEventListener('resize', () => Pop.close());
  initContextMenu();
}
