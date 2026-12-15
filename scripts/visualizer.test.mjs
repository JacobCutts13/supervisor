import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { buildWidget } from "./build-widget.mjs";
import { mountActivity } from "./module-host.mjs";
import { randomUUID } from "node:crypto";
import {
  detailsCollapseDocument,
  growingDocument,
  interactiveDocument,
  interactiveDocumentV2,
  navigationDocument,
  permissiveCspDocument,
  steps,
} from "./fixtures/visualizer.mjs";

function documentGraphic(frame, title) {
  return frame.frameLocator(`iframe[title="${title}"]`).frameLocator("iframe");
}

async function waitStandaloneFit(frame, title, timeoutMs = 6000) {
  const outer = frame.locator(`iframe[title="${title}"]`);
  const inner = frame.frameLocator(`iframe[title="${title}"]`).frameLocator("iframe").locator("html");
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const outerBox = await outer.boundingBox();
    const metrics = await inner.evaluate((html) => ({
      overflow: html.scrollHeight - html.clientHeight,
      height: html.clientHeight,
    }));
    if (
      outerBox &&
      outerBox.height > 48 &&
      metrics.overflow <= 8 &&
      Math.abs(outerBox.height - metrics.height) <= 8
    ) return outerBox;
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  throw new Error(`standalone fit timeout for ${title}`);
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

const widgetMeta = { noteWidgetKey: "a".repeat(64) };

function standaloneModule(id, title, html = interactiveDocument, description = "Tap to count.") {
  return { id, type: "visualizer", content: { title, description, html }, knowledgeSourceRefs: [], attempts: [] };
}

async function moduleOrder(frame) {
  return frame.locator("section[data-module-id]").evaluateAll((sections) =>
    sections.map((section) => section.dataset.moduleId),
  );
}

async function selectPassageContents(frame, text) {
  await frame.getByText(text, { exact: true }).evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
}

async function clearPassageSelection(frame) {
  await frame.locator("body").evaluate(() => {
    getSelection().removeAllRanges();
    document.dispatchEvent(new Event("selectionchange"));
  });
}

async function mountStandaloneRefreshLesson(page) {
  const sessionId = randomUUID();
  const earlier = standaloneModule("first", "Earlier");
  const middle = { id: "middle", type: "text", content: { rawText: "Between." }, knowledgeSourceRefs: [], attempts: [] };
  const counter = standaloneModule("html", "Counter", interactiveDocument, "Tap before refresh.");
  const tail = { id: "tail", type: "text", content: { rawText: "Later reading." }, knowledgeSourceRefs: [], attempts: [] };
  const continuedIds = [earlier.id, middle.id, counter.id, tail.id];
  const forward = async (request) => {
    assert.equal(request.name, "show_session");
    return {
      content: [],
      structuredContent: {
        sessionId,
        modules: [
          earlier,
          middle,
          { ...counter, content: { ...counter.content, description: "Caption after refresh." } },
          { ...tail, content: { rawText: "Later reading (refreshed)." } },
        ],
        continuedModuleIds: continuedIds,
        notes: [{
          id: "note", moduleId: tail.id, field: "text", start: 0, end: 5, quote: "Later",
          unread: false, messages: [{ id: "reply", author: "agent", body: "Unrelated update." }],
        }],
      },
      _meta: { version: "2", ...widgetMeta },
    };
  };
  const frame = await mountActivity(page, await buildWidget(), {}, {
    content: [],
    structuredContent: { sessionId, modules: [earlier, middle, counter, tail], continuedModuleIds: continuedIds, notes: [] },
    _meta: { polling: true, ...widgetMeta },
  }, forward);
  return {
    frame,
    earlier,
    middle,
    counter,
    tail,
    graphic: documentGraphic(frame, "Counter"),
    outer: frame.locator('iframe[title="Counter"]'),
  };
}

async function launchPage(t, viewport, fn) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport });
  return fn(page);
}

