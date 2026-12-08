// Synthetic AppBridge baseline. This does not measure Claude or production persistence.
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { buildWidget } from './build-widget.mjs';
import { mountActivity } from './module-host.mjs';

const summaryMode = process.env.BENCH_MODE === "text";
const dwell = Number(process.env.BENCH_DWELL ?? 150);
const samples = Number(process.env.BENCH_SAMPLES ?? 30);
if (!Number.isInteger(samples) || samples < 1) throw new Error('Invalid BENCH_SAMPLES');
const html = await buildWidget(process.env.BENCH_WIDGET_ENTRY);
const browser = await chromium.launch();
const runs = [];
try {
  for (const latency of [0, 100, 500]) {
    for (let i = 0; i <= samples; i++) {
      const page = await browser.newPage({ viewport: { width: 640, height: 800 } });
      page.setDefaultTimeout(10000);
      const run = { latency, sample: i, condition: i === 0 ? 'first-page' : 'warm-browser', requests: [] };
      runs.push(run);
      const question = { id: 'q', type: 'multipleChoice', content: { prompt: 'Synthetic question?', choices: ['A', 'B'] }, knowledgeSourceRefs: [], attempts: [] };
      const next = { id: 'next', type: 'text', content: { rawText: 'Synthetic next module' }, knowledgeSourceRefs: [], attempts: [] };
      if (summaryMode) { question.type = 'text'; question.content = {rawText: 'Synthetic summary'}; }
      const continued = [];
      const snapshot = () => ({ content: [], structuredContent: { modules: [question, next], continuedModuleIds: continued }, _meta: { noteWidgetKey: 'a'.repeat(64), grading: { q: {correctIndices:[0],rationale:'Synthetic grade'} } } });
      try {
        const frame = await mountActivity(page, html, {}, snapshot(), async ({ name, arguments: args }) => {
          const request = { name, start: performance.now() }; run.requests.push(request);
          await new Promise(resolve => setTimeout(resolve, latency));
          if (name === 'answer_question') question.attempts.push({ id: args.attemptId, choiceIndices: [0], correctIndices: [0], correct: true, rationale: 'Synthetic grade' });
          if (args.continue) continued.push('q');
          request.end = performance.now();
          return snapshot();
        });
        const legacy = await frame.getByRole('radio').count() > 0;
        if (legacy) await frame.getByRole('radio', {name:'A',exact:true}).check();
        await frame.locator('main').evaluate(main => {
          window.benchmark = {};
          document.addEventListener('click', event => {
            if (event.target.closest('button')?.textContent.includes('Continue') || event.target.closest('[role=button]') || event.target.closest('button')?.textContent.includes('Check answer')) window.benchmark.activation = performance.now();
          }, true);
          function observe() {
            const now = performance.now();
            const text = main.innerText;
            for (const [key, value] of [['pending', 'Saving answer…'], ['grade', 'Synthetic grade'], ['next', 'Synthetic next module']]) {
              if (text.includes(value) && window.benchmark[key] === undefined) {
                // A second frame means the observed DOM had a rendering opportunity.
                window.benchmark[key] = null;
                requestAnimationFrame(() => { window.benchmark[key] = performance.now(); });
              }
            }
            if (!window.benchmark.next) requestAnimationFrame(observe);
          }
          requestAnimationFrame(observe);
        });
        await frame.getByRole('button', { name: summaryMode ? 'Continue →' : legacy ? 'Check answer' : 'A', exact: true }).click();
        await frame.getByText('Synthetic next module', { exact: true }).waitFor();
        await frame.locator('main').evaluate(() => new Promise(resolve => {
          function done() { if (window.benchmark.next) resolve(); else requestAnimationFrame(done); }
          requestAnimationFrame(done);
        }));
        run.frames = await frame.locator('main').evaluate(() => window.benchmark);
        run.feedbackDwell = summaryMode ? 0 : dwell;
        run.requestCount = run.requests.length;
        for (const key of ['pending', 'grade', 'next']) if (typeof run.frames[key] === 'number') run[key] = run.frames[key] - run.frames.activation;
        run.afterDwell = run.next - run.grade - run.feedbackDwell;
      } catch (error) { run.failure = String(error); }
      finally { await page.close(); }
    }
  }
  const summary = [0,100,500].map(latency => {
    const selected = runs.filter(run => run.latency === latency && run.condition === 'warm-browser');
    return { latency, samples: selected.length, failures: selected.filter(run => run.failure).length, ...Object.fromEntries(['pending','grade','next','afterDwell','requestCount'].map(key => {
      const values = selected.map(run => run[key]).filter(Number.isFinite).sort((a,b) => a-b);
      return [key, { observed: values.length, p50: values[Math.ceil(values.length*.5)-1], p95: values[Math.ceil(values.length*.95)-1], max: values.at(-1) }];
    })) };
  });
  const report = { widgetEntry: process.env.BENCH_WIDGET_ENTRY ?? 'pilot/widget.ts', sha: execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(), browser: browser.version(), environment: { platform: os.platform(), release: os.release(), arch: os.arch(), node: process.version }, viewport: {width:640,height:800}, network: 'in-process synthetic round-trip delay; no production network', limitations: ['Frame opportunities are proxies, not compositor presentation timestamps.', 'New page each sample; warm browser only. No cold process measurement.', `${dwell}ms intentional feedback dwell included in question next.`, 'No server, durable save, scroll-settled, or actual Claude-host measurements.'], runs, summary };
  writeFileSync(process.env.BENCH_OUTPUT ?? '/tmp/supervisor-interactions.json', JSON.stringify(report,null,2));
  console.log(JSON.stringify(summary,null,2));
} finally { await browser.close(); }
