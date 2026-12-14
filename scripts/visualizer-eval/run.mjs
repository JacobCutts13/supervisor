import { chromium } from "playwright-core";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { buildWidget } from "../build-widget.mjs";
import { mountActivity } from "../module-host.mjs";
import { cases, prompt } from "./cases.mjs";
import { gallery } from "./gallery.mjs";

const approved = {
  independent:
    "761cea6eb96445104584589928f930f323ebbfcfba06258e694409af568bee09",
  budget: "9db9ace5597794b26e504c01eb22d3dc9cfd9133e2d0e6eb03d5fbd7fb0b9f3a",
  racks: "3580ee08289b29f6c1260ffcb6566bb47cd5d89d841318cb23a676a6f152134b",
  tail: "d6f365e3745057cacf138391f9735654cbb275cd5b86b545064882a82c02125f",
};
const out = "scripts/visualizer-eval/results";
mkdirSync(out, { recursive: true });
const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const hash = (text) => createHash("sha256").update(text).digest("hex");
const policy =
  "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
const widget = await buildWidget();
const browser = await chromium.launch();
const runs = [];

function measure(body, independent) {
  const svg = body.querySelector("svg");
  const nodes = [
    ...body.querySelectorAll(
      svg ? "text" : independent ? "span,label,p" : "strong,small,span,label",
    ),
  ].filter((el) => el.getClientRects().length);
  const labels = nodes.map((el) => {
    const { x, y, right, bottom } = el.getBoundingClientRect();
    const size =
      parseFloat(getComputedStyle(el).fontSize) *
      (svg ? svg.getScreenCTM().a : 1);
    return { text: el.textContent.trim(), x, y, right, bottom, size };
  });
  const bars = independent
    ? []
    : [...body.querySelectorAll(svg ? "rect:nth-of-type(even)" : "b")]
        .filter((el) => svg || el.getClientRects().length)
        .map((el) => {
          const track = svg ? el.previousElementSibling : el.parentElement;
          const box = el.getBoundingClientRect();
          const base = track.getBoundingClientRect();
          return {
            width: box.width,
            max: base.width,
            x: base.x,
            right: base.right,
            y: base.y,
            bottom: base.bottom,
          };
        });
  return {
    labels,
    bars,
    width: innerWidth,
    height: innerHeight,
    overflow:
      document.documentElement.scrollWidth > innerWidth ||
      document.documentElement.scrollHeight > innerHeight,
    origin: self.origin,
    csp: body.ownerDocument.querySelector("meta[http-equiv]")?.content,
  };
}

function check(m, c, i, previous) {
  const [headline, rows, ratios] = c.states?.[i] ?? [];
  const result = (metrics) =>
    metrics.labels.some((l) =>
      (i ? /^4( of 6)? running\b/ : /^6( of 6)? running\b/).test(l.text),
    );
  const { labels, bars, width, height } = m;
  const boxes = [...labels, ...bars];
  return {
    values:
      c.id === "independent"
        ? result(m) &&
          [1, 2, 3, 4, 5, 6].every((n) =>
            labels.some((l) => l.text === "Task " + n),
          )
        : labels[1]?.text === c.scale &&
          labels[0]?.text === headline &&
          rows.every((row, i) => labels[i + 2]?.text === row),
    scale:
      c.id === "independent"
        ? null
        : bars.length === ratios.length &&
          bars.every(
            (bar, i) =>
              bar.max > 0 &&
              Math.abs(bar.width - ratios[i] * bar.max) < 0.1 &&
              Math.abs(bar.max - (previous ?? m).bars[0].max) < 0.1,
          ),
    bounds:
      !m.overflow &&
      boxes.every(
        (b) =>
          b.x >= -0.1 &&
          b.y >= -0.1 &&
          b.right <= width + 0.1 &&
          b.bottom <= height + 0.1,
      ),
    legibility:
      labels.length > 0 &&
      labels.every((l) => l.size >= 12) &&
      boxes.every((a, i) =>
        boxes
          .slice(i + 1)
          .every(
            (b) =>
              a.right <= b.x ||
              b.right <= a.x ||
              a.bottom <= b.y ||
              b.bottom <= a.y,
          ),
      ),
    isolation: m.sandbox === "" && m.origin === "null" && m.csp === policy,
    interaction:
      previous && c.id === "independent"
        ? result(m) && !result(previous)
        : previous
          ? labels[0]?.text !== previous.labels[0]?.text &&
            labels[0]?.text === headline
          : null,
  };
}

