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

test("Chromium PDF preserves code clipboard whitespace, legacy note position and caption placement", async (t) => {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const bundle = await build({
    stdin: {
      contents: `
    import {pageLayout,renderPdf} from "./pilot/pdf-layout.ts";
    import {insertFigures} from "./pilot/figure-widget.ts";
    import {noteWidget} from "./pilot/note-widget.ts";
    Object.assign(window,{pageLayout,renderPdf,insertFigures,noteWidget});`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  const code = 'def label():\n    return "a  b"\n\n    return "repeat"';
  await page.setContent('<p>repeat</p><pre style="font-size:14px;line-height:28px"></pre><p>Figure 1. Caption</p>');
  await page
    .locator("pre")
    .evaluate((el, text) => (el.textContent = text), code);
  const task = getDocument({ data: new Uint8Array(await page.pdf()) });
  t.after(() => task.destroy());
  const pdf = await task.promise;
  const content = await (await pdf.getPage(1)).getTextContent();
  const source = content.items
    .map((i) => i.str)
    .join(" ")
    .replace(/\s+/gu, " ")
    .trim();
  await page.route("https://reader.test/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<section><div id="reader"></div></section>',
    }),
  );
  await page.goto("https://reader.test/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(
    ({ content, source }) => {
      const blocks = pageLayout(content, source);
      const offsets = renderPdf(reader, source, blocks);
      const start = source.lastIndexOf("repeat");
      insertFigures(
        reader,
        offsets,
        [
          {
            offset: source.indexOf("Figure 1."),
            label: "Figure 1",
            url: "data:,",
            page: 1,
            pageOffset: source.indexOf("Figure 1."),
          },
        ],
        async () => "data:,",
      );
      noteWidget(
        async () => ({}),
        () => {},
      )(
        reader,
        "module",
        "text",
        [
          {
            id: "saved",
            moduleId: "module",
            field: "text",
            start,
            end: start + 6,
            quote: "repeat",
            messages: [],
          },
        ],
        source,
        offsets,
      );
      const range = document.createRange();
      range.selectNodeContents(reader.querySelector("pre"));
      getSelection().addRange(range);
    },
    { content, source },
  );
  await page.keyboard.press("ControlOrMeta+c");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), code);
  assert.equal(await page.locator("pre mark").textContent(), "repeat");
  assert.equal(
    await page
      .locator(".pdf-figure")
      .evaluate((el) => el.nextSibling.textContent),
    "Figure 1. Caption",
  );
});

test("two consecutive short rows cannot silently shift cells into the first column", async (t) => {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(
    '<table style="width:500px">' +
      [
        ["A", "B", "C"],
        ["D", "E", "F"],
        ["", "H", "I"],
        ["", "K", "L"],
      ]
        .map(
          (row) =>
            "<tr>" +
            row.map((cell) => "<td>" + cell + "</td>").join("") +
            "</tr>",
        )
        .join("") +
      "</table>",
  );
  const task = getDocument({ data: new Uint8Array(await page.pdf()) });
  t.after(() => task.destroy());
  const pdf = await task.promise;
  const content = await (await pdf.getPage(1)).getTextContent();
  const source = content.items
    .map((i) => i.str)
    .join(" ")
    .replace(/\s+/gu, " ")
    .trim();
  const js = await build({
    stdin: {
      contents: 'export {pageLayout} from "./pilot/pdf-layout.ts"',
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "esm",
    write: false,
  });
  const { pageLayout } = await import(
    "data:text/javascript;base64," +
      Buffer.from(js.outputFiles[0].contents).toString("base64")
  );
  assert.deepEqual(pageLayout(content, source), []);
});
