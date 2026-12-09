// <architecture-picker> — answer six questions about a task and get the
// simplest architecture that fits, with reasons, watch-outs and a runner-up.
import { h, url, store } from '../lib.js';

// Ordered simplest → most complex. Ties go to the simpler option.
const ARCH = [
  { id: 'call', name: 'Single LLM call', kind: 'Workflow', ch: '16_agentic_design_patterns',
    desc: 'One well-crafted prompt, with retrieval or examples if needed. No loop.',
    watch: ['There is a ceiling on what one pass can do', 'Add evals before you add complexity'] },
  { id: 'chain', name: 'Prompt chain', kind: 'Workflow', ch: '16_agentic_design_patterns',
    desc: 'Fixed steps written in code, one LLM call per step, with checks (gates) between them.',
    watch: ['Brittle when an input does not fit the script', 'Errors compound across steps, so test each step'] },
  { id: 'router', name: 'Router', kind: 'Workflow', ch: '16_agentic_design_patterns',
    desc: 'A classifier sends each request to one of several specialised prompts, tools or models.',
    watch: ['Misroutes fail silently, so log and evaluate the classifier', 'Keep the categories few and distinct'] },
  { id: 'agent', name: 'Single agent with tools', kind: 'Agent', ch: '04_the_agent_loop',
    desc: 'One model in a loop, choosing tools and reading results until the job is done.',
    watch: ['Context grows with every step, so plan for compaction', 'Give it a clear stop condition and a step budget'] },
  { id: 'evalopt', name: 'Evaluator-optimizer', kind: 'Workflow + agent', ch: '16_agentic_design_patterns',
    desc: 'One model drafts; a critic or a test suite grades it; loop until it passes.',
    watch: ['Needs a real checker: tests, a rubric, a verifier', 'Cap the iterations, or a picky critic loops forever'] },
  { id: 'sub', name: 'Agent + subagents', kind: 'Multi-agent', ch: '09_multi_agent_systems',
    desc: 'A main agent hands self-contained side-tasks to subagents with fresh contexts and gets back summaries.',
    watch: ['Write complete briefs, because subagents cannot see your context', 'Summaries lose detail, so ask for exactly the facts you need'] },
  { id: 'orch', name: 'Orchestrator-workers', kind: 'Multi-agent', ch: '10_orchestration_engineering',
    desc: 'A lead plans, fans out parallel workers with briefs, and synthesises what they return.',
    watch: ['Several times the tokens of a single agent', 'The lead is a bottleneck, and workers duplicate background reading'] },
  { id: 'team', name: 'Peer team / swarm', kind: 'Multi-agent', ch: '11_agent_swarms',
    desc: 'Agents claim tasks from a shared board, message each other and work in parallel.',
    watch: ['Needs atomic claims and leases, or work gets duplicated', 'Speed-up is capped by the critical path'] },
  { id: 'harness', name: 'Long-running harness', kind: 'Agent + runtime', ch: '17_production_and_runtime',
    desc: 'An agent works across many sessions, keeping progress in files, git and a task list it reloads each time.',
    watch: ['Every session must leave a clean, resumable state', 'Verify each increment before moving on'] },
];

