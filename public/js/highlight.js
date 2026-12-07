// Sendma – Suchwörter in einem DOM-Bereich farbig markieren (Groß-/Kleinschreibung und Akzente egal)
const fold = (c) => c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const isWordChar = (c) => /[\p{L}\p{N}]/u.test(c || '');

export function normTerms(terms) {
  const out = [];
  for (const t of terms || []) {
    const f = [...String(t)].map(fold).join('').replace(/^["']|["']$/g, '').trim();
    if (f.length >= 1 && !out.includes(f)) out.push(f);
  }
  return out.sort((a, b) => b.length - a.length);
}

// markiert alle Vorkommen (am Wortanfang) und gibt die <mark>-Elemente in Dokumentreihenfolge zurück
export function highlight(root, terms, { colorOf } = {}) {
  const list = normTerms(terms);
  if (!root || !list.length) return [];
  const orig = (terms || []).map((t) => [...String(t)].map(fold).join('').replace(/^["']|["']$/g, '').trim());
  const doc = root.ownerDocument || document;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentNode;
      if (!p || /^(SCRIPT|STYLE|MARK|TEXTAREA|TITLE|HEAD)$/i.test(p.nodeName)) return NodeFilter.FILTER_REJECT;
      return n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  const marks = [];
  for (const node of nodes) {
    const text = node.nodeValue;
    let folded = ''; const map = [];
    for (let i = 0; i < text.length; i++) {
      const f = fold(text[i]);
      for (let k = 0; k < f.length; k++) { folded += f[k]; map.push(i); }
    }
    map.push(text.length);
    const ranges = [];
    for (const term of list) {
      let from = 0;
      for (;;) {
        const at = folded.indexOf(term, from);
        if (at < 0) break;
        from = at + 1;
        if (at > 0 && isWordChar(folded[at - 1]) && isWordChar(term[0])) continue;
        const s = map[at], e = map[at + term.length] ?? text.length;
        if (ranges.some((r) => s < r.e && e > r.s)) continue;
        ranges.push({ s, e, term });
      }
    }
    if (!ranges.length) continue;
    ranges.sort((a, b) => a.s - b.s);
    const frag = doc.createDocumentFragment();
    let pos = 0;
    for (const r of ranges) {
      if (r.s > pos) frag.appendChild(doc.createTextNode(text.slice(pos, r.s)));
      const m = doc.createElement('mark');
      const idx = colorOf ? colorOf(r.term) : Math.max(0, orig.indexOf(r.term));
      m.className = `hl h${idx % 6}`;
      m.textContent = text.slice(r.s, r.e);
      frag.appendChild(m);
      marks.push(m);
      pos = r.e;
    }
    if (pos < text.length) frag.appendChild(doc.createTextNode(text.slice(pos)));
    node.parentNode.replaceChild(frag, node);
  }
  return marks;
}

export function clearHighlights(root) {
  if (!root) return;
  root.querySelectorAll('mark.hl').forEach((m) => {
    const p = m.parentNode;
    p.replaceChild(m.ownerDocument.createTextNode(m.textContent), m);
    p.normalize();
  });
}

// Treffer-Ausschnitt aus der Suche (\x01…\x02) in HTML mit <mark> umwandeln
export function hitToHtml(s, esc, termsOrder = []) {
  const ord = normTerms(termsOrder);
  return esc(s || '').replace(/\x01([^\x02]*)\x02/g, (_, w) => {
    const f = [...w].map(fold).join('');
    let idx = (termsOrder || []).findIndex((t) => f.startsWith([...String(t)].map(fold).join('')));
    if (idx < 0) idx = ord.findIndex((t) => f.startsWith(t));
    return `<mark class="hl h${Math.max(0, idx) % 6}">${w}</mark>`;
  });
}