test("standalone HTML isolation layout focus and fullscreen", async (t) => {
  await launchPage(t, { width: 390, height: 820 }, async (page) => {
    const requests = [];
    await page.route(/example\.invalid/, (route) => {
      requests.push(route.request().url());
      return route.abort();
    });
    await page.exposeFunction("requestDisplayMode", (mode) => ({ mode }));
    const counter = standaloneModule("html", "Counter");
    const next = { id: "next", type: "text", content: { rawText: "After the diagram" }, knowledgeSourceRefs: [], attempts: [] };
    const calls = [];
    const frame = await mountActivity(
      page,
      await buildWidget(),
      {},
      {
        content: [],
        structuredContent: { modules: [counter, next], continuedModuleIds: [counter.id] },
        _meta: widgetMeta,
      },
      async (request) => {
        calls.push(request);
        return { structuredContent: { modules: [counter] }, content: [] };
      },
      undefined,
      { displayMode: "inline", availableDisplayModes: ["inline", "fullscreen"] },
    );
    assert.equal(await frame.locator('iframe[title="Counter"]').getAttribute("sandbox"), "allow-scripts");
    const graphic = documentGraphic(frame, "Counter");
    assert.equal(await graphic.locator("body").getAttribute("data-parent"), "SecurityError");
    assert.deepEqual(requests, []);
    await graphic.getByRole("button", { name: "Add one" }).press("Enter");
    assert.equal(await graphic.locator("#o").textContent(), "1");
    assert.equal(calls.length, 0);
    await frame.getByRole("button", { name: "Expand diagram", exact: true }).focus();
    await page.keyboard.press("Tab");
    assert.equal(await frame.locator('iframe[title="Counter"]').evaluate((el) => el === document.activeElement), true);
    for (const width of [287, 302, 582]) {
      await page.setViewportSize({ width, height: 820 });
      const outerBox = await waitStandaloneFit(frame, "Counter", 12_000);
      const { inner } = await nestedDiagramSize(frame, "Counter");
      const contentHeight = await graphic.locator("html").evaluate((html) => html.scrollHeight);
      assert.ok(Math.abs(outerBox.height - contentHeight) < 4);
      assert.ok(Math.abs(inner.width - outerBox.width) < 4);
      assert.ok(Math.abs(inner.height - outerBox.height) < 4);
      const shellScroll = await frame.frameLocator('iframe[title="Counter"]').locator("html").evaluate(
        (html) => html.scrollHeight > html.clientHeight + 1,
      );
      const outerScroll = await frame.locator('iframe[title="Counter"]').evaluate(
        (el) => el.scrollHeight > el.clientHeight + 1,
      );
      assert.equal(shellScroll, false);
      assert.equal(outerScroll, false);
    }
    const inlineHeight = (await waitStandaloneFit(frame, "Counter")).height;
    await frame.getByRole("button", { name: "Expand diagram", exact: true }).press("Enter");
    await frame.getByRole("button", { name: "Exit fullscreen", exact: true }).waitFor();
    assert.ok((await nestedDiagramSize(frame, "Counter")).outerBox.height > inlineHeight + 120);
    assert.equal(await graphic.locator("#o").textContent(), "1");
    await frame.getByRole("button", { name: "Exit fullscreen", exact: true }).press("Enter");
    await frame.getByRole("button", { name: "Expand diagram", exact: true }).waitFor();
    const restoredBox = await waitStandaloneFit(frame, "Counter");
    const restored = await nestedDiagramSize(frame, "Counter");
    const innerClient = await graphic.locator("html").evaluate((html) => html.clientHeight);
    const innerOverflow = await graphic.locator("html").evaluate((html) => html.scrollHeight - html.clientHeight);
    assert.ok(innerOverflow <= 8);
    assert.ok(restoredBox.height > inlineHeight * 0.75);
    assert.ok(Math.abs(restored.inner.height - restoredBox.height) < 4);
    assert.ok(Math.abs(innerClient - restored.inner.height) < 4);
    await frame.getByRole("button", { name: "Continue →" }).press("Enter");
    await frame.getByText("After the diagram").waitFor();
    assert.equal(calls.length, 1);
  });
});

