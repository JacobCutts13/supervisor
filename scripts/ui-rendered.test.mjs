import { checkComposerActions } from './composer-geometry.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { buildWidget } from './build-widget.mjs';
import { mountActivity } from './module-host.mjs';

const composerReference = JSON.parse(await readFile(new URL('./fixtures/support-composer.json', import.meta.url), 'utf8'));
const reference = JSON.parse(await readFile(new URL('./fixtures/support-controls.json', import.meta.url), 'utf8'));
const chromeFields = ['backgroundColor', 'color', 'boxShadow', 'borderRadius', 'padding', 'height'];
const keyFields = ['backgroundColor', 'color', 'borderColor', 'borderRadius', 'padding', 'height', 'minWidth', 'fontSize', 'fontWeight'];
async function measured(locator, fields) {
  return locator.evaluate((el, fields) => { const s = getComputedStyle(el); return Object.fromEntries(fields.map(k => [k, s[k]])); }, fields);
}
function compare(actual, expected, fields, context) {
  // Support-app supplies the geometry and elevation. Supervisor supplies the Cornflower theme colours.
  for (const field of fields) {
    if (field.endsWith('Color') || field === 'color') continue;
    const geometry = value => field === 'boxShadow' ? value.replace(/rgba?\([^)]*\)/g, 'colour') : value;
    assert.equal(geometry(actual[field]), geometry(expected[field]), context + ' ' + field);
  }
}
async function compareButton(page, button, expected) {
  await button.evaluate(el => el.blur());
  await page.mouse.move(0, 0);
  compare(await measured(button, chromeFields), expected.normal, chromeFields, 'support normal chrome');
  await button.hover();
  compare(await measured(button, chromeFields), expected.hover, chromeFields, 'support hover chrome');
  await page.mouse.down();
  compare(await measured(button, chromeFields), expected.active, chromeFields, 'support pressed chrome');
  await page.mouse.move(0, 0); await page.mouse.up();
  await button.focus();
  await button.press('Tab'); await page.keyboard.press('Shift+Tab');
  assert.equal(await button.evaluate(el => getComputedStyle(el).outlineOffset), '2px');
  await button.evaluate(el => { el.blur(); el.disabled = true; });
  compare(await measured(button, chromeFields), expected.disabled, chromeFields, 'support disabled chrome');
  compare(await measured(button.locator('kbd').first(), keyFields), expected.disabledKeycap, keyFields, 'support disabled action shortcut');
  await button.evaluate(el => { el.disabled = false; });
  compare(await measured(button.locator('kbd').first(), keyFields), expected.keycap, keyFields, 'support shortcut');
}

