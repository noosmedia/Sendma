import { showActivity } from './activityDetails.js';
import { fmtNum } from '../ui.js';

let period = Number(localStorage.getItem('sendma.period')) === 7 ? 7 : 30;

export function mountChart(card, history) {
  const plot = card.querySelector('#ov-chart');
  const buttons = card.querySelectorAll('[data-days]');
  const draw = () => {
    if (!plot.clientWidth || !plot.clientHeight || history.length < 2) return;
    const days = history.slice(-period);
    const sum = (key) => fmtNum(days.reduce((n, d) => n + d[key], 0));
    card.querySelector('.totals').innerHTML = `
      <span>Empfangen <b>${sum('recv')}</b></span><span>Gesendet <b>${sum('sent')}</b></span>`;
    chart(plot, days);
  };
  const select = () => {
    for (const b of buttons) {
      const active = Number(b.dataset.days) === period;
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', String(active));
    }
  };
  select();
  for (const b of buttons) b.onclick = () => {
    if (period === Number(b.dataset.days)) return;
    period = Number(b.dataset.days);
    localStorage.setItem('sendma.period', String(period));
    select();
    draw();
  };
  const observer = new ResizeObserver(draw);
  observer.observe(plot);
  return () => observer.disconnect();
}

// Waagerechte Tangenten an Extrema verhindern künstliche Spitzen.
function smooth(points) {
  function slope(i) {
    const prev = points[i - 1], next = points[i + 1];
    if (!prev || !next) return 0;
    const a = points[i][1] - prev[1], b = next[1] - points[i][1];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  }
  let path = 'M' + points[0].join(',');
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1], [xx, yy] = points[i], dx = (xx - x) / 3;
    path += ` C${x + dx},${y + slope(i - 1) / 3} ${xx - dx},${yy - slope(i) / 3} ${xx},${yy}`;
  }
  return path;
}

function chart(el, days) {
  const W = el.clientWidth, H = el.clientHeight, pl = 38, pr = 20, pt = 14, pb = 26;
  const max = Math.max(4, ...days.map((d) => Math.max(d.recv, d.sent)));
  const unit = 10 ** Math.floor(Math.log10(max / 4));
  const nice = Math.ceil(max / 4 / unit) * unit * 4;
  const step = (W - pl - pr) / (days.length - 1);
  const x = (i) => pl + i * step;
  const y = (v) => pt + (1 - v / nice) * (H - pt - pb);
  const recv = days.map((d, i) => [x(i), y(d.recv)]), sent = days.map((d, i) => [x(i), y(d.sent)]);
  const grid = [0, 1, 2, 3, 4].map((k) => { const v = (nice / 4) * k; return `<line class="gridline" x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${pl - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`; }).join('');
  const intervals = Math.max(1, Math.min(6, Math.floor((W - pl - pr) / 62)));
  const labelsAt = new Set(Array.from({ length: intervals + 1 }, (_, i) => Math.round(i * (days.length - 1) / intervals)));
  const labels = days.map((d, i) => labelsAt.has(i) ? `<text class="axis" x="${x(i)}" y="${H - 6}" text-anchor="middle">${d.d.slice(8, 10)}.${d.d.slice(5, 7)}.</text>` : '').join('');
  const rp = smooth(recv), sp = smooth(sent);
  el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
    <defs><linearGradient id="gr1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent-1)" stop-opacity=".32"/><stop offset="1" stop-color="var(--accent-1)" stop-opacity="0"/></linearGradient>
    <linearGradient id="gr2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--chart-2, var(--accent-2))" stop-opacity=".18"/><stop offset="1" stop-color="var(--chart-2, var(--accent-2))" stop-opacity="0"/></linearGradient>
    </defs>
    ${grid}${labels}
    <path class="area" d="${rp} L${x(days.length - 1)},${y(0)} L${x(0)},${y(0)} Z" fill="url(#gr1)"/>
    <path class="area" d="${sp} L${x(days.length - 1)},${y(0)} L${x(0)},${y(0)} Z" fill="url(#gr2)"/>
    <path class="line" d="${rp}" stroke="var(--accent-1)"/>
    <path class="line" d="${sp}" stroke="var(--chart-2, var(--accent-2))" style="animation-delay:.12s"/>
    <g class="chart-focus">
      <line y1="${pt}" y2="${y(0)}" stroke="var(--text-3)" stroke-dasharray="3 4"/>
      <circle r="4.5" fill="var(--accent-1)"/>
      <circle r="4.5" fill="var(--chart-2, var(--accent-2))"/>
    </g>
  </svg>
  <div class="chart-days" style="inset:0 ${pr}px 0 ${pl}px"></div>`;
  const focus = el.querySelector('.chart-focus');
  const [incoming, outgoing] = focus.querySelectorAll('circle');
  const info = el.parentElement.querySelector('.chart-readout');
  const overlay = el.querySelector('.chart-days');
  const dates = days.map((d) => new Date(d.d + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' }));
  const peak = days.reduce((best, d, i) => d.recv > days[best].recv ? i : best, 0);
  overlay.innerHTML = days.map((d, i) => `<button data-i="${i}" tabindex="${i === peak ? 0 : -1}" style="left:${x(i) - pl}px;width:${step}px"
    aria-label="${dates[i]}, ${d.recv} empfangen, ${d.sent} gesendet"></button>`).join('');
  el.querySelectorAll('.line').forEach((p) => p.style.setProperty('--len', Math.ceil(p.getTotalLength())));

  function highlight(i, summary = false) {
    const d = days[i];
    focus.setAttribute('transform', `translate(${x(i)} 0)`);
    incoming.setAttribute('cy', y(d.recv));
    outgoing.setAttribute('cy', y(d.sent));
    info.classList.toggle('summary', summary);
    info.innerHTML = summary && d.recv ? `Höchster Eingang · <b>${dates[i]}</b> · ${fmtNum(d.recv)}`
      : `<b>${dates[i]}</b> · ${fmtNum(d.recv)} empfangen · ${fmtNum(d.sent)} gesendet`;
  }
  overlay.onpointerover = (e) => { if (e.target.matches('button')) highlight(Number(e.target.dataset.i)); };
  overlay.onpointerleave = () => {
    if (overlay.contains(document.activeElement)) highlight(Number(document.activeElement.dataset.i));
    else highlight(peak, true);
  };
  overlay.addEventListener('focusin', (e) => {
    overlay.querySelector('[tabindex="0"]').tabIndex = -1;
    e.target.tabIndex = 0;
    highlight(Number(e.target.dataset.i));
  });
  overlay.addEventListener('focusout', () => highlight(peak, true));
  overlay.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const next = e.key === 'ArrowRight' ? e.target.nextElementSibling : e.target.previousElementSibling;
    next?.focus();
  };
  overlay.onclick = (e) => {
    const i = Number(e.target.dataset.i);
    if (days[i]) showActivity(dates[i], days[i].recv + days[i].sent, { day: days[i].d });
  };
  highlight(peak, true);
}
