import { url, getJSON, readSet, setRead, h, escapeHTML, store, slugify } from './lib.js';

const cleanHeading = (t) => t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/<[^>]+>/g, '').trim();

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const content = $('.content');

// ---------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------
const prefs = $('#prefs'), prefsBtn = $('#prefsOpen');
const setPrefs = (open) => { if (!prefs) return; prefs.hidden = !open; prefsBtn.setAttribute('aria-expanded', String(open)); };
const paintTheme = () => $$('.pf-themes button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === document.documentElement.getAttribute('data-theme'))));
prefsBtn?.addEventListener('click', (e) => { e.stopPropagation(); setPrefs(prefs.hidden); });
document.addEventListener('click', (e) => { if (prefs && !prefs.hidden && !prefs.contains(e.target)) setPrefs(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setPrefs(false); });
$$('.pf-themes button').forEach((b) => b.addEventListener('click', () => {
  document.documentElement.setAttribute('data-theme', b.dataset.v);
  try { localStorage.setItem('agents:theme', b.dataset.v); } catch (e) { /* ignore */ }
  document.dispatchEvent(new CustomEvent('agents:theme', { detail: b.dataset.v }));
  paintTheme();
}));
paintTheme();

// ---------------------------------------------------------------------
// Mobile sidebar
// ---------------------------------------------------------------------
const sidebar = $('#sidebar');
const overlay = $('#sidebarOverlay');
const menuBtn = $('#menuBtn');
function setSidebar(open) {
  sidebar?.classList.toggle('open', open);
  overlay?.classList.toggle('visible', open);
  menuBtn?.setAttribute('aria-expanded', String(open));
}
menuBtn?.addEventListener('click', () => setSidebar(!sidebar.classList.contains('open')));
overlay?.addEventListener('click', () => setSidebar(false));
// Centre the current chapter in the sidebar. Scroll only the sidebar itself:
// scrollIntoView() would also scroll the page away from its top (or its #hash).
{
  const active = $('.nav-item.active');
  if (active && sidebar) {
    const a = active.getBoundingClientRect(), s = sidebar.getBoundingClientRect();
    sidebar.scrollTop += a.top - s.top - (sidebar.clientHeight - a.height) / 2;
  }
}

// ---------------------------------------------------------------------
// Reading progress bar
// ---------------------------------------------------------------------
const bar = $('#readProgress');
if (bar && content) {
  const update = () => {
    const rect = content.getBoundingClientRect();
    const total = rect.height - window.innerHeight * 0.6;
    const pct = Math.min(1, Math.max(0, -rect.top / Math.max(total, 1)));
    bar.style.width = (pct * 100).toFixed(1) + '%';
  };
  document.addEventListener('scroll', update, { passive: true });
  update();
}

// ---------------------------------------------------------------------
// Chapter completion
// ---------------------------------------------------------------------
function paintProgress() {
  const read = readSet();
  $$('[data-slug]').forEach((el) => el.classList.toggle('is-read', read.has(el.dataset.slug)));
  const total = $$('.sidebar-nav .nav-item[data-slug]').length;
  const done = $$('.sidebar-nav .nav-item[data-slug]').filter((a) => read.has(a.dataset.slug)).length;
  if ($('#progressDone')) $('#progressDone').textContent = done;
  if ($('#progressFill')) $('#progressFill').style.width = total ? (done / total) * 100 + '%' : '0';
  const btn = $('#markRead');
  if (btn) btn.classList.toggle('is-read', read.has(btn.dataset.slug));
}
$('#markRead')?.addEventListener('click', (e) => {
  const slug = e.currentTarget.dataset.slug;
  setRead(slug, !readSet().has(slug));
});
document.addEventListener('agents:progress', paintProgress);
paintProgress();

// ---------------------------------------------------------------------
// Content enhancements: heading anchors, TOC, copy buttons, callouts
// ---------------------------------------------------------------------
if (content) {
  const headings = $$('h2[id], h3[id]', content).filter((el) => !el.closest('.hero, .section-head, quiz-check'));
  headings.forEach((hd) => {
    if (!hd.querySelector('.heading-anchor')) {
      hd.prepend(h('a', { class: 'heading-anchor', href: '#' + hd.id, 'aria-label': 'Link to this section' }, '#'));
    }
  });

  const toc = $('#toc');
  if (toc && headings.length > 2) {
    const links = headings.map((hd) => {
      const a = h('a', { href: '#' + hd.id, class: 'lvl-' + hd.tagName[1] }, hd.textContent.replace(/^#/, '').trim());
      toc.append(a);
      return a;
    });
    const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
    let current = null;
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) current = en.target.id; });
      if (current) { links.forEach((a) => a.classList.remove('active')); byId.get(current)?.classList.add('active'); }
    }, { rootMargin: '-64px 0px -70% 0px' });
    headings.forEach((hd) => io.observe(hd));
  } else if (toc) {
    toc.closest('.toc-rail')?.classList.add('empty');
  }

  $$('div.highlighter-rouge', content).forEach((block) => {
    const lang = [...block.classList].find((c) => c.startsWith('language-'))?.slice(9);
    if (lang && lang !== 'plaintext' && lang !== 'text') block.append(h('span', { class: 'code-lang' }, lang));
    const btn = h('button', { class: 'copy-btn', type: 'button', 'aria-label': 'Copy code' }, 'Copy');
    btn.addEventListener('click', async () => {
      const code = block.querySelector('pre code, pre')?.innerText || '';
      try { await navigator.clipboard.writeText(code); btn.textContent = 'Copied'; btn.classList.add('copied'); }
      catch (e) { btn.textContent = 'Press ⌘C'; }
      setTimeout(() => { btn.textContent = 'Copy'; btn.classList.remove('copied'); }, 1600);
    });
    block.append(btn);
  });

  $$('blockquote', content).forEach((bq) => {
    const lead = bq.querySelector('p > strong:first-child')?.textContent.toLowerCase() || '';
    if (/^(tip|pro tip|rule of thumb)/.test(lead)) bq.classList.add('callout-tip');
    else if (/^(warning|caution|gotcha|watch out)/.test(lead)) bq.classList.add('callout-warning');
    else if (/^(key idea|key insight|mental model|remember)/.test(lead)) bq.classList.add('callout-key');
  });

  // Glossary hover cards (skipped on the glossary page itself).
  if (!document.body.classList.contains('page-glossary')) {
    import('./glossary-terms.js').then((m) => m.linkTerms(content)).catch((e) => console.warn('glossary', e));
  }
}

