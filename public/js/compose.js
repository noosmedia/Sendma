// Sendma – Schreibfenster
import { $, $$, h, esc, icon, api, toast, errToast, menu, avatar, fmtDate, fmtSize, confirmBox, promptBox, debounce, modal } from './ui.js';
import { S, accountById, fire } from './store.js';
import { pickDateTime } from './reader.js';
import { cleanSigHtml } from './views/settings.js';

let cur = null; // offenes Schreibfenster

// Im Programmfenster (WebKitGTK) öffnet sich jede neue E-Mail in einem eigenen, frei verschiebbaren Fenster.
// Im Browser (ohne Fenster-Brücke) bleibt es bei der Fläche innerhalb der Seite.
const bridge = () => window.webkit?.messageHandlers?.sendma;
export const IS_COMPOSE_WIN = new URLSearchParams(location.search).has('compose');
const post = (o) => bridge()?.postMessage(JSON.stringify(o));
// Rückmeldung an das Hauptfenster (Meldungen wie „Wird gesendet …“ mit „Rückgängig“)
function tellMain(o) { if (IS_COMPOSE_WIN) post({ toMain: o }); else fromCompose(o); }
export function fromCompose(o) {
  if (o.toast) toast(o.toast, { icon: o.icon || 'draft', ms: 2500 });
  if (o.sent) sentToast(o.sent, o.sendAt, o.subject);
}


function parseAddrs(text) {
  const out = [];
  for (const part of String(text || '').split(/[,;\n]+/)) {
    const s = part.trim(); if (!s) continue;
    const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
    if (m) out.push({ name: m[1].trim(), address: m[2].trim().toLowerCase() });
    else out.push({ name: '', address: s.replace(/^mailto:/i, '').toLowerCase() });
  }
  return out;
}
const validAddr = (a) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a);
const myAddrs = () => new Set(S.accounts.map((a) => a.email.toLowerCase()));
const prefix = (p, subj) => (new RegExp(`^(${p === 'AW' ? 're|aw|antw|sv|odp' : 'wg|fw|fwd|wtr'})\\s*:`, 'i').test(subj || '') ? subj : `${p}: ${subj || ''}`);

function sigHtml(acc) {
  const sig = acc?.signature?.trim();
  if (!sig) return '';
  const body = /<[a-z][\s\S]*>/i.test(sig) ? cleanSigHtml(sig) : esc(sig).replace(/\n/g, '<br>');
  return `<div class="sig" data-sig="1">-- <br>${body}</div>`;
}

