// <context-playground> — assemble a context window from parts, apply context
// engineering techniques, and watch tokens, cost and quality risk change.
import { h, fmt } from '../lib.js';

const PRICE_IN = 3 / 1e6;        // illustrative $/token for uncached input
const PRICE_CACHE = 0.3 / 1e6;   // cache reads ≈ 10% of input price
const TOOL_TOKENS = 450;
const DOC_TOKENS = 800;
const STEP_MODEL_TOKENS = 250;   // thinking + tool call per step

const SEGS = [
  ['system', 'System prompt', 'k-system'],
  ['tools', 'Tool definitions', 'k-tools'],
  ['memory', 'Memory / instructions', 'k-memory'],
  ['docs', 'Retrieved docs', 'k-docs'],
  ['history', 'Model turns', 'k-history'],
  ['results', 'Tool results', 'k-tool_result'],
  ['summary', 'Compaction summary', 'k-summary'],
];

const TECH = [
  ['caching', 'Prompt caching', 'Reuse the unchanged prefix at ~10% of the price'],
  ['toolSearch', 'Tool search', 'Load tool schemas on demand instead of all up front'],
  ['jit', 'Just-in-time retrieval', 'Keep references; fetch documents only when needed'],
  ['clearing', 'Tool-result clearing', 'Keep the last 8 results; stub out older ones'],
  ['compaction', 'Compaction at 80%', 'Summarise history when the window is 80% full'],
  ['subagents', 'Subagents for exploration', 'Noisy search/read work happens in isolated contexts'],
];

