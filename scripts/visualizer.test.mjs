import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { buildWidget } from "./build-widget.mjs";
import { mountActivity } from "./module-host.mjs";
import { randomUUID } from "node:crypto";
import { interactiveDocument, navigationDocument, permissiveCspDocument, steps } from "./fixtures/visualizer.mjs";

function documentGraphic(frame, title) {
  return frame.frameLocator(`iframe[title="${title}"]`).frameLocator("iframe");
}

async function nestedDiagramSize(frame, title) {
  const outer = frame.locator(`iframe[title="${title}"]`);
  const shell = frame.frameLocator(`iframe[title="${title}"]`);
  const outerBox = await outer.boundingBox();
  const inner = await shell.locator("iframe").evaluate((el) => {
    const box = el.getBoundingClientRect();
    const doc = el.ownerDocument;
    return {
      width: box.width,
      height: box.height,
      shellW: doc.documentElement.clientWidth,
      shellH: doc.documentElement.clientHeight,
    };
  });
  return { outerBox, inner };
}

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
        type: "text",
        content: { rawText: "Next passage" },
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

const diagramModules = ["First circle", "Second circle"].map((title, i) => ({
  id: "circle-" + i,
  type: "visualizer",
  content: { title, description: title + " grows.", html: steps },
  knowledgeSourceRefs: [],
  attempts: [],
}));
const fullscreenResult = {
  content: [],
  structuredContent: {
    modules: diagramModules,
    continuedModuleIds: [diagramModules[0].id],
    notes: [{
      id: "note", moduleId: diagramModules[1].id, field: "text",
      start: 0, end: 6, quote: "Second", unread: false,
      messages: [{ id: "reply", author: "user", body: "Compare the two radii." }],
    }],
  },
  _meta: { noteWidgetKey: "a".repeat(64) },
};

async function assertFitsViewport(locator) {
  const [width, height] = await locator.evaluate(el => [
    document.documentElement.scrollWidth - window.innerWidth,
    document.documentElement.scrollHeight - window.innerHeight,
  ]);
  assert.ok(width <= 1 && height <= 1, `document exceeds viewport by ${width} x ${height}`);
}

test("fullscreen follows the chosen diagram and restores step, note and keyboard focus", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1080, height: 820 } });
  page.setDefaultTimeout(5000);
  const requests = [];
  await page.exposeFunction("requestDisplayMode", mode => {
    requests.push(mode);
    return { mode };
  });
  const frame = await mountActivity(page, await buildWidget(), {}, fullscreenResult, () => {
    throw Error("Display changes must not save progress.");
  }, undefined, { displayMode: "inline", availableDisplayModes: ["inline", "fullscreen"] });
  const expand = frame.getByRole("button", { name: "Expand diagram", exact: true });
  await expand.nth(1).waitFor();
  assert.ok(await page.evaluate(() => window.appCapabilities.availableDisplayModes.includes("fullscreen")));
  const second = frame.locator('iframe[title="Second circle"]:visible');
  const graphic = second.contentFrame();
  const inlineSize = await second.boundingBox();
  const controlSize = await expand.nth(1).boundingBox();
  assert.ok(controlSize.width <= 40 && controlSize.height <= 40);
  assert.ok(Math.abs(controlSize.x + controlSize.width - inlineSize.x - inlineSize.width) <= 4);
  assert.ok(controlSize.y < inlineSize.y);
  await assertFitsViewport(graphic.locator("svg"));
  await frame.getByRole("slider").nth(1).press("ArrowRight");
  await expand.nth(1).press("Enter");
  const exit = frame.getByRole("button", { name: "Exit fullscreen", exact: true });
  await exit.waitFor();
  await graphic.locator('circle[r="100"]').waitFor();
  assert.equal(await frame.locator('iframe[title="First circle"]:visible').count(), 0);
  assert.equal(await frame.getByRole("slider").count(), 1);
  assert.equal(await frame.getByRole("button", { name: "Continue →" }).count(), 0);
  const expandedSize = await second.boundingBox();
  assert.ok(expandedSize.width > 900 && expandedSize.height > inlineSize.height + 180);
  await assertFitsViewport(frame.locator("body"));
  await assertFitsViewport(graphic.locator("svg"));
  await frame.getByRole("slider").press("ArrowLeft");
  await page.evaluate(() => window.changeHostContext({ displayMode: "fullscreen", theme: "dark" }));
  await frame.locator('html[data-theme="dark"]').waitFor({ state: "attached" });
  assert.equal(await frame.getByRole("slider").evaluate(el => el === document.activeElement), true);
  await page.evaluate(() => window.changeHostContext({ displayMode: "inline" }));
  await expand.nth(1).waitFor();
  assert.equal(await expand.nth(1).evaluate(el => el === document.activeElement), true);
  assert.equal(await frame.getByRole("slider").nth(1).inputValue(), "1");
  await expand.nth(0).press("Space");
  await exit.waitFor();
  await exit.press("Enter");
  await expand.nth(0).waitFor();
  assert.equal(await expand.nth(0).evaluate(el => el === document.activeElement), true);
  await frame.getByText("Second", { exact: true }).hover();
  await frame.getByRole("tooltip").waitFor();
  assert.equal(await frame.getByRole("tooltip").textContent(), "Compare the two radii.");
  assert.deepEqual(requests, ["fullscreen", "fullscreen", "inline"]);
});

