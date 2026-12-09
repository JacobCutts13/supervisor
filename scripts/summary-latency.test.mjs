import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {buildWidget} from './build-widget.mjs';
import {mountActivity} from './module-host.mjs';

for (const fault of [null, 'failed', 'lost']) test(`summary reveals before acknowledgement and orders rapid progress: ${fault}`, async t => {
  const browser = await chromium.launch(); t.after(() => browser.close());
  const page = await browser.newPage({reducedMotion:'reduce'}); page.setDefaultTimeout(5000);
  const modules = [
    {id:'s1',type:'summary',content:{text:'First summary'}},
    {id:'q',type:'multipleChoice',content:{prompt:'Question?',choices:['A','B']}},
    {id:'s2',type:'text',content:{rawText:'Last summary'}},
  ].map(m=>({...m,attempts:[],knowledgeSourceRefs:[]}));
  const continued = []; const calls = []; const messages = [];
  let release; const gate = new Promise(r=>release=r); let first = true;
  const snapshot = () => ({content:[],structuredContent:{modules:structuredClone(modules),continuedModuleIds:[...continued]},_meta:{noteWidgetKey:'a'.repeat(64),grading:{q:{correctIndices:[0],rationale:'Feedback remains'}}}});
  const forward = async request => {
    const {name,arguments:args} = request;
    assert.equal(name, "answer_question");
    calls.push(request);
    if (args.moduleId === 's1' && first) {
      first = false; await gate;
      if (fault === 'failed') throw Error('Failed write');
      continued.push('s1');
      if (fault === 'lost') throw Error('Lost acknowledgement');
    }
    if (args.moduleId === 'q') {
      assert.ok(continued.includes('s1'));
      modules[1].attempts = [{id:args.attemptId,choiceIndices:[0],correctIndices:[0],correct:true,rationale:'Feedback remains'}];
    }
    if (!continued.includes(args.moduleId)) continued.push(args.moduleId);
    const module = modules.find(m => m.id === args.moduleId);
    if (module.type === 'text' || module.type === 'summary') module.attempts = [{id:args.attemptId,choiceIndices:[]}];
    return {content:[],structuredContent:{modules:[module]}};
  };
  const frame = await mountActivity(page,await buildWidget(),{},snapshot(),forward, message=>{messages.push(message);return {};});
  await frame.getByText('First summary',{exact:true}).waitFor();
  assert.equal(calls.length,0,'initial result renders without any read');
  await frame.getByRole('button',{name:'Continue →',exact:true}).press('Enter');
  await frame.getByRole('heading',{name:'Question?',exact:true}).waitFor();
  assert.equal(continued.length,0);
  assert.equal(await frame.locator('[data-module-id=q]').evaluate(el=>el===document.activeElement && getComputedStyle(el).outlineStyle==='none'),true);
  await frame.getByRole('button',{name:'A',exact:true}).click();
  await frame.getByRole('button',{name:'Continue →'}).click();
  await frame.getByText('Last summary',{exact:true}).waitFor();
  await frame.getByRole('button',{name:'Continue →',exact:true}).click();
  assert.equal(calls.length,1); assert.equal(messages.length,0);
  release();
  if (fault) {
    await frame.getByText('Could not confirm progress. Retry saving progress safely.',{exact:true}).waitFor();
    assert.equal(await frame.getByText('Last summary',{exact:true}).count(),1);
    assert.equal(messages.length,0);
    await frame.getByRole('button',{name:'Retry saving progress',exact:true}).click();
  }
  await frame.getByText(/If it appears in the composer, press Send/).waitFor();
  assert.deepEqual(continued,['s1','q','s2']); assert.equal(messages.length,1);
  assert.equal(new Set(calls.map(c=>c.arguments.attemptId)).size,3);
  assert.ok(calls.filter(c=>c.arguments.moduleId!=='q').every(c=>c.arguments.choiceIndices===undefined));
  assert.ok(!JSON.stringify(messages).includes('a'.repeat(64)));
  const handoff = messages[0].content[0].text;
  assert.ok(handoff.includes('Feedback remains'));
  assert.ok(handoff.includes('knowledgeSourceRefs'));
  assert.ok(handoff.includes('choiceIndices'));
  assert.equal(await frame.getByRole('button',{name:'Reload saved progress'}).count(),0);

  assert.equal(await frame.getByText('Feedback remains',{exact:true}).count(),1);
  const freshPage = await browser.newPage();
  const fresh = await mountActivity(freshPage,await buildWidget(),{},snapshot(),forward,()=>{throw Error('Resume must not request generation');});
  await fresh.getByText('These modules are complete. Continue in chat when you are ready.',{exact:true}).waitFor();
  assert.equal(await fresh.locator('section').count(),3);
});

for (const reduced of [false,true]) test(`local grade waits for Continue, reduced motion=${reduced}`, async t => {
  const browser = await chromium.launch(); t.after(()=>browser.close());
  const page = await browser.newPage({reducedMotion:reduced?'reduce':'no-preference'});
  const modules = [{id:'q',type:'multipleChoice',content:{prompt:'Timed question',choices:['A','B']},attempts:[],knowledgeSourceRefs:[]},{id:'next',type:'text',content:{rawText:'Timed next'},attempts:[],knowledgeSourceRefs:[]}];
  const frame = await mountActivity(page,await buildWidget(),{}, {content:[],structuredContent:{modules},_meta:{noteWidgetKey:'a'.repeat(64),grading:{q:{correctIndices:[0],rationale:'Timed feedback'}}}}, ()=>new Promise(()=>{}));
  await frame.getByRole('button',{name:'A',exact:true}).waitFor();
  // Use a fixed future virtual instant, independent of host/browser scheduling delay.
  await page.clock.install({time: new Date(0)}); await page.clock.pauseAt(new Date(86400000));
  await frame.getByRole('button',{name:'A',exact:true}).evaluate(el=>el.click());
  assert.equal(await frame.getByText('Timed feedback',{exact:true}).count(),1);
  if (!reduced) {
    await page.clock.runFor(149);
    assert.equal(await frame.getByText('Timed next',{exact:true}).count(),0);
  }
  await page.clock.runFor(1);
  assert.equal(await frame.getByText('Timed next',{exact:true}).count(),0);
  await frame.getByRole('button',{name:'Continue →'}).evaluate(el=>el.click());
  assert.equal(await frame.getByText('Timed next',{exact:true}).count(),1);
});
