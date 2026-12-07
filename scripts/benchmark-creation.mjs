// Run from the checkout under test. All learners, documents and stores are synthetic.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { chromium } from "playwright-core";
import { buildWidget } from "./build-widget.mjs";
import { prepareActivity } from "./module-host.mjs";

if (process.env.DATABASE_URL)
  throw Error("Unset DATABASE_URL for synthetic runs.");
const samples = Number(process.env.BENCH_SAMPLES ?? 12);
const latency = Number(process.env.BENCH_IO_MS ?? 25);
const dir = await mkdtemp(join(process.cwd(), ".creation-"));
const browser = await chromium.launch();
const title = "Kubernetes Service routing";
const content =
  "A Service provides a stable address. Its selector identifies matching Pods. Traffic can reach a ready backend after another Pod fails.";
const diagram =
  '<svg viewBox="0 0 320 100"><title>Service routes to two Pods</title><text x="5" y="50">Service</text><line stroke="currentColor" x1="80" y1="45" x2="195" y2="20"/><line stroke="currentColor" x1="80" y1="45" x2="195" y2="75"/><text x="200" y="25">Pod A</text><text x="200" y="80">Pod B</text></svg>';
const drafts = [
  {
    type: "multipleChoice",
    content: {
      prompt: "Which address can clients keep using after a Pod fails?",
      choices: ["Service address", "Failed Pod address"],
      correctIndices: [0],
      rationale: "A Service provides a stable address.",
    },
  },
  { type: "summary", content: { text: content } },
  {
    type: "visualizer",
    content: {
      title,
      description: "The Service routes requests to ready Pods A and B.",
      html: diagram,
    },
  },
  {
    type: "freeText",
    content: {
      prompt: "Predict what happens when Pod A fails.",
      criteria: "Identify the stable address and remaining ready backend.",
    },
  },
  {
    type: "multipleChoice",
    content: {
      prompt: "What identifies the matching Pods?",
      choices: ["Selector", "Client address"],
      correctIndices: [0],
      rationale: "The Service selector identifies matching Pods.",
    },
  },
];
try {
  async function loadServer(root, name) {
    const outdir = join(dir, name);
    await build({
      absWorkingDir: root,
      entryPoints: ["pilot/server.ts", "pilot/state.ts", "pilot/sources.ts"],
      bundle: true,
      packages: "external",
      platform: "node",
      format: "esm",
      outdir,
    });
    const { createServer } = await import(join(outdir, "server.js"));
    const { createSourceAccess } = await import(join(outdir, "sources.js"));
    const { initial } = await import(join(outdir, "state.js"));
    return { name, createServer, initial, createSourceAccess };
  }
  const versions = [await loadServer(process.cwd(), "current")];
  if (process.env.BENCH_BASE_DIR)
    versions.push(await loadServer(process.env.BENCH_BASE_DIR, "baseline"));
  const html = await buildWidget();
  for (let sample = 0; sample <= samples; sample++) {
    for (const workload of [
      "placement",
      "mixed",
      "kubernetes",
      "mixed-split",
      "diagram-retry",
    ]) {
      const ordered = sample % 2 ? versions : [...versions].reverse();
      for (const {
        name,
        createServer,
        initial,
        createSourceAccess,
      } of ordered) {
        const row = {
          version: name,
          sample,
          workload,
          latency,
          sourceReads: 0,
          validation: 0,
          save: 0,
          mcp: 0,
          requests: [],
        };
        let session = initial();
        const files = new Map();
        const access = createSourceAccess(
          "synthetic",
          "benchmark",
          "https://learner.test",
          {
            async getFile(user, id) {
              row.sourceReads++;
              await delay(latency);
              return files.get(user + id);
            },
            async saveText(user, id, title, text) {
              await delay(latency);
              files.set(user + id, {
                file: { title, format: "text" },
                bytes: Buffer.from(text),
              });
            },
          },
        );
        const validate = access.validateRefs;
        access.validateRefs = async (refs) => {
          const start = performance.now();
          try {
            return await validate(refs);
          } finally {
            row.validation += performance.now() - start;
          }
        };
        const server = createServer(
          {
            async load() {
              await delay(latency);
              return { session };
            },
            async save(next) {
              const start = performance.now();
              await delay(latency);
              session = structuredClone(next);
              row.save += performance.now() - start;
            },
          },
          html,
          access,
        );
        const client = new Client({ name: "synthetic", version: "1" });
        const [local, remote] = InMemoryTransport.createLinkedPair();
        await server.connect(remote);
        await client.connect(local);
        const page = await browser.newPage();
        let signal;
        const usable = new Promise((resolve) => {
          signal = resolve;
        });
        await page.exposeFunction("cardIsUsable", signal);
        await page.addInitScript(() => {
          if (window === window.top) return;
          function observe() {
            const control = document.querySelector(
              'textarea, fieldset [role="button"][aria-disabled="false"], button[aria-label="Continue →"]'
            );
            if (
              control &&
              !control.disabled &&
              control.getBoundingClientRect().width > 0
            ) {
              window.cardIsUsable();
            } else {
              requestAnimationFrame(observe);
            }
          }
          requestAnimationFrame(observe);
        });
        const mount = await prepareActivity(page, () => {
          throw Error("Unexpected tool call");
        });
        const call = async (name, args, expectInvalid = false) => {
          const start = performance.now();
          let failure;
          try {
            const reply = await client.callTool({ name, arguments: args });
            if (reply.isError) throw Error(JSON.stringify(reply.content));
            return reply;
          } catch (error) {
            failure = String(error);
            if (!expectInvalid) throw error;
            assert.match(failure, /html/);
          } finally {
            const ms = performance.now() - start;
            row.requests.push({
              name,
              bytes: Buffer.byteLength(JSON.stringify(args)),
              ms,
              failed: Boolean(failure),
            });
            row.mcp += ms;
            if (expectInvalid)
              assert.ok(failure, "Invalid diagram unexpectedly accepted");
          }
        };
        try {
          const existing =
            workload !== "kubernetes" &&
            (await access.createText(title, content));
          const start = performance.now();
          const source =
            existing ||
            (await call("create_knowledge_source", { title, content }))
              .structuredContent;
          let cards = drafts;
          if (workload === "placement") cards = [drafts[3]];
          if (workload === "diagram-retry") {
            await call("read_knowledge_source", {
              knowledgeSourceId: source.knowledgeSourceId,
            });
            cards = [
              {
                ...drafts[2],
                content: {
                  title: "Placement map",
                  description: "Placement covers routing and failover.",
                  html: '<svg viewBox="0 0 320 100"><text x="5" y="25">Routing and failover</text></svg>',
                },
              },
              drafts[3],
            ];
          }
          const modules = cards.map((draft) => ({
            ...draft,
            knowledgeSourceRefs: [
              {
                knowledgeSourceId: source.knowledgeSourceId,
                snippet: content,
              },
            ],
          }));
          if (workload === "diagram-retry") {
            const invalid = structuredClone(modules);
            invalid[0].content.html = invalid[0].content.html.replace(
              "<text ",
              '<text text-anchor="middle" ',
            );
            await call("create_modules", { modules: invalid }, true);
            assert.equal(session.modules?.batches.length ?? 0, 0);
          }
          const groups =
            workload === "mixed-split"
              ? [modules.slice(0, 1), modules.slice(1)]
              : [modules];
          for (const [i, batch] of groups.entries()) {
            const args = { modules: batch };
            const reply = await call("create_modules", args);
            for (const module of reply.structuredContent.modules) {
              assert.equal(
                reply._meta.evidencePreviews[module.id][0].excerpt,
                content,
              );
            }
            if (i === 0) {
              const widget = performance.now();
              await mount(html, args, reply);
              let timer;
              try {
                await Promise.race([
                  usable,
                  new Promise((_, reject) => {
                    timer = setTimeout(
                      () => reject(Error("First card unavailable")),
                      10000,
                    );
                  }),
                ]);
              } finally {
                clearTimeout(timer);
              }
              row.widget = performance.now() - widget;
              row.first = performance.now() - start;
            }
          }
          row.total = performance.now() - start;
          assert.equal(
            session.modules.batches.flatMap((b) => b.modules).length,
            modules.length,
          );
        } catch (error) {
          row.failure = String(error);
          process.exitCode = 1;
        } finally {
          console.log(JSON.stringify(row));
          await page.close();
          await client.close();
        }
      }
    }
  }
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