test("unsupported, declined and failed fullscreen requests keep diagrams usable inline", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  let requests = 0;
  await page.exposeFunction("requestDisplayMode", mode => {
    requests++;
    if (requests === 1) return { mode: "inline" };
    if (requests === 2) throw Error("Host refused fullscreen");
    return { mode };
  });
  const frame = await mountActivity(page, await buildWidget(), {}, fullscreenResult, () => {
    throw Error("Display changes must not save progress.");
  }, undefined, { displayMode: "inline", availableDisplayModes: ["inline"] });
  const expand = frame.getByRole("button", { name: "Expand diagram", exact: true });
  await frame.getByRole("slider").first().press("ArrowRight");
  assert.equal(await expand.count(), 0);
  await page.evaluate(() => window.changeHostContext({ availableDisplayModes: ["inline", "fullscreen"] }));
  for (let i = 0; i < 2; i++) {
    await expand.first().click();
    await frame.getByRole("slider").nth(1).waitFor();
    assert.equal(await frame.getByRole("slider").first().inputValue(), "2");
  }
  await expand.first().click();
  await frame.getByRole("button", { name: "Exit fullscreen" }).waitFor();
  assert.equal(requests, 3);
});

test("self-contained HTML document runs inline scripts without host access or outbound navigation", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 820 } });
  const requests = [];
  await page.route(/example\.invalid/, (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  const module = {
    id: "html",
    type: "visualizer",
    content: {
      title: "Counter",
      description: "Tap to count.",
      html: interactiveDocument,
    },
    knowledgeSourceRefs: [],
    attempts: [],
  };
  const next = {
    id: "next",
    type: "text",
    content: { rawText: "After the diagram" },
    knowledgeSourceRefs: [],
    attempts: [],
  };
  const calls = [];
  const frame = await mountActivity(
    page,
    await buildWidget(),
    {},
    { content: [], structuredContent: { modules: [module, next] }, _meta: { noteWidgetKey: "a".repeat(64) } },
    async (request) => {
      calls.push(request);
      return { structuredContent: { modules: [module] }, content: [] };
    },
  );
  assert.equal(await frame.locator('iframe[title="Counter"]').getAttribute("sandbox"), "allow-scripts");
  assert.equal(await frame.getByRole("slider").count(), 0);
  const graphic = documentGraphic(frame, "Counter");
  await graphic.getByRole("button", { name: "Add one" }).waitFor();
  assert.equal(await graphic.locator("body").getAttribute("data-parent"), "SecurityError");
  assert.deepEqual(requests, []);
  assert.equal(calls.length, 0);
  await graphic.getByRole("button", { name: "Add one" }).press("Enter");
  assert.equal(await graphic.locator("#o").textContent(), "1");
  assert.equal(calls.length, 0);
  await frame.getByRole("button", { name: "Continue →" }).press("Enter");
  await frame.getByText("After the diagram").waitFor();
  assert.equal(calls.length, 1);
});

