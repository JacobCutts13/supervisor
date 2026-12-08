import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright-core";

test("reader renders headings, wrapped and nested items, indented code and aligned table cells", async (t) => {
  const bundle = await build({
    stdin: {
      contents: `
    import { pageLayout, renderPdf } from "./pilot/pdf-layout.ts";
    Object.assign(window,{pageLayout,renderPdf});`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(
    '<main data-modules><section><div id="passage"></div></section></main>',
  );
  await page.addStyleTag({
    content: await readFile("pilot/module-widget.css", "utf8"),
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  for (const width of [360, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    const result = await page.evaluate(() => {
      const items = [
        ["Title", 10, 200, 18],
        ["repeat", 10, 170],
        ["• repeat", 10, 140],
        ["wrapped", 24, 126],
        ["◦ nested", 25, 110],
        ["function", 10, 90, 10, "code"],
        ["return", 22, 78, 10, "code"],
        ["A", 10, 60],
        ["B", 100, 60],
        ["C", 10, 45],
        ["D", 100, 45],
      ].map(([str, x, y, height = 10, fontName = "body"]) => ({
        str,
        height,
        width: str.length * 6,
        dir: "ltr",
        fontName,
        transform: [height, 0, 0, height, x, y],
      }));
      const source = items.map((i) => i.str).join(" ");
      const content = {
        items,
        styles: {
          body: { fontFamily: "serif" },
          code: { fontFamily: "monospace" },
        },
      };
      const blocks = pageLayout(content, source);
      const positions = renderPdf(passage, source, blocks);
      return {
        heading: passage.querySelector("h3")?.textContent,
        list: [...passage.querySelectorAll("li")].map(
          (el) => el.firstChild.textContent,
        ),
        nested: !!passage.querySelector("li > ul > li"),
        second: positions.get(passage.querySelector("li").firstChild),
        code: passage.querySelector("pre")?.innerText,
        cells: [...passage.querySelectorAll("td")].map((el) =>
          el.textContent.trim(),
        ),
        fits: document.documentElement.scrollWidth === innerWidth,
        ambiguous: pageLayout({ ...content, items: items.slice(0, -2) }, source)
          .length,
      };
    });
    assert.deepEqual(result, {
      heading: "Title",
      list: ["• repeat wrapped", "◦ nested"],
      nested: true,
      second: 13,
      code: "function\n  return",
      cells: ["A", "B", "C", "D"],
      fits: true,
      ambiguous: 0,
    });
  }
});
