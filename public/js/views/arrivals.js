import { $, fmtNum, icon } from '../ui.js';
import { showActivity } from './activityDetails.js';

const names = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const hour = (n) => String(n).padStart(2, '0');
const label = (day, h) => `${names[day]}, ${hour(h)}–${hour(h + 1)} Uhr`;

export function arrivals(el, rows) {
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const r of rows) grid[(r.wd + 6) % 7][r.h] = r.n;
  const max = Math.max(...grid.flat());
  const peak = grid.flat().indexOf(max);
  const colors = Array.from({ length: 6 }, (_, i) => `<i class="level-${i}"></i>`).join('');
  const hours = grid[0].map((_, h) => `<span>${h % 3 === 0 ? hour(h) : ''}</span>`).join('');
  el.innerHTML = `
    <div class="arrival-readout">${icon('clock')}<span></span><b></b></div>
    <div class="heat"><span></span>${hours}
      ${grid.map((day, i) => `<span>${names[i].slice(0, 2)}</span>${day.map((n, h) => {
        const level = n ? Math.ceil(Math.sqrt(n / max) * 5) : 0;
        return `<button class="level-${level}" data-slot="${i * 24 + h}" tabindex="${i * 24 + h === peak ? 0 : -1}"
          aria-label="${label(i, h)}, ${fmtNum(n)} E-Mails" aria-disabled="${!n}"></button>`;
      }).join('')}`).join('')}
    </div>
    <div class="heat-key"><span class="key-title">E-Mails pro Zeitfenster</span>${max ? `<span>0</span>${colors}<span>${fmtNum(max)}</span>` : '–'}</div>`;
  const cells = [...el.querySelectorAll('[data-slot]')];
  let selected = peak;
  function highlight(index, summary) {
    cells[selected].classList.remove('lit');
    selected = index;
    cells[index].classList.add('lit');
    const d = Math.floor(index / 24), h = index % 24, n = grid[d][h];
    $('.arrival-readout span', el).textContent = max ? (summary ? 'Spitze · ' : '') + label(d, h) : 'Kein Eingang';
    $('.arrival-readout b', el).textContent = `${fmtNum(n)} E-Mail${n === 1 ? '' : 's'}`;
  }
  const heat = $('.heat', el);
  function reset() {
    const active = heat.contains(document.activeElement);
    highlight(active ? Number(document.activeElement.dataset.slot) : peak, !active);
  }
  heat.onpointerover = (e) => { if (e.target.matches('button')) highlight(Number(e.target.dataset.slot)); };
  heat.onpointerleave = reset;
  heat.addEventListener('focusin', (e) => {
    heat.querySelector('[tabindex="0"]').tabIndex = -1;
    e.target.tabIndex = 0;
    reset();
  });
  heat.addEventListener('focusout', () => highlight(peak, true));
  heat.onkeydown = (e) => {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: 24, ArrowUp: -24 }[e.key];
    if (!delta) return;
    e.preventDefault();
    const next = cells[Number(e.target.dataset.slot) + delta];
    next?.focus();
  };
  heat.onclick = (e) => {
    const i = Number(e.target.dataset.slot);
    if (!Number.isInteger(i)) return;
    const d = Math.floor(i / 24), h = i % 24;
    if (grid[d][h]) showActivity(label(d, h), grid[d][h], { slot: `${(d + 1) % 7}-${h}` });
  };
  reset();
}
