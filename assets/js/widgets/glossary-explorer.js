// <glossary-explorer> — the glossary page: browse + search, a concept map of how
// terms relate, and Leitner-box flashcards. Deep links: #term-id, #map, #flashcards.
import { h, s, url, getJSON, store, rng } from '../lib.js';

const TABS = [['browse', 'Browse'], ['map', 'Concept map'], ['flashcards', 'Flashcards']];
const norm = (x) => String(x || '').toLowerCase();

class GlossaryExplorer extends HTMLElement {
  async connectedCallback() {
    if (this._init) return;
    this._init = true;
    let data, chapters = {};
    try {
      [data, chapters] = await Promise.all([
        getJSON('/assets/data/glossary.json'),
        getJSON('/assets/data/search.json').then((d) => Object.fromEntries(d.chapters.map((c) => [c.slug, c]))).catch(() => ({})),
      ]);
    } catch (e) {
      return; // keep the static fallback
    }
    this.cats = data.categories;
    this.catById = Object.fromEntries(this.cats.map((c) => [c.id, c]));
    this.terms = data.terms;
    this.byId = Object.fromEntries(this.terms.map((t) => [t.id, t]));
    this.chapters = chapters;
    // undirected neighbour sets from `rel`
    this.nbrs = Object.fromEntries(this.terms.map((t) => [t.id, new Set()]));
    for (const t of this.terms) for (const r of t.rel || []) if (this.byId[r]) { this.nbrs[t.id].add(r); this.nbrs[r].add(t.id); }
    this.q = '';
    this.cat = null;
    this.render();
    window.addEventListener('hashchange', () => this.route());
    this.route();
  }

