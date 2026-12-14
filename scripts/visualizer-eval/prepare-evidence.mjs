#!/usr/bin/env node
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";

const root = resolve(process.argv[2] ?? "");
const outRoot = resolve(process.argv[3] ?? root, "evidence");
if (!root || !existsSync(resolve(root, "prompt.txt"))) {
  console.error("Usage: node prepare-evidence.mjs <capture-root> [evidence-parent]");
  process.exit(1);
}

const specs = [
  { src: root, key: ". " },
  { src: resolve(root, "tweak"), key: "tweak " },
  { src: resolve(root, "grounded"), key: "grounded " },
];

function captureLog(dir, key) {
  const local = resolve(dir, "results.log");
  const text = existsSync(local)
    ? readFileSync(local, "utf8")
    : existsSync(resolve(dir, "..", "results.log"))
      ? readFileSync(resolve(dir, "..", "results.log"), "utf8")
      : "";
  if (!text) return "";
  return text
    .split(/(?=^(?:\.|tweak|grounded) \d+ )/m)
    .filter((block) => block.startsWith(key))
    .join("\n");
}

for (const { src, key } of specs) {
  if (!existsSync(resolve(src, "prompt.txt"))) continue;
  const dest = resolve(outRoot, basename(src) || "minimal");
  mkdirSync(dest, { recursive: true });
  copyFileSync(resolve(src, "prompt.txt"), resolve(dest, "prompt.txt"));
  writeFileSync(resolve(dest, "capture.log"), captureLog(src, key).trimEnd() + "\n");
  for (const name of ["302", "582"])
    for (const theme of ["light", "dark"])
      for (const state of ["start", "failed", "uneven", "reset"]) {
        const file = `${name}${theme}${state}.png`;
        const from = resolve(src, file);
        if (!existsSync(from)) continue;
        const to = resolve(dest, file);
        try {
          linkSync(from, to);
        } catch {
          copyFileSync(from, to);
        }
      }
  console.log(dest);
}