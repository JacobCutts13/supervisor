# Diagram comparison gallery

Build a portable, offline HTML review page from **existing** captures in each
specimen directory:

- `prompt.txt` (required)
- `capture.log` (optional, full multiline capture notes)
- PNGs named `{width}{theme}{state}.png` (for example `302lightstart.png`)

No diagram sources are read or executed.

```sh
node scripts/visualizer-eval/build-gallery.mjs --out /path/to/review.html \
  /path/to/specimen-a /path/to/specimen-b [/path/to/specimen-c]
```

Two or three specimen directories (adjacent blind pairs). Compare A and B before
reveal. Use the embedded rubric for human scoring only.

Prepare per-specimen `capture.log` files (for example from an offline capture
run) before building. To bundle local rack ladder artifacts:

```sh
node scripts/visualizer-eval/prepare-evidence.mjs /tmp/diagram-eval.9wC56D
node scripts/visualizer-eval/build-gallery.mjs \
  --out /tmp/diagram-eval.9wC56D/supervisor-rack-gallery.html \
  /tmp/diagram-eval.9wC56D/evidence/diagram-eval.9wC56D \
  /tmp/diagram-eval.9wC56D/evidence/tweak \
  /tmp/diagram-eval.9wC56D/evidence/grounded
```

Keep generated galleries outside git (`results/` is ignored).