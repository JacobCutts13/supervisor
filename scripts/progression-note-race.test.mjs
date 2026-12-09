import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { buildWidget } from './build-widget.mjs';
import { mountActivity } from './module-host.mjs';

for (const summary of [false,true])
for (const failed of [false,true])
for (const save of [false,true]) test(`delayed progression preserves note draft and Undo, summary=${summary}, failure=${failed}, save=${save}`,async t=>{
  const correct=true,reduced=false;
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:800},reducedMotion:reduced?'reduce':'no-preference'});page.setDefaultTimeout(5000);
  const question={id:'q',type:'multipleChoice',content:{prompt:'Question?',choices:['A','B']},knowledgeSourceRefs:[],attempts:[]};
  if (summary) { question.type='text'; question.content={rawText:'Summary note passage'}; }
  const next={id:'next',type:'text',content:{rawText:'Next saved module'},knowledgeSourceRefs:[],attempts:[]};
  let releaseProgress; const progressGate=new Promise(r=>releaseProgress=r); const continued=[];let answerCalls=0,advanceCalls=0,responseAt=0,advanceAt=0;
  let resolveAnswer;const answerGate=new Promise(resolve=>{resolveAnswer=resolve;});
  const snapshot=()=>({content:[],structuredContent:{modules:[question,next],continuedModuleIds:continued},_meta:{noteWidgetKey:'a'.repeat(64),grading:{q:{correctIndices:[0],rationale:'Saved rationale'}}}});
  const frame=await mountActivity(page,await buildWidget(),{},snapshot(),async ({name,arguments:args})=>{
    if(name==='save_note') return {content:[],structuredContent:{note:{id:args.noteId,...args.passage,unread:false,messages:[{...args.message,author:'user'}]}}};
    assert.equal(name,'answer_question');
    advanceCalls++; advanceAt=performance.now(); await progressGate;
    if(failed && (summary || !args.continue)) return {isError:true,content:[]};
    question.attempts=[{id:args.attemptId,choiceIndices:args.choiceIndices??[],correctIndices:[0],correct,rationale:'Saved rationale'}];
    return {content:[],structuredContent:{modules:[question]}};

  });
  if (summary) {
    await frame.getByRole('button',{name:'Continue →',exact:true}).click();
    await frame.getByText('Next saved module',{exact:true}).waitFor();
  } else {
  await frame.getByRole('button',{name:correct?'A':'B',exact:true}).click();
  await frame.locator('fieldset:disabled').waitFor();
  assert.equal(await frame.getByText('Saving answer…',{exact:true}).count(),0);

  resolveAnswer();
  await frame.getByText('Saved rationale',{exact:true}).waitFor();
  await frame.getByRole('button',{name:'Continue →'}).click();
  // The local reveal is independent of the held persistence response. Settle
  // that transition before opening the draft whose response race we test.
  await frame.getByText('Next saved module',{exact:true}).waitFor();
  }
  while (!advanceCalls) await page.waitForTimeout(20);
  await frame.locator(summary ? '[data-module-id=q] .markdown' : 'p[role=status] .markdown').evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);getSelection().removeAllRanges();getSelection().addRange(r);el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));});
  await frame.getByRole('textbox').fill('Unsaved draft during progress request');
  releaseProgress();
  await page.waitForTimeout(300);
  assert.equal(await frame.getByRole('textbox').inputValue(),'Unsaved draft during progress request');
  assert.equal(await frame.getByRole('textbox').evaluate(el=>el===document.activeElement),true);
  if(save){
    await frame.getByRole('button',{name:'Save note',exact:true}).click();
    await frame.locator('[data-note]').first().waitFor();
    await frame.getByText(failed?(summary?'Retry saving progress':'Retry saving answer'):'Next saved module',{exact:true}).waitFor();
    assert.equal(advanceCalls,summary || failed ? 1 : 2);
    return;
  }
  await frame.getByRole('button',{name:/Cancel/}).click();
  await frame.getByRole('button',{name:'Undo',exact:true}).click();
  assert.equal(await frame.getByRole('textbox').inputValue(),'Unsaved draft during progress request');
  await frame.getByRole('textbox').fill('');
  await frame.getByRole('button',{name:/Cancel/}).click();
  await frame.getByText(failed?(summary?'Retry saving progress':'Retry saving answer'):'Next saved module',{exact:true}).waitFor();
  assert.equal(advanceCalls,summary || failed ? 1 : 2);

});