const summary = { id: 'text', type: 'text', content: { rawText: 'A synthetic passage about careful observation.' }, attempts: [], knowledgeSourceRefs: [{ anchor: { page: 1 } }] };
const result = { content: [], structuredContent: { modules: [summary], notes: [] }, _meta: { noteWidgetKey: 'synthetic-only', evidencePreviews: { text: [{ title: 'Synthetic source', page: 1, excerpt: 'Careful observation.' }] }, evidenceUrls: { text: ['https://source.test/'] } } };
const evidence = process.env.SUPERVISOR_UI_EVIDENCE;
for (const width of [360, 640]) for (const theme of ['light', 'dark']) {
  test(`production widget controls ${width} ${theme}`, async t => {
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    let saveCount = 0;
    let releaseSave;
    const saveGate = new Promise(resolve => { releaseSave = resolve; });
    const frame = await mountActivity(page, await buildWidget(), {}, result, async ({ name }) => {
      if (name === 'save_note') { saveCount++; await saveGate; return { isError: true, content: [{ type: 'text', text: 'Synthetic failure' }] }; }
      return result;
    }, undefined, { theme });
    await frame.getByRole('heading', { name: 'Text' }).waitFor();
    const measurements = await frame.locator('main').evaluate(async main => {
      await document.fonts.ready;
      const style = getComputedStyle(document.body);
      return { scoped: main.hasAttribute('data-modules'), font: style.fontFamily, fontLoaded: [...document.fonts].some(f => f.family === 'Inter' && f.status === 'loaded'), size: style.fontSize, theme: document.documentElement.dataset.theme, viewport: !!document.querySelector('meta[name=viewport]') };
    });
    assert.deepEqual(measurements, { scoped: true, font: 'Inter, system-ui, sans-serif', fontLoaded: true, size: '14px', theme, viewport: true });
    const actions = frame.locator('button:not(.citation-marker)');
    assert.equal(await actions.count(), await frame.locator('button.ui-button').count(), 'every action uses shared chrome');
    assert.equal(await frame.getByRole('button', { name: /Continue/ }).evaluate(el => getComputedStyle(el).minHeight), '28px');
    const citation = frame.getByRole('button', { name: 'Source 1', exact: true });
    assert.equal((await citation.boundingBox()).height, 24);
    await citation.click();
    await frame.getByRole('dialog').waitFor({ state: 'visible' });
    await frame.getByRole('button', { name: 'Close', exact: true }).click();
    const passage = frame.locator('.markdown').filter({ hasText: summary.content.rawText });
    await passage.evaluate(el => {
      const range = document.createRange(); range.selectNodeContents(el);
      getSelection().removeAllRanges(); getSelection().addRange(range);
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    const box = frame.getByRole('textbox', { name: 'Add a note' });
    await box.waitFor();
    const expectedComposer = composerReference[`${width}-${theme}`];
    await box.evaluate(el => el.blur());
    const composer = frame.locator('.ui-composer');
    for (const [locator, expected] of [[composer, expectedComposer.normal.wrapper], [box, expectedComposer.normal.textarea]]) {
      compare(await measured(locator, Object.keys(expected)), expected, Object.keys(expected), 'actual support composer styles');
    }
    await box.focus();
    compare(await measured(composer, ['boxShadow']), expectedComposer.focused.style.wrapper, ['boxShadow'], 'support composer focus ring');
    assert.equal(expectedComposer.focused.height, expectedComposer.toolbar.height, 'reference draft remains expanded');
    await box.fill('First line\nSecond line\nThird line\nFourth line\nFifth line');
    const height = (await box.boundingBox()).height;
    assert.equal(height, expectedComposer.focused.height, 'multiline height matches font-loaded support composer');
    const save = frame.getByRole('button', { name: /Save/ });
    await checkComposerActions(box, save, frame.getByRole('button', { name: 'Cancel', exact: true }));
    await save.focus();
    assert.equal((await box.boundingBox()).height, height, 'toolbar focus preserves multiline height');
    const geometry = await save.evaluate(el => { const s = getComputedStyle(el); const k = getComputedStyle(el.querySelector('kbd')); return { height: el.getBoundingClientRect().height, radius: s.borderRadius, padding: s.padding, keyHeight: k.height, keySize: k.fontSize }; });
    assert.deepEqual(geometry, { height: 28, radius: '6px', padding: '5px 8px 5px 6px', keyHeight: '18px', keySize: '11px' });
    await compareButton(page, save, reference[theme].Primary);
    await compareButton(page, frame.getByRole('button', { name: 'Cancel', exact: true }), reference[theme].Secondary);
    assert.equal(await citation.evaluate(el => getComputedStyle(el).color),
      theme === 'light' ? 'rgb(30, 84, 200)' : 'rgb(84, 140, 255)', 'accessible Cornflower citation colour');
    const normal = await save.evaluate(el => getComputedStyle(el).backgroundColor);
    assert.equal(normal, 'rgb(84, 140, 255)', 'Cornflower primary button fill');
    assert.equal(await save.evaluate(el => getComputedStyle(el).color), 'rgb(5, 5, 5)', 'Ink Black text on Cornflower fill');
    await save.hover();
    assert.notEqual(await save.evaluate(el => getComputedStyle(el).backgroundColor), normal);
    await box.focus();
    await box.press('Tab');
    await frame.getByRole('button', { name: 'Cancel', exact: true }).press('Tab');
    assert.deepEqual(await measured(save, ['outlineStyle', 'outlineWidth', 'outlineOffset', 'outlineColor']), {
      outlineStyle: 'solid', outlineWidth: '2px', outlineOffset: '2px',
      outlineColor: theme === 'light' ? 'rgb(30, 84, 200)' : 'rgb(84, 140, 255)'
    });
    const beforePending = await save.boundingBox();
    await save.click();
    await frame.locator('button[aria-busy=true]').waitFor();
    assert.equal(await save.isDisabled(), true);
    assert.equal((await save.boundingBox()).width, beforePending.width, 'loading retains button width');
    assert.equal(await save.locator('.ui-button-content').evaluate(el => getComputedStyle(el).opacity), '0');
    assert.equal(await box.getAttribute('readonly'), '');
    releaseSave();
    await frame.getByText('Could not save. Try again.').waitFor();
    assert.equal(saveCount, 1);
    assert.match(await box.inputValue(), /Fifth line/);
    await page.evaluate(theme => window.changeTheme(theme), theme === 'light' ? 'dark' : 'light');
    await frame.locator(`html[data-theme=${theme === 'light' ? 'dark' : 'light'}]`).waitFor();
    await page.evaluate(theme => window.changeTheme(theme), theme);
    await frame.locator(`html[data-theme=${theme}]`).waitFor();
    if (evidence) {
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: `${evidence}/${width}-${theme}.png`, fullPage: true });
      await writeFile(`${evidence}/${width}-${theme}.json`, JSON.stringify({ measurements, geometry, multilineHeight: height, saveCount }, null, 2));
    }
  });
}

