import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const base = "/tmp/diagram-eval.9wC56D";
const out = "/tmp/supervisor-visualizer-eval-gallery.test.html";

test("build-gallery embeds rack specimens without diagram sources", {
  skip: !existsSync(resolve(base, "prompt.txt"))
    ? "missing local rack captures under /tmp/diagram-eval.9wC56D"
    : false,
}, () => {
  execFileSync(
    "node",
    [
      "scripts/visualizer-eval/build-gallery.mjs",
      "--out",
      out,
      base,
      `${base}/tweak`,
      `${base}/grounded`,
    ],
    { cwd: root },
  );
  const html = readFileSync(out, "utf8");
  assert.match(html, /data:image\/png;base64,/);
  assert.match(html, /Reveal prompts/);
  assert.match(html, /diagram markup is not executed/);
  assert.doesNotMatch(html, /<script[^>]+src=/);
  assert.ok(!html.includes("diagram.html"));
});