// <swarm-simulator> — workers self-organise around a shared task board backed by
// a dependency graph. Explore scaling limits, claim races and crash recovery.
import { h, s, fmt, rng } from '../lib.js';

const LAYERS = [1, 5, 3, 7, 4, 2, 1];
const WORKER_COLORS = ['--accent', '--blue', '--purple', '--orange', '--pink', '--green', '--cyan', '--yellow'];

function makeDag(seed = 7) {
  const r = rng(seed);
  const tasks = [];
  let id = 0;
  const layerIds = [];
  LAYERS.forEach((count, L) => {
    const ids = [];
    for (let i = 0; i < count; i++) {
      const deps = [];
      if (L > 0) {
        const prev = layerIds[L - 1];
        const k = Math.min(prev.length, 1 + Math.floor(r() * 2.2));
        const pool = [...prev].sort(() => r() - 0.5);
        deps.push(...pool.slice(0, k));
      }
      tasks.push({ id, layer: L, idx: i, deps, dur: 3 + Math.floor(r() * 6) });
      ids.push(id++);
    }
    layerIds.push(ids);
  });
  // make sure every task (except the sink) unblocks something
  for (let L = 0; L < layerIds.length - 1; L++) {
    for (const t of layerIds[L]) {
      if (!tasks.some((x) => x.deps.includes(t))) {
        const next = layerIds[L + 1];
        tasks[next[Math.floor(r() * next.length)]].deps.push(t);
      }
    }
  }
  // critical path (longest duration path)
  const finish = [];
  const prevOnPath = [];
  for (const t of tasks) {
    let best = 0, bp = -1;
    for (const d of t.deps) if (finish[d] > best) { best = finish[d]; bp = d; }
    finish[t.id] = best + t.dur;
    prevOnPath[t.id] = bp;
  }
  const sink = tasks.length - 1;
  const crit = new Set();
  for (let c = sink; c !== -1; c = prevOnPath[c]) crit.add(c);
  const totalWork = tasks.reduce((a, t) => a + t.dur, 0);
  return { tasks, critLen: finish[sink], crit, totalWork };
}

