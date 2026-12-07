// Sendma – Entwürfe und Postausgang
import { $, esc, icon, api, toast, errToast, avatar, fmtDate, confirmBox } from '../ui.js';
import { S, on, accountById, refreshState } from '../store.js';
import { openCompose } from '../compose.js';

let root, r, offs = [];

export function render(container, route) {
  root = container; r = route;
  root.innerHTML = '<div class="scroll-page"><div class="page" id="bx"></div></div>';
  load();
  offs = [on('outbox', load), on('drafts', load)];
}
export function navigate(route) { r = route; load(); }
export function destroy() { offs.forEach((f) => f()); offs = []; }

const rcpt = (d) => [...(d.to || []), ...(d.cc || [])].map((a) => a.name || a.address).join(', ') || '(kein Empfänger)';

async function load() {
  const el = $('#bx'); if (!el) return;
  const drafts = r.box === 'drafts';
  const c = drafts ? 'drafts' : 'outbox';
  let items;
  try { items = await api(drafts ? '/drafts' : '/outbox'); } catch (e) { el.innerHTML = `<div class="empty"><h3>Fehler</h3><p>${esc(e.message)}</p></div>`; return; }
  el.style.setProperty('--c1', `var(--c-${c}-1)`); el.style.setProperty('--c2', `var(--c-${c}-2)`);
  el.innerHTML = `<div class="page-head"><div><h1 class="grad">${drafts ? 'Entwürfe' : 'Postausgang'}</h1>
    <p>${drafts ? 'Angefangene E-Mails – werden beim Schreiben automatisch gespeichert.' : 'E-Mails, die gleich oder zu einem geplanten Zeitpunkt gesendet werden.'}</p></div></div>
    ${items.length ? `<div class="card"><div class="mini-list">${items.map((it) => {
      const d = it.data; const acc = accountById(it.account_id || d.accountId);
      const when = drafts ? `bearbeitet ${fmtDate(it.updated)}` : it.status === 'fehler' ? 'Fehler' : it.status === 'sendet' ? 'wird gesendet …' : `geplant: ${fmtDate(it.send_at, true)}`;
      return `<div class="mini-item" data-id="${it.id}">${avatar(d.to?.[0]?.name, d.to?.[0]?.address || '?')}
        <div class="t"><b>${esc(d.subject || '(kein Betreff)')}</b><span>an ${esc(rcpt(d))}${acc ? ` · von ${esc(acc.email)}` : ''}</span>
        ${it.error ? `<span style="color:var(--bad)">${esc(it.error)}</span>` : ''}</div>
        <time style="color:${it.status === 'fehler' ? 'var(--bad)' : ''}">${esc(when)}</time>
        ${drafts ? `<button class="icon-btn sm" data-a="edit" data-tip="Weiterschreiben">${icon('pen')}</button><button class="icon-btn sm danger" data-a="del" data-tip="Löschen">${icon('trash')}</button>`
          : `${it.status === 'fehler' ? `<button class="icon-btn sm" data-a="retry" data-tip="Erneut senden">${icon('refresh')}</button>` : `<button class="icon-btn sm" data-a="now" data-tip="Jetzt senden">${icon('send')}</button>`}
             <button class="icon-btn sm" data-a="back" data-tip="Zurückholen und bearbeiten">${icon('undo')}</button>`}
      </div>`;
    }).join('')}</div></div>` : `<div class="empty"><div class="big">${icon(drafts ? 'draft' : 'outbox')}</div><h3>${drafts ? 'Keine Entwürfe' : 'Postausgang ist leer'}</h3><p>${drafts ? 'Angefangene E-Mails erscheinen hier.' : 'Alles ist verschickt.'}</p></div>`}`;
  el.querySelectorAll('.mini-item').forEach((row) => {
    const it = items.find((x) => x.id === Number(row.dataset.id));
    row.onclick = async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a || (drafts ? 'edit' : null);
      if (!a) return;
      e.stopPropagation();
      try {
        if (a === 'edit') openCompose({ draft: it });
        if (a === 'del' && await confirmBox('Entwurf löschen?', it.data.subject || '(kein Betreff)', { ok: 'Löschen', danger: true })) { await api(`/drafts/${it.id}`, { method: 'DELETE' }); load(); refreshState(); }
        if (a === 'now' || a === 'retry') { await api(`/outbox/${it.id}/${a === 'now' ? 'now' : 'retry'}`, { body: {} }); toast('Wird gesendet …', { icon: 'send' }); }
        if (a === 'back') { const res = await api(`/outbox/${it.id}/cancel`, { body: {} }); openCompose({ restore: res.data }); load(); refreshState(); }
      } catch (err) { errToast(err); }
    };
  });
}
