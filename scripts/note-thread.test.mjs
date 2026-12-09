import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { mountActivity } from './module-host.mjs';
import { buildWidget } from './build-widget.mjs';

for (const [width, theme] of [[240, 'dark'], [640, 'light']]) {
  test('anchored thread at ' + width + 'px in ' + theme, async t => {
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width, height: 600}});
    const quote = 'The copper vane turns east.';
    const module = {id:'reading', type:'text', content:{rawText:quote + ' Its tail catches the wind.'}, attempts:[], knowledgeSourceRefs:[]};
    const note = {id:'thread', moduleId:module.id, field:'text', start:0, end:quote.length, quote, messages:[
      {id:'question', author:'user', body:'Does east describe the wind or the vane?'},
      {id:'answer', author:'agent', body:'The vane points into the wind. Here the wind comes from the east.'},
    ]};
    const snapshot = {content:[], structuredContent:{modules:[module], notes:[note]}, _meta:{noteWidgetKey:'synthetic'}};
    const writes = [];
    const pendingSave = Promise.withResolvers();
    const releaseSave = Promise.withResolvers();
    const frame = await mountActivity(page, await buildWidget(), {}, snapshot, async ({arguments:args}) => {
      writes.push(args);
      if (writes.length === 1) return {content:[], isError:true};
      const saved = {...note,messages:[...note.messages,{...args.message,author:'user'}]};
      pendingSave.resolve(saved);
      await releaseSave.promise;
      return {content:[], structuredContent:{note:saved}};
    }, undefined, {theme});
    const mark = frame.locator('mark');
    await mark.press('Enter');
    const box = frame.getByRole('textbox', {name:'Reply to thread'});
    const reply = frame.getByRole('button', {name:'Reply',exact:true});
    assert.ok(await reply.isDisabled());
    if (process.env.SUPERVISOR_THREAD_EVIDENCE)
      await page.screenshot({path:process.env.SUPERVISOR_THREAD_EVIDENCE+'/'+width+'-'+theme+'.png',clip:{x:0,y:0,width,height:470}});
    await box.fill('wind'.repeat(75));
    const incoming = Array.from({length:24}, (_, i) => ({id:'incoming-'+i, author:'agent', body:'Observation '+i+' '+ 'wind'.repeat(75)}));
    const publish = () => page.evaluate(result => {
      document.querySelector('iframe').contentWindow.postMessage({jsonrpc:'2.0', method:'ui/notifications/tool-result', params:result}, '*');
    }, snapshot);
    note.messages.push(...incoming);
    await publish();
    const history = frame.locator('.note-history');
    await history.getByText(incoming.at(-1).body,{exact:true}).waitFor({state:'attached'});
    await history.evaluate(el => { el.scrollTop = 40; });
    note.messages.push({id:'latest',author:'agent',body:'Latest observation'});
    await publish();
    await history.getByText('Latest observation',{exact:true}).waitFor({state:'attached'});
    assert.equal(await history.getByText(incoming[0].body,{exact:true}).count(),1);
    assert.equal(await history.evaluate(el => el.scrollTop),40);
    await frame.getByRole('button',{name:'Edit note'}).press('Enter');
    assert.equal(await frame.getByRole('textbox',{name:'Edit your note'}).inputValue(),note.messages[0].body);
    await frame.getByRole('textbox',{name:'Edit your note'}).press('Escape');
    assert.equal(await history.getByText('Latest observation',{exact:true}).count(),1);
    assert.equal(await box.inputValue(),'wind'.repeat(75));
    assert.ok(await box.evaluate(el => el === document.activeElement && el.ownerDocument.documentElement.scrollWidth <= innerWidth));
    await reply.click();
    await frame.getByText('Could not save. Try again.').waitFor();
    assert.equal(await box.inputValue(), 'wind'.repeat(75));
    await reply.click();
    const saved = await pendingSave.promise;
    note.messages = [...saved.messages, {id:'after-save', author:'agent', body:'A later tutor reply'}];
    await publish();
    await history.getByText('A later tutor reply').waitFor({state:'attached'});
    releaseSave.resolve();
    await box.waitFor({state:'hidden'});
    assert.equal(writes.length,2);
    assert.deepEqual(writes[0],writes[1]);
    await mark.press('Enter');
    assert.equal(await history.getByText('wind'.repeat(75),{exact:true}).count(),1);
    assert.equal(await history.getByText('A later tutor reply',{exact:true}).count(),1);
    assert.ok(await history.evaluate(el => el.scrollWidth <= el.clientWidth));
  });
}
