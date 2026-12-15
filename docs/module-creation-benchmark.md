# Module creation latency

The reported Claude session used an existing source. The host made two searches, including a lookup of a nonvisualizer module ID, read the source, submitted a skill-map SVG and a written placement question, then retried after SVG validation failed. There is no timing evidence assigning the approximately 35-second inter-request gap to planning, markup generation, transport or storage.

The candidate asks for one cited written placement question before choosing later material, reserves diagrams for subject matter and describes a supported SVG label in the tool schema. The parser still rejects unsupported markup. On a successful create, citation previews reuse source pages read during ownership and quote validation. A replay resolves citations again against the learner’s current sources.

## Paired synthetic runs

Times are milliseconds, median [25th–75th percentile]. Each row has 12 fresh synthetic learners. Sample zero is a separate warm-up for every workload and version. Candidate and baseline run adjacent in alternating order with identical content and widget code. The raw JSONL includes every sample and attempted request, including validation failures. Unexpected workload failures emit a failure row and produce a nonzero exit status. All 120 measured workloads completed.

| Workload | Server | MCP | Validate | Save session | Widget | First control | Whole set |
|---|---|---:|---:|---:|---:|---:|---:|
| placement | baseline | 106 [105–115] | 26 [26–26] | 26 [26–26] | 160 [114–168] | 266 [218–283] | 266 [218–283] |
| placement | current | 79 [78–79] | 26 [26–26] | 26 [26–26] | 166 [110–182] | 245 [189–260] | 245 [189–260] |
| mixed | baseline | 106 [105–109] | 26 [26–26] | 26 [25–26] | 122 [97–154] | 227 [203–262] | 227 [203–262] |
| mixed | current | 80 [79–82] | 26 [26–27] | 26 [26–27] | 129 [97–150] | 209 [176–231] | 209 [176–231] |
| kubernetes | baseline | 133 [131–137] | 26 [26–28] | 26 [26–26] | 117 [97–145] | 252 [228–284] | 252 [228–284] |
| kubernetes | current | 106 [106–110] | 26 [26–26] | 26 [26–27] | 124 [97–144] | 232 [202–250] | 232 [202–250] |
| diagram-retry | baseline | 132 [131–143] | 26 [26–28] | 26 [26–26] | 119 [100–151] | 258 [233–292] | 258 [233–292] |
| diagram-retry | current | 106 [105–111] | 26 [26–26] | 26 [26–26] | 111 [98–167] | 217 [203–277] | 217 [203–277] |
| mixed-split | baseline | 211 [210–216] | 52 [52–54] | 52 [52–52] | 116 [98–137] | 222 [203–243] | 328 [307–353] |
| mixed-split | current | 160 [157–165] | 53 [52–56] | 52 [52–53] | 112 [93–142] | 193 [172–224] | 272 [251–305] |

Median within-pair first-control savings were 30 ms for placement, 24 ms for five mixed cards, 28 ms for Kubernetes and 28 ms with the forced retry. The candidate reached its first control in 209 ms with five cards and 193 ms with a one-card first batch. Splitting raised median whole-set time from 209 to 272 ms. We kept one ordered batch for an explicitly requested set. Adaptive placement sends one written question because the next question depends on the learner’s answer.

MCP is the summed client-call wall time over the in-memory transport. Validation and session save are nested in MCP. The Kubernetes row includes a separate source creation call in MCP. Widget starts at delivery to a prepared AppBridge host and ends on a browser frame with a visible, enabled answer control or diagram Continue button. First starts with fixture arguments available. Whole set ends once the first card is usable and all requested modules have been persisted and returned. Later cards normally reveal after learner interaction.

- **Placement** uses a known source and a written prediction question. **Mixed** saves five cards in one call, with recognition, summary, routing diagram and written reasoning. **Kubernetes** creates a new text source first, then sends the same lesson.
- **Diagram retry** reads an existing source, sends an invalid skill map with a written question, verifies zero modules were saved, then retries with valid SVG. The fixture injects an unsupported attribute. The actual rejected attribute is unknown. Database search time and the inter-request gap are unavailable. Across 12 measured pairs, both versions rejected all 12 invalid submissions and accepted all 12 corrected submissions. Across both versions every single-call lesson accepted the topic diagram on the first attempt. A deterministic fixture cannot establish the model’s first-pass success rate.
- **Mixed split** sends one card, waits for its control, then creates the remaining four as a separate batch. The second batch is measured through its MCP return. Each call validates and saves separately. The test host initiates the second call explicitly. The current product uses local progression inside a batch and host messaging at its end, where the learner must press Send. Native concurrent generation, background appending and single-widget live append have no verified timing here.