// Each option: label, the reason it gives, and score deltas per architecture.
const QS = [
  { q: 'Can you write down the steps in advance?', opts: [
    { t: 'Yes, the same steps every time', why: 'the steps are known in advance, so code can sequence them', d: { call: 1, chain: 3, router: 1, agent: -2, sub: -1, orch: -1, team: -1, harness: -1 } },
    { t: 'Mostly: a few distinct cases', why: 'a handful of distinct cases can each get a specialised path', d: { chain: 1, router: 4, team: -1 } },
    { t: 'No, it depends on what it finds', why: 'the next step depends on what it discovers, so the model has to decide', d: { call: -2, chain: -2, router: -1, agent: 3, sub: 2, orch: 2, evalopt: 1, team: 1, harness: 1 } },
  ] },
  { q: 'How much of the work splits into independent pieces?', opts: [
    { t: 'None: it is one connected thread', why: 'the work is one connected thread', d: { call: 1, chain: 1, agent: 2, evalopt: 1, orch: -2, team: -2 } },
    { t: 'A few self-contained side-tasks', why: 'a few self-contained side-tasks can run in fresh contexts', d: { agent: 1, sub: 3, orch: 1 } },
    { t: 'Many independent pieces', why: 'many pieces can run in parallel', d: { call: -1, agent: -1, sub: 1, orch: 3, team: 3, harness: 1 } },
  ] },
  { q: 'Do the pieces need shared, evolving context?', opts: [
    { t: 'Yes, a lot', why: 'the pieces share evolving context, which is lost when you split the work', d: { agent: 3, evalopt: 1, harness: 1, orch: -2, team: -1 } },
    { t: 'Some, via a shared task list', why: 'coordination fits a shared task list', d: { orch: 1, team: 3, harness: 1 } },
    { t: 'No, a short brief is enough', why: 'each piece can be described in a short brief', d: { router: 1, sub: 2, orch: 3, team: 1 } },
  ] },
  { q: 'What matters most?', opts: [
    { t: 'Low cost and latency', why: 'cost and latency matter most', d: { call: 3, chain: 2, router: 2, agent: 1, orch: -2, evalopt: -2, team: -3, harness: -2 } },
    { t: 'A balance', why: null, d: {} },
    { t: 'Best possible quality', why: 'quality is worth paying extra tokens for', d: { call: -1, sub: 1, orch: 2, evalopt: 3, team: 1, harness: 1 } },
  ] },
  { q: 'Can a result be checked automatically?', opts: [
    { t: 'Yes: tests, a rubric or a checker', why: 'a checker can grade each attempt, so iterating pays off', d: { chain: 1, agent: 1, evalopt: 3, team: 1, harness: 1 } },
    { t: 'Partly', why: null, d: {} },
    { t: 'No, it is subjective', why: 'there is no reliable checker to iterate against', d: { evalopt: -2, team: -1, harness: -1 } },
  ] },
  { q: 'How long does one task run?', opts: [
    { t: 'Seconds', why: 'it has to answer in seconds', d: { call: 3, chain: 1, router: 2, agent: -1, sub: -2, orch: -2, evalopt: -2, team: -3, harness: -4 } },
    { t: 'Minutes', why: null, d: { agent: 1, sub: 1, orch: 1, evalopt: 1 } },
    { t: 'Hours to days, across sessions', why: 'the work outlives one context window and one session', d: { call: -3, chain: -1, router: -2, sub: 1, orch: 1, team: 2, harness: 6 } },
  ] },
];

const PRESETS = [
  ['Coding agent', [2, 0, 0, 1, 0, 1]],
  ['Deep research', [2, 2, 2, 2, 1, 1]],
  ['Support triage', [1, 0, 0, 0, 1, 0]],
  ['Big migration', [2, 2, 1, 1, 0, 2]],
];
const DEFAULT = [2, 0, 0, 1, 1, 1];

function score(ans) {
  const sc = Object.fromEntries(ARCH.map((a) => [a.id, 0]));
  const why = Object.fromEntries(ARCH.map((a) => [a.id, []]));
  ans.forEach((oi, qi) => {
    const o = QS[qi].opts[oi];
    for (const [id, v] of Object.entries(o.d)) {
      sc[id] += v;
      if (v > 0 && o.why) why[id].push([v, o.why]);
    }
  });
  const ranked = ARCH.map((a, i) => ({ ...a, s: sc[a.id], order: i, why: why[a.id].sort((x, y) => y[0] - x[0]).map((x) => x[1]) }))
    .sort((a, b) => b.s - a.s || a.order - b.order);
  return ranked;
}

