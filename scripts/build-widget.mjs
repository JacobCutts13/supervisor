import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

export async function buildWidget(entry = "src/widget.ts") {
  const widget = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    minify: true,
  });
  const css = readFileSync(resolve(dirname(entry), "module-widget.css"), "utf8");
  const font = new URL(import.meta.resolve("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"));
  const license = readFileSync(new URL("../LICENSE", font), "utf8");
  const source = widget.outputFiles[0].text.replaceAll("</script", "<\\/script");
  return `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>
/* ${license} */
@font-face { font-family: Inter; src: url(data:font/woff2;base64,${readFileSync(font, "base64")}); font-weight: 100 900; }
body{font:16px Georgia;color:light-dark(#050505,#ffffff);background:light-dark(#ffffff,#050505)}
html{color-scheme:light dark}main{max-width:40em;margin:auto;padding:12px}
button{display:block;padding:12px;margin:6px 0;width:100%;text-align:left;color:inherit;background:transparent;border:1px solid}
${css}
${readFileSync(new URL("../src/ui.css", import.meta.url), "utf8")}</style><main aria-live="polite">Opening Supervisor…</main><script>${source}</script>`;
}