class ContextPlayground extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    this.className = 'lab';
    if (!this.id && !document.getElementById('lab')) this.id = 'lab';
    this.p = { window: 200000, system: 3000, tools: 40, memory: 2000, docs: 8, steps: 40, result: 2500 };
    this.t = { caching: false, toolSearch: false, jit: false, clearing: false, compaction: false, subagents: false };
    this.render();
    this.update();
  }

  // Context composition after `steps` agent steps.
  at(steps) {
    const { p, t } = this;
    const seg = { system: p.system, memory: p.memory, summary: 0 };
    seg.tools = t.toolSearch ? (p.tools ? 700 + Math.min(p.tools, 5) * TOOL_TOKENS : 0) : p.tools * TOOL_TOKENS;
    seg.docs = t.jit ? p.docs * 40 + Math.min(p.docs, 2) * DOC_TOKENS : p.docs * DOC_TOKENS;
    const resultSize = t.subagents ? Math.round(p.result * 0.25) : p.result;
    let fullResults = steps;
    let clearedResults = 0;
    if (t.clearing && steps > 8) { fullResults = 8; clearedResults = steps - 8; }
    seg.history = steps * STEP_MODEL_TOKENS;
    seg.results = fullResults * resultSize + clearedResults * 60;
    let compactions = 0;
    if (t.compaction) {
      const fixed = seg.system + seg.tools + seg.memory + seg.docs;
      const perStep = STEP_MODEL_TOKENS + (t.clearing ? 60 : resultSize);
      const limit = 0.8 * p.window;
      let total = fixed + seg.history + seg.results;
      if (total > limit) {
        // Keep the last 5 steps verbatim; everything older becomes a summary.
        const keep = Math.min(steps, 5);
        const keepTokens = keep * (STEP_MODEL_TOKENS + resultSize);
        seg.summary = 4000;
        seg.history = keep * STEP_MODEL_TOKENS;
        seg.results = keep * resultSize;
        total = fixed + seg.summary + keepTokens;
        const room = Math.max(1, limit - (fixed + 4000));
        compactions = Math.max(1, Math.floor(((steps - keep) * perStep) / room));
      }
    }
    const total = Object.values(seg).reduce((a, b) => a + b, 0);
    const lastStep = STEP_MODEL_TOKENS + resultSize;
    return { seg, total, compactions, lastStep, subagentTokens: t.subagents ? steps * p.result * 1.1 : 0 };
  }

  render() {
    this.innerHTML = '';
    const head = h('div', { class: 'lab-head' },
      h('span', { class: 'lab-badge' }, '⚗ Lab'),
      h('span', { class: 'lab-title' }, 'Context window playground'),
      h('span', { class: 'lab-sub' }, 'Shape an agent\'s context, then apply context engineering. Watch size, cost and quality risk.'));

    const slider = (key, label, min, max, step, format) => {
      const out = h('output', {}, format(this.p[key]));
      const input = h('input', { type: 'range', min, max, step, value: this.p[key], 'aria-label': label });
      input.addEventListener('input', () => { this.p[key] = +input.value; out.textContent = format(+input.value); this.update(); });
      return h('div', { class: 'slider' }, h('label', {}, label), out, input);
    };
    const winSel = h('select', { class: 'lsel', 'aria-label': 'Context window size' },
      ...[[32000, '32k (small model)'], [128000, '128k'], [200000, '200k'], [1000000, '1M']].map(([v, l]) => h('option', { value: v, selected: v === this.p.window }, l)));
    winSel.addEventListener('change', () => { this.p.window = +winSel.value; this.update(); });

    const controls = h('div', {},
      h('div', { class: 'lab-section-title' }, 'The task'),
      h('div', { class: 'slider' }, h('label', {}, 'Context window'), h('span'), winSel),
      slider('system', 'System prompt', 500, 12000, 500, fmt.k),
      slider('tools', 'Tools connected (MCP etc.)', 0, 150, 1, (v) => `${v} · ${fmt.k(v * TOOL_TOKENS)}`),
      slider('memory', 'Memory & instruction files', 0, 10000, 500, fmt.k),
      slider('docs', 'Retrieved document chunks', 0, 40, 1, (v) => `${v} · ${fmt.k(v * DOC_TOKENS)}`),
      slider('steps', 'Agent steps so far', 0, 200, 1, String),
      slider('result', 'Avg. tool result size', 200, 10000, 100, fmt.k));

    const techBox = h('div', {}, h('div', { class: 'lab-section-title' }, 'Context engineering techniques'));
    for (const [key, label, desc] of TECH) {
      const input = h('input', { type: 'checkbox' });
      input.addEventListener('change', () => { this.t[key] = input.checked; this.update(); });
      techBox.append(h('label', { class: 'switch' }, input, h('span', { class: 'track' }), h('span', { class: 'sw-text' }, h('b', {}, label), h('small', {}, desc))));
    }
    const allOn = h('button', { class: 'lbtn', type: 'button', style: { marginTop: '0.4rem' } }, 'Apply all techniques');
    allOn.addEventListener('click', () => {
      const on = !Object.values(this.t).every(Boolean);
      techBox.querySelectorAll('input').forEach((i, idx) => { i.checked = on; this.t[TECH[idx][0]] = on; });
      allOn.textContent = on ? 'Turn all off' : 'Apply all techniques';
      this.update();
    });
    techBox.append(allOn);

    this.bar = h('div', { class: 'tokbar', role: 'img' });
    this.scale = h('div', { class: 'tokbar-scale' });
    this.legend = h('div', { class: 'tokbar-legend' });
    this.metrics = h('div', { class: 'metrics three' });
    this.advice = h('div', { class: 'note' });

    this.append(head, h('div', { class: 'lab-body' },
      h('div', { class: 'lab-section-title' }, 'Context sent on the next model call'),
      this.bar, this.scale, this.legend,
      h('div', { class: 'lab-grid side', style: { marginTop: '0.9rem' } },
        h('div', {}, controls),
        h('div', {}, this.metrics, h('div', { style: { marginTop: '0.75rem' } }, this.advice), h('div', { style: { marginTop: '0.9rem' } }, techBox)))),
      h('div', { class: 'lab-foot' }, 'Illustrative model: $3 per million input tokens, cache reads at 10%. Real prices and thresholds vary by model and harness.'));
  }

  update() {
    const { p, t } = this;
    const r = this.at(p.steps);
    const denom = Math.max(p.window, r.total);

    this.bar.innerHTML = '';
    this.legend.innerHTML = '';
    for (const [key, label, cls] of SEGS) {
      const v = r.seg[key];
      if (v > 0) this.bar.append(h('span', { class: `seg-part ${cls}`, style: { width: (v / denom) * 100 + '%' }, title: `${label}: ${fmt.int(v)} tokens` }));
      if (v > 0 || key !== 'summary') this.legend.append(h('span', {}, h('span', { class: `dot k ${cls}` }), `${label} ${fmt.k(v)}`));
    }
    this.bar.append(h('span', { class: 'marker', style: { left: (0.8 * p.window / denom) * 100 + '%' }, title: '80% of window' }));
    if (r.total > p.window) this.bar.append(h('span', { class: 'marker limit', style: { left: (p.window / denom) * 100 + '%' }, title: 'Window limit' }));
    this.bar.setAttribute('aria-label', `${fmt.int(r.total)} tokens of a ${fmt.int(p.window)} window`);
    this.scale.innerHTML = '';
    this.scale.append(h('span', {}, '0'), h('span', {}, '80%'), h('span', {}, fmt.k(denom)));

    // cumulative cost across all calls of the run (context is re-sent every step)
    let cumIn = 0, cumCost = 0;
    for (let s = 0; s <= p.steps; s++) {
      const c = this.at(s);
      cumIn += c.total;
      const cachedPart = t.caching ? Math.max(0, c.total - c.lastStep) : 0;
      cumCost += (c.total - cachedPart) * PRICE_IN + cachedPart * PRICE_CACHE;
    }
    const pct = r.total / p.window;
    const noise = (r.seg.results + r.seg.docs + r.seg.tools) / Math.max(1, r.total);
    const rot = r.total < 20000 ? ['Low', 'good'] : r.total < 80000 ? ['Moderate', ''] : r.total < 200000 ? ['High', 'warn'] : ['Very high', 'bad'];
    const overflow = r.total > p.window;

    const m = (label, value, cls = '') => h('div', { class: 'metric ' + cls }, h('div', { class: 'mv' }, value), h('div', { class: 'ml' }, label));
    this.metrics.innerHTML = '';
    this.metrics.append(
      m('Context size', overflow ? 'Overflow' : `${fmt.k(r.total)} · ${fmt.pct(pct)}`, overflow ? 'bad' : pct > 0.8 ? 'warn' : 'good'),
      m('Context-rot risk', rot[0], rot[1]),
      m('Noise share', fmt.pct(noise), noise > 0.7 ? 'warn' : ''),
      m(`Input across ${p.steps + 1} calls`, fmt.k(cumIn)),
      m('Cost of the run', fmt.usd(cumCost), cumCost > 5 ? 'bad' : cumCost > 1 ? 'warn' : 'good'),
      t.subagents ? m('Spent inside subagents', fmt.k(r.subagentTokens), 'warn') : m('Compactions so far', String(r.compactions)),
    );

    // advice
    const tips = [];
    const share = (k) => r.seg[k] / Math.max(1, r.total);
    if (overflow) tips.push(['bad', `<b>The request no longer fits.</b> ${fmt.k(r.total)} tokens exceed the ${fmt.k(p.window)} window. Enable compaction, clear old tool results, or move exploration into subagents.`]);
    if (!t.toolSearch && share('tools') > 0.15) tips.push(['warn', `<b>Tool schemas are ${fmt.pct(share('tools'))} of the context.</b> Every call pays for ${p.tools} tool definitions, and similar tools confuse selection. Try <b>tool search</b>.`]);
    if (!t.clearing && !t.subagents && share('results') > 0.4) tips.push(['warn', `<b>Old tool results dominate (${fmt.pct(share('results'))}).</b> Most of them will never be read again. <b>Tool-result clearing</b> or <b>subagents</b> keep the main context clean.`]);
    if (!t.jit && share('docs') > 0.2) tips.push(['warn', `<b>Pre-loaded documents are ${fmt.pct(share('docs'))}.</b> With <b>just-in-time retrieval</b> the agent keeps references and fetches only what it needs.`]);
    if (!t.compaction && pct > 0.8 && !overflow) tips.push(['warn', '<b>Past 80% of the window.</b> Quality degrades long before the hard limit. <b>Compaction</b> resets the history to a summary.']);
    if (!t.caching && p.steps > 3) tips.push(['', `<b>No prompt caching.</b> The prefix is re-sent ${p.steps + 1} times at full price. Caching would cut the run's input cost dramatically.`]);
    if (t.subagents) tips.push(['', '<b>Trade-off:</b> subagents keep this context clean, but their own work is not free. See the tokens spent inside them; multi-agent systems can use many times the tokens of a single agent.']);
    if (t.compaction && r.compactions) tips.push(['', `<b>Trade-off:</b> ${r.compactions} compaction${r.compactions > 1 ? 's' : ''} so far. Each one is lossy, so persist critical rules and state in notes or memory files.`]);
    if (!tips.length) tips.push(['good', '<b>Lean context.</b> Small, high-signal, cache-friendly. This is what good context engineering looks like.']);
    const [cls, html] = tips[0];
    this.advice.className = 'note ' + cls;
    this.advice.innerHTML = html + (tips.length > 1 ? `<br><br>${tips.slice(1, 3).map(([, x]) => x).join('<br><br>')}` : '');
  }
}

customElements.define('context-playground', ContextPlayground);
