# CLAUDE.md: AI Agents guide

Instructions for any assistant (or person) editing this repository.

## Standing rules from the owner

1. **The last page is always the references page.** `sources.md` is the last entry of the sidebar. It is generated from the
   outside links of the chapters: add the link where it is used, then run `python3 scripts/build_sources.py`.
2. **The appearance selector is a paint-palette icon, icon only** (`#prefsOpen`). Never a label, never "Aa".
3. **Content comes first.** Every chapter ends with a summary for a ten-year-old with something to try (`_data/ten.yml`,
   printed by `_includes/ten.html`) and a quiz (`_data/quizzes.yml`).
4. **Nothing appears out of nowhere.** The Big Picture comes first. New terms go in `_data/glossary.yml`; they are linked in
   the text by themselves.
5. **Numbers are honest.** Computed, printed by a run, or cited with a date. A lab that simplifies says so.
6. **Plain words** in everything new. No hype, no emoji.

## Build and check

```bash
bundle exec jekyll build --baseurl /agents        # LC_ALL=C.UTF-8
python3 scripts/check_data.py                     # glossary, quizzes, chapters
python3 scripts/build_sources.py --check          # sources.md is up to date
node scripts/test_bigpic.js                       # the drawing, and every number in its text (bigpic.facts.js)
python3 scripts/check_site.py _site /agents       # the rules above, and every internal link
```

## Layout

- `_data/chapters.yml`: order, parts and teasers. The home page is `index.html`; `README.md` is for GitHub only.
- The Big Picture is one transcript of one small job. Text in `_data/bigpic.yml`, drawing in `assets/js/bigpic.js`, camera in
  `tour.js` and `tour.css` (shared with sibling guides). The bug and both test runs are real: `examples/big-picture`.
- `assets/css/style.css` has the Night and Day themes, `themes.css` the other four and the `--t-*` colours of the drawing.
- `warmth.js` (the sepia slider) and `footbar.js` (star, bookmark, share, cite, visitor count) are the same file in every
  guide: change them everywhere at once. `_includes/seo.html` writes the preview card and citation tags.

## Languages

- The chapters are written in English only. `assets/js/i18n.js` shows them in Chinese, block by block, from the generated dictionaries in
  `i18n/zh/`. It is the same file in every guide: change it everywhere at once. Never edit a dictionary by hand.
- After an edit the changed paragraph shows in English until the dictionaries are made again. How:
  `scripts/guides-i18n/README.md` in `divine-benevolence.github.io`.
- `translate="no"` on an element keeps it, and all inside it, in English.