function simulate(dag, opts, seed = 11, record = false) {
  const r = rng(seed);
  const { workers: W, locks, crashes, leases, contention } = opts;
  const st = dag.tasks.map((t) => ({ status: 'blocked', holders: [], done: false, progress: 0 }));
  const ws = Array.from({ length: W }, (_, i) => ({ id: i, task: null, left: 0, claimDelay: 0, crashed: 0 }));
  let tick = 0, busyTicks = 0, dupTicks = 0, conflicts = 0, crashCount = 0, recovered = 0, claims = 0, idleSince = 0;
  const frames = [];
  const readyList = () => dag.tasks.filter((t) => !st[t.id].done && st[t.id].holders.length === 0 && t.deps.every((d) => st[d].done)).map((t) => t.id);
  const snapshot = () => ({ tick, st: st.map((x) => ({ status: x.status, holders: [...x.holders], progress: x.progress })), ws: ws.map((w) => ({ ...w })) });

  while (tick < 400) {
    // update statuses
    for (const t of dag.tasks) {
      const x = st[t.id];
      if (x.done) x.status = 'done';
      else if (x.holders.length) x.status = x.holders.length > 1 ? 'dup' : 'running';
      else x.status = t.deps.every((d) => st[d].done) ? 'ready' : 'blocked';
    }
    if (record) frames.push(snapshot());
    if (st.every((x) => x.done)) break;

    // idle workers claim
    const idle = ws.filter((w) => !w.task && !w.crashed && w.claimDelay <= 0);
    const ready = readyList();
    if (locks) {
      for (const w of idle) {
        const pick = readyList()[0];
        if (pick === undefined) break;
        w.task = pick; w.left = dag.tasks[pick].dur; st[pick].holders.push(w.id); claims++;
        w.claimDelay = contention ? Math.ceil(W / 6) : 0;
      }
    } else {
      // everyone reads the same snapshot of the board, then grabs a top task
      for (const w of idle) {
        if (!ready.length) break;
        const pick = ready[Math.floor(r() * Math.min(2, ready.length))];
        w.task = pick; w.left = dag.tasks[pick].dur; st[pick].holders.push(w.id); claims++;
        w.claimDelay = contention ? Math.ceil(W / 6) : 0;
      }
    }

    // work
    let progressed = false;
    for (const w of ws) {
      if (w.crashed) { w.crashed--; continue; }
      if (w.claimDelay > 0) { w.claimDelay--; if (w.task !== null) busyTicks++; continue; }
      if (w.task === null) continue;
      const t = w.task, x = st[t];
      if (crashes && r() < 0.025) {
        crashCount++;
        w.crashed = 6;
        if (leases) { w.leaseTask = t; w.leaseLeft = 4; }
        else { w.zombie = t; } // claim stays on the board forever
        w.task = null;
        continue;
      }
      busyTicks++;
      if (x.holders.length > 1 && x.holders[0] !== w.id) dupTicks++;
      w.left--;
      x.progress = Math.max(x.progress, 1 - w.left / dag.tasks[t].dur);
      progressed = true;
      if (w.left <= 0) {
        if (x.done) conflicts++; // someone else already finished it: wasted + conflicting result
        x.done = true;
        x.holders = x.holders.filter((id) => id !== w.id);
        w.task = null;
      }
    }
    // leases expire → task returns to the board
    for (const w of ws) {
      if (w.leaseTask !== undefined) {
        w.leaseLeft--;
        if (w.leaseLeft <= 0) {
          const x = st[w.leaseTask];
          x.holders = x.holders.filter((id) => id !== w.id);
          if (!x.done) recovered++;
          delete w.leaseTask;
        }
      }
    }
    // finished tasks free their other duplicate holders
    for (const w of ws) if (w.task !== null && st[w.task].done && st[w.task].holders.length === 0) { /* keeps working on a done task = duplicate */ }

    if (progressed) idleSince = tick; else if (tick - idleSince > 30) break;
    tick++;
  }
  const finished = st.every((x) => x.done);
  return { frames, makespan: tick, finished, busyTicks, dupTicks, conflicts, crashCount, recovered, claims,
    utilization: busyTicks / Math.max(1, W * tick), speedup: dag.totalWork / Math.max(1, tick) };
}

