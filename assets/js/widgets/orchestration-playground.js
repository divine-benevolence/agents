// <orchestration-playground> — run one research task through seven multi-agent
// topologies; compare wall-clock time, tokens, peak context and robustness.
import { h, s, fmt, reducedMotion } from '../lib.js';

// Illustrative cost model. Tokens counted are new input + output; re-reading a
// context an agent already has is treated as free (prompt caching).
const D = 40;          // seconds of agent work per research subtask
const T = 35000;       // new tokens (tool results + reasoning) to research one subtask
const BOOT = 10000;    // every agent: system prompt + tool definitions
const BRIEF = 1000;    // a delegation brief from a lead or manager
const ORIENT = 14000;  // a fresh agent re-reading shared background the others already have
const KEEP = 0.6;      // share of research still in context after old tool results are cleared
const SUM = 2000;      // a worker's condensed summary
const MSG = 1500;      // claims and peer messages per task in a team
const PRICE = 4 / 1e6; // illustrative blended $/token

const TOPOS = {
  single: {
    name: 'Single agent', short: 'Single',
    blurb: 'One agent with all the tools does every subtask in one growing context.',
    pros: ['Simplest to build and debug', 'Full shared context: no hand-off loss', 'Fewest tokens: set-up is paid once'],
    cons: ['Strictly sequential: slow on broad tasks', 'Context grows with every subtask: rot, then overflow', 'One failure stalls everything'],
    use: 'Most tasks. Start here and only move on when you hit a real limit.',
  },
  pipeline: {
    name: 'Sequential pipeline', short: 'Pipeline',
    blurb: 'Fixed specialist stages: Researcher → Analyst → Writer → Editor.',
    pros: ['Predictable, easy to test each stage', 'Each stage has a small, focused context'],
    cons: ['No parallelism', 'A failed stage blocks everything downstream', 'Rigid: cannot adapt the plan'],
    use: 'Well-understood processes with stable stages (content pipelines, ETL-like flows).',
  },
  orchestrator: {
    name: 'Orchestrator-workers', short: 'Orchestrator',
    blurb: 'A lead agent plans, fans out parallel workers with briefs, then synthesises.',
    pros: ['Parallel: wall-clock ≈ one subtask', 'Each worker has a clean, isolated context', 'Lead can retry or re-plan around failures'],
    cons: ['More tokens: every worker pays its own set-up', 'Lead is a bottleneck and single point of failure', 'Quality depends on the delegation briefs'],
    use: 'Broad, parallelisable work: research, audits, multi-file analysis.',
  },
  hierarchical: {
    name: 'Hierarchical', short: 'Hierarchy',
    blurb: 'A lead delegates to two managers, each running its own team of workers.',
    pros: ['Scales to very large tasks', 'Failures handled locally by managers'],
    cons: ['Extra latency at every level', 'Telephone-game loss through two summaries', 'More tokens than a flat orchestrator'],
    use: 'Very large tasks that naturally split into sub-projects.',
  },
  swarm: {
    name: 'Handoff network (swarm)', short: 'Handoffs',
    blurb: 'No central planner: each agent does its part and hands the whole conversation to the next.',
    pros: ['Decentralised, easy to add specialists', 'Great for routing conversations to the right expert'],
    cons: ['Sequential: no speed-up for research', 'Each hand-off re-reads the whole history at full price', 'Hard to know who is in charge when things fail'],
    use: 'Customer-facing conversations that move between specialists (triage → billing → refunds).',
  },
  debate: {
    name: 'Debate / jury', short: 'Debate',
    blurb: 'Three agents solve independently, debate for two rounds, and a judge decides.',
    pros: ['Independent attempts catch individual mistakes', 'Good for contested, judgement-heavy questions'],
    cons: ['Roughly double the tokens for one answer', 'Same-model agents share blind spots (correlated errors)'],
    use: 'High-stakes judgement calls where a second and third opinion are worth paying for.',
  },
  team: {
    name: 'Peer team (shared task list)', short: 'Peer team',
    blurb: 'A lead writes a task list; four teammates claim tasks, message each other, and finish in parallel.',
    pros: ['Parallel with only a light-touch lead', 'Self-organising: idle teammates claim the next task', 'Leases recover crashed work automatically'],
    cons: ['Coordination messages add tokens', 'Needs atomic claims, or two agents do the same task', 'Throughput capped by team size'],
    use: 'Large backlogs of independent tasks: migrations, test-writing, multi-module features.',
  },
};

