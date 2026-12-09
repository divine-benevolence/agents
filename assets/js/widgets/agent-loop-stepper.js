// <agent-loop-stepper> — step through an annotated coding-agent run and watch
// the context window fill, get cached, and get compacted.
import { h, fmt, sleep } from '../lib.js';

const LIMIT = 18000;          // demo-sized window so compaction is visible
const COMPACT_AT = 0.8;

const KIND_LABEL = {
  system: 'System', tools: 'Tools', user: 'User', thinking: 'Thinking', tool_use: 'Tool call',
  tool_result: 'Tool result', assistant: 'Answer', summary: 'Summary',
};

// Each step appends messages. `call: true` marks a model call (billed on the
// whole context at that moment). `phase` drives the loop indicator.
const STEPS = [
  { phase: 'setup', add: [
      { kind: 'system', tokens: 1800, text: 'You are a coding agent. Work in the repo, run tests, make minimal fixes…' },
      { kind: 'tools', tokens: 2400, text: 'bash · read_file · edit_file · grep  (JSON schemas)' }],
    note: '<b>Setup.</b> Before the first model call, the harness assembles the stable prefix: the system prompt and the tool schemas. Nothing has happened yet, but 4.2k tokens are already spoken for.' },
  { phase: 'observe', add: [{ kind: 'user', tokens: 40, text: 'test_invoice_total is failing. Please fix it.' }],
    note: '<b>Observe.</b> The task arrives as a user message. Everything the model will ever "know" about this task must now live in this context window.' },
  { phase: 'think', call: true, add: [
      { kind: 'thinking', tokens: 120, text: 'I should reproduce the failure first.' },
      { kind: 'tool_use', tokens: 60, text: 'bash("pytest tests/test_invoice.py -x")' }],
    note: '<b>Think → Act.</b> Model call #1. The whole context is sent. The model reasons briefly, then emits a <b>structured tool call</b> instead of prose. Notice the striped prefix: after this call, the system prompt and tools are in the <b>prompt cache</b>.' },
  { phase: 'act', add: [{ kind: 'tool_result', tokens: 1900, text: 'FAILED test_invoice_total: assert 100.0 == 107.0\n…traceback (40 lines)…' }],
    note: '<b>Act → Observe.</b> The harness, not the model, runs <code>pytest</code> and appends the output. Tool results are usually the biggest consumers of context.' },
  { phase: 'think', call: true, add: [
      { kind: 'thinking', tokens: 80, text: 'Tax (7%) is missing. Find where totals are computed.' },
      { kind: 'tool_use', tokens: 50, text: 'grep("def total", "billing/")' }],
    note: '<b>Think → Act.</b> Model call #2 sees everything so far. With an append-only context, all of call #1\'s input is now a <b>cache hit</b>, so you only pay full price for the new tokens.' },
  { phase: 'act', add: [{ kind: 'tool_result', tokens: 300, text: 'billing/invoice.py:88: def total(self):' }],
    note: '<b>Observe.</b> A targeted search returns 300 tokens instead of a whole file. That is <b>just-in-time retrieval</b>: look things up when needed, cheaply.' },
  { phase: 'think', call: true, add: [
      { kind: 'thinking', tokens: 90, text: 'Read the file around total().' },
      { kind: 'tool_use', tokens: 40, text: 'read_file("billing/invoice.py")' }],
    note: '<b>Think → Act.</b> The agent asks for the whole file. A better-designed tool (an <b>ACI</b>) would let it read lines 70–110.' },
  { phase: 'act', add: [{ kind: 'tool_result', tokens: 6800, text: '…450 lines of invoice.py…' }],
    note: '<b>Observe.</b> 6.8k tokens in one go. The context is now three-quarters full, and most of it is file contents the agent will never look at again.' },
  { phase: 'think', call: true, add: [
      { kind: 'thinking', tokens: 260, text: 'total() returns subtotal - discount but never adds tax when a discount applies.' },
      { kind: 'tool_use', tokens: 180, text: 'edit_file(invoice.py, old="return sub - disc", new="return (sub - disc) * (1 + self.tax)")' }],
    note: '<b>Think → Act.</b> Interleaved thinking: the model reasons about the tool result <i>before</i> choosing its next action. That is ReAct, built into the model.' },
  { phase: 'act', add: [{ kind: 'tool_result', tokens: 40, text: 'Edited billing/invoice.py (1 line)' }],
    note: '<b>Observe.</b> A good tool result is short and confirms exactly what changed.' },
  { phase: 'think', call: true, add: [
      { kind: 'thinking', tokens: 40, text: 'Re-run the tests.' },
      { kind: 'tool_use', tokens: 60, text: 'bash("pytest tests/ -x")' }],
    note: '<b>Think → Act.</b> Verifying its own work is what separates an agent from a code generator.' },
  { phase: 'act', add: [{ kind: 'tool_result', tokens: 2900, text: 'FAILED test_invoice_rounding: 107.00000000000001 != 107.0\n…traceback and captured logs…' }],
    note: '<b>Observe.</b> One fix exposed a second bug. Agents loop because real work is iterative, and every iteration adds context.' },
  { phase: 'compact', compact: true,
    note: '<b>Compaction.</b> The context passed 80% of the window, so the harness summarises the older turns into a short note and keeps the cached prefix, the task and the latest result. It is lossy: anything not in the summary is gone. It also invalidates the cache for the summarised part.' },
  { phase: 'think', call: true, add: [
      { kind: 'thinking', tokens: 150, text: 'Floating-point error; round to cents.' },
      { kind: 'tool_use', tokens: 120, text: 'edit_file(invoice.py, …, new="return round((sub - disc) * (1 + self.tax), 2)")' }],
    note: '<b>Think → Act.</b> Working from the compacted context. The summary preserved the essentials: which file, which function, and what was already fixed.' },
  { phase: 'act', add: [{ kind: 'tool_result', tokens: 40, text: 'Edited billing/invoice.py (1 line)' }],
    note: '<b>Observe.</b> Edit confirmed.' },
  { phase: 'think', call: true, add: [
      { kind: 'thinking', tokens: 30, text: 'Run the full suite to check for regressions.' },
      { kind: 'tool_use', tokens: 60, text: 'bash("pytest")' }],
    note: '<b>Think → Act.</b> A full-suite run guards against regressions elsewhere.' },
  { phase: 'act', add: [{ kind: 'tool_result', tokens: 900, text: '214 passed, 3 warnings in 6.1s\n…deprecation warnings…' }],
    note: '<b>Observe.</b> Everything passes.' },
  { phase: 'done', call: true, add: [{ kind: 'assistant', tokens: 180, text: 'Fixed: tax is now applied after discounts, and totals are rounded to cents. All 214 tests pass.' }],
    note: '<b>Stop.</b> The model answers <i>without</i> a tool call, which is the natural <b>stop condition</b>. In total: one loop, several model calls, and every call re-sent the whole context.' },
];