class SwarmSimulator extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    this.className = 'lab';
    if (!this.id && !document.getElementById('lab')) this.id = 'lab';
    this.dag = makeDag();
    this.opts = { workers: 4, locks: true, crashes: false, leases: true, contention: false };
    this.speed = 8;
    this.render();
    this.recompute();
  }

  render() {
    this.innerHTML = '';
    const head = h('div', { class: 'lab-head' },
      h('span', { class: 'lab-badge' }, '⚗ Lab'),
      h('span', { class: 'lab-title' }, 'Swarm simulator'),
      h('span', { class: 'lab-sub' }, `${this.dag.tasks.length} tasks with dependencies on a shared board. Workers claim any unblocked task, with no central scheduler.`));

    const wOut = h('output', {}, String(this.opts.workers));
    const wIn = h('input', { type: 'range', min: 1, max: 16, value: this.opts.workers, 'aria-label': 'Workers' });
    wIn.addEventListener('input', () => { this.opts.workers = +wIn.value; wOut.textContent = wIn.value; this.recompute(); });
    const sw = (key, label, small, checked) => {
      const i = h('input', { type: 'checkbox', checked });
      i.addEventListener('change', () => { this.opts[key] = i.checked; this.recompute(); });
      return h('label', { class: 'switch' }, i, h('span', { class: 'track' }), h('span', { class: 'sw-text' }, h('b', {}, label), h('small', {}, small)));
    };
    this.playBtn = h('button', { class: 'lbtn primary', type: 'button' }, '▶ Run swarm');
    this.playBtn.addEventListener('click', () => this.play());
    const reset = h('button', { class: 'lbtn', type: 'button' }, '↺ Reset');
    reset.addEventListener('click', () => { this.stop(); this.frameIdx = 0; this.paint(); });
    const speedSel = h('select', { class: 'lsel', 'aria-label': 'Speed' }, ...[[4, 'Slow'], [8, 'Normal'], [20, 'Fast']].map(([v, l]) => h('option', { value: v, selected: v === 8 }, l)));
    speedSel.addEventListener('change', () => { this.speed = +speedSel.value; });

    this.dagSvg = s('svg', { class: 'dag-svg', role: 'img', 'aria-label': 'Task dependency graph' });
    this.workersEl = h('div', { class: 'workers' });
    this.metrics = h('div', { class: 'metrics' });
    this.note = h('div', { class: 'note' });
    this.scaleSvg = s('svg', { class: 'scale-svg', viewBox: '0 0 300 170', role: 'img', 'aria-label': 'Speed-up versus number of workers' });
    this.tickEl = h('span', { class: 'pill' });

    this.append(head, h('div', { class: 'lab-body' },
      h('div', { class: 'lab-grid side' },
        h('div', {},
          h('div', { class: 'lab-section-title' }, 'Swarm settings'),
          h('div', { class: 'slider' }, h('label', {}, 'Workers'), wOut, wIn),
          sw('locks', 'Atomic claims (locks)', 'Off: workers race for the same task', true),
          sw('crashes', 'Workers crash sometimes', '2.5% chance per tick while working', false),
          sw('leases', 'Leases on claims', 'A crashed worker\'s claim expires after 4 ticks', true),
          sw('contention', 'Board contention', 'Claiming gets slower as the swarm grows', false),
          h('div', { class: 'lab-row', style: { marginTop: '0.6rem' } }, this.playBtn, reset, speedSel)),
        h('div', {},
          h('div', { class: 'lab-row' }, h('div', { class: 'lab-section-title', style: { margin: 0 } }, 'Task graph (orange = critical path)'), h('span', { class: 'lab-spacer' }), this.tickEl),
          this.dagSvg,
          h('div', { class: 'tokbar-legend' },
            ...[['var(--border-strong)', 'blocked'], ['var(--accent)', 'ready'], ['var(--yellow)', 'in progress'], ['var(--red)', 'duplicate claim'], ['var(--green)', 'done']].map(([c, l]) => h('span', {}, h('span', { class: 'dot', style: { background: c, borderRadius: '50%' } }), l))),
          h('div', { class: 'lab-section-title', style: { marginTop: '0.7rem' } }, 'Workers'),
          this.workersEl)),
      h('div', { class: 'lab-grid two', style: { marginTop: '0.9rem' } },
        h('div', {}, h('div', { class: 'lab-section-title' }, 'Outcome'), this.metrics, h('div', { style: { marginTop: '0.6rem' } }, this.note)),
        h('div', {}, h('div', { class: 'lab-section-title' }, 'Speed-up vs. swarm size (same settings)'), this.scaleSvg))),
      h('div', { class: 'lab-foot' }, 'One tick ≈ one agent step. The graph and crash timings are seeded, so runs are reproducible.'));
  }

  recompute() {
    this.stop();
    this.result = simulate(this.dag, this.opts, 11, true);
    this.frameIdx = 0;
    this.scaling = Array.from({ length: 16 }, (_, i) => simulate(this.dag, { ...this.opts, workers: i + 1 }, 11, false));
    this.paint();
    this.paintMetrics();
    this.paintScale();
  }

  play() {
    if (this.timer) return this.stop();
    if (this.frameIdx >= this.result.frames.length - 1) this.frameIdx = 0;
    this.playBtn.textContent = '❚❚ Pause';
    this.timer = setInterval(() => {
      this.frameIdx++;
      if (this.frameIdx >= this.result.frames.length - 1) { this.frameIdx = this.result.frames.length - 1; this.stop(); }
      this.paint();
    }, 1000 / this.speed);
  }
  stop() { clearInterval(this.timer); this.timer = null; if (this.playBtn) this.playBtn.textContent = '▶ Run swarm'; }

  paint() {
    const f = this.result.frames[Math.min(this.frameIdx, this.result.frames.length - 1)];
    const { tasks, crit } = this.dag;
    const W = 640, H = 250, colW = W / (LAYERS.length + 0.2);
    const pos = (t) => ({ x: colW * (t.layer + 0.6), y: (H / (LAYERS[t.layer] + 1)) * (t.idx + 1) });
    this.dagSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.dagSvg.innerHTML = '';
    for (const t of tasks) for (const d of t.deps) {
      const a = pos(tasks[d]), b = pos(t);
      this.dagSvg.append(s('path', { class: 'dedge' + (crit.has(t.id) && crit.has(d) ? ' crit' : ''), d: `M${a.x + 11},${a.y} C${(a.x + b.x) / 2},${a.y} ${(a.x + b.x) / 2},${b.y} ${b.x - 11},${b.y}` }));
    }
    const fill = { blocked: 'var(--bg-elevated)', ready: 'var(--bg-surface)', running: 'color-mix(in srgb, var(--yellow) 45%, var(--bg-surface))', dup: 'color-mix(in srgb, var(--red) 45%, var(--bg-surface))', done: 'color-mix(in srgb, var(--green) 55%, var(--bg-surface))' };
    const stroke = { blocked: 'var(--border-strong)', ready: 'var(--accent)', running: 'var(--yellow)', dup: 'var(--red)', done: 'var(--green)' };
    for (const t of tasks) {
      const p = pos(t), x = f.st[t.id];
      this.dagSvg.append(s('g', { class: 'dnode' },
        s('circle', { cx: p.x, cy: p.y, r: 11, style: `fill:${fill[x.status]};stroke:${stroke[x.status]}` }),
        s('text', { x: p.x, y: p.y }, String(t.id + 1)),
        s('title', {}, `Task ${t.id + 1} · ${t.dur} ticks · ${x.status}${t.deps.length ? ' · needs ' + t.deps.map((d) => d + 1).join(', ') : ''}`)));
    }
    this.tickEl.textContent = `tick ${f.tick}${this.frameIdx >= this.result.frames.length - 1 ? (this.result.finished ? ' · done' : ' · stuck') : ''}`;

    this.workersEl.innerHTML = '';
    f.ws.forEach((w, i) => {
      const color = `var(${WORKER_COLORS[i % WORKER_COLORS.length]})`;
      const task = w.task;
      const dup = task !== null && f.st[task].holders.length > 1;
      const prog = task !== null ? 1 - w.left / tasks[task].dur : 0;
      this.workersEl.append(h('div', { class: 'worker' + (dup ? ' dup' : '') + (w.crashed ? ' crashed' : ''), style: { '--wc': color } },
        h('div', { class: 'wn' }, h('span', { style: { color } }, `W${i + 1}`), h('span', { class: 'wt' }, w.crashed ? 'crashed' : task !== null ? `task ${task + 1}` : 'idle')),
        h('div', { class: 'wp' }, h('span', { style: { width: prog * 100 + '%' } }))));
    });
  }

  paintMetrics() {
    const r = this.result, d = this.dag, W = this.opts.workers;
    const m = (label, value, cls = '') => h('div', { class: 'metric ' + cls }, h('div', { class: 'mv' }, value), h('div', { class: 'ml' }, label));
    const tokens = (r.busyTicks * 1500) + r.claims * 400 + (W > 1 ? r.makespan * W * 60 : 0);
    this.metrics.innerHTML = '';
    this.metrics.append(
      m('Finished in', r.finished ? `${r.makespan} ticks` : 'Stuck', r.finished ? '' : 'bad'),
      m('Lower bound', `${d.critLen} ticks`),
      m('Speed-up', r.finished ? r.speedup.toFixed(1) + '×' : '—'),
      m('Utilisation', fmt.pct(r.utilization), r.utilization < 0.5 ? 'warn' : 'good'),
      m('Wasted (dup) ticks', String(r.dupTicks), r.dupTicks ? 'bad' : 'good'),
      m('Est. tokens', fmt.k(tokens)),
    );
    const ceiling = d.totalWork / d.critLen;
    let msg;
    if (!r.finished) msg = ['bad', '<b>The swarm is stuck.</b> A worker crashed while holding a claim and, without leases, the task stays “in progress” forever. Every task that depends on it is blocked. Turn on <b>leases</b>.'];
    else if (r.dupTicks > 0) msg = ['bad', `<b>${r.dupTicks} ticks of duplicated work${r.conflicts ? ` and ${r.conflicts} conflicting results` : ''}.</b> Without atomic claims, workers reading the same board grab the same task. Real swarms see this as duplicate PRs and clobbered files.`];
    else if (W > ceiling) msg = ['warn', `<b>Past the ceiling.</b> The critical path is ${d.critLen} ticks, so no swarm can beat a ${ceiling.toFixed(1)}× speed-up. Extra workers just sit idle (utilisation ${fmt.pct(r.utilization)}) while costing tokens.`];
    else if (r.crashCount) msg = ['good', `<b>${r.crashCount} crash${r.crashCount > 1 ? 'es' : ''}, ${r.recovered} recovered.</b> Leases put abandoned tasks back on the board, so the swarm healed itself.`];
    else msg = ['good', `<b>Healthy swarm.</b> ${W} worker${W > 1 ? 's' : ''} self-organised around the board with no central scheduler. Try more workers to find where scaling stops.`];
    this.note.className = 'note ' + msg[0];
    this.note.innerHTML = msg[1];
  }

  paintScale() {
    const W = 300, H = 170, pad = { l: 28, r: 10, t: 10, b: 24 };
    const d = this.dag;
    const ceiling = d.totalWork / d.critLen;
    const maxY = Math.max(8, ceiling + 1);
    const x = (n) => pad.l + ((n - 1) / 15) * (W - pad.l - pad.r);
    const y = (v) => H - pad.b - (v / maxY) * (H - pad.t - pad.b);
    this.scaleSvg.innerHTML = '';
    this.scaleSvg.append(
      s('line', { class: 'axis', x1: pad.l, y1: H - pad.b, x2: W - pad.r, y2: H - pad.b }),
      s('line', { class: 'axis', x1: pad.l, y1: pad.t, x2: pad.l, y2: H - pad.b }),
      s('path', { class: 'ideal', d: `M${x(1)},${y(1)} L${x(Math.min(16, maxY))},${y(Math.min(16, maxY))}` }),
      s('line', { class: 'cap', x1: pad.l, y1: y(ceiling), x2: W - pad.r, y2: y(ceiling) }),
      s('text', { x: W - pad.r, y: y(ceiling) - 4, 'text-anchor': 'end' }, `ceiling ${ceiling.toFixed(1)}× (critical path)`),
      s('text', { x: x(1), y: H - 8 }, '1'), s('text', { x: x(8), y: H - 8, 'text-anchor': 'middle' }, '8 workers'), s('text', { x: x(16), y: H - 8, 'text-anchor': 'end' }, '16'),
      s('text', { x: 4, y: y(maxY) + 8 }, maxY.toFixed(0) + '×'), s('text', { x: 4, y: y(1) }, '1×'),
    );
    const pts = this.scaling.map((r, i) => (r.finished ? `${x(i + 1)},${y(r.speedup)}` : null)).filter(Boolean);
    if (pts.length) this.scaleSvg.append(s('polyline', { class: 'real', points: pts.join(' ') }));
    const cur = this.scaling[this.opts.workers - 1];
    if (cur.finished) this.scaleSvg.append(s('circle', { class: 'cur', cx: x(this.opts.workers), cy: y(cur.speedup), r: 4.5 }));
    this.scaleSvg.append(s('text', { x: x(3), y: y(Math.min(3, maxY)) - 6 }, 'ideal'));
  }
}

customElements.define('swarm-simulator', SwarmSimulator);
