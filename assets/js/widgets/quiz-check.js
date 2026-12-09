// <quiz-check chapter="c05"> — a short end-of-chapter check. Answers are kept in
// this browser; passing marks the chapter as read.
import { h, getJSON, store, escapeHTML, setRead, readSet } from '../lib.js';

const PASS = 0.6;
// Tiny inline formatter for quiz text: `code` and **bold** only.
const fmtText = (t) => escapeHTML(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');

class QuizCheck extends HTMLElement {
  async connectedCallback() {
    if (this._init) return;
    this._init = true;
    this.key = this.getAttribute('chapter');
    try {
      const all = await getJSON('/assets/data/quizzes.json');
      this.items = all[this.key] || [];
    } catch (e) {
      this.textContent = 'The quiz could not be loaded.';
      return;
    }
    if (!this.items.length) return;
    const saved = store.get('quiz:' + this.key, null);
    this.answers = Array.isArray(saved) && saved.length === this.items.length ? saved : Array(this.items.length).fill(null);
    this.render();
  }

  get slug() { return document.getElementById('markRead')?.dataset.slug; }

  render() {
    this.innerHTML = '';
    const wrap = h('div', { class: 'quiz' });
    this.items.forEach((it, qi) => wrap.append(this.question(it, qi)));
    this.score = h('div', { class: 'quiz-score', 'aria-live': 'polite' });
    wrap.append(this.score);
    this.append(wrap);
    this.paintScore();
  }

  question(it, qi) {
    const chosen = this.answers[qi];
    const done = chosen !== null;
    const why = h('div', { class: 'quiz-why', html: fmtText(it.why || '') });
    if (!done) why.hidden = true;
    const opts = it.options.map((o, oi) => {
      const b = h('button', { class: 'quiz-opt', type: 'button', html: fmtText(o) });
      if (done) this.mark(b, oi, chosen, it.answer);
      b.addEventListener('click', () => {
        if (this.answers[qi] !== null) return;
        this.answers[qi] = oi;
        store.set('quiz:' + this.key, this.answers);
        [...b.parentNode.children].forEach((x, xi) => this.mark(x, xi, oi, it.answer));
        why.hidden = false;
        this.paintScore();
      });
      return b;
    });
    return h('div', { class: 'quiz-q' },
      h('div', { class: 'qn' }, `Question ${qi + 1} of ${this.items.length}`),
      h('div', { class: 'qt', html: fmtText(it.q) }),
      h('div', { class: 'quiz-opts', role: 'group', 'aria-label': `Question ${qi + 1}` }, opts),
      why);
  }

  mark(btn, oi, chosen, answer) {
    btn.disabled = true;
    if (oi === answer) btn.classList.add('right');
    if (oi === chosen && chosen !== answer) btn.classList.add('wrong');
    if (oi === chosen) btn.setAttribute('aria-label', (chosen === answer ? 'Your answer, correct: ' : 'Your answer, incorrect: ') + btn.textContent);
    else if (oi === answer) btn.setAttribute('aria-label', 'Correct answer: ' + btn.textContent);
  }

  paintScore() {
    const n = this.items.length;
    const answered = this.answers.filter((a) => a !== null).length;
    const right = this.answers.filter((a, i) => a === this.items[i].answer).length;
    this.score.innerHTML = '';
    if (answered < n) {
      this.score.append(h('span', {}, `${answered} of ${n} answered`));
      return;
    }
    const pass = right / n >= PASS;
    const retry = h('button', { class: 'lbtn', type: 'button' }, '↻ Try again');
    retry.addEventListener('click', () => {
      this.answers = Array(n).fill(null);
      store.set('quiz:' + this.key, this.answers);
      this.render();
    });
    this.score.append(
      h('b', { style: { color: pass ? 'var(--green)' : 'var(--orange)' } }, `${right} / ${n} correct.`),
      h('span', {}, pass ? 'Nice work. This chapter is marked as read.' : 'Worth a second look at the sections above before moving on.'),
      retry);
    if (pass && this.slug && !readSet().has(this.slug)) setRead(this.slug, true);
  }
}

customElements.define('quiz-check', QuizCheck);