class AgentLoopStepper extends HTMLElement {
  connectedCallback() {
    if (this._init) return;
    this._init = true;
    this.i = 0;
    this.compaction = true;
    this.playing = false;
    if (!this.id && !document.getElementById('lab')) this.id = 'lab';
    this.className = 'lab';
    this.render();
    this.update();
  }

  // Replay steps 0..i and compute the context + billing.
  compute(upto) {
    let ctx = [];
    let calls = 0, billed = 0, cacheRead = 0, prevPrefix = 0, overflow = false, compacted = false;
    for (let s = 0; s <= upto; s++) {
      const st = STEPS[s];
      if (st.compact) {
        const total = ctx.reduce((a, m) => a + m.tokens, 0);
        if (this.compaction && total > LIMIT * COMPACT_AT) {
          const keepHead = ctx.filter((m) => m.kind === 'system' || m.kind === 'tools' || m.kind === 'user');
          const lastResult = [...ctx].reverse().find((m) => m.kind === 'tool_result');
          const dropped = ctx.filter((m) => !keepHead.includes(m) && m !== lastResult);
          ctx = [...keepHead,
            { kind: 'summary', tokens: 600, text: `Summary of ${dropped.length} earlier messages: reproduced failure (tax missing); located total() in billing/invoice.py:88; applied fix (tax after discount); now a rounding failure remains.` },
            lastResult].filter(Boolean);
          prevPrefix = keepHead.reduce((a, m) => a + m.tokens, 0);
          compacted = true;
        }
        continue;
      }
      if (st.call) {
        const size = ctx.reduce((a, m) => a + m.tokens, 0);
        calls++;
        billed += size;
        cacheRead += Math.min(prevPrefix, size);
        prevPrefix = size; // append-only: everything sent so far is cacheable next time
      }
      for (const m of st.add || []) ctx.push({ ...m, step: s });
      const total = ctx.reduce((a, m) => a + m.tokens, 0);
      if (total > LIMIT) overflow = true;
    }
    const total = ctx.reduce((a, m) => a + m.tokens, 0);
    return { ctx, total, calls, billed, cacheRead, overflow, compacted, prefixCached: calls > 0 ? prevPrefix : 0 };
  }

