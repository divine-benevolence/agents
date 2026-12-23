#!/usr/bin/env python3
"""Check the owner's rules on the built site.   python3 scripts/check_site.py _site /agents"""
import pathlib, re, sys, yaml

site, base = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '_site'), (sys.argv[2] if len(sys.argv) > 2 else '/agents')
root = pathlib.Path(__file__).resolve().parent.parent
load = lambda p: yaml.safe_load((root / p).read_text(encoding='utf-8'))
err = []
chapters = [c['slug'] for c in load('_data/chapters.yml')['chapters']]
ten = load('_data/ten.yml')
for s in chapters + ['big_picture']:
    e = ten.get(s)
    if not e or not e.get('t') or len(e.get('a', [])) < 2: err.append(f'{s}: no summary for a ten-year-old in _data/ten.yml')
for s in set(ten) - set(chapters) - {'big_picture'}: err.append(f'_data/ten.yml: {s} is not a page')
pages = {p.relative_to(site).as_posix(): p.read_text(encoding='utf-8') for p in site.rglob('*.html')}
ids = {k: set(re.findall(r'\bid="([^"]+)"', v)) for k, v in pages.items()}
for name, html in pages.items():
    if 'http-equiv="refresh"' in html: continue
    if name in [c + '.html' for c in chapters] and 'class="ten"' not in html: err.append(f'{name}: the summary is not on the page')
    b = re.search(r'<button[^>]*id="prefsOpen".*?</button>', html, re.S)
    if not b or 'palette-ic' not in b.group(0) or re.sub(r'<[^>]+>', '', b.group(0)).strip(): err.append(f'{name}: the appearance button must be a palette icon without text')
    nav = re.findall(r'<a href="([^"]+)" class="nav-(?:item|home)[^"]*"', html)
    if not nav or not nav[-1].endswith('/sources'): err.append(f'{name}: Sources is not the last page of the sidebar')
    for h in re.findall(r'<a [^>]*href="([^"]+)"', html):
        if not h.startswith((base + '/', '#')): continue
        path, _, frag = h.partition('#'); t = path[len(base) + 1:].split('?')[0] if path else name
        t = t or 'index.html'; cand = [t, t + '.html', t.rstrip('/') + '/index.html']
        hit = next((c for c in cand if c in pages), None)
        if not hit:
            if not (site / t).exists(): err.append(f'{name}: broken link {h}')
        elif frag and frag not in ids[hit] and hit not in ('labs.html', 'glossary.html') and not frag.startswith('lab'): err.append(f'{name}: no #{frag} on {hit}')
print('\n'.join(sorted(set(err))) or f'{len(pages)} pages, {len(chapters)} chapters: all rules hold'); sys.exit(bool(err))
