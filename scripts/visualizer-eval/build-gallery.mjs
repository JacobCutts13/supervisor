#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

const esc = (t) => t.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const png = (p) => `data:image/png;base64,${readFileSync(p).toString("base64")}`;

const args = process.argv.slice(2);
const dirs = [];
let out = resolve("scripts/visualizer-eval/results/index.html");
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--out") {
    out = resolve(args[++i] ?? "");
    continue;
  }
  dirs.push(resolve(args[i]));
}

if (dirs.length < 2 || dirs.length > 3) {
  console.error("Usage: node build-gallery.mjs [--out file.html] <specimen-dir>2..3");
  process.exit(1);
}

const widths = [302, 582];
const themes = ["light", "dark"];
const states = [
  ["start", "Before"],
  ["failed", "After"],
];
const pairs = Array.from({ length: dirs.length - 1 }, (_, i) => [i, i + 1]);

const specimens = dirs.map((dir, i) => {
  const shots = {};
  for (const w of widths)
    for (const th of themes)
      for (const [st] of states) {
        const f = resolve(dir, `${w}${th}${st}.png`);
        if (existsSync(f)) shots[`${w}${th}${st}`] = png(f);
      }
  const cap = resolve(dir, "capture.log");
  return {
    name: basename(resolve(dir)) || `specimen-${i + 1}`,
    prompt: readFileSync(resolve(dir, "prompt.txt"), "utf8").trim(),
    log: existsSync(cap) ? readFileSync(cap, "utf8").trim() : "",
    shots,
  };
});

let body = "";
for (const [pi, [L, R]] of pairs.entries()) {
  const order = Math.random() < 0.5 ? [L, R] : [R, L];
  body += `<section><h2>Blind comparison${pairs.length > 1 ? ` · ${pi + 1}` : ""}</h2><p>Compare A and B before reveal.</p>`;
  for (const w of widths)
    for (const th of themes) {
      const mode = `${w}${th}`;
      const cols = order
        .map((ix, j) => {
          const s = specimens[ix];
          const imgs = states
            .map(([st, lb]) => {
              const src = s.shots[`${mode}${st}`];
              return `<figure><figcaption>${lb}</figcaption>${
                src
                  ? `<img alt="${lb}" src="${src}" width="${w}">`
                  : `<p class="missing">Unverified — capture missing</p>`
              }</figure>`;
            })
            .join("");
          return `<article><h3>${"AB"[j]}</h3>${imgs}</article>`;
        })
        .join("");
      body += `<div class="mode" data-mode="${mode}"><div class="pair">${cols}</div></div>`;
    }
  body += `<details><summary>Reveal prompts and capture notes</summary>`;
  for (let j = 0; j < order.length; j++) {
    const s = specimens[order[j]];
    body += `<p><b>${"AB"[j]} · ${esc(s.name)}</b></p><pre>${esc(s.prompt)}</pre>`;
    if (s.log) body += `<pre>${esc(s.log)}</pre>`;
    else body += `<p><em>No capture.log in this specimen directory.</em></p>`;
  }
  body += `</details></section>`;
}

const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Supervisor · diagram comparison</title>
<style>
body{font:16px/1.5 system-ui;box-sizing:border-box;max-width:1280px;margin:auto;padding:16px;background:#f4f6f9;color:#182638;overflow-x:auto}
*,*:before,*:after{box-sizing:inherit}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,610px));justify-content:center;gap:16px}
.pair article{background:#fff;border:1px solid #bac8da;border-radius:8px;padding:12px;width:auto;min-width:0;max-width:610px}
figure{margin:0;text-align:center}img{width:auto;max-width:100%;height:auto;display:inline-block}
.missing{margin:12px 0;padding:16px;border:1px dashed #94a3b8;color:#475569;text-align:center;font-size:14px}
pre{background:#fff;padding:8px;white-space:pre-wrap;overflow-wrap:anywhere}
.mode[hidden]{display:none}textarea{width:100%;min-height:4em;font:inherit}
@media(max-width:1320px){.pair{grid-template-columns:1fr;justify-items:center}}
</style>
<h1>Supervisor · diagram comparison</h1><p>Screenshots and prompts only; diagram markup is not executed.</p>
<label>Width <select id="w"><option>302</option><option>582</option></select></label> <label>Theme <select id="t"><option>light</option><option>dark</option></select></label>
<div><h2>Reviewer rubric (human)</h2><ul>
<li><b>Takeaway</b> — one sentence for the learner</li>
<li><b>Factual use of prompt</b> — 0 misleading · 1 mostly right · 2 no invented rules</li>
<li><b>Legibility</b> — 0 unreadable · 1 effort · 2 clear in frame</li>
<li><b>Teaching value</b> — 0 needs narration · 1 partial · 2 stands alone</li></ul>
<textarea placeholder="Notes…"></textarea></div>${body}
<script>const w=document.querySelector("#w"),t=document.querySelector("#t");function s(){const m=w.value+t.value;for(const e of document.querySelectorAll(".mode"))e.hidden=e.dataset.mode!==m}s(),w.onchange=t.onchange=s</script>`;

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(out, specimens.length, "specimens", pairs.length, "pairs");