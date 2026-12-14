# Diagram comparison gallery

Build a portable, offline HTML review page from **existing** capture artifacts:
`prompt.txt`, optional `results.log` or `capture.log`, and PNGs named
`{width}{theme}{state}.png` (for example `302lightstart.png`).

No diagram sources are read or executed.

```sh
node scripts/visualizer-eval/build-gallery.mjs --out /path/to/review.html \
  /path/to/specimen-a /path/to/specimen-b /path/to/specimen-c
```

Open the output file locally. Compare blind sides A and B before revealing
prompts and capture notes. Use the embedded rubric for takeaway, factual use of
the prompt, legibility, and teaching value. Scores are not computed in code.

Keep generated galleries outside git (`results/` is ignored).

Example (local rack prompt ladder):

```sh
node scripts/visualizer-eval/build-gallery.mjs \
  --out /tmp/diagram-eval.9wC56D/supervisor-rack-gallery.html \
  /tmp/diagram-eval.9wC56D /tmp/diagram-eval.9wC56D/tweak /tmp/diagram-eval.9wC56D/grounded
```