test("self-contained HTML blocks outbound navigation", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const requests = [];
  await page.route(/example\.invalid/, (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  const module = {
    id: "nav",
    type: "visualizer",
    content: { title: "Nav", description: "Blocked.", html: navigationDocument },
    knowledgeSourceRefs: [],
    attempts: [],
  };
  const frame = await mountActivity(
    page,
    await buildWidget(),
    {},
    { content: [], structuredContent: { modules: [module] }, _meta: {} },
    () => {
      throw Error("Navigation must not save progress.");
    },
  );
  await frame.locator('iframe[title="Nav"]').waitFor();
  await page.waitForTimeout(500);
  assert.deepEqual(requests, []);
});

test("HTML diagram keeps interaction state across fullscreen", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1080, height: 820 } });
  await page.exposeFunction("requestDisplayMode", (mode) => ({ mode }));
  const module = {
    id: "html-fs",
    type: "visualizer",
    content: {
      title: "Counter",
      description: "Practice counting.",
      html: interactiveDocument,
    },
    knowledgeSourceRefs: [],
    attempts: [],
  };
  const frame = await mountActivity(
    page,
    await buildWidget(),
    {},
    {
      content: [],
      structuredContent: { modules: [module], continuedModuleIds: [module.id] },
      _meta: { noteWidgetKey: "a".repeat(64) },
    },
    () => {
      throw Error("Fullscreen must not save progress.");
    },
    undefined,
    { displayMode: "inline", availableDisplayModes: ["inline", "fullscreen"] },
  );
  const graphic = documentGraphic(frame, "Counter");
  const button = graphic.getByRole("button", { name: "Add one" });
  await button.press("Enter");
  await button.press("Enter");
  assert.equal(await graphic.locator("#o").textContent(), "2");
  const inlineHeight = (await nestedDiagramSize(frame, "Counter")).outerBox.height;
  await frame.getByRole("button", { name: "Expand diagram", exact: true }).press("Enter");
  await frame.getByRole("button", { name: "Exit fullscreen", exact: true }).waitFor();
  assert.ok((await nestedDiagramSize(frame, "Counter")).outerBox.height > inlineHeight + 120);
  assert.equal(await graphic.locator("#o").textContent(), "2");
  await button.press("Space");
  assert.equal(await graphic.locator("#o").textContent(), "3");
  await frame.getByRole("button", { name: "Exit fullscreen", exact: true }).press("Enter");
  await frame.getByRole("button", { name: "Expand diagram", exact: true }).waitFor();
  assert.equal(await graphic.locator("#o").textContent(), "3");
});

for (const width of [360, 640]) {
  test(`standalone HTML inner frame fills the outer diagram at ${width}px`, async (t) => {
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width, height: 820 } });
    const module = {
      id: "geom",
      type: "visualizer",
      content: { title: "Geometry", description: "Layout check.", html: interactiveDocument },
      knowledgeSourceRefs: [],
      attempts: [],
    };
    const frame = await mountActivity(
      page,
      await buildWidget(),
      {},
      { content: [], structuredContent: { modules: [module], continuedModuleIds: [module.id] }, _meta: { noteWidgetKey: "a".repeat(64) } },
      () => {
        throw Error("Geometry check must not save progress.");
      },
    );
    const { outerBox, inner } = await nestedDiagramSize(frame, "Geometry");
    assert.ok(outerBox);
    assert.ok(inner);
    assert.ok(Math.abs(outerBox.height - 320) < 2);
    assert.ok(Math.abs(inner.width - inner.shellW) < 2);
    assert.ok(Math.abs(inner.height - inner.shellH) < 2);
    assert.ok(Math.abs(inner.width - outerBox.width) < 4);
    assert.ok(Math.abs(inner.height - outerBox.height) < 4);
  });
}

