import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {buildWidget} from './build-widget.mjs';
import {mountActivity} from './module-host.mjs';

for (const fault of [null,'lost','failed']) test(`local grading and next answer do not wait for persistence; fault=${fault}`,async t=>{
 const browser=await chromium.launch();t.after(()=>browser.close());
 const page=await browser.newPage({reducedMotion:'reduce'});page.setDefaultTimeout(5000);
 const modules=['q1','q2','q3'].map(id=>({id,type:'multipleChoice',content:{prompt:id,choices:['A','B']},attempts:[],knowledgeSourceRefs:[]}));
 const calls=[];let release;const gate=new Promise(r=>release=r);const durable=new Map();
 const frame=await mountActivity(page,await buildWidget(),{}, {content:[],structuredContent:{modules},_meta:{noteWidgetKey:'a'.repeat(64),grading:Object.fromEntries(modules.map(m=>[m.id,{correctIndices:[0],rationale:'Local rationale'}]))}},async ({name,arguments:args})=>{
  assert.equal(name,'answer_question'); calls.push(args);await gate;
  if (args.continue) return {content:[],structuredContent:{modules:[{...modules.find(m=>m.id===args.moduleId),attempts:[{id:args.attemptId,choiceIndices:args.choiceIndices,correctIndices:[0],correct:true,rationale:'Local rationale'}]}]}};
  const first = calls.filter(c=>c.attemptId===args.attemptId).length===1;
  if(fault==='failed' && first) throw Error('Write failed');
  durable.set(args.attemptId,args);
  if(fault==='lost' && first) throw Error('Lost response after commit');
  return {content:[],structuredContent:{modules:[{...modules.find(m=>m.id===args.moduleId),attempts:[{id:args.attemptId,choiceIndices:args.choiceIndices,correctIndices:[0],correct:true,rationale:'Local rationale'}]}]}};
 });
 await frame.getByRole('button',{name:'A',exact:true}).click();
 await frame.getByText('Local rationale',{exact:true}).waitFor();
 await frame.getByRole('button',{name:'Continue →'}).click();
 await frame.getByRole('heading',{name:'q2',exact:true}).waitFor();
 assert.equal(durable.size,0);
 await frame.locator('[data-module-id=q2]').getByRole('button',{name:'B',exact:true}).press('Enter');
 await frame.getByRole('button',{name:'Continue →'}).click();
 await frame.getByRole('heading',{name:'q3',exact:true}).waitFor();
 assert.equal(durable.size,0);assert.equal(calls.length,1);
 assert.equal(await frame.getByRole('radio').count(),0);
 assert.equal(await frame.getByRole('button',{name:'Check answer'}).count(),0);
 release();
 if(fault){
  await frame.getByText('Could not confirm the saved answer.',{exact:true}).first().waitFor();
  await frame.getByRole('button',{name:'Retry saving answer',exact:true}).first().click();
  await frame.getByRole('button',{name:'Retry saving answer',exact:true}).last().waitFor();
  await frame.getByRole('button',{name:'Retry saving answer',exact:true}).last().click();
 }
 await frame.getByRole('button',{name:'Retry saving answer',exact:true}).waitFor({state:'hidden'});
 await frame.locator('[data-module-id=q2] fieldset:disabled').waitFor();
 for (let i=0;durable.size<2 && i<100;i++) await page.waitForTimeout(10);
 assert.equal(durable.size,2);assert.equal(calls.filter(c=>!c.continue).length,fault?4:2);
 assert.equal(new Set(calls.map(c=>c.attemptId)).size,2);
});

