import { build } from "esbuild";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { buildWidget } from "./build-widget.mjs";
writeFileSync("study-widget.html", await buildWidget());
mkdirSync(".desktop-build", { recursive: true });
await build({
  entryPoints: ["desktop/relay.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: ".desktop-build/relay.cjs",
  minify: true,
});
copyFileSync("desktop/manifest.json", ".desktop-build/manifest.json");
mkdirSync("public", { recursive: true });
execFileSync(
  "zip",
  ["-q", "-X", "../public/supervisor.mcpb", "manifest.json", "relay.cjs"],
  { cwd: ".desktop-build" },
);
