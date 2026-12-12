// Schnellnavigation durchsucht nur die bereits geladenen Namen und Pfade.
import { $, esc, icon } from './ui.js';
import { S, VIEWS, folderName, folderIcon, go } from './store.js';

export function destinations({ accounts, folders }) {
  const links = [
    ['Übersicht', 'home', '#/'],
    ...Object.entries(VIEWS).map(([key, v]) => [v.title, v.icon, '#/mail/' + key]),
    ['Entwürfe', 'draft', '#/drafts'], ['Postausgang', 'outbox', '#/outbox'],
    ['Kalender', 'calendar', '#/calendar'], ['Kontakte', 'users', '#/contacts'],
    ['Einstellungen', 'settings', '#/settings'], ['Darstellung', 'palette', '#/settings/look'],
    ['Tastenkürzel', 'keyboard', '#/settings/keys'],
  ];
  const byId = new Map(accounts.map((a) => [a.id, a]));
  for (const a of accounts) {
    links.push([a.name || a.email, 'inbox', '#/mail/inbox?account=' + a.id, 'Posteingang · ' + a.email]);
  }
  for (const f of folders) {
    const a = byId.get(f.account_id);
    if (!a || f.noselect || f.special === 'inbox') continue;
    const hint = [a.name, a.email, f.parent_path].filter(Boolean).join(' · ');
    links.push([folderName(f), folderIcon(f), '#/mail/folder/' + f.id, hint, f.path]);
  }
  return links.map(([title, glyph, href, hint = '', path = '']) => ({
    title, glyph, href, hint, search: normalize([title, hint, path].join(' ')),
  }));
}

const normalize = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ß', 'ss');

export function matches(links, query) {
  const words = normalize(query.trim()).split(/\s+/);
  return links.filter(({ search }) => words.every((word) => search.includes(word)));
}

export function initJump() {
  const dialog = $('#jump');
  const input = $('input', dialog);
  const list = $('#jump-list');
  let links, results, index;

  function select(next) {
    if (!results.length) return;
    list.children[index]?.setAttribute('aria-selected', 'false');
    index = (next + results.length) % results.length;
    const item = list.children[index];
    item.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', item.id);
    item.scrollIntoView({ block: 'nearest' });
  }
  function filter() {
    input.removeAttribute('aria-activedescendant');
    results = matches(links, input.value);
    list.innerHTML = results.map(({ title, glyph, hint }, i) =>
      `<div id="jump-${i}" role="option" data-index="${i}">${icon(glyph)}
        <span>${esc(title)}</span><small>${esc(hint)}</small>
      </div>`).join('') || '<p>Kein passendes Ziel gefunden</p>';
    select(0);
  }
  function open() {
    links = destinations(S);
    input.value = '';
    dialog.showModal();
    filter();
    input.focus();
  }
  function choose(i) {
    if (!results[i]) return;
    dialog.close();
    go(results[i].href);
  }

  $('#jump-btn').onclick = open;
  $('button', dialog).onclick = () => dialog.close();
  input.oninput = filter;
  input.onkeydown = (e) => {
    if (e.isComposing || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Enter') choose(index);
    else select(index + (e.key === 'ArrowDown' ? 1 : -1));
  };
  list.onclick = (e) => {
    const option = e.target.closest('[data-index]');
    if (option) choose(Number(option.dataset.index));
  };
  dialog.onclick = (e) => { if (e.target === dialog) dialog.close(); };
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'k') return;
    if (document.querySelector('.modal-back, .compose, .menu, dialog[open]') || e.target.isContentEditable) return;
    e.preventDefault();
    open();
  });
}