test("standalone HTML auto height grows shrinks and ignores stale messages", async (t) => {
  await launchPage(t, { width: 302, height: 820 }, async (page) => {
    const module = standaloneModule("grow", "Grow", growingDocument, "Resize the pane.");
    const frame = await mountActivity(page, await buildWidget(), {}, {
      content: [],
      structuredContent: { modules: [module], continuedModuleIds: [module.id] },
      _meta: widgetMeta,
    }, () => { throw Error("Unexpected save."); });
    const outer = frame.locator('iframe[title="Grow"]');
    const base = (await waitStandaloneFit(frame, "Grow")).height;
    const graphic = documentGraphic(frame, "Grow");
    const waitHeight = async (target, mode = "min") => {
      await outer.evaluate(
        (el, [value, mode]) => new Promise((resolve, reject) => {
          const start = performance.now();
          const tick = () => {
            const height = el.getBoundingClientRect().height;
            const done = mode === "min" ? height >= value : height <= value;
            if (done) resolve();
            else if (performance.now() - start > 3000) reject(new Error("height timeout"));
            else requestAnimationFrame(tick);
          };
          tick();
        }),
        [target, mode],
      );
    };
    await graphic.getByRole("button", { name: "Grow" }).press("Enter");
    const grown = (await outer.boundingBox()).height;
    assert.ok(grown > base + 40);
    const pane = () => graphic.locator("#pane").evaluate((el) => parseFloat(getComputedStyle(el).height));
    assert.ok(await pane() > 60);
    await graphic.getByRole("button", { name: "Grow" }).press("Enter");
    await waitHeight(grown + 30);
    const peak = (await outer.boundingBox()).height;
    const panePeak = await pane();
    await graphic.getByRole("button", { name: "Shrink" }).press("Enter");
    await waitStandaloneFit(frame, "Grow");
    assert.ok(await pane() < panePeak - 30);
    const beforeStale = (await outer.boundingBox()).height;
    await frame.locator('iframe[title="Grow"]').evaluate(() => {
      window.postMessage({ source: "__supervisorDiagramHeight__", height: 6000 }, "*");
    });
    assert.ok(Math.abs((await outer.boundingBox()).height - beforeStale) < 2);
  });
});

test("standalone HTML auto height shrinks when details collapses", async (t) => {
  await launchPage(t, { width: 400, height: 850 }, async (page) => {
    const module = standaloneModule("tail", "Tail", detailsCollapseDocument, "Toggle details.");
    const frame = await mountActivity(page, await buildWidget(), {}, {
      content: [],
      structuredContent: { modules: [module], continuedModuleIds: [module.id] },
      _meta: widgetMeta,
    }, () => { throw Error("Unexpected save."); });
    const outer = frame.locator('iframe[title="Tail"]');
    const graphic = documentGraphic(frame, "Tail");
    const collapsed = (await waitStandaloneFit(frame, "Tail")).height;
    const waitOuterHeight = async (target, mode = "min") => outer.evaluate(
      (el, [value, mode]) => new Promise((resolve, reject) => {
        const start = performance.now();
        const tick = () => {
          const height = el.getBoundingClientRect().height;
          const done = mode === "min" ? height >= value : height <= value;
          if (done) resolve();
          else if (performance.now() - start > 4000) reject(new Error("height timeout"));
          else requestAnimationFrame(tick);
        };
        tick();
      }),
      [target, mode],
    );
    await graphic.locator("summary").press("Enter");
    await waitOuterHeight(collapsed + 40);
    const expanded = (await outer.boundingBox()).height;
    assert.ok(expanded > collapsed + 40);
    await graphic.locator("summary").press("Enter");
    const afterCollapse = (await waitStandaloneFit(frame, "Tail")).height;
    assert.ok(afterCollapse <= collapsed + 8);
    assert.ok(afterCollapse < expanded - 40);
    const inner = await graphic.locator("html").evaluate((html) => ({
      body: html.ownerDocument.body.scrollHeight,
      doc: html.scrollHeight,
      view: html.clientHeight,
    }));
    assert.ok(inner.body + 24 >= inner.view - 1 || inner.doc - inner.view <= 8);
  });
});