  render() {
    this.innerHTML = '';
    const head = h('div', { class: 'lab-head' },
      h('span', { class: 'lab-badge' }, '⚗ Lab'),
      h('span', { class: 'lab-title' }, 'Agent loop stepper'),
      h('span', { class: 'lab-sub' }, 'A coding agent fixes a failing test. Step through it and watch the context window.'));
    this.phases = h('div', { class: 'loop-phases', 'aria-hidden': 'true' });
    this.phaseEls = {};
    [['observe', 'Observe'], ['think', 'Think'], ['act', 'Act'], ['compact', 'Compact'], ['done', 'Stop']].forEach(([k, label], idx) => {
      if (idx) this.phases.append(h('span', { class: 'loop-arrow' }, '→'));
      this.phaseEls[k] = h('span', { class: 'loop-phase' + (k === 'done' ? ' done-state' : '') }, label);
      this.phases.append(this.phaseEls[k]);
    });

    this.stepLabel = h('span', { class: 'pill' });
    this.bar = h('div', { class: 'tokbar', role: 'img' });
    this.scale = h('div', { class: 'tokbar-scale' }, h('span', {}, '0'), h('span', {}, `80% → compaction`), h('span', {}, fmt.k(LIMIT) + ' window'));
    this.legend = h('div', { class: 'tokbar-legend' });
    for (const k of ['system', 'tools', 'user', 'thinking', 'tool_use', 'tool_result', 'assistant', 'summary']) {
      this.legend.append(h('span', {}, h('span', { class: `dot k k-${k}` }), KIND_LABEL[k]));
    }
    this.legend.append(h('span', {}, h('span', { class: 'dot', style: { background: 'repeating-linear-gradient(135deg,#888 0 3px,transparent 3px 5px)' } }), 'cached prefix'));

    this.transcript = h('div', { class: 'transcript', 'aria-live': 'polite' });
    this.noteEl = h('div', { class: 'note' });
    this.metrics = h('div', { class: 'metrics' });

    const btn = (label, fn, cls = 'lbtn') => { const b = h('button', { class: cls, type: 'button' }, label); b.addEventListener('click', fn); return b; };
    this.prevBtn = btn('◀ Back', () => this.go(this.i - 1));
    this.nextBtn = btn('Next step ▶', () => this.go(this.i + 1), 'lbtn primary');
    this.playBtn = btn('▶ Play', () => this.togglePlay());
    const reset = btn('↺ Reset', () => { this.stop(); this.go(0); });
    const cmp = h('label', { class: 'switch' },
      h('input', { type: 'checkbox', checked: true, onchange: (e) => { this.compaction = e.target.checked; this.update(); } }),
      h('span', { class: 'track' }),
      h('span', { class: 'sw-text' }, h('b', {}, 'Compaction'), h('small', {}, 'Turn off to see what happens without it')));

    this.append(head, h('div', { class: 'lab-body' },
      h('div', { class: 'lab-row' }, this.phases, h('span', { class: 'lab-spacer' }), this.stepLabel),
      h('div', { style: { marginTop: '0.9rem' } }, h('div', { class: 'lab-section-title' }, 'Context window'), this.bar, this.scale, this.legend),
      h('div', { class: 'lab-grid two', style: { marginTop: '0.9rem' } },
        h('div', {}, h('div', { class: 'lab-section-title' }, 'What the model sees (in order)'), this.transcript),
        h('div', {}, h('div', { class: 'lab-section-title' }, 'What is happening'), this.noteEl,
          h('div', { class: 'lab-section-title', style: { marginTop: '0.8rem' } }, 'Running totals'), this.metrics)),
      h('div', { class: 'lab-row', style: { marginTop: '0.9rem' } }, reset, this.prevBtn, this.nextBtn, this.playBtn, h('span', { class: 'lab-spacer' }), cmp)),
      h('div', { class: 'lab-foot' }, 'Token counts are illustrative. Real harnesses also cache, compact and clear context with their own thresholds.'));

    this.addEventListener('keydown', (e) => {
      if (e.target.closest('input')) return;
      if (e.key === 'ArrowRight') { this.go(this.i + 1); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { this.go(this.i - 1); e.preventDefault(); }
    });
    this.tabIndex = 0;
  }

  go(i) {
    this.i = Math.max(0, Math.min(STEPS.length - 1, i));
    this.update();
  }

  async togglePlay() {
    if (this.playing) return this.stop();
    this.playing = true;
    this.playBtn.textContent = '❚❚ Pause';
    if (this.i >= STEPS.length - 1) this.go(0);
    while (this.playing && this.i < STEPS.length - 1) {
      await sleep(1700);
      if (this.playing) this.go(this.i + 1);
    }
    this.stop();
  }
  stop() { this.playing = false; if (this.playBtn) this.playBtn.textContent = '▶ Play'; }

  update() {
    const st = STEPS[this.i];
    const r = this.compute(this.i);

    Object.entries(this.phaseEls).forEach(([k, el]) => el.classList.toggle('on', k === st.phase));
    const callNo = STEPS.slice(0, this.i + 1).filter((s) => s.call).length;
    this.stepLabel.textContent = `Step ${this.i + 1}/${STEPS.length} · ${callNo} model call${callNo === 1 ? '' : 's'}`;

    // bar
    this.bar.innerHTML = '';
    const denom = Math.max(LIMIT, r.total);
    let cachedLeft = r.prefixCached;
    for (const m of r.ctx) {
      const w = (m.tokens / denom) * 100;
      const cached = cachedLeft > 0 && this.i > 2;
      cachedLeft -= m.tokens;
      this.bar.append(h('span', { class: `seg-part k-${m.kind}${cached ? ' cached' : ''}`, style: { width: w + '%' }, title: `${KIND_LABEL[m.kind]} · ${fmt.int(m.tokens)} tokens` }));
    }
    this.bar.append(h('span', { class: 'marker', style: { left: (LIMIT * COMPACT_AT / denom) * 100 + '%' }, title: 'Compaction threshold (80%)' }));
    if (r.total > LIMIT) this.bar.append(h('span', { class: 'marker limit', style: { left: (LIMIT / denom) * 100 + '%' }, title: 'Hard limit' }));
    this.bar.setAttribute('aria-label', `Context: ${fmt.int(r.total)} of ${fmt.int(LIMIT)} tokens`);

    // transcript
    this.transcript.innerHTML = '';
    for (const m of r.ctx) {
      const fresh = m.step === this.i;
      this.transcript.append(h('div', { class: `tline k-${m.kind}${fresh ? ' fresh' : ''}${m.kind === 'summary' ? ' summary' : ''}` },
        h('span', { class: 'tk' }, KIND_LABEL[m.kind]), h('span', { class: 'tt' }, m.text), h('span', { class: 'tn' }, fmt.k(m.tokens))));
    }
    const fresh = this.transcript.querySelector('.fresh, .summary');
    if (fresh) this.transcript.scrollTop = fresh.offsetTop - 40;

    // note
    let note = st.note;
    if (st.compact && !this.compaction) {
      note = '<b>No compaction.</b> The harness just keeps appending. The next steps push the context past the window: in a real system the request is rejected or the oldest messages are silently truncated. Long before that, <b>context rot</b> degrades the model\'s attention.';
    }
    this.noteEl.className = 'note' + (r.overflow ? ' bad' : st.compact ? ' warn' : st.phase === 'done' ? ' good' : '');
    this.noteEl.innerHTML = note + (r.overflow ? '<br><br><b>⚠ Context overflow:</b> this run would fail here. Turn compaction back on.' : '');

    // metrics
    const pct = r.total / LIMIT;
    const uncachedCost = r.billed;
    const cachedCost = r.billed - r.cacheRead + r.cacheRead * 0.1;
    this.metrics.innerHTML = '';
    const m = (label, value, cls = '') => h('div', { class: 'metric ' + cls }, h('div', { class: 'mv' }, value), h('div', { class: 'ml' }, label));
    this.metrics.append(
      m('Context now', `${fmt.k(r.total)} · ${fmt.pct(pct)}`, pct > 1 ? 'bad' : pct > COMPACT_AT ? 'warn' : ''),
      m('Model calls', String(r.calls)),
      m('Input tokens billed', fmt.k(r.billed)),
      m('…of which cache reads', r.billed ? fmt.pct(r.cacheRead / r.billed) : '—', r.cacheRead ? 'good' : ''),
      m('Cost vs. no caching', r.billed ? fmt.pct(cachedCost / uncachedCost) : '—', r.cacheRead ? 'good' : ''),
    );

    this.prevBtn.disabled = this.i === 0;
    this.nextBtn.disabled = this.i === STEPS.length - 1;
  }
}

customElements.define('agent-loop-stepper', AgentLoopStepper);