function build(topo, n, fail) {
  const iv = []; // {agent, start, end, label, kind, tokens}
  const agents = [];
  const edges = [];
  let msgs = 0, peak = 0;
  const notes = [];
  const add = (agent, start, dur, label, kind, tokens = 0) => { iv.push({ agent, start, end: start + dur, label, kind, tokens }); return start + dur; };
  const failIdx = Math.min(1, n - 1);
  const WORKER = BOOT + BRIEF + ORIENT + T + SUM; // one fresh worker doing one subtask
  const workerPeak = BOOT + BRIEF + ORIENT + KEEP * T;

  if (topo === 'single') {
    agents.push({ id: 'A', label: 'Agent' });
    let t = 0, ctx = BOOT;
    for (let i = 0; i < n; i++) {
      if (fail && i === failIdx) { t = add('A', t, D * 0.6, `t${i + 1} ✕`, 'fail', T * 0.6); notes.push('The agent hit an error mid-subtask and retried it, still sequentially.'); }
      t = add('A', t, D, `t${i + 1}`, 'work', T + (i === 0 ? BOOT : 0));
      ctx += KEEP * T;
    }
    add('A', t, 25 + n, 'write', 'synth', 5000);
    peak = ctx + 5000;
    if (peak > 200000) notes.push(`Peak context ${fmt.k(peak)} is past a 200k window: it needs compaction, and quality suffers from context rot well before that.`);
  }

  if (topo === 'pipeline') {
    const st = [['R', 'Researcher'], ['An', 'Analyst'], ['W', 'Writer'], ['E', 'Editor']];
    st.forEach(([id, label]) => agents.push({ id, label }));
    edges.push(['R', 'An'], ['An', 'W'], ['W', 'E']);
    let t = 0, ctx = BOOT;
    for (let i = 0; i < n; i++) {
      if (fail && i === failIdx) { t = add('R', t, D * 0.6, `t${i + 1} ✕`, 'fail', T * 0.6); notes.push('The Researcher stage failed and was retried. Every downstream stage waited.'); }
      t = add('R', t, D * 0.85, `t${i + 1}`, 'work', T + (i === 0 ? BOOT : 0));
      ctx += KEEP * T;
    }
    peak = ctx;
    const notesTok = n * 3000;
    t = add('An', t + 2, 30, 'analyse', 'synth', BOOT + notesTok + 6000);
    t = add('W', t + 2, 30, 'draft', 'synth', BOOT + 6000 + 8000);
    add('E', t + 2, 20, 'edit', 'synth', BOOT + 8000 + 3000);
    msgs = 3;
  }

  if (topo === 'orchestrator') {
    agents.push({ id: 'L', label: 'Lead' });
    let t = add('L', 0, 15, 'plan', 'plan', BOOT + 4000);
    let end = t;
    for (let i = 0; i < n; i++) {
      const id = 'W' + (i + 1);
      agents.push({ id, label: `Worker ${i + 1}` });
      edges.push(['L', id]);
      let wt = t + 1 + i * 0.4;
      if (fail && i === failIdx) {
        wt = add(id, wt, D, 'timeout ✕', 'fail', BOOT + BRIEF + ORIENT + T * 0.8);
        wt = add(id, wt, 8, 'respawn', 'wait');
        notes.push('Worker 2 timed out. The lead noticed and respawned it, so the whole fan-in waited for this straggler.');
      }
      wt = add(id, wt, D, `t${i + 1}`, 'work', WORKER);
      end = Math.max(end, wt);
    }
    add('L', end + 1, 25 + n, 'synthesise', 'synth', n * SUM + 5000);
    peak = Math.max(workerPeak, BOOT + 4000 + n * SUM + 5000);
    msgs = 2 * n;
    notes.push(`Each worker re-reads ~${fmt.k(ORIENT)} of shared background the lead already had. That duplication is where the extra tokens go.`);
  }

  if (topo === 'hierarchical') {
    agents.push({ id: 'L', label: 'Lead' }, { id: 'M1', label: 'Manager A' }, { id: 'M2', label: 'Manager B' });
    edges.push(['L', 'M1'], ['L', 'M2']);
    const t = add('L', 0, 15, 'plan', 'plan', BOOT + 3000);
    const half = Math.ceil(n / 2);
    const mEnd = { M1: 0, M2: 0 };
    ['M1', 'M2'].forEach((m, mi) => {
      const mt = add(m, t + 1, 10, 'plan', 'plan', BOOT + BRIEF + 3000);
      let end = mt;
      const count = mi === 0 ? half : n - half;
      for (let j = 0; j < count; j++) {
        const idx = mi * half + j;
        const id = 'W' + (idx + 1);
        agents.push({ id, label: `Worker ${idx + 1}` });
        edges.push([m, id]);
        let wt = mt + 1 + j * 0.4;
        if (fail && idx === failIdx) { wt = add(id, wt, D * 0.6, 'error ✕', 'fail', BOOT + BRIEF + ORIENT + T * 0.6); notes.push('A worker failed; its manager retried it locally without involving the lead.'); }
        wt = add(id, wt, D, `t${idx + 1}`, 'work', WORKER);
        end = Math.max(end, wt);
      }
      mEnd[m] = add(m, end + 1, 15, 'summarise', 'synth', count * SUM + 3000);
    });
    add('L', Math.max(mEnd.M1, mEnd.M2) + 1, 25 + n, 'synthesise', 'synth', 2 * 3000 + 5000);
    peak = Math.max(workerPeak, BOOT + BRIEF + 3000 + half * SUM + 3000);
    msgs = 2 * n + 4;
    notes.push('Detail passes through two summaries (worker → manager → lead): the telephone-game effect.');
  }

  if (topo === 'swarm') {
    agents.push({ id: 'Tr', label: 'Triage' });
    let conv = 3000;
    let t = add('Tr', 0, 8, 'route', 'plan', BOOT + conv);
    let prev = 'Tr';
    for (let i = 0; i < n; i++) {
      const id = 'S' + (i + 1);
      agents.push({ id, label: `Specialist ${i + 1}` });
      edges.push([prev, id]);
      if (fail && i === failIdx) { t = add(id, t + 2, D * 0.5, 'stuck ✕', 'fail', BOOT + conv + T * 0.5); t = add('Tr', t, 10, 're-route', 'plan', BOOT + conv); notes.push('A specialist got stuck. With no orchestrator, control went back to triage to re-route.'); }
      t = add(id, t + 3, D, `t${i + 1}`, 'work', BOOT + conv + T);
      peak = Math.max(peak, BOOT + conv + KEEP * T);
      conv += 0.5 * T;
      prev = id;
    }
    add(prev, t, 20, 'answer', 'synth', 5000);
    msgs = n;
    notes.push('Every hand-off passes the whole conversation to an agent with a different system prompt, so it is re-read at full price: no cache hit.');
  }

  if (topo === 'debate') {
    ['A', 'B', 'C'].forEach((id) => agents.push({ id, label: `Debater ${id}` }));
    agents.push({ id: 'J', label: 'Judge' });
    edges.push(['A', 'B'], ['B', 'C'], ['C', 'A'], ['A', 'J'], ['B', 'J'], ['C', 'J']);
    let end = 0;
    ['A', 'B', 'C'].forEach((id, k) => {
      let t = 0, ctx = BOOT;
      for (let i = 0; i < n; i++) {
        if (fail && k === 1 && i === failIdx) { t = add(id, t, D * 0.3, `t${i + 1} ✕`, 'fail', T * 0.3); }
        t = add(id, t, D * 0.5, `t${i + 1}`, 'work', T * 0.5 + (i === 0 ? BOOT : 0));
        ctx += KEEP * T * 0.5;
      }
      peak = Math.max(peak, ctx + 2 * 9000);
      end = Math.max(end, t);
    });
    let t = end;
    for (let r = 1; r <= 2; r++) { ['A', 'B', 'C'].forEach((id) => add(id, t + 1, 10, `round ${r}`, 'synth', 2 * 3000 + 3000)); t += 11; }
    add('J', t + 1, 15, 'verdict', 'synth', BOOT + 3 * 3000 + 18000 + 3000);
    msgs = 12;
    if (fail) notes.push('Debater B failed one subtask and redid it; the debate waited for B.');
    notes.push('Three independent attempts reduce random mistakes, but agents on the same model tend to share blind spots.');
  }

  if (topo === 'team') {
    const K = Math.min(4, n);
    agents.push({ id: 'L', label: 'Lead' });
    for (let k = 0; k < K; k++) { agents.push({ id: 'T' + (k + 1), label: `Teammate ${k + 1}` }); edges.push(['L', 'T' + (k + 1)]); }
    for (let k = 0; k < K - 1; k++) edges.push(['T' + (k + 1), 'T' + (k + 2)]);
    const t0 = add('L', 0, 12, 'task list', 'plan', BOOT + 4000);
    const free = Array.from({ length: K }, (_, k) => t0 + 1 + k * 0.5);
    const ctx = Array(K).fill(0); // 0 = not started yet
    const queue = Array.from({ length: n }, (_, i) => i);
    let failed = false;
    while (queue.length) {
      const i = queue.shift();
      const k = free.indexOf(Math.min(...free));
      const id = 'T' + (k + 1);
      const setup = ctx[k] ? 0 : BOOT + ORIENT; // a teammate orients once, then keeps its context
      if (!ctx[k]) ctx[k] = BOOT + ORIENT;
      let t = free[k] + 2; // claim latency
      if (fail && i === failIdx && !failed) {
        failed = true;
        t = add(id, t, D * 0.5, `t${i + 1} ✕`, 'fail', setup + T * 0.5);
        t = add(id, t, 20, 'lease…', 'wait');
        notes.push('A teammate crashed mid-task. Its lease expired after 20s and the task went back on the board for someone to claim.');
        free[k] = t;
        ctx[k] = 0; // crashed: a replacement starts fresh
        queue.push(i);
        continue;
      }
      free[k] = add(id, t, D, `t${i + 1}`, 'work', setup + T + MSG);
      ctx[k] += KEEP * T;
      peak = Math.max(peak, ctx[k]);
      msgs += 2;
    }
    add('L', Math.max(...free) + 1, 25 + n, 'synthesise', 'synth', n * SUM + 5000);
    peak = Math.max(peak, BOOT + 4000 + n * SUM + 5000);
    notes.push('Teammates keep their context between tasks, so each one pays the set-up cost once, not once per task.');
  }

  const makespan = Math.max(...iv.map((x) => x.end));
  const tokens = iv.reduce((a, x) => a + (x.tokens || 0), 0);
  const work = iv.filter((x) => x.kind !== 'wait').reduce((a, x) => a + (x.end - x.start), 0);
  return { agents, edges, iv, makespan, tokens, peak, msgs, parallelism: work / makespan, notes };
}

