// Synthetic exercises. The references motivate the concepts, not the sample values.
export const cases = [
  {
    id: "racks",
    scale: "Tasks per rack · max 2",
    title: "One rack goes offline",
    source:
      "https://kubernetes.io/docs/concepts/scheduling-eviction/topology-spread-constraints/",
    input:
      "Six running tasks, two per rack A/B/C. Lose rack B before rescheduling.",
    takeaway: "Two tasks stop together. Four of six keep running on A and C.",
    action: "Lose rack B",
    states: [
      ["6 of 6 running", ["A · 2", "B · 2", "C · 2"], [1, 1, 1]],
      ["4 of 6 running", ["A · 2", "B · 0", "C · 2"], [1, 0, 1]],
    ],
  },
  {
    id: "budget",
    scale: "Budget only · 259.2 s",
    title: "99.99% uptime over 30 days",
    source: "https://sre.google/sre-book/availability-table/",
    input:
      "Time-based 99.99% availability over exactly 30 days. Spend 120 seconds down. Show seconds remaining on a fixed budget-only scale.",
    takeaway:
      "30 × 86400 × 0.0001 = 259.2 seconds allowed. 139.2 seconds remain.",
    action: "Spend 120 s",
    states: [
      ["259.2 s left", ["Used 0 s", "Left 259.2 s"], [0, 1]],
      [
        "139.2 s left",
        ["Used 120 s", "Left 139.2 s"],
        [120 / 259.2, 139.2 / 259.2],
      ],
    ],
  },
  {
    id: "tail",
    scale: "Latency · count out of 100",
    title: "Latency across 100 requests",
    source: "https://sre.google/sre-book/service-level-objectives/",
    input:
      "100 requests: 90 at 50 ms, 10 at 200 ms. Move two from 200 to 900 ms. Compare counts, median and nearest-rank p99.",
    takeaway:
      "The median stays at 50 ms while request 99 in sorted order moves from 200 to 900 ms.",
    action: "Slow two requests",
    states: [
      [
        "p50 50 ms · p99 200 ms",
        ["50 ms · 90", "200 ms · 10", "900 ms · 0"],
        [0.9, 0.1, 0],
      ],
      [
        "p50 50 ms · p99 900 ms",
        ["50 ms · 90", "200 ms · 8", "900 ms · 2"],
        [0.9, 0.08, 0.02],
      ],
    ],
  },
];

export function prompt(c, format) {
  return `Teach this in one interactive before/after ${format === "svg" ? "Supervisor SVG figure with two steps" : "self-contained scriptless HTML diagram with inline CSS"}. ${c.input}`;
}

cases.push({
  id: "independent",
  title: "Rack failure · independent Codex samples",
  source: cases[0].source,
  input: cases[0].input,
  takeaway: cases[0].takeaway,
  prompts: {
    html: "Act as Codex author. Write /tmp/rack-candidate.html only. Exact exercise: Teach this in one interactive before/after self-contained scriptless HTML diagram with inline CSS. Six running tasks, two per rack A/B/C. Lose rack B before rescheduling. Embedding contract width 302–582px, height 192px, light/dark, keyboard usable, no external assets, navigation or scripts. No other files. Return short explanation.",
    svg: "Act as Codex author. Write /tmp/rack-candidate.svg only. Exact exercise: Teach this in one interactive before/after Supervisor SVG figure with two steps. Six running tasks, two per rack A/B/C. Lose rack B before rescheduling. Embedding contract width 302–582px, height 192px, light/dark. Format <figure> containing two svg each with viewBox, only rect, line, circle, text, g with numeric coordinates, font-size, hex fill/stroke. Host handles step slider. No other files. Return short explanation.",
  },
});
