#!/usr/bin/env python3
"""Write sources.md, the last page of the site: every outside address linked from a chapter, once, with its chapters.

    python3 scripts/build_sources.py [--check]
"""
import pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
KINDS = [('Papers and standards', ('arxiv.org', 'aclanthology', 'openreview', 'acm.org', 'nature.com', 'ietf.org', 'rfc-', 'nist.gov', 'owasp', 'neurips', '.pdf', 'opentelemetry.io')),
         ('Code', ('github.com', 'huggingface.co', 'pypi.org')),
         ('Documentation of makers and protocols', ('docs.', '/docs', 'modelcontextprotocol', 'a2a-protocol', 'agents.md', 'platform.', 'developers.', 'learn.', 'ai.google.dev', 'agentclientprotocol', 'ag-ui', 'agentskills')),
         ('Articles, reports and other pages', ('',))]
SITE = [('Jekyll', 'https://github.com/jekyll/jekyll', 'the site, on GitHub Pages'), ('Inter', 'https://github.com/rsms/inter', 'typeface, SIL Open Font License'),
        ('JetBrains Mono', 'https://github.com/JetBrains/JetBrainsMono', 'typeface, SIL Open Font License'), ('pytest', 'https://github.com/pytest-dev/pytest', 'the test runs of the Big Picture'), ('Playwright', 'https://github.com/microsoft/playwright', 'checks in a browser')]


def build():
    seen = {}
    for f in sorted(ROOT.glob('[0-9][0-9]_*.md')):
        text = re.sub(r'```.*?```', '', f.read_text(encoding='utf-8'), flags=re.S)
        for label, url in re.findall(r'\[([^\]\[]+)\]\((https?://[^)\s]+)\)', text):
            if 'divine-benevolence' in url:
                continue
            e = seen.setdefault(url.split('#')[0].rstrip('/').lower(), dict(label=re.sub(r'[*`]', '', label), url=url, at=[]))
            if f.name not in e['at']:
                e['at'].append(f.name)
    groups = {k: [] for k, _ in KINDS}
    for e in seen.values():
        groups[next(k for k, keys in KINDS if any(x in e['url'].lower() for x in keys))].append(e)
    out = ['---', 'layout: default', 'title: "Sources & Further Reading"', 'description: "Every paper, project, specification and article this guide links to, with the chapters that use it."', '---', '# Sources & Further Reading', '',
           f'All {len(seen)} outside sources that the chapters link to, once each. The numbers at the end of a line are the chapters.', '', '<!-- Written by scripts/build_sources.py. Do not edit. -->', '']
    for k, _ in KINDS:
        out += [f'## {k}', '']
        for e in sorted(groups[k], key=lambda e: e['label'].lower()):
            out.append(f"- [{e['label']}]({e['url']}), chapter{'s' if len(e['at']) > 1 else ''} " + ', '.join(f'[{int(a[:2])}](./{a})' for a in e['at']))
        out.append('')
    out += ['## Software that produced this guide', ''] + [f'- [{n}]({u}): {w}' for n, u, w in SITE] + ['']
    return '\n'.join(out), len(seen)


if __name__ == '__main__':
    text, n = build(); p = ROOT / 'sources.md'
    if '--check' in sys.argv:
        ok = p.exists() and p.read_text(encoding='utf-8') == text
        print(f'sources.md: {n} sources, ' + ('up to date' if ok else 'STALE, run scripts/build_sources.py')); sys.exit(0 if ok else 1)
    p.write_text(text, encoding='utf-8'); print(f'sources.md: {n} sources written')