test("legacy SVG visualizer keeps clamp height without auto reporter", async (t) => {
  await launchPage(t, { width: 302, height: 820 }, async (page) => {
    const module = {
      id: "svg",
      type: "visualizer",
      content: { title: "Circle radius", description: "Legacy.", html: steps },
      knowledgeSourceRefs: [],
      attempts: [],
    };
    const frame = await mountActivity(page, await buildWidget(), {}, {
      content: [],
      structuredContent: { modules: [module], continuedModuleIds: [module.id] },
      _meta: widgetMeta,
    }, () => { throw Error("Unexpected save."); });
    const iframe = frame.locator('iframe[title="Circle radius"]');
    assert.equal(await iframe.getAttribute("class"), null);
    const box = await iframe.boundingBox();
    assert.ok(box.height >= 12 * 16 - 2);
    assert.ok(box.height <= 24 * 16 + 2);
  });
});

test("standalone HTML blocks navigation and permissive inner CSP", async (t) => {
  await launchPage(t, { width: 390, height: 820 }, async (page) => {
    const requests = [];
    await page.route(/example\.invalid/, (route) => {
      requests.push(route.request().url());
      return route.abort();
    });
    const nav = standaloneModule("nav", "Nav", navigationDocument, "Blocked.");
    const csp = standaloneModule("csp", "CSP", permissiveCspDocument, "Tight.");
    const frame = await mountActivity(page, await buildWidget(), {}, {
      content: [],
      structuredContent: { modules: [nav, csp], continuedModuleIds: [nav.id, csp.id] },
      _meta: widgetMeta,
    }, () => { throw Error("Unexpected save."); });
    await documentGraphic(frame, "Nav").locator("body").waitFor({ state: "attached" });
    assert.deepEqual(requests, []);
    const graphic = documentGraphic(frame, "CSP");
    await graphic.locator("body[data-inline=yes]").waitFor({ state: "attached" });
    assert.equal(await graphic.locator("body").getAttribute("data-fetch"), "blocked");
    assert.deepEqual(requests, []);
  });
});

test("standalone HTML refresh keeps order with tail passage selected", async (t) => {
  await launchPage(t, { width: 390, height: 820 }, async (page) => {
    page.setDefaultTimeout(15_000);
    const { frame, earlier, middle, tail, graphic, outer } = await mountStandaloneRefreshLesson(page);
    const handleBefore = await outer.elementHandle();
    const refreshDone = frame.getByText("Caption after refresh.", { exact: true }).waitFor();
    await graphic.getByRole("button", { name: "Add one" }).press("Enter");
    await graphic.getByRole("button", { name: "Add one" }).press("Enter");
    assert.equal(await graphic.locator("#o").textContent(), "2");
    await selectPassageContents(frame, "Later reading.");
    await refreshDone;
    assert.deepEqual(await moduleOrder(frame), [earlier.id, middle.id, "html", tail.id]);
    assert.equal(await graphic.locator("#o").textContent(), "2");
    await frame.getByText("Later reading.", { exact: true }).waitFor();
    assert.equal(await documentGraphic(frame, "Earlier").locator("#o").textContent(), "0");
    const handleAfter = await outer.elementHandle();
    assert.equal(await handleBefore?.evaluate((el, after) => el === after, handleAfter), true);
  });
});