test('coarse pointer keeps usable source and action targets', async t => {
  const browser = await chromium.launch(); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
  const frame = await mountActivity(page, await buildWidget(), {}, result, async () => result, undefined, { theme: 'light' });
  const citation = frame.getByRole('button', { name: 'Source 1', exact: true });
  await citation.waitFor();
  assert.equal((await citation.boundingBox()).height, 44);
  assert.ok(Math.abs((await frame.getByRole('button', { name: /Continue/ }).boundingBox()).height - 44) < .01);
  await citation.tap();
  const dialog = frame.getByRole('dialog'); await dialog.waitFor({ state: 'visible' });
  const bounds = await dialog.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 360, 'source preview fits phone width');
  await frame.getByRole('button', { name: 'Close', exact: true }).tap();
  await dialog.waitFor({ state: 'hidden' });
});

test('production upload uses shared controls and retains actionable validation', async t => {
  const browser = await chromium.launch(); t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://upload.test/**', route => route.fulfill({ json: { pending: true }, headers: { 'access-control-allow-origin': '*' } }));
  const html = (await buildWidget()).replace('<main aria-live=', '<main data-upload="true" aria-live=');
  const frame = await mountActivity(page, html, {}, { content: [], structuredContent: { uploadUrl: 'https://upload.test/source', knowledgeSourceId: 'synthetic-source' } }, async () => result, undefined, { theme: 'light' });
  const choose = frame.getByRole('button', { name: 'Choose PDF' });
  await frame.locator('button:enabled').waitFor();
  assert.equal(await choose.isEnabled(), true);
  assert.equal(await choose.evaluate(el => el.classList.contains('ui-button')), true);
  await frame.locator('input[type=file]').setInputFiles({ name: 'empty.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) });
  await frame.getByText('Choose a non-empty PDF up to 16 MiB.').waitFor();
  assert.equal(await choose.isEnabled(), true);
});

test('reference gate rejects a deliberate rendered deviation', async t => {
  const browser = await chromium.launch(); t.after(() => browser.close());
  const page = await browser.newPage();
  const frame = await mountActivity(page, await buildWidget(), {}, result, async () => result, undefined, { theme: 'light' });
  const button = frame.getByRole('button', { name: /Continue/ }); await button.waitFor();
  await button.evaluate(el => { el.style.borderRadius = '9px'; });
  const actual = await measured(button, ['borderRadius']);
  assert.throws(() => compare(actual, reference.light.Primary.normal, ['borderRadius'], 'rendered deliberate deviation'));
});

for (const width of [360, 640]) for (const theme of ['light', 'dark']) test(`upload picker, pending, failure, drop retry and staged send ${width} ${theme}`, async t => {
  const browser = await chromium.launch(); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  let posts = 0;
  let finish;
  let requestStarted;
  let started = new Promise(resolve => { requestStarted = resolve; });
  const messages = [];
  await page.route('https://upload.test/**', async route => {
    const method = route.request().method();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (method === 'GET') return route.fulfill({ json: { pending: true }, headers });
    posts++;
    await new Promise(resolve => { finish = resolve; requestStarted(); });
    return route.fulfill({ status: posts === 1 ? 503 : 200, headers, json: posts === 1 ? { error: 'Synthetic server failure' } : { knowledgeSourceId: 'synthetic-source', title: 'Synthetic PDF', pageCount: 1 } });
  });
  const html = (await buildWidget()).replace('<main aria-live=', '<main data-upload="true" aria-live=');
  const frame = await mountActivity(page, html, {}, { content: [], structuredContent: { uploadUrl: 'https://upload.test/source', knowledgeSourceId: 'synthetic-source' } }, async () => result, async message => { messages.push(message); return {}; }, { theme });
  const choose = frame.getByRole('button', { name: 'Choose PDF' });
  await frame.locator('button:enabled').waitFor();
  // Real browser filechooser event; Playwright supplies bytes, not an OS picker interaction.
  const card = frame.locator('section');
  const bounds = await card.boundingBox();
  const drag = await card.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(['pdf'], 'chapter.pdf'));
    return data;
  });
  const cue = () => card.evaluate(el => getComputedStyle(el, '::after').content);
  if (evidence) await frame.locator('main').screenshot({ path: `${evidence}/idle-${width}-${theme}.png` });
  await card.dispatchEvent('dragenter', { dataTransfer: drag });
  await choose.dispatchEvent('dragenter', { dataTransfer: drag });
  await card.dispatchEvent('dragleave', { dataTransfer: drag });
  assert.match(await cue(), /Release to upload PDF/);
  assert.deepEqual(await card.boundingBox(), bounds);
  if (evidence) await frame.locator('main').screenshot({ path: `${evidence}/drag-${width}-${theme}.png` });
  await choose.dispatchEvent('dragleave', { dataTransfer: drag });
  assert.equal(await cue(), 'none');
  const chooser = page.waitForEvent('filechooser');
  await choose.focus();
  await choose.press('Enter');
  await (await chooser).setFiles({ name: 'synthetic.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-synthetic') });
  await frame.getByText('Uploading and checking PDF…').waitFor();
  assert.equal(await choose.isDisabled(), true);
  await started;
  finish(); finish = undefined;
  started = new Promise(resolve => { requestStarted = resolve; });
  await frame.getByText(/Synthetic server failure/).waitFor();
  assert.equal(await choose.isEnabled(), true);
  assert.equal(messages.length, 0);
  await card.dispatchEvent('dragenter', { dataTransfer: drag });
  assert.match(await cue(), /Release to upload PDF/);
  // Synthetic DataTransfer exercises the DOM drop path, not native OS drag-and-drop.
  await frame.locator('section').evaluate(el => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['%PDF-synthetic'], 'synthetic.pdf', { type: 'application/pdf' }));
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
  });
  await frame.getByText('Uploading and checking PDF…').waitFor();
  await started;
  assert.equal(await cue(), 'none');
  assert.equal(posts, 2, 'duplicate drop while pending does not start another upload');
  finish();
  await frame.getByText(/If it appears in the composer, press Send/).waitFor();
  assert.equal(messages.length, 1);
  assert.equal(await choose.isVisible(), false);
  if (evidence) await frame.locator('main').screenshot({ path: `${evidence}/upload-${width}-${theme}-saved.png` });
});