// ---------------------------------------------------------------------
// Lazy-load interactive widgets that appear on the page
// ---------------------------------------------------------------------
const WIDGETS = {
  'agent-loop-stepper': 'agent-loop-stepper.js',
  'context-playground': 'context-playground.js',
  'orchestration-playground': 'orchestration-playground.js',
  'swarm-simulator': 'swarm-simulator.js',
  'trifecta-lab': 'trifecta-lab.js',
  'architecture-picker': 'architecture-picker.js',
  'quiz-check': 'quiz-check.js',
  'glossary-explorer': 'glossary-explorer.js',
  'eval-lab': 'eval-lab.js',
};
for (const [tag, file] of Object.entries(WIDGETS)) {
  if (document.querySelector(tag) && !customElements.get(tag)) {
    import(url('/assets/js/widgets/' + file)).catch((e) => console.error(`Failed to load ${tag}`, e));
  }
}

// ---------------------------------------------------------------------
// Search (⌘K)
// ---------------------------------------------------------------------
const modal = $('#searchModal');
const input = $('#searchInput');
const results = $('#searchResults');
let index = null;
let selected = 0;
let lastFocus = null;

async function loadIndex() {
  if (index) return index;
  const [pages, glossary] = await Promise.all([getJSON('/assets/data/search.json'), getJSON('/assets/data/glossary.json')]);
  const items = [];
  for (const c of pages.chapters) {
    items.push({ kind: 'Chapter', title: `${c.num} · ${c.title}`, sub: c.summary, href: url('/' + c.slug), hay: `${c.title} ${c.summary}`.toLowerCase(), boost: 3 });
    const seen = new Map();
    for (const raw of c.headings || []) {
      const t = cleanHeading(raw);
      let id = slugify(t);
      const n = seen.get(id) || 0; // kramdown de-duplicates ids with -1, -2…
      seen.set(id, n + 1);
      if (n) id += '-' + n;
      items.push({ kind: `Ch ${c.num}`, title: t, sub: c.title, href: url('/' + c.slug) + '#' + id, hay: t.toLowerCase(), boost: 1 });
    }
  }
  for (const p of pages.extras || []) {
    items.push({ kind: 'Page', title: p.title, sub: p.summary, href: url(p.url), hay: `${p.title} ${p.summary}`.toLowerCase(), boost: 2 });
  }
  for (const t of glossary.terms) {
    items.push({ kind: 'Term', title: t.term, sub: t.def, href: url('/glossary') + '#' + t.id, hay: [t.term, ...(t.aka || [])].join(' ').toLowerCase(), defHay: t.def.toLowerCase(), boost: 2.5 });
  }
  index = items;
  return index;
}

function score(item, q, words) {
  let sc = 0;
  if (item.hay === q) sc += 100;
  else if (item.hay.startsWith(q)) sc += 40;
  else if (item.hay.includes(q)) sc += 20;
  let matched = 0;
  for (const w of words) {
    if (item.hay.includes(w)) { sc += 6; matched++; }
    else if (item.defHay && item.defHay.includes(w)) { sc += 1.5; matched++; }
  }
  if (matched < words.length) return 0; // every word must match somewhere
  return sc * item.boost;
}