class ArchitecturePicker extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    this.className = 'lab';
    if (!this.id && !document.getElementById('lab')) this.id = 'lab';
    const saved = store.get('picker', null);
    this.ans = Array.isArray(saved) && saved.length === QS.length ? saved : DEFAULT.slice();
    this.render();
    this.update();
  }

  render() {
    this.innerHTML = '';
    this.optBtns = [];
    const qcards = QS.map((q, qi) => {
      const btns = q.opts.map((o, oi) => {
        const b = h('button', { class: 'opt', type: 'button', 'aria-pressed': 'false' }, o.t);
        b.addEventListener('click', () => { this.ans[qi] = oi; this.update(); });
        return b;
      });
      this.optBtns.push(btns);
      return h('div', { class: 'qcard', role: 'group', 'aria-label': q.q }, h('div', { class: 'qq' }, `${qi + 1}. ${q.q}`), h('div', { class: 'opts' }, btns));
    });
    const presets = h('div', { class: 'lab-row', style: { marginBottom: '0.7rem' } },
      h('span', { class: 'lab-section-title', style: { margin: 0 } }, 'Try a preset'),
      ...PRESETS.map(([name, a]) => {
        const b = h('button', { class: 'lbtn', type: 'button' }, name);
        b.addEventListener('click', () => { this.ans = a.slice(); this.update(); });
        return b;
      }));
    this.reco = h('div', { class: 'reco', 'aria-live': 'polite' });
    this.runner = h('p', { class: 'note', style: { marginTop: '0.6rem' } });
    this.scores = h('div', { class: 'score-list' });
    this.append(
      h('div', { class: 'lab-head' },
        h('span', { class: 'lab-badge' }, '⚗ Lab'),
        h('span', { class: 'lab-title' }, 'Architecture picker'),
        h('span', { class: 'lab-sub' }, 'Describe your task. Get the simplest architecture that fits, and what to watch out for.')),
      h('div', { class: 'lab-body' },
        presets,
        h('div', { class: 'lab-grid two' },
          h('div', {}, qcards),
          h('div', {},
            this.reco, this.runner,
            h('div', { class: 'lab-section-title', style: { marginTop: '0.9rem' } }, 'How every option scored'),
            this.scores))),
      h('div', { class: 'lab-foot' }, 'A rule of thumb, not an oracle: it encodes the advice to start with the simplest thing that works and add agents only when the task demands it.'));
  }

  update() {
    store.set('picker', this.ans);
    this.optBtns.forEach((btns, qi) => btns.forEach((b, oi) => b.setAttribute('aria-pressed', String(this.ans[qi] === oi))));
    const ranked = score(this.ans);
    const [best, second] = ranked;
    const why = best.why.slice(0, 3);
    this.reco.innerHTML = '';
    this.reco.append(
      h('div', { class: 'kicker' }, `Recommended · ${best.kind}`),
      h('h4', {}, best.name),
      h('div', { style: { fontSize: '0.86rem' } }, best.desc),
      why.length ? h('div', { class: 'lab-section-title', style: { margin: '0.7rem 0 0' } }, 'Why') : null,
      why.length ? h('ul', {}, why.map((w) => h('li', {}, w[0].toUpperCase() + w.slice(1) + '.'))) : null,
      h('div', { class: 'lab-section-title', style: { margin: '0.6rem 0 0' } }, 'Watch out for'),
      h('ul', {}, best.watch.map((w) => h('li', {}, w + '.'))),
      h('a', { href: url('/' + best.ch), style: { fontSize: '0.82rem', fontWeight: 600 } }, 'Read the chapter →'));
    const close = best.s - second.s <= 1;
    this.runner.innerHTML = '';
    this.runner.append(h('b', {}, close ? 'Close call: ' : 'Runner-up: '), `${second.name}. ${second.desc}`);

    const max = Math.max(...ranked.map((r) => r.s));
    const min = Math.min(...ranked.map((r) => r.s));
    this.scores.innerHTML = '';
    ARCH.forEach((a) => {
      const r = ranked.find((x) => x.id === a.id);
      const pct = max === min ? 100 : ((r.s - min) / (max - min)) * 100;
      this.scores.append(h('div', { class: 'score-item' + (r.id === best.id ? ' best' : '') },
        h('span', {}, a.name),
        h('span', { class: 'sb' }, h('span', { style: { width: Math.max(3, pct) + '%' } })),
        h('span', { style: { textAlign: 'right', fontFamily: 'var(--font-mono)' } }, String(r.s))));
    });
  }
}

customElements.define('architecture-picker', ArchitecturePicker);