test("standalone HTML refresh keeps caption passage selected until cleared", async (t) => {
  await launchPage(t, { width: 390, height: 820 }, async (page) => {
    page.setDefaultTimeout(15_000);
    const { frame, earlier, middle, tail, graphic, outer } = await mountStandaloneRefreshLesson(page);
    const handleBefore = await outer.elementHandle();
    const refreshDone = frame.getByText("Later reading (refreshed).", { exact: true }).waitFor();
    await graphic.getByRole("button", { name: "Add one" }).press("Enter");
    await graphic.getByRole("button", { name: "Add one" }).press("Enter");
    assert.equal(await graphic.locator("#o").textContent(), "2");
    await selectPassageContents(frame, "Tap before refresh.");
    await refreshDone;
    assert.deepEqual(await moduleOrder(frame), [earlier.id, middle.id, "html", tail.id]);
    assert.equal(await frame.locator("body").evaluate(() => getSelection().toString()), "Tap before refresh.");
    assert.equal(await graphic.locator("#o").textContent(), "2");
    await frame.getByText("Tap before refresh.", { exact: true }).waitFor();
    const handleAfterRefresh = await outer.elementHandle();
    assert.equal(await handleBefore?.evaluate((el, after) => el === after, handleAfterRefresh), true);
    await clearPassageSelection(frame);
    await frame.getByText("Caption after refresh.", { exact: true }).waitFor({ timeout: 5000 });
    const handleAfterClear = await outer.elementHandle();
    assert.equal(await handleBefore?.evaluate((el, after) => el === after, handleAfterClear), true);
  });
});

test("standalone HTML refresh keeps an open caption note draft through poll", async (t) => {
  await launchPage(t, { width: 390, height: 820 }, async (page) => {
    page.setDefaultTimeout(15_000);
    const { frame, earlier, middle, tail, graphic } = await mountStandaloneRefreshLesson(page);
    await graphic.getByRole("button", { name: "Add one" }).press("Enter");
    await frame.getByText("Tap before refresh.", { exact: true }).evaluate((el) => {
      const markdown = el.closest(".markdown");
      const range = document.createRange();
      range.selectNodeContents(el);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
      markdown.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    const composer = frame.locator(".note-editor:not([hidden]) textarea");
    await composer.waitFor();
    await composer.fill("Keep this draft");
    const refreshDone = frame.getByText("Later reading (refreshed).", { exact: true }).waitFor();
    await refreshDone;
    assert.deepEqual(await moduleOrder(frame), [earlier.id, middle.id, "html", tail.id]);
    assert.equal(await composer.inputValue(), "Keep this draft");
    assert.equal(await composer.evaluate((el) => el === document.activeElement), true);
  });
});

test("standalone HTML remounts when saved document html changes", async (t) => {
  await launchPage(t, { width: 390, height: 820 }, async (page) => {
    page.setDefaultTimeout(15_000);
    const sessionId = randomUUID();
    const counter = standaloneModule("html", "Counter");
    const forward = async (request) => {
      assert.equal(request.name, "show_session");
      return {
        content: [],
        structuredContent: {
          sessionId,
          modules: [{ ...counter, content: { ...counter.content, html: interactiveDocumentV2 } }],
          continuedModuleIds: [counter.id],
          notes: [],
        },
        _meta: { version: "2", ...widgetMeta },
      };
    };
    const frame = await mountActivity(page, await buildWidget(), {}, {
      content: [],
      structuredContent: { sessionId, modules: [counter], continuedModuleIds: [counter.id], notes: [] },
      _meta: { polling: true, ...widgetMeta },
    }, forward);
    const graphic = documentGraphic(frame, "Counter");
    await graphic.getByRole("button", { name: "Add one" }).press("Enter");
    await graphic.getByRole("button", { name: "Add one" }).press("Enter");
    assert.equal(await graphic.locator("#o").textContent(), "2");
    const handleBefore = await frame.locator('iframe[title="Counter"]').elementHandle();
    await graphic.getByRole("button", { name: "Add two" }).waitFor({ timeout: 12_000 });
    assert.equal(await graphic.locator("#o").textContent(), "0");
    const handleAfter = await frame.locator('iframe[title="Counter"]').elementHandle();
    assert.notEqual(await handleBefore?.evaluate((el, after) => el === after, handleAfter), true);
  });
});

test("empty lessons show upload guidance at phone width", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const frame = await mountActivity(page, await buildWidget(), {}, {
    content: [],
    structuredContent: { modules: [] },
  }, () => { throw Error("An empty lesson must not save progress."); });
  await frame.getByText(/No study modules have been saved/).waitFor({ timeout: 5000 });
});