test("standalone HTML diagram is reachable with Tab", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 820 } });
  const module = {
    id: "tab",
    type: "visualizer",
    content: { title: "Counter", description: "Keyboard.", html: interactiveDocument },
    knowledgeSourceRefs: [],
    attempts: [],
  };
  const frame = await mountActivity(
    page,
    await buildWidget(),
    {},
    {
      content: [],
      structuredContent: { modules: [module], continuedModuleIds: [module.id] },
      _meta: { noteWidgetKey: "a".repeat(64) },
    },
    undefined,
    undefined,
    { displayMode: "inline", availableDisplayModes: ["inline", "fullscreen"] },
  );
  await frame.getByRole("button", { name: "Expand diagram", exact: true }).focus();
  await page.keyboard.press("Tab");
  assert.equal(
    await frame.locator('iframe[title="Counter"]').evaluate((el) => el === document.activeElement),
    true,
  );
  const graphic = documentGraphic(frame, "Counter");
  await page.keyboard.press("Tab");
  await graphic.getByRole("button", { name: "Add one" }).press("Enter");
  assert.equal(await graphic.locator("#o").textContent(), "1");
});

test("agent meta CSP cannot enable outbound fetch", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const requests = [];
  await page.route(/example\.invalid/, (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  const module = {
    id: "csp",
    type: "visualizer",
    content: { title: "CSP", description: "Tight.", html: permissiveCspDocument },
    knowledgeSourceRefs: [],
    attempts: [],
  };
  const frame = await mountActivity(
    page,
    await buildWidget(),
    {},
    { content: [], structuredContent: { modules: [module] }, _meta: {} },
    () => {
      throw Error("Fetch must not save progress.");
    },
  );
  const graphic = documentGraphic(frame, "CSP");
  await graphic.locator("body[data-inline=yes]").waitFor({ state: "attached" });
  assert.equal(await graphic.locator("body").getAttribute("data-inline"), "yes");
  assert.equal(await graphic.locator("body").getAttribute("data-fetch"), "blocked");
  assert.deepEqual(requests, []);
});

test("standalone HTML keeps diagram state on unrelated session refresh", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 820 } });
  const sessionId = randomUUID();
  let sessionPolled = false;
  const htmlModule = {
    id: "html",
    type: "visualizer",
    content: { title: "Counter", description: "Tap to count.", html: interactiveDocument },
    knowledgeSourceRefs: [],
    attempts: [],
  };
  const textModule = {
    id: "tail",
    type: "text",
    content: { rawText: "Later reading." },
    knowledgeSourceRefs: [],
    attempts: [],
  };
  const forward = async (request) => {
    assert.equal(request.name, "show_session");
    sessionPolled = true;
    return {
      content: [],
      structuredContent: {
        sessionId,
        modules: [htmlModule, textModule],
        continuedModuleIds: [htmlModule.id],
        notes: [{
          id: "note", moduleId: textModule.id, field: "text", start: 0, end: 5, quote: "Later",
          unread: false, messages: [{ id: "reply", author: "agent", body: "Unrelated update." }],
        }],
      },
      _meta: { version: "2", noteWidgetKey: "a".repeat(64) },
    };
  };
  const frame = await mountActivity(
    page,
    await buildWidget(),
    {},
    {
      content: [],
      structuredContent: {
        sessionId,
        modules: [htmlModule, textModule],
        continuedModuleIds: [htmlModule.id],
        notes: [],
      },
      _meta: { polling: true, noteWidgetKey: "a".repeat(64) },
    },
    forward,
  );
  const graphic = documentGraphic(frame, "Counter");
  const outer = frame.locator('iframe[title="Counter"]');
  const handleBefore = await outer.elementHandle();
  await graphic.getByRole("button", { name: "Add one" }).press("Enter");
  await graphic.getByRole("button", { name: "Add one" }).press("Enter");
  assert.equal(await graphic.locator("#o").textContent(), "2");
  await new Promise((resolve) => setTimeout(resolve, 6200));
  assert.ok(sessionPolled);
  assert.equal(await graphic.locator("#o").textContent(), "2");
  const handleAfter = await outer.elementHandle();
  assert.equal(await handleBefore?.evaluate((el, after) => el === after, handleAfter), true);
});
