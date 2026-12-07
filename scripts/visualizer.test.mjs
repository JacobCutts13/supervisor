import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { buildWidget } from "./build-widget.mjs";
import { mountActivity } from "./module-host.mjs";
import { steps } from "./fixtures/visualizer.mjs";

async function assertLabelsVisible(graphic, aspect) {
  const metrics = await graphic.locator("svg").evaluate(svg => {
    const view = svg.viewBox.baseVal;
    return {
      aspect: view.width / view.height,
      clipped: [...svg.querySelectorAll("text")].filter(label => {
        const box = label.getBBox();
        return box.x < view.x - 0.01 || box.y < view.y - 0.01 ||
          box.x + box.width > view.x + view.width + 0.01 ||
          box.y + box.height > view.y + view.height + 0.01;
      }).map(label => label.textContent),
    };
  });
  assert.deepEqual(metrics.clipped, []);
  assert.ok(Math.abs(metrics.aspect - aspect) < 0.001);
}

for (const width of [360, 640])
  for (const theme of ["light", "dark"]) {
    test(`visualizer steps and Continue at ${width} in ${theme}`, async (t) => {
      const browser = await chromium.launch();
      t.after(() => browser.close());
      const page = await browser.newPage({
        viewport: { width, height: 800 },
        colorScheme: theme,
        reducedMotion: width === 360 ? "reduce" : "no-preference",
      });
      const rootPaint = theme === "dark" ? 'class="c-blue"' : width === 360 ? 'fill="#ff0000"' : 'fill="none"';
      const expectedFill = theme === "dark" ? "rgb(55, 126, 192)" : width === 360 ? "rgb(255, 0, 0)" : "none";
      const module = {
        id: "visual",
        type: "visualizer",
        content: {
          title: "Circle radius",
          description: "The circle grows.",
          html: steps.replaceAll("</svg>", '<text x="610" y="12" fill="currentColor">Radius increases</text><line x1="10" y1="35" x2="80" y2="35" stroke="currentColor" stroke-dasharray="3 2"/></svg>').replaceAll('class="c-blue"', "").replaceAll("<svg ", `<svg ${rootPaint} `),
        },
        knowledgeSourceRefs: [{ knowledgeSourceId: "sample" }],
        attempts: [],
      };
      const next = {
        ...module,
        id: "next",
        type: "summary",
        content: { text: "Next passage" },
      };
      const calls = [];
      const frame = await mountActivity(
        page,
        await buildWidget(),
        {},
        {
          content: [],
          structuredContent: { modules: [module, next] },
          _meta: {
            evidencePreviews: {
              visual: [{ title: "Circle study", excerpt: "A larger radius." }],
            },
            noteWidgetKey: "a".repeat(64),
          },
        },
        async (request) => {
          calls.push(request);
          return {
            structuredContent: {
              modules: [
                {
                  ...module,
                  attempts: [
                    { id: request.arguments.attemptId, choiceIndices: [] },
                  ],
                },
              ],
            },
            content: [],
          };
        },
        undefined,
        { theme },
      );
      const graphic = frame.frameLocator('iframe[title="Circle radius"]');
      await graphic.locator('circle[r="80"]').waitFor();
      await assertLabelsVisible(graphic, 680 / 240);
      assert.equal(await graphic.locator("circle").evaluate((el) => getComputedStyle(el).fill), expectedFill);
      assert.equal(await graphic.locator("line").evaluate((line) => getComputedStyle(line).strokeDasharray), "3px, 2px");
      assert.equal(await frame.locator("iframe").getAttribute("sandbox"), "");
      assert.equal(
        await graphic
          .locator("svg")
          .evaluate((el) => getComputedStyle(el).animationName),
        width === 360 ? "none" : "appear",
      );
      assert.ok(
        (await frame.getByRole("slider").boundingBox()).width > width / 2,
      );
      await frame.getByRole("slider").press("ArrowRight");
      await graphic.locator('circle[r="100"]').waitFor();
      await assertLabelsVisible(graphic, 680 / 240);
      await frame.getByText("Step 2 of 2").waitFor();
      const source = frame.getByRole("button", { name: "Source 1" });
      await source.press("Enter");
      await frame.getByText("A larger radius.").waitFor();
      await frame
        .getByRole("button", { name: "Close", exact: true })
        .press("Escape");
      assert.equal(calls.length, 0);
      await frame.getByRole("button", { name: "Continue →" }).press("Enter");
      await frame.getByText("Next passage").waitFor();
      await graphic.locator('circle[r="100"]').waitFor();
      assert.equal(calls.length, 1);
    });
  }

test("unrenderable saved visual keeps its caption and progression", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const module = {
    id: "legacy",
    type: "visualizer",
    content: {
      title: "Radius",
      description: "Increasing the radius enlarges the circle.",
      html: "<figure/>",
    },
    attempts: [],
    knowledgeSourceRefs: [],
  };
  const frame = await mountActivity(
    page,
    await buildWidget(),
    {},
    {
      content: [],
      structuredContent: { modules: [module] },
      _meta: { noteWidgetKey: "a".repeat(64) },
    },
    () => {
      throw Error("Displaying the fallback must not save progress.");
    },
  );
  await frame.getByText(module.content.description).waitFor();
  assert.equal(await frame.locator("iframe").count(), 0);
  assert.ok(
    await frame.getByRole("button", { name: "Continue →" }).isEnabled(),
  );
});

test("static diagram fits grouped labels at a nonzero viewBox origin", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const html = '<svg viewBox="10 20 200 100"><title>Flow</title><desc>Two readings</desc><g font-size="9"><text x="6" y="22">Start</text><text x="180" y="120">Next reading</text></g></svg>';
  const module = { id: "flow", type: "visualizer", content: { title: "Flow", description: "Two readings", html }, attempts: [], knowledgeSourceRefs: [] };
  const frame = await mountActivity(page, await buildWidget(), {}, {
    content: [], structuredContent: { modules: [module] }, _meta: {},
  }, () => { throw Error("Rendering a diagram must not write progress"); });
  const graphic = frame.frameLocator('iframe[title="Flow"]');
  await graphic.getByText("Next reading").waitFor();
  await assertLabelsVisible(graphic, 2);
  assert.equal(await graphic.locator("desc").textContent(), "Two readings");
  assert.equal(await frame.getByRole("slider").count(), 0);
});
