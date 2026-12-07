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
baseline=$(mktemp -d)
git archive 8e839bc pilot | tar -x -C "$baseline"
ln -s "$PWD/node_modules" "$baseline/node_modules"
BENCH_BASE_DIR="$baseline" node scripts/benchmark-creation.mjs > creation-runs.jsonl
```

BENCH_SAMPLES controls pairs per workload and BENCH_IO_MS controls injected storage delay. The JSONL uses process-monotonic milliseconds and per-call argument bytes.