function layout(topo, agents) {
  const W = 640, H = 230, pos = {};
  const row = (ids, y) => ids.forEach((id, i) => { pos[id] = { x: ((i + 1) * W) / (ids.length + 1), y }; });
  const ids = agents.map((a) => a.id);
  if (topo === 'single') row(ids, H / 2);
  else if (topo === 'pipeline' || topo === 'swarm') {
    if (ids.length <= 7) row(ids, H / 2);
    else { row(ids.slice(0, Math.ceil(ids.length / 2)), H * 0.3); row(ids.slice(Math.ceil(ids.length / 2)), H * 0.72); }
  } else if (topo === 'orchestrator' || topo === 'team') { row([ids[0]], 38); row(ids.slice(1), 175); }
  else if (topo === 'hierarchical') { row(['L'], 30); row(['M1', 'M2'], 105); row(ids.filter((x) => x.startsWith('W')), 190); }
  else if (topo === 'debate') { pos.A = { x: 160, y: 60 }; pos.B = { x: 320, y: 40 }; pos.C = { x: 480, y: 60 }; pos.J = { x: 320, y: 180 }; }
  return { W, H, pos };
}

class OrchestrationPlayground extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    this.className = 'lab';
    if (!this.id && !document.getElementById('lab')) this.id = 'lab';
    this.topo = this.getAttribute('topology') || 'orchestrator';
    this.n = 6;
    this.fail = false;
    this.cursor = null;
    this.render();
    this.update();
  }

  render() {
    this.innerHTML = '';
    const head = h('div', { class: 'lab-head' },
      h('span', { class: 'lab-badge' }, '⚗ Lab'),
      h('span', { class: 'lab-title' }, 'Orchestration playground'),
      h('span', { class: 'lab-sub' }, 'Task: “Research and compare N battery chemistries, then write a report.” Same task, seven architectures.'));

    this.seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Topology' });
    for (const [k, v] of Object.entries(TOPOS)) {
      const b = h('button', { type: 'button', 'aria-pressed': String(k === this.topo) }, v.short);
      b.addEventListener('click', () => { this.topo = k; this.cursor = null; this.update(); });
      this.seg.append(b);
    }
    const nOut = h('output', {}, String(this.n));
    const nIn = h('input', { type: 'range', min: 2, max: 12, value: this.n, 'aria-label': 'Number of subtasks' });
    nIn.addEventListener('input', () => { this.n = +nIn.value; nOut.textContent = nIn.value; this.cursor = null; this.update(); });
    const failIn = h('input', { type: 'checkbox' });
    failIn.addEventListener('change', () => { this.fail = failIn.checked; this.cursor = null; this.update(); });
    this.runBtn = h('button', { class: 'lbtn primary', type: 'button' }, '▶ Run');
    this.runBtn.addEventListener('click', () => this.run());

    this.svg = s('svg', { class: 'topo-svg', viewBox: '0 0 640 230', role: 'img' });
    this.gantt = h('div', { class: 'gantt' });
    this.metrics = h('div', { class: 'metrics three' });
    this.desc = h('div', {});
    this.table = h('div', { style: { overflowX: 'auto' } });

    this.append(head, h('div', { class: 'lab-body' },
      h('div', { class: 'lab-row' }, this.seg),
      h('div', { class: 'lab-row' },
        h('div', { class: 'slider', style: { minWidth: '220px', marginBottom: 0 } }, h('label', {}, 'Subtasks (N)'), nOut, nIn),
        h('label', { class: 'switch' }, failIn, h('span', { class: 'track' }), h('span', { class: 'sw-text' }, h('b', {}, 'Inject a failure'), h('small', {}, 'Worker 2 times out or crashes'))),
        h('span', { class: 'lab-spacer' }), this.runBtn),
      h('div', { class: 'lab-grid two', style: { marginTop: '0.8rem' } },
        h('div', {}, h('div', { class: 'lab-section-title' }, 'Topology'), this.svg),
        h('div', {}, h('div', { class: 'lab-section-title' }, 'Results'), this.metrics, h('div', { style: { marginTop: '0.6rem' } }, this.desc))),
      h('div', { style: { marginTop: '0.9rem' } }, h('div', { class: 'lab-section-title' }, 'Timeline: who is busy when'), this.gantt),
      h('div', { style: { marginTop: '0.9rem' } }, h('div', { class: 'lab-section-title' }, 'Compare all seven (click a row)'), this.table)),
      h('div', { class: 'lab-foot' }, `Illustrative model: a subtask takes ${D}s and ~${fmt.k(T)} new tokens. Each agent pays ~${fmt.k(BOOT)} for its prompt and tools, and a fresh worker re-reads ~${fmt.k(ORIENT)} of background. Cached re-reads count as free. Real numbers vary; the shapes hold.`));
  }

  async run() {
    if (this.running) return;
    this.running = true;
    this.runBtn.disabled = true;
    const r = build(this.topo, this.n, this.fail);
    const dur = reducedMotion() ? 1 : 3500;
    const t0 = performance.now();
    await new Promise((resolve) => {
      const frame = (now) => {
        const f = Math.min(1, (now - t0) / dur);
        this.cursor = f * r.makespan;
        this.paint(r);
        if (f < 1) requestAnimationFrame(frame); else resolve();
      };
      requestAnimationFrame(frame);
    });
    this.running = false;
    this.runBtn.disabled = false;
  }

  update() {
    [...this.seg.children].forEach((b, i) => b.setAttribute('aria-pressed', String(Object.keys(TOPOS)[i] === this.topo)));
    const r = build(this.topo, this.n, this.fail);
    this.paint(r);

    const m = (label, value, cls = '') => h('div', { class: 'metric ' + cls }, h('div', { class: 'mv' }, value), h('div', { class: 'ml' }, label));
    this.metrics.innerHTML = '';
    this.metrics.append(
      m('Wall-clock', fmt.secs(r.makespan)),
      m('Total tokens', fmt.k(r.tokens)),
      m('Est. cost', fmt.usd(r.tokens * PRICE)),
      m('Peak context', fmt.k(r.peak), r.peak > 200000 ? 'bad' : r.peak > 100000 ? 'warn' : 'good'),
      m('Parallelism', r.parallelism.toFixed(1) + '×'),
      m('Agents · msgs', `${r.agents.length} · ${r.msgs}`),
    );
    const info = TOPOS[this.topo];
    this.desc.innerHTML = '';
    this.desc.append(
      h('div', { class: 'note' + (r.notes.length && this.fail ? ' warn' : '') }, h('b', {}, info.name + '. '), info.blurb, ...r.notes.map((n) => [h('br'), '→ ', n])),
      h('div', { class: 'pros-cons', style: { marginTop: '0.6rem' } },
        h('div', {}, h('div', { class: 'lab-section-title' }, 'Strengths'), h('ul', {}, info.pros.map((p) => h('li', {}, p)))),
        h('div', {}, h('div', { class: 'lab-section-title' }, 'Risks'), h('ul', {}, info.cons.map((p) => h('li', {}, p))))),
      h('p', { class: 'muted', style: { marginTop: '0.5rem', fontSize: '0.8rem' } }, h('b', {}, 'Use when: '), info.use));

    // compare table
    const rows = Object.keys(TOPOS).map((k) => [k, build(k, this.n, this.fail)]);
    const maxT = Math.max(...rows.map(([, x]) => x.makespan));
    const maxK = Math.max(...rows.map(([, x]) => x.tokens));
    const tbl = h('table', { class: 'compare-table' },
      h('thead', {}, h('tr', {}, ['Architecture', 'Wall-clock', 'Tokens', 'Peak ctx', 'Agents'].map((x) => h('th', {}, x)))),
      h('tbody', {}, rows.map(([k, x]) => {
        const tr = h('tr', { class: k === this.topo ? 'sel' : '' },
          h('td', {}, TOPOS[k].name),
          h('td', {}, h('span', { class: 'bar-mini', style: { width: (x.makespan / maxT) * 70 + 'px', background: 'var(--blue)' } }), fmt.secs(x.makespan)),
          h('td', {}, h('span', { class: 'bar-mini', style: { width: (x.tokens / maxK) * 70 + 'px', background: 'var(--purple)' } }), fmt.k(x.tokens)),
          h('td', { style: { color: x.peak > 200000 ? 'var(--red)' : '' } }, fmt.k(x.peak)),
          h('td', {}, String(x.agents.length)));
        tr.addEventListener('click', () => { this.topo = k; this.cursor = null; this.update(); });
        return tr;
      })));
    this.table.innerHTML = '';
    this.table.append(tbl);
  }

  paint(r) {
    const { W, H, pos } = layout(this.topo, r.agents);
    const t = this.cursor;
    const busy = new Map();
    for (const x of r.iv) if (t !== null && t >= x.start && t < x.end) busy.set(x.agent, x.kind);
    const finished = new Set(r.agents.filter((a) => t !== null && r.iv.filter((x) => x.agent === a.id).every((x) => t >= x.end)).map((a) => a.id));

    this.svg.innerHTML = '';
    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.svg.setAttribute('aria-label', `${TOPOS[this.topo].name} with ${r.agents.length} agents`);
    for (const [a, b] of r.edges) {
      if (!pos[a] || !pos[b]) continue;
      const hot = busy.has(a) && busy.has(b) || (busy.has(b) && (this.topo !== 'debate'));
      this.svg.append(s('line', { class: 'edge' + (hot ? ' hot' : ''), x1: pos[a].x, y1: pos[a].y, x2: pos[b].x, y2: pos[b].y }));
    }
    const nodeW = r.agents.length > 9 ? 46 : 78;
    for (const a of r.agents) {
      const p = pos[a.id];
      if (!p) continue;
      const kind = busy.get(a.id);
      const label = r.agents.length > 9 && a.label.startsWith('Worker') ? 'W' + a.label.split(' ')[1] : r.agents.length > 9 && a.label.startsWith('Specialist') ? 'S' + a.label.split(' ')[1] : a.label;
      const g = s('g', { class: 'node' + (kind === 'fail' ? ' failed' : kind ? ' busy' : finished.has(a.id) ? ' done' : ''), style: `--nc: var(${kind === 'synth' ? '--purple' : kind === 'plan' ? '--blue' : '--accent'})` },
        s('rect', { x: p.x - nodeW / 2, y: p.y - 15, width: nodeW, height: 30 }),
        s('text', { x: p.x, y: p.y }, label));
      this.svg.append(g);
    }

    // gantt
    this.gantt.innerHTML = '';
    const total = r.makespan * 1.02;
    const kindVar = { work: 'var(--accent)', plan: 'var(--blue)', synth: 'var(--purple)' };
    const shown = r.agents.length > 10 ? r.agents.slice(0, 10) : r.agents;
    for (const a of shown) {
      const track = h('div', { class: 'gt' });
      for (const x of r.iv.filter((y) => y.agent === a.id)) {
        track.append(h('span', { class: 'gantt-bar' + (x.kind === 'fail' ? ' fail' : x.kind === 'wait' ? ' wait' : ''), style: { left: (x.start / total) * 100 + '%', width: Math.max(0.6, ((x.end - x.start) / total) * 100) + '%', '--k': kindVar[x.kind] || 'var(--accent)' }, title: `${a.label}: ${x.label} (${fmt.secs(x.end - x.start)})` }));
      }
      this.gantt.append(h('div', { class: 'gantt-row' }, h('span', { class: 'gl' }, a.label), track));
    }
    if (r.agents.length > shown.length) this.gantt.append(h('div', { class: 'muted', style: { fontSize: '0.7rem', paddingLeft: '104px' } }, `+ ${r.agents.length - shown.length} more agents with the same pattern`));
    this.gantt.append(h('div', { class: 'gantt-row', style: { height: '16px' } }, h('span', { class: 'gl muted' }, ''), h('div', { class: 'tokbar-scale', style: { margin: 0 } }, h('span', {}, '0s'), h('span', {}, fmt.secs(r.makespan / 2)), h('span', {}, fmt.secs(r.makespan)))));
    if (t !== null) {
      const left = `calc(96px + 0.5rem + 0.6rem + (100% - 96px - 0.5rem - 1.2rem) * ${t / total})`;
      this.gantt.append(h('span', { class: 'gantt-cursor', style: { left } }));
    }
  }
}

customElements.define('orchestration-playground', OrchestrationPlayground);
