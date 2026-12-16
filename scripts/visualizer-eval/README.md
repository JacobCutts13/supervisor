# Supervisor visualizer comparison

From the repository root with Node 22.12+, run `npm ci` and
`npx playwright-core install chromium --only-shell` once. Then rerun offline:

```sh
node scripts/visualizer-eval/run.mjs
open scripts/visualizer-eval/results/index.html
```

The ignored results directory contains a standalone gallery with relative PNG
links and report.json. Keep the directory together. A failed capture, failed
check or missed negative control exits nonzero. Check the report for errors
before using screenshots. A missing capture is unverified.

## What is being compared

Both sides mount the local built widget through the test MCP host. SVG goes
through the widget parser and step slider. For HTML the harness mounts an empty
SVG, then replaces only its iframe document with reviewed static HTML and CSS.
The checkbox lives inside that frame. HTML is an isolated proposal, unsupported
by the shipped module schema. Screenshots crop to the visualizer including its
controls. Width is the host viewport in CSS pixels. Motion is reduced.

Codex wrote these paired examples together during implementation using the brief
“6 tasks across three racks losing one rack, 99.99% 30-day error budget with
truthful scale, and latency distribution with a tail change.” Values are
synthetic. Linked references in cases.mjs ground the concepts. The exact
repeatable prompts in report.json reconstruct the exercise for future runs.
There were no separate generation calls, transcript links or independent
samples. The examples share a design to compare rendering and interaction.
They cannot establish which format an agent generates better.

To replace a response, save its raw markup as the matching .txt file. Preserve
the original prompt, model, edits and transcript reference in cases.mjs and
update gallery provenance. Review HTML as code before updating its SHA-256
in run.mjs (`shasum -a 256 scripts/visualizer-eval/*.html.txt`). Accept only
static, self-contained markup and CSS without links, navigation, scripts,
forms or remote resources. Never automatically approve agent output. Keep
the oracle independent. The extractor expects SVG text plus alternating track
and fill rectangles, or HTML strong, small, spans and i > b bars. Adapt the
extractor for a different chart before interpreting failures.

## Reading the evidence

- Expected labels and bar proportions use a common maximum across both
  states. Budget bars measure fractions of 259.2 seconds, never fractions
  of the month. Nearest-rank p99 is sorted observation 99 of 100.
- Bounds, overlap and a 12 CSS pixel minimum are geometry checks on measured
  diagram labels and tracks. They cannot establish contrast, comprehension,
  absence of occlusion or accessibility. Keyboard input must change the
  headline to the expected result. Before interaction this check is null.
- The harness requires empty sandbox permissions, opaque origin and restrictive
  CSP. After capture a fixed probe checks script blocking and a CSP refusal
  for an image. Requests beyond the mocked host are intercepted and fail the
  run. This is a regression check, not a security certification.
- Negative controls mutate one successful measurement per check category.
  They test the scoring logic separately from browser extraction.
- Review A and B before revealing provenance. Record each takeaway and score
  clarity (can you read the values?), hierarchy (what draws attention first?)
  and teaching value (can you explain why the outcome changed?) individually
  from 0 to 2 using the gallery anchors. Controls may give the format away.
  Human judgments stay unverified until recorded separately.

## Independent rack exercise

The fourth pair was produced in separate Codex contexts with no shared design
or example markup. See cases.mjs for the exact prompts and independent.*.txt
for the submitted outputs. No shareable chat links are available. These
replace bars with six individual tasks. Check totals and task labels in both
states, then inspect the grouping and failure cues visually. Scale is
inapplicable. This is one qualitative comparison, not a model ranking.

In the narrow captures both diagrams show the two lost tasks in the middle
rack. HTML names the action before the learner tries it. SVG gives the result
more prominence but the generic step slider does not say what will change.
At wide widths the HTML example leaves unused space beneath the diagram.
