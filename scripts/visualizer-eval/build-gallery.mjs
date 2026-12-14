#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

const esc = (t) => t.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const png = (p) => `data:image/png;base64,${readFileSync(p).toString("base64")}`;
const args = process.argv.slice(2);
const oi = args.indexOf("--out");
const out = resolve(oi >= 0 ? args[oi + 1] : "scripts/visualizer-eval/results/index.html");
const dirs = args.filter((a, i) => a !== "--out" && i !== oi + 1);
if (dirs.length < 2) {
  console.error("Usage: node build-gallery.mjs --out <file.html> <specimen-dir>…");
  process.exit(1);
}

const titles = { tweak: "Embed size guidance", grounded: "Grounded facts" };
const widths = [302, 582];
const themes = ["light", "dark"];
const states = [["start", "Healthy"], ["failed", "Rack B fails"]];
const pairs = dirs.length > 2 ? [[0, 1], [1, 2]] : [[0, 1]];

const readLog = (dir, index) => {
  const cap = resolve(dir, "capture.log");
  if (existsSync(cap)) return readFileSync(cap, "utf8");
  const name = basename(resolve(dir));
  const prefix = index === 0 ? ". " : `${name} `;
  const local = resolve(dir, "results.log");
  const text = existsSync(local)
    ? readFileSync(local, "utf8")
    : existsSync(resolve(dir, "..", "results.log"))
      ? readFileSync(resolve(dir, "..", "results.log"), "utf8")
      : "";
  if (!text) return "";
  return prefix === ". " && text.includes("\ntweak ")
    ? text.split("\n").filter((l) => l.startsWith(". ")).join("\n")
    : text.split("\n").filter((l) => l.startsWith(prefix)).join("\n") || text;
};

const specimens = dirs.map((dir, i) => {
  const name = basename(resolve(dir)) || "specimen";
  const shots = {};
  for (const w of widths)
    for (const th of themes)
      for (const [st] of states) {
        const f = resolve(dir, `${w}${th}${st}.png`);
        if (existsSync(f)) shots[`${w}${th}${st}`] = png(f);
      }
  return {
    title: titles[name] ?? (i ? name : "Minimal prompt"),
    prompt: readFileSync(resolve(dir, "prompt.txt"), "utf8").trim(),
    log: readLog(dir, i).trim(),
    shots,
  };
});

let body = "";
for (const [L, R] of pairs) {
  const order = Math.random() < 0.5 ? [L, R] : [R, L];
  body += `<section><h2>Rack failure · blind comparison</h2><p>Compare A and B before reveal.</p>`;
  for (const w of widths)
    for (const th of themes) {
      const mode = `${w}${th}`;
      const cols = order
        .map((ix, j) => {
          const s = specimens[ix];
          const imgs = states
            .map(([st, lb]) =>
              s.shots[`${mode}${st}`]
                ? `<figure><figcaption>${lb}</figcaption><img alt="${lb}" src="${s.shots[`${mode}${st}`]}"></figure>`
                : "",
            )
            .join("");
          return imgs ? `<article><h3>${"AB"[j]}</h3>${imgs}</article>` : "";
        })
        .join("");
      if (cols) body += `<div class="mode" data-mode="${mode}"><div class="pair">${cols}</div></div>`;
    }
  body += `<details><summary>Reveal prompts and capture notes</summary>`;
  for (const ix of order) {
    const s = specimens[ix];
    body += `<p><b>${"AB"[order.indexOf(ix)]} · ${esc(s.title)}</b></p><pre>${esc(s.prompt)}</pre>`;
    if (s.log) body += `<pre>${esc(s.log)}</pre>`;
  }
  body += `<p><b>Reviewer reference:</b> Two tasks on rack B stop together; four of six still run on A and C before rescheduling.</p></details></section>`;
}

const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Supervisor · diagram comparison</title>
<style>body{font:16px/1.5 system-ui;max-width:1100px;margin:auto;padding:2vw;background:#f4f6f9;color:#182638}.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}.pair article{background:#fff;border:1px solid #bac8da;border-radius:8px;padding:8px}img{max-width:100%;display:block;margin:auto}pre{background:#fff;padding:8px;white-space:pre-wrap}.mode[hidden]{display:none}textarea{width:100%;min-height:4em;font:inherit}</style>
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