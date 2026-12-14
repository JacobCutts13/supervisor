import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const base = "/tmp/diagram-eval.9wC56D";
const evidence = `${base}/evidence`;
const out = "/tmp/diagram-eval.9wC56D/supervisor-rack-gallery.html";
const skip = !existsSync(resolve(base, "prompt.txt"))
  ? "missing local rack captures under /tmp/diagram-eval.9wC56D"
  : false;

function prepare() {
  execFileSync(
    "node",
    ["scripts/visualizer-eval/prepare-evidence.mjs", base, base],
    { cwd: root },
  );
}

function build() {
  prepare();
  const dirs = ["diagram-eval.9wC56D", "tweak", "grounded"].map((n) =>
    resolve(evidence, n),
  );
  execFileSync(
    "node",
    ["scripts/visualizer-eval/build-gallery.mjs", "--out", out, ...dirs],
    { cwd: root },
  );
}

test("build-gallery accepts two dirs without --out", { skip }, () => {
  prepare();
  const dirs = ["diagram-eval.9wC56D", "tweak"].map((n) => resolve(evidence, n));
  const defaultOut = resolve(root, "scripts/visualizer-eval/results/index.html");
  execFileSync(
    "node",
    ["scripts/visualizer-eval/build-gallery.mjs", ...dirs],
    { cwd: root },
  );
  const html = readFileSync(defaultOut, "utf8");
  assert.match(html, /Blind comparison/);
  assert.match(html, /tweak/);
  assert.match(html, /diagram-eval\.9wC56D|prompt/);
});

test("build-gallery rejects four specimen directories", () => {
  assert.throws(
    () =>
      execFileSync(
        "node",
        [
          "scripts/visualizer-eval/build-gallery.mjs",
          "/a",
          "/b",
          "/c",
          "/d",
        ],
        { cwd: root, stdio: "pipe" },
      ),
    (err) => err.status === 1,
  );
});

test("build-gallery embeds specimens without diagram sources", { skip }, () => {
  build();
  const html = readFileSync(out, "utf8");
  assert.match(html, /data:image\/png;base64,/);
  assert.match(html, /Unverified — capture missing|Before/);
  assert.match(html, /diagram markup is not executed/);
  assert.ok(!html.includes("diagram.html"));
  assert.ok(!html.includes("Reviewer reference"));
});

test("gallery layout at mobile and desktop widths", { skip }, async () => {
  build();
  const browser = await chromium.launch();
  try {
    for (const [vpw, capture, minImg] of [
      [360, "302", 240],
      [1280, "582", 400],
    ]) {
      const page = await browser.newPage({ viewport: { width: vpw, height: 900 } });
      await page.goto(pathToFileURL(out).href);
      await page.selectOption("#w", capture);
      for (const theme of ["light", "dark"]) {
        await page.selectOption("#t", theme);
        const docW = await page.evaluate(() => document.documentElement.scrollWidth);
        assert.ok(docW <= vpw + 2, `horizontal overflow ${docW} > ${vpw} (${capture}/${theme})`);
        const widths = await page.locator(".mode:not([hidden]) img").evaluateAll((imgs) =>
          imgs.map((i) => i.getBoundingClientRect().width),
        );
        assert.ok(widths.length >= 4, "expected visible captures");
        for (const w of widths) assert.ok(w >= minImg, `img width ${w} < ${minImg} at ${vpw}px`);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});