for (const colorScheme of ['light','dark']) test(`multiple selection supports keyboard, empty guard, text selection and exact feedback ${colorScheme}`,async t=>{
 const browser=await chromium.launch();t.after(()=>browser.close());
 const page=await browser.newPage({colorScheme,viewport:{width:360,height:800}});
 const question={id:'multi',type:'multipleChoice',content:{prompt:'Select symptoms',choices:['A','B','C']},attempts:[],knowledgeSourceRefs:[]};
 const calls=[];
 const frame=await mountActivity(page,await buildWidget(),{}, {content:[],structuredContent:{modules:[question]},_meta:{noteWidgetKey:'a'.repeat(64),grading:{multi:{correctIndices:[0,2],rationale:'Two symptoms'}}}},async request=>{if(request.name === "answer_question") calls.push(request);return new Promise(()=>{});});
 const submit=frame.getByRole('button',{name:'Submit',exact:true});
 assert.equal(await submit.isDisabled(),true);
 await frame.getByRole('checkbox',{name:'C',exact:true}).press(' ');
 await frame.getByRole('checkbox',{name:'B',exact:true}).press('Enter');
 await frame.getByRole('checkbox',{name:'A',exact:true}).evaluate(el=>{const range=document.createRange();range.selectNodeContents(el.querySelector('span:last-child'));getSelection().removeAllRanges();getSelection().addRange(range);el.click();});
 assert.equal(await frame.getByRole('checkbox',{name:'A',exact:true}).getAttribute('aria-checked'),'false');
 await frame.locator('main').evaluate(()=>getSelection().removeAllRanges());
 assert.equal(calls.length,0);
 await submit.click();
 await frame.getByText('Two symptoms',{exact:true}).waitFor();
 assert.deepEqual(calls[0].arguments.choiceIndices,[1,2]);
 await frame.getByText('Correct selection',{exact:true}).waitFor();
 await frame.getByText('Missed correct answer',{exact:true}).waitFor();
 await frame.getByText('Wrong selection',{exact:true}).waitFor();
});

for (const width of [360,640]) for (const colorScheme of ['light','dark']) test(`Submit keeps geometry across pending and failed save ${width} ${colorScheme}`,async t=>{
 const browser=await chromium.launch();t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width,height:800},colorScheme,reducedMotion:'reduce'});
 const question={id:'multi',type:'multipleChoice',content:{prompt:'Choose both',choices:['A','B']},attempts:[],knowledgeSourceRefs:[]};
 let release; const gate=new Promise(r=>release=r);let calls=0;
 const frame=await mountActivity(page,await buildWidget(),{}, {content:[],structuredContent:{modules:[question]},_meta:{noteWidgetKey:'a'.repeat(64),grading:{multi:{correctIndices:[0,1],rationale:'Both'}}}},async request=>{
 if(request.name !== 'answer_question') return {content:[]};
 calls++;await gate;return {isError:true,content:[]};
 });
 await frame.getByRole('checkbox',{name:'A',exact:true}).click();
 const submit=frame.getByRole('button',{name:'Submit',exact:true});
 const before=await submit.boundingBox();
 await submit.click();
 await frame.locator('button[aria-busy=true]').waitFor();
 const pending=await submit.boundingBox();assert.equal(pending.width,before.width);assert.equal(pending.height,before.height);
 const style=await submit.evaluate(el=>{const spinner=getComputedStyle(el,'::after');return {opacity:getComputedStyle(el.querySelector('.ui-button-content')).opacity,width:spinner.width,height:spinner.height,top:spinner.borderTopWidth,right:spinner.borderRightColor};});
 assert.deepEqual(style,{opacity:'0',width:'14px',height:'14px',top:'2px',right:'rgba(0, 0, 0, 0)'});
 assert.equal(await submit.isDisabled(),true);
 await submit.evaluate(el=>el.click());assert.equal(calls,1);
 assert.equal(await frame.getByText('Saving answer…',{exact:true}).count(),0);
 release();await frame.getByRole('button',{name:'Retry saving answer',exact:true}).waitFor();
 assert.equal(await submit.getAttribute('aria-busy'),'false');
 assert.equal((await submit.boundingBox()).width,before.width);
});
