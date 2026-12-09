// Auto-links the first mention of each glossary term on a page and shows a
// definition card on hover / focus / tap. Data: assets/data/glossary.json.
import { getJSON, url, h } from './lib.js';

const SKIP = [
  'pre', 'code', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'kbd', 'button', 'th', 'label', 'select', 'option', 'textarea',
  '.diagram', '.chapter-meta', '.chapter-end', '.term-card', '[data-no-terms]', '.hero', '.tile', '.chapter-row',
  'agent-loop-stepper', 'context-playground', 'orchestration-playground', 'swarm-simulator', 'trifecta-lab',
  'architecture-picker', 'quiz-check', 'glossary-explorer', 'eval-lab',
].join(',');

// Short, mixed/upper-case names (MCP, A2A, CoT, ReAct, AG-UI) only match with exact case.
const isAcronym = (v) => /^[A-Za-z0-9@^\-]{2,7}$/.test(v) && (v.match(/[A-Z]/g) || []).length >= 2;

let termsById = null;
let card = null;
let hideTimer = null;

export async function linkTerms(root) {
  const data = await getJSON('/assets/data/glossary.json');
  termsById = new Map(data.terms.map((t) => [t.id, t]));
  const cats = new Map((data.categories || []).map((c) => [c.id, c]));

  const variants = [];
  for (const t of data.terms) {
    if (t.auto === false) continue;
    const names = new Set([t.term, ...(t.aka || [])]);
    const base = t.term.replace(/\s*\(.*?\)\s*/g, ' ').trim();
    if (base && base !== t.term) names.add(base);
    for (const n of names) if (n && n.length >= 2) variants.push({ v: n, t });
  }
  variants.sort((a, b) => b.v.length - a.v.length);
  const lookup = new Map();
  for (const x of variants) if (!lookup.has(x.v.toLowerCase())) lookup.set(x.v.toLowerCase(), x);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?<![\\p{L}\\p{N}_-])(${[...lookup.values()].map((x) => esc(x.v)).join('|')})(?![\\p{L}\\p{N}_-])`, 'giu');

  const used = new Set();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      return node.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);

  for (const node of nodes) {
    const text = node.nodeValue;
    re.lastIndex = 0;
    let m;
    const hits = [];
    while ((m = re.exec(text))) {
      const hit = lookup.get(m[1].toLowerCase());
      if (!hit || used.has(hit.t.id)) continue;
      if (isAcronym(hit.v) && m[1] !== hit.v) continue; // acronyms must match case
      used.add(hit.t.id);
      hits.push({ start: m.index, end: m.index + m[1].length, t: hit.t });
    }
    if (!hits.length) continue;
    const frag = document.createDocumentFragment();
    let pos = 0;
    for (const hit of hits) {
      frag.append(text.slice(pos, hit.start));
      frag.append(h('a', { class: 'gl-term', href: url('/glossary') + '#' + hit.t.id, 'data-term': hit.t.id }, text.slice(hit.start, hit.end)));
      pos = hit.end;
    }
    frag.append(text.slice(pos));
    node.replaceWith(frag);
  }

  attachCards(root, cats);
}

export function attachCards(root, cats = new Map()) {
  if (!card) {
    card = h('div', { class: 'term-card', role: 'tooltip', id: 'termCard' });
    document.body.append(card);
    card.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    card.addEventListener('mouseleave', scheduleHide);
  }
  const touch = window.matchMedia('(hover: none)').matches;
  root.querySelectorAll('.gl-term').forEach((el) => {
    el.setAttribute('aria-describedby', 'termCard');
    el.addEventListener('mouseenter', () => show(el, cats));
    el.addEventListener('mouseleave', scheduleHide);
    el.addEventListener('focus', () => show(el, cats));
    el.addEventListener('blur', scheduleHide);
    if (touch) {
      el.addEventListener('click', (e) => {
        if (card.dataset.for !== el.dataset.term || !card.classList.contains('visible')) { e.preventDefault(); show(el, cats); }
      });
    }
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.gl-term, .term-card')) hide(); });
  window.addEventListener('scroll', () => { if (!touch) hide(); }, { passive: true });
}

function show(el, cats) {
  clearTimeout(hideTimer);
  const t = termsById?.get(el.dataset.term);
  if (!t) return;
  const cat = cats.get(t.cat);
  card.dataset.for = t.id;
  card.innerHTML = '';
  card.append(
    h('div', { class: 'term-card-head' }, h('span', { class: 'term-card-name' }, t.term), h('span', { class: 'term-card-cat' }, cat ? cat.title : t.cat)),
    h('div', { class: 'term-card-def' }, t.def),
  );
  const foot = h('div', { class: 'term-card-foot' });
  if (t.ch) foot.append(h('a', { href: url('/' + t.ch) }, 'Read the section →'));
  foot.append(h('a', { href: url('/glossary') + '#' + t.id }, 'In glossary'));
  card.append(foot);

  const r = el.getBoundingClientRect();
  card.classList.add('visible');
  const cw = card.offsetWidth;
  const ch = card.offsetHeight;
  let left = r.left + window.scrollX + r.width / 2 - cw / 2;
  left = Math.max(12 + window.scrollX, Math.min(left, window.scrollX + document.documentElement.clientWidth - cw - 12));
  let top = r.bottom + window.scrollY + 8;
  if (r.bottom + ch + 16 > window.innerHeight && r.top > ch + 16) top = r.top + window.scrollY - ch - 8;
  card.style.left = left + 'px';
  card.style.top = top + 'px';
}

function scheduleHide() { clearTimeout(hideTimer); hideTimer = setTimeout(hide, 180); }
function hide() { card?.classList.remove('visible'); }
