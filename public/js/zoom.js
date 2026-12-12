// Gespeichert bleibt der WebKit-Faktor, damit bestehende Fenster gleich groß bleiben.
// Die Prozentangaben beziehen sich auf Sendmas Standardgröße.
export const DEFAULT_ZOOM = 0.9;
export const ZOOM_PRESETS = [80, 90, 100, 110, 120];
const steps = [70, 80, 85, 90, 95, 100, 105, 110, 120, 130, 150];

export function zoomPercent(factor) {
  return Math.round((Number(factor) || DEFAULT_ZOOM) * 100 / DEFAULT_ZOOM);
}

export function zoomFactor(percent) {
  return Number((percent * DEFAULT_ZOOM / 100).toFixed(3));
}

export function keyboardZoom(factor, key) {
  if (key === '0') return DEFAULT_ZOOM;
  const current = zoomPercent(factor);
  const next = key === '-' ? steps.findLast((n) => n < current) : steps.find((n) => n > current);
  return next === undefined ? factor : zoomFactor(next);
}