for (const theme of ['light', 'dark']) test(`grading retains feedback without learner retry ${theme}`, async t => {
  const browser = await chromium.launch(); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 900 } });
  const question = { id: 'question', type: 'multipleChoice', content: { prompt: 'Which observation is supported?', choices: ['Measured result', 'Unsupported guess'] }, knowledgeSourceRefs: [], attempts: [] };
  let answerCalls = 0;
  const snapshot = () => ({ content: [], structuredContent: { modules: [question] } });
  const frame = await mountActivity(page, await buildWidget(), {}, snapshot(), async ({ name, arguments: args }) => {
    if (name === 'answer_question') {
      answerCalls++;
      if (answerCalls === 2) return { isError: true, content: [] };
      question.attempts.push({ id: 'attempt', choiceIndices: args.choiceIndices, correctIndices: [0], correct: args.choiceIndices.length === 1 && args.choiceIndices[0] === 0, rationale: 'Observe before concluding.' });
    }
    return snapshot();
  }, undefined, { theme });
  await frame.getByRole('button', { name: 'Unsupported guess', exact: true }).click();
  await frame.getByText('Wrong selection', { exact: true }).waitFor();
  await frame.getByText('Missed correct answer', { exact: true }).waitFor();
  assert.equal(await frame.locator('fieldset > .incorrect').evaluate(el => getComputedStyle(el).borderStyle), 'dashed');
  assert.equal(await frame.locator('fieldset > .correct').evaluate(el => getComputedStyle(el).borderStyle), 'solid');
  assert.equal(await frame.getByRole('button', { name: 'Try again', exact: true }).count(), 0);
  assert.equal(await frame.getByRole('button', { name: 'Continue →', exact: true }).count(), 1);
  assert.equal(answerCalls, 1);
  if (evidence) await page.screenshot({ path: `${evidence}/grading-${theme}.png` });
});