  // ---------- shell ----------
  render() {
    this.innerHTML = '';
    this.tabBtns = {};
    this.panels = {};
    const tabs = h('div', { class: 'gx-tabs', role: 'tablist', 'aria-label': 'Glossary views' });
    for (const [id, label] of TABS) {
      const b = h('button', { class: 'gx-tab', role: 'tab', type: 'button', id: 'gx-tab-' + id, 'aria-controls': 'gx-panel-' + id, 'aria-selected': 'false' }, label);
      b.addEventListener('click', () => this.show(id, true));
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const i = TABS.findIndex(([x]) => x === id);
        const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length][0];
        this.show(next, true); this.tabBtns[next].focus();
      });
      this.tabBtns[id] = b;
      tabs.append(b);
      this.panels[id] = h('div', { role: 'tabpanel', id: 'gx-panel-' + id, 'aria-labelledby': 'gx-tab-' + id, hidden: true });
    }
    this.append(tabs, ...Object.values(this.panels));
    this.buildBrowse();
  }

  route() {
    const hash = decodeURIComponent(location.hash.slice(1));
    if (hash === 'map' || hash === 'flashcards') return this.show(hash);
    this.show('browse');
    if (hash && this.byId[hash]) this.reveal(hash);
  }

  show(id, push) {
    for (const [k] of TABS) {
      this.tabBtns[k].setAttribute('aria-selected', String(k === id));
      this.tabBtns[k].tabIndex = k === id ? 0 : -1;
      this.panels[k].hidden = k !== id;
    }
    this.active = id;
    if (id === 'map' && !this.mapBuilt) this.buildMap();
    if (id === 'flashcards' && !this.fcBuilt) this.buildFlashcards();
    if (push) history.replaceState(null, '', id === 'browse' ? location.pathname : '#' + id);
  }

  chapterLink(t) {
    if (!t.ch) return null;
    const [slug, anchor] = t.ch.split('#');
    const c = this.chapters[slug];
    const label = c ? `Taught in chapter ${c.num}: ${c.title} →` : 'Read the chapter →';
    return h('a', { class: 'chl', href: url('/' + slug) + (anchor ? '#' + anchor : '') }, label);
  }

  // ---------- browse ----------
  buildBrowse() {
    const p = this.panels.browse;
    this.search = h('input', { class: 'gx-search', type: 'search', placeholder: `Search ${this.terms.length} terms…`, 'aria-label': 'Search the glossary', autocomplete: 'off' });
    this.search.addEventListener('input', () => { this.q = norm(this.search.value.trim()); this.paintBrowse(); });
    this.count = h('span', { class: 'gx-count', 'aria-live': 'polite' });
    this.chipBtns = {};
    const chips = h('div', { class: 'gx-chips', role: 'group', 'aria-label': 'Filter by area' });
    const all = h('button', { class: 'gx-chip', type: 'button', 'aria-pressed': 'true', style: { '--c': 'var(--accent)' } }, 'All areas');
    all.addEventListener('click', () => { this.cat = null; this.paintBrowse(); });
    this.chipBtns[''] = all;
    chips.append(all);
    for (const c of this.cats) {
      const n = this.terms.filter((t) => t.cat === c.id).length;
      const b = h('button', { class: 'gx-chip', type: 'button', 'aria-pressed': 'false', style: { '--c': `var(--${c.color})` } }, h('span', { class: 'dot' }), `${c.title} `, h('small', {}, String(n)));
      b.addEventListener('click', () => { this.cat = this.cat === c.id ? null : c.id; this.paintBrowse(); });
      this.chipBtns[c.id] = b;
      chips.append(b);
    }
    this.list = h('div', {});
    p.append(h('div', { class: 'gx-toolbar' }, this.search, this.count), chips, this.list);

    // Build every card once; filtering only toggles visibility.
    this.cards = {};
    this.groups = {};
    for (const c of this.cats) {
      const terms = this.terms.filter((t) => t.cat === c.id).sort((a, b) => a.term.localeCompare(b.term));
      const grid = h('div', { class: 'gx-grid' });
      for (const t of terms) grid.append(this.cards[t.id] = this.card(t, c));
      const title = h('h2', { class: 'gx-group-title', id: 'cat-' + c.id, style: { '--c': `var(--${c.color})` } }, c.title, h('small', { class: 'gx-count' }, String(terms.length)));
      this.groups[c.id] = { title, grid };
      this.list.append(title, grid);
    }
    this.empty = h('p', { class: 'gx-count', hidden: true }, 'No terms match. Try a shorter word, or clear the area filter.');
    this.list.append(this.empty);
    this.paintBrowse();
  }

  card(t, c) {
    const rels = (t.rel || []).filter((r) => this.byId[r]).map((r) => {
      const a = h('a', { class: 'rel', href: '#' + r }, this.byId[r].term);
      a.addEventListener('click', (e) => { e.preventDefault(); history.replaceState(null, '', '#' + r); this.reveal(r); });
      return a;
    });
    return h('article', { class: 'gx-card', id: t.id, style: { '--c': `var(--${c.color})` } },
      h('h3', {}, t.term),
      t.aka && t.aka.length ? h('div', { class: 'aka' }, 'Also: ' + t.aka.join(', ')) : null,
      h('p', { class: 'def' }, t.def),
      rels.length ? h('div', { class: 'rels', 'aria-label': 'Related terms' }, rels) : null,
      this.chapterLink(t));
  }

  rank(t) {
    const q = this.q;
    if (!q) return 1;
    const name = norm(t.term);
    if (name === q) return 100;
    if (name.startsWith(q)) return 50;
    if (name.includes(q)) return 30;
    if ((t.aka || []).some((a) => norm(a).includes(q))) return 20;
    const words = q.split(/\s+/);
    const hay = `${name} ${norm((t.aka || []).join(' '))} ${norm(t.def)}`;
    return words.every((w) => hay.includes(w)) ? 5 : 0;
  }

  paintBrowse() {
    for (const [id, b] of Object.entries(this.chipBtns)) b.setAttribute('aria-pressed', String((this.cat || '') === id));
    let shown = 0;
    for (const c of this.cats) {
      const g = this.groups[c.id];
      const inCat = !this.cat || this.cat === c.id;
      const ranked = this.terms.filter((t) => t.cat === c.id).map((t) => [t, inCat ? this.rank(t) : 0]);
      let n = 0;
      for (const [t, r] of ranked) { this.cards[t.id].hidden = r === 0; if (r) n++; }
      // With a query, best matches first within each area.
      if (this.q) ranked.filter(([, r]) => r).sort((a, b) => b[1] - a[1] || a[0].term.localeCompare(b[0].term)).forEach(([t]) => g.grid.append(this.cards[t.id]));
      else ranked.sort((a, b) => a[0].term.localeCompare(b[0].term)).forEach(([t]) => g.grid.append(this.cards[t.id]));
      g.title.hidden = g.grid.hidden = n === 0;
      shown += n;
    }
    this.empty.hidden = shown > 0;
    this.count.textContent = shown === this.terms.length ? `${shown} terms` : `${shown} of ${this.terms.length} terms`;
  }

  reveal(id) {
    const el = this.cards[id];
    if (!el) return;
    if (el.hidden) { this.q = ''; this.search.value = ''; this.cat = null; this.paintBrowse(); }
    requestAnimationFrame(() => {
      el.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 1800);
    });
  }

  // ---------- concept map ----------
  layout() {
    const W = 1000, H = 860, cols = 4;
    const rows = Math.ceil(this.cats.length / cols);
    const cw = W / cols, rh = H / rows;
    // Snake order keeps neighbouring areas (context → tools → memory …) next to each other.
    const anchor = {};
    this.cats.forEach((c, i) => {
      const r = Math.floor(i / cols), k = i % cols;
      const col = r % 2 ? cols - 1 - k : k;
      anchor[c.id] = { x: cw * (col + 0.5), y: rh * (r + 0.5) };
    });
    const r = rng(17);
    const N = this.terms.map((t) => ({ id: t.id, cat: t.cat, x: anchor[t.cat].x + (r() - 0.5) * 100, y: anchor[t.cat].y + (r() - 0.5) * 80, dx: 0, dy: 0 }));
    const idx = Object.fromEntries(N.map((n, i) => [n.id, i]));
    const E = [];
    for (const t of this.terms) for (const o of this.nbrs[t.id]) if (t.id < o) E.push([idx[t.id], idx[o]]);
    for (let it = 0, ITER = 320; it < ITER; it++) {
      const alpha = 1 - it / ITER;
      for (const n of N) { n.dx = 0; n.dy = 0; }
      for (let i = 0; i < N.length; i++) {
        const a = N[i];
        for (let j = i + 1; j < N.length; j++) {
          const b = N[j];
          let dx = a.x - b.x, dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > 6400) continue; // ignore pairs further than 80px apart
          const d = Math.sqrt(d2) || 0.01;
          const f = (a.cat === b.cat ? 1100 : 1400) / (d2 + 25);
          dx /= d; dy /= d;
          a.dx += dx * f; a.dy += dy * f; b.dx -= dx * f; b.dy -= dy * f;
        }
      }
      for (const [i, j] of E) {
        const a = N[i], b = N[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
        if (a.cat !== b.cat) continue; // cross-area links are drawn but don't pull clusters together
        const f = (d - 44) * 0.03;
        a.dx += (dx / d) * f; a.dy += (dy / d) * f; b.dx -= (dx / d) * f; b.dy -= (dy / d) * f;
      }
      for (const n of N) {
        n.dx += (anchor[n.cat].x - n.x) * 0.045;
        n.dy += (anchor[n.cat].y - n.y) * 0.045;
        const m = Math.hypot(n.dx, n.dy), cap = 14 * alpha + 1;
        if (m > cap) { n.dx *= cap / m; n.dy *= cap / m; }
        n.x = Math.min(W - 20, Math.max(20, n.x + n.dx));
        n.y = Math.min(H - 14, Math.max(26, n.y + n.dy));
      }
    }
    return { W, H, N, E, anchor };
  }

  buildMap() {
    this.mapBuilt = true;
    const p = this.panels.map;
    const L = this.layout();
    this.L = L;
    this.view = { k: 1, x: 0, y: 0 };
    const svg = s('svg', { class: 'gx-map', viewBox: `0 0 ${L.W} ${L.H}`, role: 'img', 'aria-label': `Concept map of ${this.terms.length} terms and how they relate. The Browse tab lists the same terms as text.` });
    const g = s('g', {});
    const gl = s('g', {}), gc = s('g', {}), gn = s('g', {});
    g.append(gl, gc, gn);
    svg.append(g);
    this.mapSvg = svg; this.mapG = g;

    // cluster labels above each area's nodes
    for (const c of this.cats) {
      const ns = L.N.filter((n) => n.cat === c.id);
      const cx = ns.reduce((a, n) => a + n.x, 0) / ns.length;
      const top = Math.min(...ns.map((n) => n.y));
      gc.append(s('text', { class: 'cl', x: cx, y: Math.max(14, top - 14), 'text-anchor': 'middle', 'data-cat': c.id }, c.title));
    }
    this.lineEls = L.E.map(([i, j]) => {
      const a = L.N[i], b = L.N[j];
      const ln = s('line', { class: 'ml', x1: a.x.toFixed(1), y1: a.y.toFixed(1), x2: b.x.toFixed(1), y2: b.y.toFixed(1) });
      ln._a = a.id; ln._b = b.id;
      gl.append(ln);
      return ln;
    });
    this.nodeEls = {};
    const hub = {};
    for (const n of L.N) { const d = this.nbrs[n.id].size; if (!hub[n.cat] || d > this.nbrs[hub[n.cat]].size) hub[n.cat] = n.id; }
    const hubs = new Set(Object.values(hub));
    for (const n of L.N) {
      const t = this.byId[n.id];
      const deg = this.nbrs[n.id].size;
      const r = 3.2 + Math.sqrt(deg) * 1.5;
      const node = s('g', { class: 'mn' + (hubs.has(n.id) ? ' lab' : ''), transform: `translate(${n.x.toFixed(1)},${n.y.toFixed(1)})` },
        s('circle', { r: r.toFixed(1) }),
        s('text', { x: 0, y: -r - 3, 'text-anchor': 'middle' }, t.term));
      node._id = n.id;
      node.addEventListener('pointerenter', () => this.hover(n.id));
      node.addEventListener('pointerleave', () => this.hover(null));
      node.addEventListener('click', (e) => { e.stopPropagation(); if (!this.dragged) this.select(n.id); });
      gn.append(node);
      this.nodeEls[n.id] = node;
    }

    // panel + toolbar
    this.mapPanel = h('aside', { class: 'gx-panel', 'aria-live': 'polite' });
    this.mapSearch = h('input', { class: 'gx-search', type: 'search', placeholder: 'Find a term on the map…', 'aria-label': 'Find a term on the map', autocomplete: 'off' });
    this.mapSearch.addEventListener('input', () => this.paintMapMatches());
    this.mapSearch.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const m = this.mapMatches();
      if (m.length) this.select(m[0], true);
    });
    const zb = (label, title, fn) => { const b = h('button', { class: 'lbtn', type: 'button', title, 'aria-label': title }, label); b.addEventListener('click', fn); return b; };
    const toolbar = h('div', { class: 'gx-toolbar' }, this.mapSearch,
      zb('+', 'Zoom in', () => this.zoomBy(1.4)), zb('−', 'Zoom out', () => this.zoomBy(1 / 1.4)), zb('⟲', 'Reset view', () => { this.focusCat = null; this.select(null); this.setView({ k: 1, x: 0, y: 0 }); }));
    p.append(toolbar, h('div', { class: 'gx-map-wrap' }, svg, this.mapPanel));
    this.bindPanZoom();
    this.select(null);
  }

  mapMatches() {
    const q = norm(this.mapSearch.value.trim());
    if (!q) return [];
    return this.terms.filter((t) => norm(t.term).includes(q) || (t.aka || []).some((a) => norm(a).includes(q)))
      .sort((a, b) => (norm(b.term).startsWith(q) - norm(a.term).startsWith(q)) || a.term.length - b.term.length).map((t) => t.id);
  }

  paintMapMatches() {
    const m = new Set(this.mapMatches());
    for (const [id, el] of Object.entries(this.nodeEls)) el.classList.toggle('match', m.has(id));
    this.mapSvg.classList.toggle('searching', m.size > 0);
  }

  // Highlight a node and its neighbours (hover), else the selection or focused area.
  paintMap() {
    const focus = this.hoverId || this.selId;
    const hi = focus ? new Set([focus, ...this.nbrs[focus]]) : null;
    const cat = !focus && this.focusCat;
    for (const [id, el] of Object.entries(this.nodeEls)) {
      const on = hi ? hi.has(id) : cat ? this.byId[id].cat === cat : false;
      el.classList.toggle('hi', on);
      el.classList.toggle('dim', !!(hi || cat) && !on);
      el.classList.toggle('sel', id === this.selId);
    }
    for (const ln of this.lineEls) {
      const on = focus ? ln._a === focus || ln._b === focus : cat ? this.byId[ln._a].cat === cat && this.byId[ln._b].cat === cat : false;
      ln.classList.toggle('hi', on);
      ln.classList.toggle('dim', !!(focus || cat) && !on);
    }
    this.mapSvg.querySelectorAll('.cl').forEach((el) => el.classList.toggle('on', el.dataset.cat === (cat || (focus && this.byId[focus].cat))));
  }

  hover(id) { this.hoverId = id; this.paintMap(); }

  select(id, center) {
    this.selId = id;
    if (id) this.focusCat = null;
    this.paintMap();
    const p = this.mapPanel;
    p.innerHTML = '';
    if (!id) {
      p.append(
        h('div', { class: 'lab-section-title' }, 'How to read the map'),
        h('p', { style: { margin: '0 0 0.6rem', color: 'var(--text-secondary)' } }, 'Each dot is a term; lines join related terms. Areas cluster together, so lines between clusters show how ideas cross over. Hover to see neighbours, click for the definition, scroll or pinch to zoom, drag to pan.'),
        h('div', { class: 'lab-section-title' }, 'Focus an area'),
        h('div', { class: 'gx-legend' }, this.cats.map((c) => {
          const b = h('button', { type: 'button', class: 'gx-area' + (this.focusCat === c.id ? ' on' : ''), 'aria-pressed': String(this.focusCat === c.id) }, c.title);
          b.addEventListener('click', () => { this.focusCat = this.focusCat === c.id ? null : c.id; this.select(null); if (this.focusCat) this.fitTo(this.L.N.filter((n) => n.cat === c.id)); });
          return b;
        })));
      return;
    }
    const t = this.byId[id];
    const c = this.catById[t.cat];
    const open = h('a', { href: '#' + id, class: 'chl' }, 'Open in the glossary list →');
    open.addEventListener('click', (e) => { e.preventDefault(); history.replaceState(null, '', '#' + id); this.show('browse'); this.reveal(id); });
    const back = h('button', { class: 'lbtn', type: 'button', style: { marginTop: '0.7rem' } }, '← All areas');
    back.addEventListener('click', () => this.select(null));
    p.append(
      h('div', { class: 'lab-section-title', style: { color: `var(--${c.color})` } }, c.title),
      h('h3', {}, t.term),
      h('p', { style: { margin: '0 0 0.6rem', color: 'var(--text-secondary)' } }, t.def),
      this.nbrs[id].size ? h('div', { class: 'lab-section-title' }, `Connected to (${this.nbrs[id].size})`) : null,
      h('div', { class: 'rels', style: { display: 'flex', flexWrap: 'wrap', gap: '0.25rem' } }, [...this.nbrs[id]].sort((a, b) => this.byId[a].term.localeCompare(this.byId[b].term)).map((o) => {
        const b = h('button', { class: 'gx-chip', type: 'button', style: { '--c': 'var(--accent)' } }, this.byId[o].term);
        b.addEventListener('click', () => this.select(o, true));
        return b;
      })),
      h('div', { style: { display: 'grid', gap: '0.2rem', marginTop: '0.7rem' } }, this.chapterLink(t), open),
      back);
    if (center) {
      const n = this.L.N.find((x) => x.id === id);
      this.setView({ k: Math.max(this.view.k, 1.8), x: 0, y: 0 }, n);
    }
  }

  // ---- pan & zoom (view = scale k and translation x,y in viewBox units) ----
  setView(v, centerOn) {
    const { W, H } = this.L;
    const k = Math.min(6, Math.max(0.6, v.k));
    let { x, y } = v;
    if (centerOn) { x = W / 2 - centerOn.x * k; y = H / 2 - centerOn.y * k; }
    this.view = { k, x, y };
    this.mapG.setAttribute('transform', `translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${k.toFixed(3)})`);
    this.mapSvg.classList.toggle('zoomed', k >= 1.7);
    this.mapSvg.style.setProperty('--k', k.toFixed(3));
  }

  zoomBy(f, px, py) {
    const { W, H } = this.L;
    const v = this.view;
    const cx = px ?? W / 2, cy = py ?? H / 2;
    const k = Math.min(6, Math.max(0.6, v.k * f));
    const r = k / v.k;
    this.setView({ k, x: cx - (cx - v.x) * r, y: cy - (cy - v.y) * r });
  }

  fitTo(nodes) {
    const { W, H } = this.L;
    const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
    const x0 = Math.min(...xs) - 60, x1 = Math.max(...xs) + 60, y0 = Math.min(...ys) - 60, y1 = Math.max(...ys) + 40;
    const k = Math.min(3, W / (x1 - x0), H / (y1 - y0));
    this.setView({ k, x: 0, y: 0 }, { x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
  }

  toSvg(e) {
    const pt = this.mapSvg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    return pt.matrixTransform(this.mapSvg.getScreenCTM().inverse());
  }

  bindPanZoom() {
    const svg = this.mapSvg;
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = this.toSvg(e);
      this.zoomBy(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
    }, { passive: false });
    const pts = new Map();
    let start = null, pinch = null;
    svg.addEventListener('pointerdown', (e) => {
      pts.set(e.pointerId, this.toSvg(e));
      this.dragged = false;
      if (pts.size === 1) start = { p: this.toSvg(e), v: { ...this.view } };
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: this.view.k };
      }
    });
    svg.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = this.toSvg(e);
      pts.set(e.pointerId, p);
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.zoomBy((pinch.k * d) / pinch.d / this.view.k, (a.x + b.x) / 2, (a.y + b.y) / 2);
        this.dragged = true;
        return;
      }
      if (!start) return;
      const dx = p.x - start.p.x, dy = p.y - start.p.y;
      if (!this.dragged && Math.hypot(dx, dy) < 4) return;
      if (!this.dragged) svg.setPointerCapture(e.pointerId);
      this.dragged = true;
      this.setView({ k: start.v.k, x: start.v.x + dx, y: start.v.y + dy });
      // the view moved, so re-anchor to keep the point under the cursor
      start = { p: this.toSvg(e), v: { ...this.view } };
    });
    const end = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) start = null; };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('click', () => { if (!this.dragged && this.selId) this.select(null); });
  }

  // ---------- flashcards (Leitner boxes 0–5; 0 = new, 5 = mastered) ----------
  buildFlashcards() {
    this.fcBuilt = true;
    const p = this.panels.flashcards;
    this.boxes = store.get('fc', {});
    this.fcCat = '';
    this.fcReverse = false;
    const sel = h('select', { class: 'lsel', 'aria-label': 'Choose a deck' },
      h('option', { value: '' }, `All areas (${this.terms.length})`),
      this.cats.map((c) => h('option', { value: c.id }, `${c.title} (${this.terms.filter((t) => t.cat === c.id).length})`)));
    sel.addEventListener('change', () => { this.fcCat = sel.value; this.nextCard(); });
    const rev = h('input', { type: 'checkbox' });
    rev.addEventListener('change', () => { this.fcReverse = rev.checked; this.paintCard(); });
    this.fcStats = h('div', { class: 'fc-stats', 'aria-live': 'polite' });
    this.fcCard = h('div', { class: 'fc-card', tabindex: '0', role: 'button', 'aria-label': 'Flip card' });
    this.fcCard.addEventListener('click', () => this.flip());
    const again = h('button', { class: 'lbtn danger', type: 'button' }, '✗ Still learning');
    const knew = h('button', { class: 'lbtn primary', type: 'button' }, '✓ Knew it');
    again.addEventListener('click', () => this.grade(false));
    knew.addEventListener('click', () => this.grade(true));
    const reset = h('button', { class: 'lbtn', type: 'button' }, 'Reset progress');
    reset.addEventListener('click', () => { if (confirm('Forget all flashcard progress in this browser?')) { this.boxes = {}; store.set('fc', {}); this.nextCard(); } });
    p.append(h('div', { class: 'fc-wrap' },
      h('div', { class: 'gx-toolbar' }, sel,
        h('label', { class: 'switch', style: { padding: 0 } }, rev, h('span', { class: 'track' }), h('span', { class: 'sw-text' }, h('b', {}, 'Definition first'))),
        h('span', { class: 'lab-spacer' }), reset),
      this.fcStats, this.fcCard,
      h('div', { class: 'fc-actions' }, again, knew),
      h('p', { class: 'fc-hint', style: { textAlign: 'center' } }, 'Keys: Space flips · 1 still learning · 2 knew it. Cards you miss come back sooner; cards you know move up a box and show up less.')));
    document.addEventListener('keydown', (e) => {
      if (this.active !== 'flashcards' || e.target.closest('input, select, textarea, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.getElementById('searchModal')?.hidden === false) return;
      if (e.key === ' ' || e.key === 'Enter') {
        if (e.target.closest('button, a')) return; // let focused controls work normally
        e.preventDefault(); this.flip();
      }
      else if (e.key === '1') this.grade(false);
      else if (e.key === '2') this.grade(true);
    });
    this.nextCard();
  }

  deck() { return this.terms.filter((t) => !this.fcCat || t.cat === this.fcCat); }

  // Weighted pick: lower boxes come up far more often. Never repeat the same card twice in a row.
  nextCard() {
    const full = this.deck();
    const deck = full.length > 1 ? full.filter((t) => t.id !== this.fcId) : full;
    let total = 0;
    const w = deck.map((t) => { const x = 1 / 2 ** (this.boxes[t.id] || 0); total += x; return x; });
    let r = Math.random() * total;
    let i = 0;
    while (i < deck.length - 1 && (r -= w[i]) > 0) i++;
    this.fcId = deck[i].id;
    this.flipped = false;
    this.paintCard();
  }

  flip() { this.flipped = !this.flipped; this.fcCard.classList.toggle('flipped', this.flipped); }

  grade(knew) {
    if (!this.fcId) return;
    if (!this.flipped) { this.flip(); return; } // reveal before grading
    const b = this.boxes[this.fcId] || 0;
    this.boxes[this.fcId] = knew ? Math.min(5, b + 1) : 1;
    store.set('fc', this.boxes);
    this.nextCard();
  }

  paintCard() {
    const t = this.byId[this.fcId];
    const c = this.catById[t.cat];
    const box = this.boxes[t.id] || 0;
    const termFace = [h('div', { class: 'fc-cat' }, c.title), h('div', { class: 'fc-term' }, t.term), t.aka && t.aka.length ? h('div', { class: 'fc-hint' }, t.aka.join(' · ')) : null];
    // Hide the term (and its aliases) inside its own definition when the definition is the prompt.
    const masked = t.def.replace(new RegExp([t.term, ...(t.aka || [])].map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi'), '▢▢▢');
    const defFace = [h('div', { class: 'fc-cat' }, c.title), h('div', { class: 'fc-def' }, this.fcReverse ? masked : t.def)];
    const front = this.fcReverse ? defFace : termFace;
    const back = this.fcReverse ? [...termFace, h('div', { class: 'fc-def' }, t.def)] : [...defFace, this.chapterLink(t)];
    this.fcCard.classList.remove('flipped');
    this.fcCard.style.setProperty('--c', `var(--${c.color})`);
    this.fcCard.innerHTML = '';
    this.fcCard.append(h('div', { class: 'fc-inner' },
      h('div', { class: 'fc-face front' }, ...front, h('div', { class: 'fc-hint' }, 'Click or press Space to flip')),
      h('div', { class: 'fc-face back' }, ...back)));
    this.fcCard.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => e.stopPropagation()));

    const deck = this.deck();
    const count = (f) => deck.filter((x) => f(this.boxes[x.id] || 0)).length;
    this.fcStats.innerHTML = '';
    this.fcStats.append(
      h('span', {}, `New ${count((b) => b === 0)} · Learning ${count((b) => b > 0 && b < 5)} · Mastered ${count((b) => b === 5)}`),
      h('span', { class: 'fc-boxes', title: `This card is in box ${box} of 5`, 'aria-label': `This card is in box ${box} of 5` }, Array.from({ length: 5 }, (_, i) => h('span', { class: i < box ? 'on' : '' }))));
  }
}

customElements.define('glossary-explorer', GlossaryExplorer);