function highlight(text, words) {
  let out = escapeHTML(text);
  for (const w of words.filter((x) => x.length > 1)) {
    out = out.replace(new RegExp(`(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'), '<mark>$1</mark>');
  }
  return out;
}

async function runSearch() {
  const q = input.value.trim().toLowerCase();
  const items = await loadIndex();
  results.innerHTML = '';
  selected = 0;
  if (!q) {
    const recent = store.get('recentTerms', []);
    results.append(h('div', { class: 'search-group' }, 'Popular'));
    ['Context engineering', 'Compaction', 'Subagent', 'Agent swarm', 'Lethal trifecta', 'A2A (Agent2Agent)', 'Orchestrator-worker', 'pass^k']
      .concat(recent).slice(0, 10)
      .map((t) => items.find((i) => i.kind === 'Term' && i.title.toLowerCase() === t.toLowerCase()))
      .filter(Boolean)
      .forEach((it) => results.append(renderItem(it, [])));
    markSelected();
    return;
  }
  const words = q.split(/\s+/).filter(Boolean);
  const ranked = items.map((it) => [score(it, q, words), it]).filter(([sc]) => sc > 0).sort((a, b) => b[0] - a[0]).slice(0, 24);
  if (!ranked.length) {
    results.append(h('div', { class: 'search-empty' }, `No results for “${input.value}”.`));
    return;
  }
  const groups = { Term: [], Chapter: [], Page: [], Section: [] };
  ranked.forEach(([, it]) => (groups[it.kind === 'Term' ? 'Term' : it.kind === 'Chapter' ? 'Chapter' : it.kind === 'Page' ? 'Page' : 'Section']).push(it));
  const labels = { Term: 'Glossary terms', Chapter: 'Chapters', Page: 'Pages', Section: 'Sections' };
  for (const [k, list] of Object.entries(groups)) {
    if (!list.length) continue;
    results.append(h('div', { class: 'search-group' }, labels[k]));
    list.slice(0, k === 'Section' ? 10 : 8).forEach((it) => results.append(renderItem(it, words)));
  }
  markSelected();
}

function renderItem(it, words) {
  const a = h('a', { class: 'search-item', href: it.href, role: 'option' });
  a.innerHTML = `<div class="search-item-title"><span>${highlight(it.title, words)}</span><span class="si-kind">${escapeHTML(it.kind)}</span></div>` +
    (it.sub ? `<div class="search-item-sub">${highlight(it.sub.length > 160 ? it.sub.slice(0, 157) + '…' : it.sub, words)}</div>` : '');
  a.addEventListener('click', () => {
    if (it.kind === 'Term') store.set('recentTerms', [it.title, ...store.get('recentTerms', []).filter((x) => x !== it.title)].slice(0, 4));
    closeSearch();
  });
  return a;
}

function markSelected() {
  const opts = $$('.search-item', results);
  opts.forEach((o, i) => o.setAttribute('aria-selected', String(i === selected)));
  opts[selected]?.scrollIntoView({ block: 'nearest' });
}

function openSearch() {
  if (!modal) return;
  lastFocus = document.activeElement;
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  input.value = '';
  input.focus();
  runSearch().catch((e) => { results.innerHTML = ''; results.append(h('div', { class: 'search-empty' }, 'Search index failed to load.')); console.error(e); });
}
function closeSearch() {
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  document.body.style.overflow = '';
  lastFocus?.focus?.();
}

$('#searchTrigger')?.addEventListener('click', openSearch);
$$('[data-open-search]').forEach((b) => b.addEventListener('click', openSearch));
modal?.addEventListener('click', (e) => { if (e.target.matches('[data-close-search]')) closeSearch(); });
input?.addEventListener('input', () => runSearch());
input?.addEventListener('keydown', (e) => {
  const opts = $$('.search-item', results);
  if (e.key === 'ArrowDown') { selected = Math.min(opts.length - 1, selected + 1); markSelected(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { selected = Math.max(0, selected - 1); markSelected(); e.preventDefault(); }
  else if (e.key === 'Enter' && opts[selected]) { e.preventDefault(); opts[selected].click(); }
});
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); modal.hidden ? openSearch() : closeSearch(); }
  else if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName) && !document.activeElement.isContentEditable) { e.preventDefault(); openSearch(); }
  else if (e.key === 'Escape') { closeSearch(); setSidebar(false); }
});
if (!/Mac|iPhone|iPad/.test(navigator.platform)) $$('.search-kbd').forEach((k) => (k.textContent = 'Ctrl K'));
