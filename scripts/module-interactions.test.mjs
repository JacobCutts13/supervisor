import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { buildWidget } from './build-widget.mjs';
import { mountActivity } from './module-host.mjs';

for (const width of [360,640]) for (const theme of ['light','dark']) {
  test(`anchored notes on every field ${width} ${theme}`, async t => {
    const browser = await chromium.launch(); t.after(() => browser.close());
    const page = await browser.newPage({viewport:{width,height:800}});
    page.setDefaultTimeout(5000);
    const notes = [], writes = [];
    const modules = [
      {id:'s',type:'text',content:{rawText:'# Opening\n\n# Heading\n\nStudy **it**. The [cat](https://example.org "animal")s sleep.\n\n- List item'},knowledgeSourceRefs:[],attempts:[]},
      {id:'q',type:'multipleChoice',content:{prompt:'Which **answer**?',choices:['First **choice**','Second choice']},knowledgeSourceRefs:[],attempts:[{id:'a',choiceIndices:[0],correctIndices:[0],correct:true,rationale:'Because **evidence**.'}]},
    ];
    const snapshot = () => ({content:[],structuredContent:{modules,notes,continuedModuleIds:['s','q']},_meta:{noteWidgetKey:'a'.repeat(64)}});
    const frame = await mountActivity(page,await buildWidget(),{},snapshot(),async ({name,arguments:args}) => {
      assert.equal(name,'save_note'); writes.push(args);
      const note = {id:args.noteId,...args.passage,messages:args.message?[{...args.message,author:'user'}]:[],unread:false};
      notes.push(note); return {content:[],structuredContent:{note}};
    },undefined,{theme});
    const targets = ['div.markdown h3','div.markdown p','div.markdown li','h2 .markdown','[role=button] .markdown','p[role=status] > .markdown'];
    for (const selector of targets) {
      const field = frame.locator(selector).first(); await field.waitFor(); await field.scrollIntoViewIfNeeded();
      const geometry = await frame.locator('section').evaluateAll(els => els.map(el=>el.getBoundingClientRect().height));
      await field.evaluate(el => {
        const range=document.createRange();range.selectNodeContents(el);
        if (el.matches("div.markdown > p") && el.previousElementSibling?.matches("h3")) range.setStartBefore(el.previousElementSibling);
        getSelection().removeAllRanges();getSelection().addRange(range);
        el.closest('.markdown').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
      });
      const box=frame.getByRole('textbox',{name:'Add a note'});await box.waitFor();
      assert.equal(await box.evaluate(el=>el===document.activeElement),true);
      if (selector === targets[1]) await page.screenshot({path:`/tmp/supervisor-issue34-${width}-${theme}.png`});
      const quote=await frame.locator('.note-editor:not([hidden]) blockquote').textContent();
      assert.ok(!quote.includes('**'));
      if (selector === targets[1]) assert.equal(quote, 'Heading Study it. The cats sleep.');
      assert.deepEqual(await frame.locator('section').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().height)),geometry);
      const bounds=await frame.locator('.note-editor:not([hidden])').boundingBox();
      assert.ok(bounds.x>=0 && bounds.x+bounds.width<=width,JSON.stringify(bounds));
      assert.ok(bounds.y>=0 && bounds.y+bounds.height<=780,JSON.stringify(bounds));
      if (width === 360 && theme === 'light' && selector === targets[0]) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.imeSetComposition',{text:'日本',selectionStart:2,selectionEnd:2});
        await cdp.send('Input.insertText',{text:'日本'});
        assert.equal(await box.inputValue(),'日本');
        await cdp.detach();
      }
      await box.fill('First input 日本');
      await box.press('Escape');
      await frame.getByRole('button',{name:'Undo',exact:true}).click();
      assert.equal(await box.inputValue(),'First input 日本');
      await frame.getByRole('button',{name:/Save/}).click();
      await box.waitFor({state:'hidden'});
    }
    assert.equal(writes.length,6);
    assert.deepEqual(new Set(writes.map(w=>w.passage.field)),new Set(['text','prompt','choice0','rationale']));
    assert.ok(writes.some(w=>w.passage.quote.includes('**')),'persistence retains Markdown offsets');
    assert.equal(await frame.getByRole('radio').count(),0);
  });
}

