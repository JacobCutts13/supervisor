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

Keep generated galleries outside git (`results/` is ignored).