function quoteBody(m) {
  const content = m.html
    ? m.html.replace(/<img[^>]+src=["']\/api\/[^"']*["'][^>]*>/gi, '').replace(/<\/?(html|head|body)[^>]*>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
    : esc(m.text || '').replace(/\n/g, '<br>');
  return content;
}

function buildFrom(opts) {
  const m = opts.message;
  const accId = opts.accountId || m?.account_id || S.accounts[0]?.id;
  const acc = accountById(accId);
  const d = { accountId: accId, to: [], cc: [], bcc: [], subject: '', html: '', format: S.settings.composeFormat || 'html', attachments: [], priority: false, readReceipt: false, mode: opts.mode };
  const sig = sigHtml(acc);
  if (opts.mode === 'new') {
    if (opts.to) d.to = parseAddrs(opts.to);
    d.subject = opts.subject || '';
    d.html = `<p>${opts.body ? esc(opts.body) : '<br>'}</p>${sig ? '<p><br></p>' + sig : ''}`;
  } else if (m && (opts.mode === 'reply' || opts.mode === 'replyAll')) {
    const mine = myAddrs();
    const fromMe = mine.has((m.from_addr || '').toLowerCase());
    const replyTarget = m.reply_to?.length ? m.reply_to : [{ name: m.from_name, address: m.from_addr }];
    d.to = fromMe ? [...m.to] : [...replyTarget];
    if (opts.mode === 'replyAll') {
      const seen = new Set(d.to.map((a) => a.address));
      const add = (list, target) => { for (const a of list || []) if (!mine.has(a.address) && !seen.has(a.address)) { seen.add(a.address); target.push(a); } };
      if (!fromMe) add(m.to, d.to);
      add(m.cc, d.cc);
    }
    d.subject = prefix('AW', m.subject);
    d.inReplyTo = m.msgid ? `<${m.msgid}>` : undefined;
    d.references = [...(m.refs || '').split(/\s+/).filter(Boolean).map((x) => `<${x}>`), ...(m.msgid ? [`<${m.msgid}>`] : [])];
    d.replyToId = m.id;
    d.html = `<p><br></p>${sig ? '<p><br></p>' + sig : ''}<p><br></p><p class="q-head">Am ${esc(fmtDate(m.date, true))} schrieb ${esc(m.from_name || m.from_addr)} &lt;${esc(m.from_addr)}&gt;:</p><blockquote type="cite">${quoteBody(m)}</blockquote>`;
  } else if (m && opts.mode === 'forward') {
    d.subject = prefix('WG', m.subject);
    const hd = `<p>---------- Weitergeleitete Nachricht ----------<br>Von: ${esc(m.from_name ? `${m.from_name} <${m.from_addr}>` : m.from_addr)}<br>Datum: ${esc(fmtDate(m.date, true))}<br>Betreff: ${esc(m.subject)}<br>An: ${esc((m.to || []).map((a) => a.address).join(', '))}</p>`;
    d.html = `<p><br></p>${sig ? '<p><br></p>' + sig : ''}<p><br></p>${hd}<blockquote type="cite">${quoteBody(m)}</blockquote>`;
    // Anhänge aus Sendma-Nachrichten oder schon hochgeladene (z. B. von einem Plugin aus einem Archiv)
    d.attachments = (m.attachments || []).filter((a) => !a.inline).map((a) => (a.uploadId
      ? { uploadId: a.uploadId, filename: a.filename, type: a.type, size: a.size }
      : { messageId: m.id, part: a.part, filename: a.filename, type: a.type, size: a.size }));
  }
  return d;
}

export async function openCompose(opts = {}) {
  if (!S.accounts.length) { toast('Bitte zuerst ein E-Mail-Konto einrichten', { type: 'err', action: () => (location.hash = '#/settings/accounts'), actionLabel: 'Einrichten' }); return; }
  if (!IS_COMPOSE_WIN && bridge()) {
    const key = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    try {
      localStorage.setItem('sendma.compose.' + key, JSON.stringify(opts));
      post({ composeWindow: key });
      return;
    } catch { /* Übergabe nicht möglich → wie bisher im App-Fenster */ }
  }
  if (cur && !(await cur.requestClose())) return;
  const d = opts.draft ? { ...opts.draft.data, draftId: opts.draft.id } : opts.restore ? { ...opts.restore } : buildFrom(opts);
  d.to ||= []; d.cc ||= []; d.bcc ||= []; d.attachments ||= [];
  cur = new Composer(d);
}

class Composer {
  constructor(d) {
    this.d = d;
    this.dirty = false;
    this.el = h(`<div class="compose" role="dialog" aria-label="E-Mail schreiben">
      <div class="cp-head"><h3></h3><span class="saved"></span>
        <button class="icon-btn" data-c="min" data-tip="Verkleinern">${icon('dash')}</button>
        <button class="icon-btn" data-c="max" data-tip="Vergrößern">${icon('max')}</button>
        <button class="icon-btn" data-c="close" data-tip="Schließen">${icon('x')}</button></div>
      <div class="cp-body">
        <div class="cp-row"><label>Von</label><select data-f="account">${S.accounts.map((a) => `<option value="${a.id}">${esc(a.display_name || a.name)} &lt;${esc(a.email)}&gt;</option>`).join('')}</select></div>
        <div class="cp-row"><label>An</label><div class="rcpt" data-r="to"></div><div class="toggles"><button class="btn sm ghost" data-c="cc">Cc</button><button class="btn sm ghost" data-c="bcc">Bcc</button></div></div>
        <div class="cp-row" data-row="cc" hidden><label>Cc</label><div class="rcpt" data-r="cc"></div></div>
        <div class="cp-row" data-row="bcc" hidden><label>Bcc</label><div class="rcpt" data-r="bcc"></div></div>
        <div class="cp-row"><label>Betreff</label><input class="plain" data-f="subject" placeholder="Worum geht es?"></div>
        <div class="toolbar" data-toolbar>
          <button class="icon-btn" data-x="bold" data-tip="Fett (Strg+B)">${icon('bold')}</button>
          <button class="icon-btn" data-x="italic" data-tip="Kursiv (Strg+I)">${icon('italic')}</button>
          <button class="icon-btn" data-x="underline" data-tip="Unterstrichen (Strg+U)">${icon('underline')}</button>
          <button class="icon-btn" data-x="strikeThrough" data-tip="Durchgestrichen">${icon('strike')}</button>
          <input type="color" data-x="foreColor" value="#8b5cf6" data-tip="Textfarbe">
          <span class="sep"></span>
          <button class="icon-btn" data-x="insertUnorderedList" data-tip="Aufzählung">${icon('listUl')}</button>
          <button class="icon-btn" data-x="insertOrderedList" data-tip="Nummerierung">${icon('listOl')}</button>
          <button class="icon-btn" data-x="quote" data-tip="Zitat">${icon('quote')}</button>
          <button class="icon-btn" data-x="link" data-tip="Link einfügen">${icon('link')}</button>
          <button class="icon-btn" data-x="removeFormat" data-tip="Formatierung entfernen">${icon('eraser')}</button>
          <span class="sep"></span>
          <button class="icon-btn" data-x="template" data-tip="Vorlage einfügen">${icon('template')}</button>
          <button class="icon-btn" data-x="signature" data-tip="Signatur einfügen">${icon('signature')}</button>
        </div>
        <div class="editor" contenteditable="true" data-ph="Deine Nachricht …" spellcheck="true" lang="de"></div>
        <textarea class="editor" hidden spellcheck="true" lang="de" placeholder="Deine Nachricht …"></textarea>
        <div class="cp-atts"></div>
      </div>
      <div class="cp-foot">
        <div class="split"><button class="btn primary" data-c="send">${icon('send')}Senden</button><button class="btn primary" data-c="sendmenu" data-tip="Später senden">${icon('chevUp')}</button></div>
        <button class="icon-btn" data-c="attach" data-tip="Dateien anhängen">${icon('paperclip')}</button>
        <button class="icon-btn" data-c="prio" data-tip="Als wichtig kennzeichnen">${icon('alert')}</button>
        <button class="icon-btn" data-c="receipt" data-tip="Lesebestätigung anfordern">${icon('receipt')}</button>
        <span class="grow"></span>
        <div class="seg"><button data-fmt="html">Formatiert</button><button data-fmt="text">Nur Text</button></div>
        <button class="icon-btn danger" data-c="discard" data-tip="Verwerfen">${icon('trash')}</button>
      </div>
      <input type="file" multiple hidden data-file>
    </div>`);
    document.getElementById('compose-root').appendChild(this.el);
    this.editor = this.el.querySelector('div.editor');
    this.textarea = this.el.querySelector('textarea.editor');
    this.fill();
    this.bind();
    setTimeout(() => {
      if (!this.d.to.length) this.el.querySelector('[data-r="to"] input').focus();
      else if (!this.d.subject) this.el.querySelector('[data-f="subject"]').focus();
      else this.focusEditor();
    }, 60);
  }

  fill() {
    const d = this.d;
    this.el.querySelector('[data-f="account"]').value = d.accountId;
    this.el.querySelector('[data-f="subject"]').value = d.subject || '';
    this.editor.innerHTML = d.html || '<p><br></p>';
    this.textarea.value = d.text || '';
    for (const k of ['to', 'cc', 'bcc']) this.renderRcpt(k);
    if (d.cc.length) this.el.querySelector('[data-row="cc"]').hidden = false;
    if (d.bcc.length) this.el.querySelector('[data-row="bcc"]').hidden = false;
    this.setFormat(d.format || 'html', true);
    this.renderAtts();
    this.el.querySelector('[data-c="prio"]').classList.toggle('on', !!d.priority);
    this.el.querySelector('[data-c="receipt"]').classList.toggle('on', !!d.readReceipt);
    this.title();
    this.markEmpty();
  }

  title() {
    const t = this.el.querySelector('[data-f="subject"]').value.trim();
    this.el.querySelector('.cp-head h3').textContent = t || ({ reply: 'Antworten', replyAll: 'Allen antworten', forward: 'Weiterleiten' }[this.d.mode] || 'Neue E-Mail');
    if (IS_COMPOSE_WIN) document.title = this.el.querySelector('.cp-head h3').textContent;
  }

  focusEditor() {
    if (this.d.format === 'text') { this.textarea.focus(); this.textarea.setSelectionRange(0, 0); return; }
    this.editor.focus();
    const r = document.createRange(); r.setStart(this.editor.firstChild || this.editor, 0); r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }

  // ----- Empfänger -----
  renderRcpt(k) {
    const box = this.el.querySelector(`[data-r="${k}"]`);
    const keepText = box.querySelector('input')?.value || '';
    box.innerHTML = this.d[k].map((a, i) => `<span class="rchip ${validAddr(a.address) ? '' : 'bad'}" data-i="${i}" title="${esc(a.address)}">${avatar(a.name, a.address)}<span>${esc(a.name || a.address)}</span><button data-rm="${i}" tabindex="-1">${icon('x', 'icon-sm')}</button></span>`).join('')
      + `<input autocomplete="off" spellcheck="false" placeholder="${k === 'to' && !this.d.to.length ? 'Name oder E-Mail-Adresse' : ''}">`;
    const inp = box.querySelector('input'); inp.value = keepText;
    this.bindRcptInput(k, inp, box);
  }

  bindRcptInput(k, inp, box) {
    let ac = null, acItems = [], acSel = 0;
    const closeAc = () => { ac?.remove(); ac = null; };
    const commit = () => {
      const v = inp.value.trim(); if (!v) return false;
      this.d[k].push(...parseAddrs(v)); inp.value = ''; closeAc(); this.renderRcpt(k); this.changed();
      this.el.querySelector(`[data-r="${k}"] input`).focus();
      return true;
    };
    const pickAc = (i) => { const c = acItems[i]; if (!c) return; this.d[k].push({ name: c.name || '', address: c.email }); inp.value = ''; closeAc(); this.renderRcpt(k); this.changed(); this.el.querySelector(`[data-r="${k}"] input`).focus(); };
    const lookup = debounce(async () => {
      const q = inp.value.trim();
      if (q.length < 1) { closeAc(); return; }
      try {
        const have = new Set(this.d[k].map((a) => a.address));
        acItems = (await api(`/contacts?q=${encodeURIComponent(q)}&limit=7`)).filter((c) => !have.has(c.email));
      } catch { acItems = []; }
      if (!acItems.length || inp.value.trim() !== q) { closeAc(); return; }
      if (!ac) { ac = h('<div class="ac"></div>'); box.appendChild(ac); }
      acSel = 0;
      ac.innerHTML = acItems.map((c, i) => `<div class="${i === 0 ? 'sel' : ''}" data-i="${i}">${avatar(c.name, c.email, 'sm')}<span><b>${esc(c.name || c.email)}</b><small>${esc(c.email)}</small></span></div>`).join('');
      ac.querySelectorAll('[data-i]').forEach((el) => (el.onmousedown = (e) => { e.preventDefault(); pickAc(Number(el.dataset.i)); }));
    }, 120);
    inp.addEventListener('input', () => { if (/[,;]$/.test(inp.value)) { inp.value = inp.value.slice(0, -1); commit(); } else lookup(); });
    inp.addEventListener('keydown', (e) => {
      if (ac && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); acSel = (acSel + (e.key === 'ArrowDown' ? 1 : -1) + acItems.length) % acItems.length; ac.querySelectorAll('[data-i]').forEach((el, i) => el.classList.toggle('sel', i === acSel)); return; }
      if (e.key === 'Enter' || (e.key === 'Tab' && inp.value.trim())) { if (ac) { e.preventDefault(); pickAc(acSel); } else if (inp.value.trim()) { e.preventDefault(); commit(); } return; }
      if (e.key === 'Escape' && ac) { e.stopPropagation(); closeAc(); return; }
      if (e.key === 'Backspace' && !inp.value && this.d[k].length) { this.d[k].pop(); this.renderRcpt(k); this.changed(); this.el.querySelector(`[data-r="${k}"] input`).focus(); }
    });
    inp.addEventListener('blur', () => setTimeout(() => { if (!this.el.isConnected) return; closeAc(); if (inp.value.trim()) commit(); }, 150));
    inp.addEventListener('paste', (e) => { const t = e.clipboardData.getData('text'); if (/[,;\n]/.test(t)) { e.preventDefault(); inp.value = t; commit(); } });
    box.onclick = (e) => {
      const rm = e.target.closest('[data-rm]');
      if (rm) { this.d[k].splice(Number(rm.dataset.rm), 1); this.renderRcpt(k); this.changed(); return; }
      const chip = e.target.closest('.rchip');
      if (chip) { const a = this.d[k].splice(Number(chip.dataset.i), 1)[0]; this.renderRcpt(k); const i2 = this.el.querySelector(`[data-r="${k}"] input`); i2.value = a.name ? `${a.name} <${a.address}>` : a.address; i2.focus(); return; }
      box.querySelector('input').focus();
    };
  }

  // ----- Anhänge -----
  renderAtts() {
    const box = this.el.querySelector('.cp-atts');
    const total = this.d.attachments.reduce((s, a) => s + (a.size || 0), 0);
    box.innerHTML = this.d.attachments.map((a, i) => `<span class="cp-att">${icon('paperclip', 'icon-sm')}<span>${esc(a.filename)}</span>${a.uploading ? `<span class="bar"><i style="--p:${a.progress || 0}%"></i></span>` : `<small>${fmtSize(a.size)}</small>`}<button class="icon-btn sm" data-ra="${i}">${icon('x')}</button></span>`).join('')
      + (total > 20 * 1024 * 1024 ? `<span class="chip" style="color:var(--warn)">${icon('alert')}Zusammen ${fmtSize(total)} – viele Anbieter nehmen nur bis ca. 20–25 MB an</span>` : '');
    box.querySelectorAll('[data-ra]').forEach((b) => (b.onclick = () => { this.d.attachments.splice(Number(b.dataset.ra), 1); this.renderAtts(); this.changed(); }));
  }

  upload(files) {
    for (const f of files) {
      const a = { filename: f.name, size: f.size, type: f.type || 'application/octet-stream', uploading: true, progress: 0 };
      this.d.attachments.push(a);
      this.renderAtts();
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload');
      xhr.setRequestHeader('x-filename', encodeURIComponent(f.name));
      xhr.setRequestHeader('Content-Type', a.type);
      xhr.upload.onprogress = (e) => { a.progress = Math.round((e.loaded / e.total) * 100); const bar = this.el.querySelectorAll('.cp-att .bar i')[0]; if (bar) this.renderAtts(); };
      xhr.onload = () => {
        if (xhr.status === 200) { const r = JSON.parse(xhr.responseText); Object.assign(a, { uploadId: r.uploadId, uploading: false }); delete a.progress; }
        else { this.d.attachments.splice(this.d.attachments.indexOf(a), 1); toast(`„${f.name}“ konnte nicht hochgeladen werden`, { type: 'err' }); }
        this.renderAtts(); this.changed();
      };
      xhr.onerror = () => { this.d.attachments.splice(this.d.attachments.indexOf(a), 1); this.renderAtts(); toast(`„${f.name}“ konnte nicht hochgeladen werden`, { type: 'err' }); };
      xhr.send(f);
    }
  }

  // Dateien per Pfad anhängen (der Sendma-Server liest sie auf diesem Rechner ein)
  uploadLocal(uris) {
    for (const uri of uris) {
      const name = decodeURIComponent(uri.split('/').pop() || 'Datei');
      const a = { filename: name, size: 0, type: 'application/octet-stream', uploading: true, progress: 0 };
      this.d.attachments.push(a);
      this.renderAtts();
      api('/upload-local', { body: { uri } }).then((r) => {
        Object.assign(a, { uploadId: r.uploadId, filename: r.filename, size: r.size, type: r.type, uploading: false }); delete a.progress;
      }).catch((err) => {
        this.d.attachments.splice(this.d.attachments.indexOf(a), 1);
        toast(`„${name}“ konnte nicht angehängt werden`, { type: 'err', sub: err.message });
      }).finally(() => { this.renderAtts(); this.changed(); });
    }
  }

  // ----- Format -----
  setFormat(fmt, init = false) {
    if (!init && fmt === this.d.format) return;
    if (!init) {
      if (fmt === 'text') this.textarea.value = this.editor.innerText.replace(/\n{3,}/g, '\n\n');
      else this.editor.innerHTML = esc(this.textarea.value).split('\n').map((l) => `<div>${l || '<br>'}</div>`).join('');
    }
    this.d.format = fmt;
    this.editor.hidden = fmt === 'text';
    this.textarea.hidden = fmt !== 'text';
    this.el.querySelector('[data-toolbar]').hidden = fmt === 'text';
    this.el.querySelectorAll('[data-fmt]').forEach((b) => b.classList.toggle('on', b.dataset.fmt === fmt));
    if (!init) this.changed();
  }

  collect() {
    const d = this.d;
    d.accountId = Number(this.el.querySelector('[data-f="account"]').value);
    d.subject = this.el.querySelector('[data-f="subject"]').value;
    for (const k of ['to', 'cc', 'bcc']) { const v = this.el.querySelector(`[data-r="${k}"] input`)?.value.trim(); if (v) { d[k].push(...parseAddrs(v)); this.renderRcpt(k); } }
    if (d.format === 'text') { d.text = this.textarea.value; d.html = ''; }
    else { d.html = this.editor.innerHTML; d.text = ''; }
    return d;
  }

  isEmpty() {
    const d = this.collect();
    const txt = d.format === 'text' ? d.text : this.editor.innerText;
    return !d.to.length && !d.cc.length && !d.subject.trim() && !d.attachments.length && (!txt.trim() || txt.trim() === this.editor.querySelector('[data-sig]')?.innerText.trim());
  }

  markEmpty() {
    const ed = this.editor;
    ed.classList.toggle('is-empty', !ed.innerText.trim() && !ed.querySelector('img'));
  }

  changed() { this.dirty = true; this.title(); this.markEmpty(); }

  // Speichert als Entwurf – nur auf Wunsch (Schließen-Abfrage oder Strg+S). true = gespeichert oder nichts zu speichern
  async saveNow() {
    if (!this.dirty || !this.el.isConnected && !this.closing) return true;
    if (this.isEmpty()) return true;
    const d = this.collect();
    const data = { ...d, attachments: d.attachments.filter((a) => !a.uploading) };
    delete data.draftId;
    try {
      const r = await api('/drafts', { body: { id: d.draftId, data } });
      d.draftId = r.id; this.dirty = false;
      const sv = this.el.querySelector('.saved'); if (sv) sv.textContent = `Entwurf gespeichert ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
      fire('drafts');
      return true;
    } catch (e) { errToast(e); return false; }
  }

  // Schließen: wurde etwas geändert, fragen, was passieren soll. true = Fenster ist zu
  async requestClose() {
    if (!this.dirty || (this.isEmpty() && !this.d.draftId)) { this.close(true); return true; }
    const isDraft = !!this.d.draftId;
    const choice = await new Promise((resolve) => {
      let done = false;
      const m = modal(`<h2>${isDraft ? 'Änderungen am Entwurf speichern?' : 'E-Mail wurde nicht gesendet'}</h2>
        <p class="sub">${isDraft ? 'Du hast den Entwurf geändert. Was soll mit den Änderungen passieren?' : 'Was soll mit der E-Mail passieren?'}</p>
        <div class="actions"><button class="btn" data-close>Weiter bearbeiten</button><button class="btn danger" data-v="discard">${isDraft ? 'Änderungen verwerfen' : 'Verwerfen'}</button><button class="btn primary" data-v="save">${isDraft ? 'Änderungen speichern' : 'Als Entwurf speichern'}</button></div>`,
      { onClose: () => { if (!done) resolve(null); } });
      m.el.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => { done = true; resolve(b.dataset.v); m.close(); }));
      setTimeout(() => m.el.querySelector('[data-v="save"]').focus(), 60);
    });
    if (!choice) return false;
    if (choice === 'save') { if (!(await this.saveNow())) return false; this.close(); }
    else { this.dirty = false; this.close(true); }
    return true;
  }

  close(silent = false) {
    this.closing = true;
    this.el.remove();
    document.querySelector('.compose-backdrop')?.remove();
    if (cur === this) cur = null;
    if (!silent && this.d.draftId) tellMain({ toast: 'Als Entwurf gespeichert' });
    if (IS_COMPOSE_WIN) post({ closeWindow: true });
  }

  async send(sendAt = null) {
    const d = this.collect();
    if (d.attachments.some((a) => a.uploading)) { toast('Bitte warten, bis alle Anhänge hochgeladen sind', { type: 'err' }); return; }
    const all = [...d.to, ...d.cc, ...d.bcc];
    if (!all.length) { toast('Bitte mindestens einen Empfänger angeben', { type: 'err' }); this.el.querySelector('[data-r="to"] input').focus(); return; }
    const bad = all.filter((a) => !validAddr(a.address));
    if (bad.length) { toast(`Ungültige Adresse: ${bad.map((a) => a.address).join(', ')}`, { type: 'err' }); return; }
    if (!d.subject.trim() && !(await confirmBox('Ohne Betreff senden?', 'Die E-Mail hat keinen Betreff.', { ok: 'Trotzdem senden' }))) return;
    const bodyText = (d.format === 'text' ? d.text : this.editor.innerText).split(/\n(Am .* schrieb|---------- Weitergeleitete)/)[0];
    if (!d.attachments.length && /\b(anhang|angehängt|anbei|im anhang|beigefügt|attachment|attached)\b/i.test(bodyText)
      && !(await confirmBox('Anhang vergessen?', 'Im Text ist von einem Anhang die Rede, aber es ist keine Datei angehängt.', { ok: 'Ohne Anhang senden' }))) return;
    const payload = { ...d, sendAt };
    try {
      const r = await api('/send', { body: payload });
      this.dirty = false;
      tellMain({ sent: { id: r.id, sendAt: r.sendAt }, sendAt, subject: d.subject });
      this.close(true);
    } catch (e) { errToast(e); }
  }

  sendMenu(anchor) {
    const now = new Date();
    const at = (days, hh) => { const x = new Date(now); x.setDate(x.getDate() + days); x.setHours(hh, 0, 0, 0); return x.getTime(); };
    const tomorrow8 = at(1, 8), tomorrow13 = at(1, 13);
    const mon = (() => { const x = new Date(now); x.setDate(x.getDate() + (((8 - x.getDay()) % 7) || 7)); x.setHours(8, 0, 0, 0); return x.getTime(); })();
    const f = (ts) => new Date(ts).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    menu([
      { title: 'Später senden' },
      { label: 'In 1 Stunde', icon: 'clock', hint: f(Date.now() + 3600000), action: () => this.send(Date.now() + 3600000) },
      { label: 'Morgen früh', icon: 'sun', hint: f(tomorrow8), action: () => this.send(tomorrow8) },
      { label: 'Morgen Mittag', icon: 'clock', hint: f(tomorrow13), action: () => this.send(tomorrow13) },
      { label: 'Montag früh', icon: 'calendar', hint: f(mon), action: () => this.send(mon) },
      '-',
      { label: 'Zeitpunkt wählen …', icon: 'pen', action: () => pickDateTime('Senden am', 'Planen').then((ts) => ts && this.send(ts)) },
    ], anchor);
  }

  exec(cmd, anchor) {
    this.editor.focus();
    if (cmd === 'quote') document.execCommand('formatBlock', false, 'blockquote');
    else if (cmd === 'link') {
      const sel = getSelection(); const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      promptBox('Link einfügen', { label: 'Adresse (https://…)', value: 'https://', ok: 'Einfügen' }).then((url) => {
        if (!url || url === 'https://') return;
        this.editor.focus(); if (range) { sel.removeAllRanges(); sel.addRange(range); }
        if (range && !range.collapsed) document.execCommand('createLink', false, url);
        else document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(url)}</a>`);
        this.changed();
      });
      return;
    } else if (cmd === 'template') {
      const tpls = S.settings.templates || [];
      const sel = getSelection(); const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      menu([{ title: 'Vorlage einfügen' }, ...(tpls.length ? tpls.map((t) => ({ label: t.name, icon: 'template', action: () => { this.editor.focus(); if (range) { sel.removeAllRanges(); sel.addRange(range); } document.execCommand('insertHTML', false, t.html); this.changed(); } })) : [{ label: 'Keine Vorlagen – in den Einstellungen anlegen', icon: 'info', action: () => (location.hash = '#/settings/templates') }])], anchor);
      return;
    } else if (cmd === 'signature') {
      const acc = accountById(this.el.querySelector('[data-f="account"]').value);
      const s = sigHtml(acc);
      if (!s) { toast('Für dieses Konto ist keine Signatur hinterlegt', { action: () => (location.hash = '#/settings/accounts'), actionLabel: 'Einrichten' }); return; }
      this.editor.querySelector('[data-sig]')?.remove();
      document.execCommand('insertHTML', false, s);
    } else document.execCommand(cmd, false, null);
    this.changed();
  }

  bind() {
    const el = this.el;
    el.addEventListener('click', (e) => {
      const c = e.target.closest('[data-c]')?.dataset.c;
      const x = e.target.closest('[data-x]');
      const fmt = e.target.closest('[data-fmt]');
      if (fmt) { this.setFormat(fmt.dataset.fmt); return; }
      if (x && x.tagName !== 'INPUT') { this.exec(x.dataset.x, x); return; }
      if (!c) return;
      if (c === 'close') this.requestClose();
      else if (c === 'min') { el.classList.toggle('min'); el.classList.remove('max'); document.querySelector('.compose-backdrop')?.remove(); }
      else if (c === 'max') {
        el.classList.remove('min'); el.classList.toggle('max');
        if (el.classList.contains('max')) { const b = h('<div class="compose-backdrop"></div>'); b.onclick = () => { el.classList.remove('max'); b.remove(); }; document.body.appendChild(b); }
        else document.querySelector('.compose-backdrop')?.remove();
      } else if (c === 'cc' || c === 'bcc') { const row = el.querySelector(`[data-row="${c}"]`); row.hidden = false; row.querySelector('input').focus(); }
      else if (c === 'send') this.send();
      else if (c === 'sendmenu') this.sendMenu(e.target.closest('[data-c]'));
      else if (c === 'attach') el.querySelector('[data-file]').click();
      else if (c === 'prio') { this.d.priority = !this.d.priority; e.target.closest('[data-c]').classList.toggle('on', this.d.priority); toast(this.d.priority ? 'Als wichtig gekennzeichnet' : 'Normale Wichtigkeit', { ms: 1800, icon: 'alert' }); this.changed(); }
      else if (c === 'receipt') { this.d.readReceipt = !this.d.readReceipt; e.target.closest('[data-c]').classList.toggle('on', this.d.readReceipt); toast(this.d.readReceipt ? 'Lesebestätigung wird angefordert' : 'Keine Lesebestätigung', { ms: 1800, icon: 'receipt' }); this.changed(); }
      else if (c === 'discard') {
        (this.isEmpty() ? Promise.resolve(true) : confirmBox('Entwurf verwerfen?', 'Der Text geht verloren.', { ok: 'Verwerfen', danger: true })).then((ok) => {
          if (!ok) return;
          if (this.d.draftId) api(`/drafts/${this.d.draftId}`, { method: 'DELETE' }).then(() => fire('drafts')).catch(() => {});
          this.d.draftId = null; this.dirty = false; this.close(true);
        });
      }
    });
    el.querySelector('[data-x="foreColor"]').addEventListener('input', (e) => { this.editor.focus(); document.execCommand('foreColor', false, e.target.value); this.changed(); });
    el.querySelector('[data-file]').addEventListener('change', (e) => { this.upload([...e.target.files]); e.target.value = ''; });
    el.querySelector('[data-f="subject"]').addEventListener('input', () => this.changed());
    el.querySelector('[data-f="subject"]').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.focusEditor(); } });
    el.querySelector('[data-f="account"]').addEventListener('change', (e) => {
      const acc = accountById(e.target.value);
      const old = this.editor.querySelector('[data-sig]');
      const s = sigHtml(acc);
      if (old) { if (s) old.outerHTML = s; else old.remove(); }
      this.changed();
    });
    this.editor.addEventListener('input', () => this.changed());
    this.textarea.addEventListener('input', () => this.changed());
    this.editor.addEventListener('paste', (e) => {
      // eingefügtes HTML von Skripten befreien
      const html = e.clipboardData.getData('text/html');
      if (html) { e.preventDefault(); document.execCommand('insertHTML', false, html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+="[^"]*"/gi, '').replace(/<(meta|link|style)[^>]*>[\s\S]*?(<\/style>)?/gi, '')); }
    });
    el.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); this.send(); }
      else if (e.key === 'Escape' && !document.querySelector('.menu, .modal-back')) { e.preventDefault(); e.stopPropagation(); this.requestClose(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); this.dirty = true; this.saveNow(); }
      e.stopPropagation();
    });
    // Dateien hineinziehen
    let dz = null, depth = 0;
    const isFileDrag = (e) => e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/uri-list');
    el.addEventListener('dragenter', (e) => { if (!isFileDrag(e)) return; e.preventDefault(); depth++; if (!dz) { dz = h(`<div class="drop-zone">${icon('paperclip')} Dateien hier ablegen</div>`); el.appendChild(dz); } });
    el.addEventListener('dragover', (e) => { if (isFileDrag(e)) e.preventDefault(); });
    el.addEventListener('dragleave', () => { depth--; if (depth <= 0) { dz?.remove(); dz = null; depth = 0; } });
    el.addEventListener('drop', (e) => {
      const dt = e.dataTransfer;
      // Programmfenster: Dateien aus dem Dateimanager kommen nur als file://-Adressen
      if (!isFileDrag(e)) return;
      e.preventDefault(); dz?.remove(); dz = null; depth = 0;
      // WebKitGTK liefert Dateien aus dem Dateimanager als HTML-Link (<a href="file://…">), die Pfadliste bleibt leer
      const found = [];
      if (!dt.files.length) {
        found.push(...(dt.getData('text/uri-list') || '').split(/\r?\n/).map((s) => s.trim()));
        const html = dt.getData('text/html');
        if (html) {
          const doc = new DOMParser().parseFromString(html, 'text/html');
          found.push(...[...doc.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')));
          found.push(...((doc.body?.textContent || '').match(/file:\/\/[^\s"'<>]+/g) || []));
        }
      }
      const uris = [...new Set(found.filter((u) => u && u.startsWith('file://')))];
      if (!dt.files.length && !uris.length) return;
      if (dt.files.length) this.upload([...dt.files]); else this.uploadLocal(uris);
    });
    this.saveNow = this.saveNow.bind(this);
  }
}

export const composeOpen = () => !!cur;

function sentToast(r, sendAt, subject) {
  const undo = async () => {
    try {
      const back = await api(`/outbox/${r.id}/cancel`, { body: {} });
      openCompose({ restore: { ...back.data, draftId: undefined } });
      toast('Senden abgebrochen – die E-Mail ist wieder offen', { icon: 'undo' });
    } catch (e) { errToast(e); }
  };
  if (sendAt) toast(`Wird gesendet am ${fmtDate(sendAt, true)}`, { icon: 'clock', type: 'ok', sub: subject, ms: 8000, action: undo, actionLabel: 'Rückgängig' });
  else {
    const secs = Math.round((r.sendAt - Date.now()) / 1000);
    if (secs > 0) {
      const t = toast(`Wird gesendet … (${secs} s)`, { icon: 'send', sub: subject, ms: secs * 1000, action: undo, actionLabel: 'Rückgängig' });
      let left = secs; const iv = setInterval(() => { left--; if (left <= 0 || !t.el.isConnected) clearInterval(iv); else t.set(`Wird gesendet … (${left} s)`); }, 1000);
    } else toast('Wird gesendet …', { icon: 'send', ms: 2000 });
  }
}

// Eigenes Schreibfenster: Daten aus dem Hauptfenster übernehmen, Schließen über das Fenster-X erst nach Abfrage
export async function startComposeWindow() {
  document.documentElement.classList.add('compose-win');
  const key = new URLSearchParams(location.search).get('compose');
  let opts = { mode: 'new' };
  try { const raw = localStorage.getItem('sendma.compose.' + key); if (raw) opts = JSON.parse(raw); localStorage.removeItem('sendma.compose.' + key); } catch {}
  window.sendmaRequestClose = () => { if (cur) cur.requestClose(); else post({ closeWindow: true }); };
  await openCompose(opts);
}
