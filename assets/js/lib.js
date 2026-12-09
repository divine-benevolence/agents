// Shared helpers for the site and the interactive widgets. No dependencies.

const meta = document.querySelector('meta[name="baseurl"]');
export const BASE = (meta && meta.content) || '';

export const url = (path) => BASE + (path.startsWith('/') ? path : '/' + path);

const jsonCache = new Map();
export function getJSON(path) {
  if (!jsonCache.has(path)) {
    jsonCache.set(path, fetch(url(path)).then((r) => {
      if (!r.ok) throw new Error(`${path}: ${r.status}`);
      return r.json();
    }));
  }
  return jsonCache.get(path);
}

export const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('agents:' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('agents:' + key, JSON.stringify(value)); } catch (e) { /* private mode */ }
  },
};

// ---- Reading progress -------------------------------------------------
export function readSet() { return new Set(store.get('read', [])); }
export function setRead(slug, isRead = true) {
  const s = readSet();
  if (isRead) s.add(slug); else s.delete(slug);
  store.set('read', [...s]);
  document.dispatchEvent(new CustomEvent('agents:progress', { detail: { slug, isRead } }));
}

// ---- Small DOM helpers ------------------------------------------------
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv;
      }
    }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const svgNS = 'http://www.w3.org/2000/svg';
export function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const escapeHTML = (str) => String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const fmt = {
  int: (n) => Math.round(n).toLocaleString('en-US'),
  k: (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1000 ? (n / 1000).toFixed(n >= 1e4 ? 0 : 1) + 'k' : String(Math.round(n))),
  usd: (n) => (n < 0.01 ? '$' + n.toFixed(4) : n < 1 ? '$' + n.toFixed(3) : '$' + n.toFixed(2)),
  pct: (n) => Math.round(n * 100) + '%',
  secs: (n) => (n >= 60 ? (n / 60).toFixed(1) + ' min' : n.toFixed(n < 10 ? 1 : 0) + ' s'),
};

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const sleep = (ms) => new Promise((r) => setTimeout(r, reducedMotion() ? Math.min(ms, 30) : ms));

// Seeded PRNG so simulations are reproducible.
export function rng(seed = 42) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// Kramdown-compatible heading id (GFM input).
export function slugify(text) {
  return text.toLowerCase().trim()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}
