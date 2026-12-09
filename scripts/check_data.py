#!/usr/bin/env python3
"""Validate _data/glossary.yml, _data/quizzes.yml and _data/chapters.yml.

Run from the repo root:  python3 scripts/check_data.py
Checks: unique ids, valid categories, `rel` targets exist, `ch` points to a
real chapter file, quizzes reference real chapters and valid answers.
"""
import os, sys, yaml

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load = lambda p: yaml.safe_load(open(os.path.join(root, p), encoding="utf-8"))
errors = []

chapters = load("_data/chapters.yml")
slugs = [c["slug"] for c in chapters["chapters"]]
parts = {p["id"] for p in chapters["parts"]}
for c in chapters["chapters"]:
    if not os.path.exists(os.path.join(root, c["slug"] + ".md")):
        errors.append(f"chapters: missing file {c['slug']}.md")
    if c["part"] not in parts:
        errors.append(f"chapters: {c['slug']} has unknown part {c['part']}")

g = load("_data/glossary.yml")
cats = {c["id"] for c in g["categories"]}
ids = [t["id"] for t in g["terms"]]
seen = set()
for t in g["terms"]:
    if t["id"] in seen:
        errors.append(f"glossary: duplicate id {t['id']}")
    seen.add(t["id"])
    for f in ("term", "cat", "def"):
        if not t.get(f):
            errors.append(f"glossary: {t['id']} missing {f}")
    if t.get("cat") not in cats:
        errors.append(f"glossary: {t['id']} unknown cat {t.get('cat')}")
    ch = (t.get("ch") or "").split("#")[0]
    if ch and ch not in slugs:
        errors.append(f"glossary: {t['id']} points to unknown chapter {ch}")
    for r in t.get("rel", []) or []:
        if r not in seen and r not in ids:
            errors.append(f"glossary: {t['id']} rel -> unknown {r}")

names = {}
for t in g["terms"]:
    for n in [t["term"], *(t.get("aka") or [])]:
        k = n.lower()
        if k in names and names[k] != t["id"]:
            errors.append(f"glossary: name '{n}' used by both {names[k]} and {t['id']}")
        names[k] = t["id"]

qpath = os.path.join(root, "_data/quizzes.yml")
if os.path.exists(qpath):
    q = load("_data/quizzes.yml") or {}
    for key, items in q.items():
        num = key[1:]
        if num not in [c["num"] for c in chapters["chapters"]]:
            errors.append(f"quizzes: {key} does not match a chapter number")
        for i, item in enumerate(items):
            if not (0 <= item["answer"] < len(item["options"])):
                errors.append(f"quizzes: {key}[{i}] answer out of range")
            if not item.get("why"):
                errors.append(f"quizzes: {key}[{i}] missing explanation")
            if len(set(item["options"])) != len(item["options"]):
                errors.append(f"quizzes: {key}[{i}] has duplicate options")
    for c in chapters["chapters"]:
        if not q.get("c" + c["num"]):
            errors.append(f"quizzes: chapter {c['num']} has no quiz")

print(f"{len(g['terms'])} terms, {len(cats)} categories, {len(slugs)} chapters")
if errors:
    print("\n".join(errors))
    sys.exit(1)
print("OK")
