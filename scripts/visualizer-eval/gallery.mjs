const escape = (text) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function gallery({ cases, runs, controls, revision, chromium }) {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Supervisor · Visualizer evaluation</title>
<style>
body{font:16px/1.5 system-ui;margin:3vw auto;padding:0 2vw;max-width:1280px;color:#182638;background:#f4f6f9}
select,summary{font:inherit;cursor:pointer;padding:6px}article{border-top:1px solid #bac8da;margin-top:2em}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:16px}figure{margin:0;min-width:0}img{display:block;max-width:100%;margin:10px auto}
figcaption{text-align:center;font-weight:600}pre{white-space:pre-wrap;overflow-wrap:anywhere}
details{background:white;padding:10px}h1,h2{letter-spacing:-.03em}
@media(max-width:680px){.pair{grid-template-columns:1fr}}
</style>
<h1>Supervisor · Visualizer evaluation</h1>
<p><b>${runs.filter((r) => r.pass).length} of ${runs.length} configurations passed</b> · <a href="#independent">Jump to independent samples</a></p>
<p>One current widget and one isolated prototype. Compare A and B before revealing each pair.
For each, write the takeaway, then rate clarity, visual hierarchy and teaching value separately
(0 misleading, 1 needs explanation, 2 stands alone). Which cue explains the change? Human scores remain unverified.</p>
<label>Viewport <select id="width"><option>360</option><option>640</option></select></label>
<label>Theme <select id="theme"><option>light</option><option>dark</option></select></label>
${cases
  .map((c, index) => {
    const order = index % 2 ? ["svg", "html"] : ["html", "svg"];
    return `<article id="${c.id}"><h2>${c.title}</h2><p>${c.input}</p>
  ${[360, 640]
    .flatMap((width) =>
      ["light", "dark"].map((theme) => {
        const pair = order.map((format) =>
          runs.find(
            (r) =>
              r.id === c.id &&
              r.width === width &&
              r.theme === theme &&
              r.format === format,
          ),
        );
        return `<div data-mode="${width}${theme}"><div class="pair">${pair
          .map(
            (r, i) => `<figure>
      <figcaption>${"AB"[i]}</figcaption>${["Before", "After"]
        .map(
          (label, j) => `<small>${label}</small>
      ${r.states[j] ? `<img alt="${label}" src="${r.states[j].image}">` : "Unverified — capture missing"}`,
        )
        .join("")}</figure>`,
          )
          .join("")}</div>
      <details><summary>Reveal formats, expected takeaway and checks</summary>
      <p>${c.takeaway} <a href="${c.source}">Concept reference</a> · synthetic inputs</p>
      <p>${c.prompts ? "Separate Codex contexts. Exact prompts and unaltered submitted diagrams. Task counts and labels checked. Inspect task placement and failure cues manually." : "Codex-authored paired fixtures, edited together. Prompts below are reconstructions. No independent generation transcripts."}</p>
      ${pair
        .map(
          (
            r,
            i,
          ) => `<p><b>${"AB"[i]} · ${r.format === "svg" ? "Current Supervisor SVG" : "HTML prototype only"} · ${r.pass ? "PASS" : "FAIL"}</b></p>
      <p>${escape(r.prompt)}</p><pre>${escape(JSON.stringify({ checks: r.states.map((s) => s.checks), error: r.error, probe: r.probe, requests: r.requests }, null, 2))}</pre>`,
        )
        .join("")}
      </details></div>`;
      }),
    )
    .join("")}</article>`;
  })
  .join("")}
<p>Negative controls · ${Object.entries(controls)
    .map(([key, ok]) => key + " " + (ok ? "PASS" : "FAIL"))
    .join(", ")}</p>
<p>${revision} · Chromium ${chromium} · <a href="report.json">Raw evidence</a> · null = unverified or inapplicable</p>
<script>
function show(){
  const mode = document.querySelector("#width").value + document.querySelector("#theme").value;
  for (const el of document.querySelectorAll("[data-mode]")) el.hidden = el.dataset.mode !== mode;
}
document.addEventListener("change",show); show();
</script>`;
}
