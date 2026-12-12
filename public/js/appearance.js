import { icon, errToast } from './ui.js';
import { S, on, saveSettings } from './store.js';

const themes = [
  ['schlicht', 'Klassisch', '#1d2432', '#86afff', '#485878'],
  ['fjord', 'Fjord', '#094854', '#41dfc4', '#78a5ef'],
  ['iris', 'Iris', '#473768', '#bd9aff', '#f7a4b9'],
  ['aurora', 'Aurora', '#8b5cf6', '#22d3ee', '#f472b6'],
  ['sunset', 'Sonnenuntergang', '#fb7185', '#fbbf24', '#f97316'],
  ['ozean', 'Ozean', '#06b6d4', '#34d399', '#3b82f6'],
  ['wald', 'Wald', '#22c55e', '#a3e635', '#fbbf24'],
  ['mitternacht', 'Mitternacht', '#222231', '#a78bfa', '#60a5fa'],
];

export function themeOptions() {
  return `<div class="themes">${themes.map(([k, name, a, b, c]) =>
    `<button class="theme-card" data-theme-k="${k}" aria-pressed="${S.settings.theme === k}">
      <span class="sw" style="--a:${a};--b:${b};--c:${c}">${icon('check')}</span>${name}
    </button>`).join('')}</div>
    <label class="scenery"><input type="checkbox" data-panorama ${hasPanorama() ? 'checked' : ''}>Bergpanorama anzeigen</label>`;
}

const hasPanorama = () => localStorage.getItem('sendma.panorama') !== 'off';
function updateAppearance() {
  document.documentElement.classList.toggle('no-panorama', !hasPanorama());
  document.querySelectorAll('[data-panorama]').forEach((el) => { el.checked = hasPanorama(); });
  document.querySelectorAll('[data-theme-k]').forEach((el) => {
    el.setAttribute('aria-pressed', String(el.dataset.themeK === S.settings.theme));
  });
  document.querySelectorAll('#mode-seg [data-m]').forEach((el) => el.classList.toggle('on', el.dataset.m === S.settings.mode));
}

export function initAppearance() {
  const panel = document.getElementById('appearance');
  panel.innerHTML = `<h3>Farbwelt</h3>${themeOptions()}<a href="#/settings/look">Alle Anzeigeoptionen ${icon('chevRight', 'icon-sm')}</a>`;
  panel.querySelector('a').onclick = () => panel.hidePopover();
  document.addEventListener('click', (e) => {
    const button = e.target.closest('[data-theme-k]');
    if (button) saveSettings({ theme: button.dataset.themeK }).catch(errToast);
  });
  document.addEventListener('change', (e) => {
    if (!e.target.matches('[data-panorama]')) return;
    localStorage.setItem('sendma.panorama', e.target.checked ? 'on' : 'off');
    updateAppearance();
  });
  on('settings', updateAppearance);
  on('state', updateAppearance);
  updateAppearance();
}