async function capture(c, format, width, theme) {
  const html = format === "html";
  const raw = read(`${c.id}.${format}.txt`);
  const run = {
    id: c.id,
    format,
    width,
    theme,
    prompt: c.prompts?.[format] ?? prompt(c, format),
    sha256: hash(raw),
    states: [],
    requests: [],
  };
  runs.push(run);
  const page = await browser.newPage({
    viewport: { width, height: 800 },
    colorScheme: theme,
    reducedMotion: "reduce",
    offline: true,
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(10000);
  try {
    if (html && hash(raw) !== approved[c.id]) throw Error("Unreviewed HTML");
    await page.route("**/*", (route) => {
      run.requests.push(route.request().url());
      return route.abort();
    });
    const content = {
      title: c.title,
      description: c.input,
      html: html ? '<svg viewBox="0 0 10 10"></svg>' : raw,
    };
    const module = {
      id: "visual",
      type: "visualizer",
      content,
      knowledgeSourceRefs: [{ knowledgeSourceId: "sample" }],
      attempts: [],
    };
    const frame = await mountActivity(
      page,
      widget,
      {},
      { content: [], structuredContent: { modules: [module] } },
      async () => {
        throw Error("Unexpected tool call");
      },
      undefined,
      { theme },
    );
    const diagram = frame.locator(".visualizer");
    const iframe = diagram.locator("iframe");
    if (html)
      await iframe.evaluate((el, doc) => {
        el.srcdoc = doc;
      }, `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}">${raw}`);
    const graphic = iframe.contentFrame();
    const control = html
      ? c.id === "independent"
        ? graphic.locator("#before")
        : graphic.getByRole("checkbox")
      : frame.getByRole("slider");
    await control.waitFor();
    for (const i of [0, 1]) {
      if (i) {
        await control.press(
          html && c.id !== "independent" ? "Space" : "ArrowRight",
        );
        if (!html)
          await graphic
            .getByText(
              c.id === "independent"
                ? "4 running · 2 lost before rescheduling"
                : c.states[i][0],
              { exact: true },
            )
            .waitFor();
      }
      const metrics = await graphic
        .locator("body")
        .evaluate(measure, c.id === "independent");
      metrics.sandbox = await iframe.getAttribute("sandbox");
      const checks = check(metrics, c, i, run.states[0]?.metrics);
      const image = [c.id, format, width, theme, i].join("-") + ".png";
      await diagram.screenshot({ path: out + "/" + image });
      run.states.push({ image, metrics, checks });
    }
    // A fixed probe replaces the diagram only after both screenshots.
    const violations = [];
    page.on("console", (msg) => violations.push(msg.text()));
    await iframe.evaluate((el) => {
      el.srcdoc =
        el.srcdoc.replace(/<style>[\s\S]*/, "") +
        '<script>document.documentElement.id="ran"</script><img alt="probe" src="https://blocked.invalid/image">';
    });
    const probe = graphic.getByAltText("probe");
    await probe.waitFor({ state: "attached" });
    run.probe = await probe.evaluate(async (img) => {
      await img.decode().catch(() => {});
      return {
        scriptBlocked: !document.documentElement.id,
        imageFailed: !img.naturalWidth,
      };
    });
    run.probe.cspBlocked = violations.some(
      (msg) =>
        msg.includes("blocked.invalid") &&
        msg.includes("Content Security Policy"),
    );
  } catch (error) {
    run.error = String(error);
  } finally {
    await page.close();
  }
  run.pass =
    !run.error &&
    Object.values(run.probe).every(Boolean) &&
    !run.requests.length &&
    run.states.every((s) => !Object.values(s.checks).includes(false));
  if (!run.pass)
    console.error(
      c.id,
      format,
      width,
      theme,
      run.error ?? run.states.map((s) => s.checks),
      run.requests,
      run.probe,
    );
}

try {
  for (const c of cases)
    for (const format of ["svg", "html"])
      await Promise.all(
        [360, 640].flatMap((width) =>
          ["light", "dark"].map((theme) => capture(c, format, width, theme)),
        ),
      );
  const controls = {};
  const sample = runs.find((r) => r.pass);
  if (sample) {
    const c = cases.find((c) => c.id === sample.id);
    const before = sample.states[0].metrics;
    for (const [key, mutate] of Object.entries({
      values: (m) => (m.labels[2].text = "Wrong"),
      scale: (m) => (m.bars[0].width += 10),
      bounds: (m) => (m.labels[0].x = -20),
      legibility: (m) => (m.labels[0].size = 6),
      isolation: (m) => (m.sandbox = "allow-scripts"),
      interaction: (m) => Object.assign(m, before),
    })) {
      const m = structuredClone(sample.states[1].metrics);
      mutate(m);
      controls[key] = check(m, c, 1, before)[key] === false;
    }
  }
  const report = {
    revision: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    chromium: browser.version(),
    node: process.version,
    platform: process.platform,
    cases,
    controls,
    runs,
  };
  writeFileSync(out + "/report.json", JSON.stringify(report, null, 2));
  writeFileSync(out + "/index.html", gallery(report));
  console.log(
    out,
    runs.filter((r) => r.pass).length + "/" + runs.length + " passed",
    controls,
  );
  if (!runs.every((r) => r.pass) || !Object.values(controls).every(Boolean))
    process.exitCode = 1;
} finally {
  await browser.close();
}
