// <eval-lab> — pass@k vs pass^k. The same agent looks brilliant or unreliable
// depending on which question you ask of repeated runs.
import { h, s, fmt, rng } from '../lib.js';

const N_TASKS = 16;
const K_MAX = 20;

class EvalLab extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    this.className = 'lab';
    if (!this.id && !document.getElementById('lab')) this.id = 'lab';
    this.p = 0.75;
    this.k = 5;
    this.vary = false;
    this.seed = 3;
    this.render();
    this.sample();
    this.update();
  }

  // Per-task success rates. "Varied" keeps the mean near p but makes some tasks easy and some hard.
  taskRates() {
    return Array.from({ length: N_TASKS }, (_, i) => {
      if (!this.vary) return this.p;
      const off = (((i % 4) - 1.5) / 1.5) * 0.24;
      return Math.min(0.99, Math.max(0.02, this.p + off));
    });
  }

  // Pre-draw K_MAX uniform numbers per task, so moving k reveals more runs instead of reshuffling.
  sample() {
    const r = rng(this.seed);
    this.draws = Array.from({ length: N_TASKS }, () => Array.from({ length: K_MAX }, () => r()));
  }

  render() {
    this.innerHTML = '';
    const slider = (label, min, max, step, get, set, show) => {
      const out = h('output', {});
      const inp = h('input', { type: 'range', min, max, step, value: get(), 'aria-label': label });
      inp.addEventListener('input', () => { set(+inp.value); this.update(); });
      const row = h('div', { class: 'slider' }, h('label', {}, label), out, inp);
      return { row, inp, paint: () => { out.textContent = show(get()); } };
    };
    this.sP = slider('Success rate of one run (p)', 0.05, 0.99, 0.01, () => this.p, (v) => { this.p = v; }, (v) => fmt.pct(v));
    this.sK = slider('Runs per task (k)', 1, K_MAX, 1, () => this.k, (v) => { this.k = v; }, (v) => String(v));
    const vary = h('input', { type: 'checkbox' });
    vary.addEventListener('change', () => { this.vary = vary.checked; this.update(); });
    const resample = h('button', { class: 'lbtn', type: 'button' }, '↻ New sample');
    resample.addEventListener('click', () => { this.seed += 1; this.sample(); this.update(); });

    this.chart = s('svg', { class: 'eval-svg', viewBox: '0 0 380 230', role: 'img' });
    // Pointing at the chart scrubs k, so the dashed line works as a crosshair.
    const scrub = (e) => {
      const pt = this.chart.createSVGPoint();
      pt.x = e.clientX; pt.y = e.clientY;
      const x = pt.matrixTransform(this.chart.getScreenCTM().inverse()).x;
      const k = Math.min(K_MAX, Math.max(1, Math.round(1 + ((x - 36) / (380 - 36 - 14)) * (K_MAX - 1))));
      if (k !== this.k) { this.k = k; this.sK.inp.value = k; this.update(); }
    };
    this.chart.addEventListener('pointermove', scrub);
    this.chart.addEventListener('pointerdown', scrub);
    this.metrics = h('div', { class: 'metrics three' });
    this.note = h('div', { class: 'note', style: { marginTop: '0.7rem' } });
    this.grid = h('div', { class: 'runs' });
    this.obs = h('div', { class: 'runs-obs' });

    this.append(
      h('div', { class: 'lab-head' },
        h('span', { class: 'lab-badge' }, '⚗ Lab'),
        h('span', { class: 'lab-title' }, 'pass@k vs pass^k'),
        h('span', { class: 'lab-sub' }, 'Run the same agent k times per task. “Did any run succeed?” and “Did every run succeed?” give very different answers.')),
      h('div', { class: 'lab-body' },
        h('div', { class: 'lab-grid two' },
          h('div', {},
            this.sP.row, this.sK.row,
            h('label', { class: 'switch' }, vary, h('span', { class: 'track' }),
              h('span', { class: 'sw-text' }, h('b', {}, 'Tasks vary in difficulty'), h('small', {}, 'Same average p, but some tasks are easy and some hard'))),
            this.chart,
            h('div', { class: 'eval-legend' },
              h('span', {}, h('i', { style: { background: 'var(--series-1)' } }), 'pass@k: at least one of k runs succeeds'),
              h('span', {}, h('i', { style: { background: 'var(--series-2)' } }), 'pass^k: all k runs succeed'),
              h('small', { style: { color: 'var(--text-muted)' } }, 'Point at the chart to scrub k.'))),
          h('div', {},
            this.metrics, this.note,
            h('div', { class: 'lab-row', style: { margin: '0.9rem 0 0.45rem' } },
              h('span', { class: 'lab-section-title', style: { margin: 0 } }, `A simulated eval: ${N_TASKS} tasks × k runs`),
              h('span', { class: 'lab-spacer' }), resample),
            this.grid, this.obs))),
      h('div', { class: 'lab-foot' }, 'pass@k = 1 − (1 − p)^k assumes independent runs; pass^k = p^k is the reliability measure popularised by τ-bench. With varied tasks, both are averaged per task.'));
  }

  update() {
    this.sP.paint(); this.sK.paint();
    const rates = this.taskRates();
    const mean = (f) => rates.reduce((a, p) => a + f(p), 0) / rates.length;
    const at = (k) => mean((p) => 1 - (1 - p) ** k);
    const hat = (k) => mean((p) => p ** k);
    const k = this.k;
    this.paintChart(at, hat);

    const m = (label, v, cls) => h('div', { class: 'metric' + (cls ? ' ' + cls : '') }, h('div', { class: 'mv' }, v), h('div', { class: 'ml' }, label));
    const a = at(k), b = hat(k);
    this.metrics.innerHTML = '';
    this.metrics.append(
      m('pass@1', fmt.pct(at(1))),
      m(`pass@${k}`, pctFine(a)),
      m(`pass^${k}`, pctFine(b), b < 0.5 ? 'bad' : b < 0.8 ? 'warn' : 'good'));

    const p1 = at(1);
    this.note.innerHTML = '';
    if (k === 1) {
      this.note.append(h('b', {}, 'With one run, both measures equal p. '), 'Raise k to see them split apart.');
    } else {
      this.note.append(
        `An agent that succeeds ${fmt.pct(p1)} of the time solves `, h('b', {}, pctFine(a)), ` of tasks if you may keep the best of ${k} runs, but gets `,
        h('b', {}, `all ${k} runs right on only ${pctFine(b)}`), ' of them. ',
        b < 0.5 ? 'Report pass@k for a coding agent whose output tests can verify; report pass^k for anything a customer sees on every run.' : 'At this reliability the gap is small, which is what a production agent needs.');
      if (this.vary) this.note.append(h('br'), h('small', {}, 'With varied tasks, easy tasks pass every run and hard ones rarely pass at all, so retries help less and consistency looks better than the average suggests.'));
    }

    // simulated grid
    this.grid.innerHTML = '';
    let anyOk = 0, allOk = 0;
    rates.forEach((p, i) => {
      const runs = this.draws[i].slice(0, k).map((u) => u < p);
      const any = runs.some(Boolean), all = runs.every(Boolean);
      anyOk += any; allOk += all;
      this.grid.append(h('div', { class: 'run-row' },
        h('span', { class: 'rl' }, `task ${String(i + 1).padStart(2, '0')}`),
        h('span', { class: 'cells' }, runs.map((ok) => h('span', { class: 'c' + (ok ? '' : ' f'), title: ok ? 'success' : 'failure' }))),
        h('span', { class: 'tags' }, any ? h('span', { class: 't at' }, '@') : null, all ? h('span', { class: 't hat' }, '^') : null)));
    });
    this.obs.innerHTML = '';
    this.obs.append(
      h('div', {}, h('span', { class: 't at' }, '@'), ` ${anyOk} of ${N_TASKS} tasks had at least one success: observed pass@${k} = ${fmt.pct(anyOk / N_TASKS)}`),
      h('div', {}, h('span', { class: 't hat' }, '^'), ` ${allOk} of ${N_TASKS} succeeded on every run: observed pass^${k} = ${fmt.pct(allOk / N_TASKS)}`));
  }

  paintChart(at, hat) {
    const W = 380, H = 230, pad = { l: 36, r: 14, t: 12, b: 30 };
    const x = (k) => pad.l + ((k - 1) / (K_MAX - 1)) * (W - pad.l - pad.r);
    const y = (v) => H - pad.b - v * (H - pad.t - pad.b);
    const path = (f) => Array.from({ length: K_MAX }, (_, i) => `${i ? 'L' : 'M'}${x(i + 1).toFixed(1)},${y(f(i + 1)).toFixed(1)}`).join(' ');
    const svg = this.chart;
    svg.innerHTML = '';
    [0, 0.25, 0.5, 0.75, 1].forEach((v) => {
      svg.append(s('line', { class: 'axis', x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), 'stroke-opacity': v === 0 ? 1 : 0.35 }));
      svg.append(s('text', { x: pad.l - 6, y: y(v) + 3, 'text-anchor': 'end' }, fmt.pct(v)));
    });
    [1, 5, 10, 15, 20].forEach((k) => svg.append(s('text', { x: x(k), y: H - pad.b + 14, 'text-anchor': 'middle' }, String(k))));
    svg.append(s('text', { x: W - pad.r, y: H - 3, 'text-anchor': 'end' }, 'runs per task (k)'));
    svg.append(s('line', { class: 'kline', x1: x(this.k), x2: x(this.k), y1: pad.t, y2: H - pad.b }));
    svg.append(s('path', { class: 'at', d: path(at) }), s('path', { class: 'hat', d: path(hat) }));
    const ka = at(this.k), kh = hat(this.k);
    svg.append(
      s('circle', { cx: x(this.k), cy: y(ka), r: 4.5, fill: 'var(--series-1)', stroke: 'var(--bg-surface)', 'stroke-width': 2 }),
      s('circle', { cx: x(this.k), cy: y(kh), r: 4.5, fill: 'var(--series-2)', stroke: 'var(--bg-surface)', 'stroke-width': 2 }));
    const right = this.k > 14;
    const lab = (v, dy, cls) => s('text', { x: x(this.k) + (right ? -8 : 8), y: y(v) + dy, 'text-anchor': right ? 'end' : 'start', class: cls }, pctFine(v));
    svg.append(lab(ka, ka > 0.9 ? 14 : -7, 'vl v-at'), lab(kh, kh < 0.08 ? -7 : 14, 'vl v-hat'));
    svg.setAttribute('aria-label', `At k=${this.k}: pass@k ${pctFine(ka)}, pass^k ${pctFine(kh)}`);
  }
}

// One decimal near the ends, where whole percents hide the story (99.9% vs 100%).
function pctFine(v) {
  const p = v * 100;
  if (p >= 99.95 && p < 100) return '>99.9%';
  if (p > 99 && p < 100) return p.toFixed(1) + '%';
  if (p > 0 && p < 1) return p.toFixed(p < 0.05 ? 2 : 1) + '%';
  return Math.round(p) + '%';
}

customElements.define('eval-lab', EvalLab);