test('overlapping unread notes preview without acknowledging, preserve drafts and copy visible text',async t=>{
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage();page.setDefaultTimeout(5000);
  const text='Read **this passage** again.';
  const notes=[{id:'one',moduleId:'s',field:'text',start:0,end:19,quote:text.slice(0,19),unread:true,messages:[{id:'r1',author:'agent',body:'First reply'}]},
    {id:'two',moduleId:'s',field:'text',start:7,end:19,quote:text.slice(7,19),unread:true,messages:[{id:'r2',author:'agent',body:'Second reply'}]}];
  let acknowledgements=0;
  const result={content:[],structuredContent:{modules:[{id:'s',type:'text',content:{rawText: text},knowledgeSourceRefs:[],attempts:[]}],notes},_meta:{noteWidgetKey:'a'.repeat(64)}};
  const frame=await mountActivity(page,await buildWidget(),{},result,async ({name,arguments:args})=>{
    if(name!=='save_note')return result;
    const note=notes.find(n=>n.id===args.noteId);acknowledgements++;
    note.unread=false;return {content:[],structuredContent:{note}};
  });
  const mark=frame.locator('mark').first();await mark.hover();
  await frame.getByRole('tooltip').waitFor();assert.equal(acknowledgements,0);
  assert.equal(await frame.getByRole('tooltip').textContent(),'First reply');
  assert.equal(await mark.getAttribute('title'),null,'the browser must not overlay a second tooltip');
  await frame.getByRole('tooltip').hover();assert.equal(await frame.getByRole('tooltip').isVisible(),true);
  await mark.press('Enter');await frame.getByRole('textbox').waitFor();
  assert.equal(acknowledgements,0);
  await frame.locator("mark:not(.unread)").first().waitFor();
  assert.equal(acknowledgements,1);
  assert.equal(await frame.locator('mark.unread').count(),1,'other overlapping reply stays unread');
  const box=frame.getByRole('textbox');
  assert.equal(await box.evaluate(el=>{
    const clipboardData=new DataTransfer();el.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData}));return clipboardData.getData('text/plain');
  }),'Read this passage');
  await box.fill('Keep this draft');
  await frame.locator('div.markdown').evaluate(el=>{
    const r=document.createRange();r.selectNodeContents(el);getSelection().removeAllRanges();getSelection().addRange(r);
    el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  });
  assert.equal(await box.inputValue(),'Keep this draft');
  await box.press('Escape');await frame.getByRole('button',{name:'Undo',exact:true}).click();
  assert.equal(await box.inputValue(),'Keep this draft');
});

test('dragging an ungraded choice opens a note without submitting',async t=>{
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:800}});page.setDefaultTimeout(5000);
  const result={content:[],structuredContent:{modules:[{id:'q',type:'multipleChoice',content:{prompt:'Choose an answer',choices:['Select these words','Another choice']},attempts:[],knowledgeSourceRefs:[]}]},_meta:{noteWidgetKey:'a'.repeat(64)}};
  let submissions=0;
  const frame=await mountActivity(page,await buildWidget(),{},result,async ({name})=>{if(name==='answer_question') submissions++;return result;});
  const label=frame.locator('[role=button] .markdown').first();await label.waitFor();
  const bounds=await label.boundingBox();
  await page.mouse.move(bounds.x+2,bounds.y+bounds.height/2);
  await page.mouse.down();await page.mouse.move(bounds.x+bounds.width-2,bounds.y+bounds.height/2,{steps:12});await page.mouse.up();
  await frame.getByRole('textbox').waitFor();
  assert.equal(await frame.getByRole('radio').count(),0);
  assert.equal(submissions,0);
  await frame.getByRole('textbox').press('Escape');
  await frame.locator('fieldset [role=button]').first().click();
  await frame.getByText('Saving answer…',{exact:true}).waitFor({state:'hidden'});
  assert.equal(submissions,1);
  assert.equal(await frame.getByRole('radio').count(),0);
});
