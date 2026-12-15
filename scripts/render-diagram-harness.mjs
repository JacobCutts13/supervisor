#!/usr/bin/env node
// Preview an arbitrary <!doctype html> visualizer file through the built module widget.
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { buildWidget } from "./build-widget.mjs";
import { mountActivity } from "./module-host.mjs";

const path = process.argv[2];
if (!path) {
  console.error("Usage: node scripts/render-diagram-harness.mjs <diagram.html>");
  process.exit(1);
}

const html = readFileSync(path, "utf8");
const viewport = { width: Number(process.env.WIDTH) || 390, height: Number(process.env.HEIGHT) || 820 };
const browser = await chromium.launch({ headless: false });
const page = await browser.newPage({ viewport });
const module = {
  id: "preview",
  type: "visualizer",
  content: { title: "Preview", description: "Local diagram harness.", html },
  knowledgeSourceRefs: [],
  attempts: [],
};
await mountActivity(
  page,
  await buildWidget(),
  {},
  { content: [], structuredContent: { modules: [module], continuedModuleIds: [module.id] }, _meta: { noteWidgetKey: "a".repeat(64) } },
  () => { throw Error("Harness does not call tools."); },
);
console.log(`Diagram harness: ${path} at ${viewport.width}x${viewport.height}. Close the browser to exit.`);
await new Promise((resolve) => browser.on("disconnected", resolve));