The store injects 25 ms per read or write to expose I/O count. The source is short agent-supplied text. Source reads during a one-batch creation fall from two to one. The retry workload includes a separate explicit read in both versions. PostgreSQL, remote storage, HTTP, host planning, tool-argument generation, native widget resource fetch, model quality and actual prompt-to-card time are unmeasured. The synthetic skill-map creation and retry used 860 and 837 argument bytes. The written placement card used 397 bytes. Argument byte counts indicate input size only. The 50% prompt-to-first-card target and native whole-set regression criterion remain unverified.

## Reproduction

Measured on macOS 26.7.3 arm64, Node 22.22.2 and Chromium headless shell 159.0.8154.6. Run from the candidate checkout with DATABASE_URL unset.

```sh
npm ci
npx playwright-core install chromium --only-shell
# Use the original harness because the baseline predates text modules.
candidate=$(mktemp -d)
git archive 14ca0c0 | tar -x -C "$candidate"
ln -s "$PWD/node_modules" "$candidate/node_modules"
baseline=$(mktemp -d)
git archive 8e839bc pilot | tar -x -C "$baseline"
ln -s "$PWD/node_modules" "$baseline/node_modules"
(cd "$candidate" && BENCH_BASE_DIR="$baseline" node scripts/benchmark-creation.mjs) > creation-runs.jsonl
```

BENCH_SAMPLES controls pairs per workload and BENCH_IO_MS controls injected storage delay. The JSONL uses process-monotonic milliseconds and per-call argument bytes.

## Dashed reference lines in the Luma loop

The matched native prompt was “Use Supervisor to teach me this synthetic system with a topic diagram and a question. In a Luma loop the inlet fills the tank, the float closes the inlet at the upper mark, and the drain lowers the float to reopen the inlet. Use only this supplied source.” All runs used Opus 5.5 Medium in fresh chats, with one learner message. The native connector used deployed PR55. The parser experiment ran locally.

| Native revision / set | Seconds from submission to first observed embed, in submission order | Median | Failed create calls |
|---|---|---:|---:|
| Before PR55, earlier set | 83, 56, 61 | 61.0 | 2 |
| PR55, earlier set | 28.75, 35.07, 43.71 | 35.07 | 1 |
| PR55, fresh set A | 47.85, 29.25, 27.75 | 29.25 | 1 |
| PR55, fresh set B (launch order) | 50.25, 32.17, 52.95 | 50.25 | 2 |

Each failed call was followed by a successful retry. All six expanded errors across the earlier and fresh sets were MCP -32602 at `modules[0].content.html`. Five of their displayed requests contained an unsupported `stroke-dasharray="3 2"` on a line. The sixth showed a solid upper mark in the displayed portion. Claude truncated the requests, so other rejected markup is possible. The change accepts only two space-separated unsigned integers of up to five digits each on a line. It preserves the visual reference mark.

For the six fresh runs the median was 40.01 seconds, with 2/6 at or below 30.5 seconds. The browser sampled host status and iframe dimensions at a requested 150 ms interval. The first observed nonzero embed heights came before expansion to card height by 0.15–0.50 seconds. The cross-origin widget's first usable control and native time through Continue to the written question have no timestamp. Each finished reply described a complete diagram and question in the same batch. Three chats launched close together in each set. Wall time from the first send attempt to the last first embed was 47.85 seconds for A and 75.02 seconds for B. B's middle chat remained an unsent draft on the first click and submitted 42.68 seconds later. Its 32.17 seconds above starts with the successful click. The other five submitted on their first click.

The first three fresh chats displayed “Using … Create modules” by 13.65, 11.70 and 11.55 seconds. Another 34.20, 17.55 and 16.20 seconds elapsed before their embeds appeared. The first interval includes a retry. These UI events cover argument authoring, dispatch and host work together. Neither model-only authoring time nor native validator duration is observable. Raw host status transitions and iframe sizes are in `luma-native-pr55.jsonl`, with elapsed milliseconds from submission. Background scheduling can delay observation.

The local replay starts with prepared arguments, creates the supplied source, creates a diagram and a written prediction question in one batch, then presses Continue and waits for the answer field. PR55 gets an immediate retry with the dash attribute removed. The candidate submits once. Six paired measured learners per revision plus a warm-up pair, all completed. PR55 rejected 6/6 initial measured submissions and accepted 6/6 retries. The candidate accepted 6/6 initial submissions. The 25 ms simulated storage delay and the prepared retry exclude native model regeneration. Local medians in milliseconds:

| Revision | MCP creation | Reference validation | Session save | First enabled control | Diagram observed | Written answer visible after Continue / whole set |
|---|---:|---:|---:|---:|---:|---:|
| PR55 | 106.1 | 26.2 | 26.1 | 207.1 | 301.1 | 393.0 |
| Dashed line | 105.2 | 26.2 | 26.1 | 201.5 | 297.8 | 389.0 |

The latter two observations use sequential Playwright checks and include polling and interaction overhead. A preliminary control-only replay also accepted all six candidate calls. While adding the diagram observation, the initial probe waited indefinitely for a horizontal line to have a nonzero bounding box. Bounded probes on both revisions timed out on that assertion. The recorded run checks visible tank geometry and inspects the line attribute separately. The browser test also checks its computed dash pattern. Per-request results including warm-ups are in `luma-creation-runs.jsonl`. To reproduce, use the command above with baseline revision `14ca0c0` and set `BENCH_LUMA=1 BENCH_SAMPLES=6`. The patch still needs a matched native measurement on a connector serving this revision.

## Compact causal diagrams on deployed PR56

Twelve fresh Claude chats used Opus 5.5 Medium, the Luma source and the prompt quoted above. Each chat had one learner turn. Controls used the exact prompt. Treatments appended an authoring hint to prototype a connector instruction. Each round submitted treatment/control, control/treatment, treatment/control pairs, with overlapping chats. These small samples measure the prompt treatment on production. The unchanged learner prompt on a connector serving the new schema still needs verification.

| Round and condition | First embed, seconds | Median | First Create modules label → embed, seconds | SVG characters |
|---|---|---:|---|---|
| 1, control | 36.60, 35.22, 34.90 | 35.22 | 21.20, 22.42, 20.90 | 3147, 3111, 3014 |
| 1, single static labelled SVG | 41.50, 36.60, 37.00 | 37.00 | 16.40, 14.90, 15.60 | 1848, 1609, 1624 |
| 2, control | 29.80, 39.80, 35.01 | 35.01 | 19.60, 22.80, 20.59 | 2718, 3135, 2929 |
| 2, two text rows and concise criterion | 20.50, 19.00, 20.59 | 20.50 | 6.10, 5.80, 6.29 | 202, 164, 155 |

Round 1 appended “For the diagram, use one static labelled SVG showing the full feedback cycle in one view, with short causal labels and arrows. Pair it with a written prediction question in the same batch.” The first Create modules label appeared at 21.40–25.10 seconds with this instruction, versus 12.80–15.40 seconds in controls. The smaller generated SVG alone did not yield an earlier embed.

Round 2 appended “Use this compact diagram pattern: `<svg viewBox='0 0 340 90'><text x='8' y='25'>A → B → C</text><text x='8' y='60'>↑ ← D ← ↓</text></svg>`. Replace the placeholders with short cause-and-effect phrases that explain this system and show the return to the start. One prediction question, one-sentence marking criterion.” The schema example uses left-to-right reading order on both rows because reverse arrows around English phrases in the prototype were ambiguous. Each compact response explained filling, upper-mark closure and drain-driven reopening in the description and supplied a prediction question with a causal grading criterion (two blocked-drain scenarios and one working-drain scenario). Controls included step diagrams with sliders. The compact diagram gives up the slider and spatial tank illustration. The guidance applies specifically to short causal loops.

A 100 ms top-page poll measured from Send click to the first positive-height Supervisor iframe. All 12 chats reached one visible create_modules result with a diagram and freeText question. No retry was observed. The status poll cannot exclude hidden or short-lived retries. The native cross-origin control was not timed. The host label interval includes everything between the displayed label and the first embed.

Authenticated production replay used the six expanded first-round request bodies with source IDs remapped to fresh synthetic learners. Minified requests were 3,807–4,038 UTF-8 bytes with the static instruction and 5,405–5,665 bytes for controls. Median create_modules round trip was 0.39 seconds across six successes, with a 0.34–0.58 second range. Source creation plus create_modules took 0.68–0.96 seconds after connection. A preliminary replay using a prepared fixture hit a Vercel Blob 429 during source creation. A fresh attempt completed all six fixture replays. These timings cannot partition native model generation, dispatch, transport and host rendering.

In round 2 the six expanded requests were also replayed against production in submission order. A local Chromium host mounted the deployed widget, waited for Continue to pass Playwright click actionability checks, clicked it, and observed the written answer field. From source creation to actionable Continue the three compact runs took 1.25, 1.18 and 1.07 seconds, versus 1.22, 1.01 and 1.17 seconds for controls. The corresponding totals through the written answer field were 1.75, 1.64 and 1.48 seconds versus 1.65, 1.53 and 1.81 seconds. At a 390 px viewport all compact SVG text bounds fit their viewBox. Widget resource discovery and local host preparation preceded timing. All six passed without a replay retry.
