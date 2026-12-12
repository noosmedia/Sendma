import { $, api, esc, fmtNum, icon, modal } from '../ui.js';
import { accountById } from '../store.js';
import { openMailWindow } from '../reader.js';

function recipient(m) {
  try {
    const first = JSON.parse(m.to_json)[0];
    return first.name || first.address;
  } catch { return ''; }
}

function row(m) {
  const sent = m.special === 'sent';
  const person = sent ? 'An ' + recipient(m) : m.from_name || m.from_addr;
  const time = new Date(m.date).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return `<a class="activity-row ${sent ? 'sent' : ''}" href="#/mail/folder/${m.folder_id}?m=${m.id}" data-mid="${m.id}">
    ${icon(sent ? 'send' : m.seen ? 'mailOpen' : 'mail')}
    <span><b>${esc(person)}</b><small>${esc(m.subject || '(kein Betreff)')}</small></span>
    <span><time>${time}</time><small>${esc(accountById(m.account_id)?.name)}</small></span>
  </a>`;
}

export function showActivity(title, count, filter) {
  const { el, close } = modal(`
    <div class="activity-head"><h2>${esc(title)}</h2><button class="icon-btn sm" data-close aria-label="Schließen">${icon('x')}</button></div>
    <p class="sub">${fmtNum(count)} E-Mail${count === 1 ? '' : 's'}${filter.slot ? ' · Letzte 90 Tage' : ' · Eingang und Versand'}</p>
    <div class="activity-rows"></div><button class="btn" data-more>Weitere anzeigen</button>
    <div role="status"></div>`, { wide: true });
  const list = $('.activity-rows', el);
  const next = $('[data-more]', el);
  const status = $('[role="status"]', el);
  let offset = 0;
  async function load() {
    next.disabled = true;
    status.textContent = 'E-Mails werden geladen …';
    try {
      const { items, more } = await api('/overview/messages?' + new URLSearchParams({ ...filter, offset }));
      if (!el.isConnected) return;
      list.insertAdjacentHTML('beforeend', items.map(row).join(''));
      offset += items.length;
      status.textContent = offset ? '' : 'Keine E-Mails in diesem Zeitraum.';
      next.hidden = !more;
    } catch (e) { status.textContent = e.message; }
    finally { next.disabled = false; }
  }
  list.onclick = (e) => {
    const link = e.target.closest('[data-mid]');
    if (!link || e.ctrlKey || e.metaKey) return;
    if (openMailWindow(Number(link.dataset.mid))) e.preventDefault();
    else close();
  };
  next.onclick = load;
  $('[data-close]', el).focus();
  load();
}
