// Kleine Vektorillustration für Übersicht und leeren Lesebereich.
// Feste Folgen halten Sterne und Bäume bei jeder Aktualisierung an derselben Stelle.
const stars = Array.from({ length: 68 }, (_, i) =>
  `<circle cx="${(i * 197) % 879}" cy="${(i * i * 7 + 11 * i) % 105}" r="${i % 7 ? .75 : 1.35}" opacity="${.28 + i % 5 * .15}"/>`).join('');

function pines(x, y, width, rise, count) {
  return Array.from({ length: count }, (_, i) => {
    const t = i / count;
    const h = 6 + t * (8 + ((i * 17 + i * i * 7) % 31));
    return `<path transform="translate(${(x + width * t).toFixed(1)} ${(y - rise * t).toFixed(1)}) scale(${(h / 40).toFixed(2)})" d="M0 -40l5 14h-2l5 10h-3l6 12h-9v9h-4v-9h-9l6-12h-3l5-10h-2z"/>`;
  }).join('');
}

export function landscape() {
  return `<svg class="landscape" viewBox="0 0 880 192" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="sky" x2="0" y2="1">
        <stop stop-color="var(--zenith)"/><stop offset=".48" stop-color="var(--sky)"/><stop offset=".8" stop-color="var(--horizon)"/>
      </linearGradient>
      <radialGradient id="halo"><stop stop-color="#fff5ce" stop-opacity=".85"/><stop offset=".25" stop-color="#ffdcbe" stop-opacity=".36"/><stop offset="1" stop-color="#ffc0cc" stop-opacity="0"/></radialGradient>
      <linearGradient id="water" x2="0" y2="1"><stop stop-color="var(--sky)"/><stop offset="1" stop-color="var(--ridge)"/></linearGradient>
    </defs>
    <path fill="url(#sky)" d="M0 0h880v192H0z"/>
    <g class="stars" fill="#fff">${stars}<path d="M341 22l1 4 4 1-4 1-1 4-1-4-4-1 4-1zm390 18 1 4 4 1-4 1-1 4-1-4-4-1 4-1z"/></g>
    <circle cx="602" cy="93" r="152" fill="url(#halo)"/>
    <circle cx="602" cy="93" r="32" fill="#fff3d8"/>
    <path fill="#fff" opacity=".23" d="M544 74l40-1 31 1 33-3 60 3zm-78 20 57-3 11 1 23-1 29 3zm242-29 34-3 25 1 45-3 62 5zM116 71l110-6 28 1 20-2 47 7z"/>
    <path fill="var(--far)" d="M0 120L170 70l62 18 50-7 66 29 42-7 57 16 66-29 24 6 14-4 66 23 62-35 22 4 29-10 42 17 58-26 50 18v85H0z"/>
    <path fill="var(--mid)" d="M0 112l158-34 45 14 48-31 13 3 19-9 38 22 16 3 71 42 23-1 17 6 34-7 36-13 13 2 17-4 55 21 51-20 23 3 74-46 15 3 23-11 38 17 53 5v76H0z"/>
    <path fill="var(--far)" d="M283 55l38 22 16 3 71 42-91-32-3-7-21-9zM789 55l-19 18-21 6-49 43 51-59 15 3z"/>
    <path fill="var(--ridge)" d="M0 68l133 26 40-12 63 17 69 5 66 19 38-1 81 20 44 6H0zM880 67l-47 21-43 7-22 12-36 8-46 19-38 2-49 12h281z"/>
    <path fill="url(#water)" d="M0 148h880v44H0z"/>
    <path stroke="#ffe0c8" stroke-linecap="round" opacity=".65" d="M570 150h62m-81 3h54m12 0h24m-55 3h27m-38 3h49m-27 4h15m-38 4h24m6 0h21m-43 4h25m-13 5h20m-2 4h8"/>
    <g fill="var(--near)">
      <path d="M0 99l233 16 170 46 61 4-89 5 130 22H0zm880 22-207 42-45 3 109 4-109 23h252z"/>
      ${pines(404,162,-208,55,50)}${pines(677,165,208,42,44)}
    </g>
    <g fill="var(--forest)">
      <path d="M880 144l-108 32-112 16h220zM0 145l300 22 147 25H0z"/>
      ${pines(760,181,125,37,23)}${pines(332,176,-155,17,26)}
    </g>
    <path class="trail" d="M122 143C212 145 284 47 368 64c70 14 28 61 7 28-14-23 45-22 85-38" fill="none" stroke="#fff" stroke-dasharray="4 6" stroke-linecap="round" stroke-width="1.7" opacity=".8"/>
    <g transform="translate(0 7)"><g class="paper">
      <path fill="#f3f8ff" d="M449 38l71-20-37 53-6-21z"/>
      <path fill="#8ca9e6" d="M470 48l50-30-43 35-5 10z"/>
      <path fill="#5571b1" d="M477 53l-5 10 12-7z"/>
      <path fill="#dbeaff" d="M477 53l43-35-23 49z"/>
    </g></g>
  </svg>`;
}
