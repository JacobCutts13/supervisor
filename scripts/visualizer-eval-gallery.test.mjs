import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import { chromium } from "playwright-core";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const base = "/tmp/diagram-eval.9wC56D";
const out = `${base}/supervisor-rack-gallery.html`;
const skip = !existsSync(resolve(base, "prompt.txt"))
  ? "missing local rack captures under /tmp/diagram-eval.9wC56D"
  : false;
const specimenDirs = () => [base, `${base}/tweak`, `${base}/grounded`];

test("build-gallery rejects four specimen directories", () => {
  assert.throws(
    () =>
      execFileSync(
        "node",
        ["scripts/visualizer-eval/build-gallery.mjs", "/a", "/b", "/c", "/d"],
        { cwd: root, stdio: "pipe" },
      ),
    (err) => err.status === 1,
  );
});

test("build-gallery output and 1:1 screenshot widths", { skip }, async () => {
  execFileSync(
    "node",
    [
      "scripts/visualizer-eval/build-gallery.mjs",
      "--out",
      out,
      ...specimenDirs(),
    ],
    { cwd: root },
  );
  const html = readFileSync(out, "utf8");
  assert.match(html, /data:image\/png;base64,/);
  assert.ok(!html.includes("diagram.html"));

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(pathToFileURL(out).href);
    for (const [capture, expected] of [
      ["302", 302],
      ["582", 582],
    ]) {
      await page.selectOption("#w", capture);
      await page.selectOption("#t", "light");
      const widths = await page
        .locator(".mode:not([hidden]) img")
        .evaluateAll((imgs) => imgs.map((i) => Math.round(i.getBoundingClientRect().width)));
      assert.ok(widths.length >= 4);
      for (const w of widths) {
        assert.ok(
          Math.abs(w - expected) <= 1,
          `expected ${expected}px captures, got ${widths.join(",")}`,
        );
      }
    }
    await page.setViewportSize({ width: 360, height: 900 });
    await page.selectOption("#w", "302");
    const stacked = await page
      .locator(".mode:not([hidden]) img")
      .first()
      .evaluate((i) => Math.round(i.getBoundingClientRect().width));
    assert.ok(stacked >= 280 && stacked <= 302);
  } finally {
    await browser.close();
  }
});