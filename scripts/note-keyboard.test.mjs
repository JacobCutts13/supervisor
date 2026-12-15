import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

test('note composer ignores composition and repeat, then saves once with modifier Enter', async t => {
  const bundle = await build({ stdin: { contents: `import { noteWidget } from './src/note-widget.ts';
    window.saved = [];
    noteWidget(async change => { window.saved.push(change); return {}; }, () => {}) (
      document.querySelector('p'), 'module', 'text', []);`, resolveDir: process.cwd() }, bundle: true, write: false });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://supervisor.test/', route => route.fulfill({ contentType: 'text/html', body: '<section><p>Synthetic passage</p></section>' }));
  await page.goto('https://supervisor.test/');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.locator('p').evaluate(el => {
    const range = document.createRange(); range.selectNodeContents(el);
    getSelection().removeAllRanges(); getSelection().addRange(range);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  const editor = page.getByRole('textbox', { name: 'Add a note' });
  await editor.fill('My explanation');
  for (const extra of [{ isComposing: true }, { repeat: true }]) {
    await editor.evaluate((el, extra) => el.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', bubbles: true, cancelable: true,
      ...(/Mac|iPhone|iPad/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true }), ...extra,
    })), extra);
  }
  assert.equal(await page.evaluate(() => window.saved.length), 0);
  assert.equal(await editor.inputValue(), 'My explanation');
  await editor.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Enter', bubbles: true, cancelable: true,
    ...(/Mac|iPhone|iPad/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true }),
  })));
  assert.equal(await page.evaluate(() => window.saved.length), 1);
  assert.equal(await page.evaluate(() => window.saved[0].message.body), 'My explanation');
});
