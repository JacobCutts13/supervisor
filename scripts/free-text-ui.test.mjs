import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {buildWidget} from './build-widget.mjs';
import {mountActivity} from './module-host.mjs';
for (const width of [360,640]) for (const colorScheme of ['light','dark']) test(`written composer and original-card delivery ${width} ${colorScheme}`,async t=>{
 const browser=await chromium.launch();t.after(()=>browser.close());const page=await browser.newPage({viewport:{width,height:800},colorScheme});page.setDefaultTimeout(5000);
 const module={id:'question',type:'freeText',content:{prompt:'Define a square',criteria:'Four equal sides and right angles'},attempts:[],knowledgeSourceRefs:[]};
 const calls=[];let release;const gate=new Promise(r=>release=r);
 // Inject only the transport boundary; assessment remains a host fixture, never a model claim.
 const html=(await buildWidget()).replace('<script>','<script>window.EventSource=class { constructor(){window.deliverAssessment=data=>this.onmessage({data:JSON.stringify(data)});} close(){} };');
 const frame=await mountActivity(page,html,{}, {content:[],structuredContent:{modules:[module,{id:'next',type:'summary',content:{text:'Next module'},attempts:[],knowledgeSourceRefs:[]}]},_meta:{attemptEvents:'https://example.com/events'}},async request=>{calls.push(request);await gate;const a=request.arguments;return {content:[],structuredContent:{modules:[{...module,attempts:[{id:a.attemptId,moduleId:a.moduleId,answer:a.answer,choiceIndices:[],attemptedAt:'2026-01-01',assisted:false}]}]}};},async()=>({}));
 const input=frame.getByLabel('Your answer');await input.fill('Four equal sides');await input.press('Enter');await input.press('a');assert.equal(calls.length,0);
 await input.evaluate(el=>{el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,isComposing:true,bubbles:true}));el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,repeat:true,bubbles:true}));});assert.equal(calls.length,0);
 const submit=frame.getByRole('button',{name:'Submit answer',exact:true});const before=await submit.boundingBox();await input.press('Control+Enter');await frame.locator('button[aria-busy=true]').waitFor();assert.equal((await submit.boundingBox()).width,before.width);assert.equal(await frame.getByText('Next module',{exact:true}).count(),0);
 release();await frame.getByText(/Request sent to chat/).waitFor();assert.equal(calls.length,1);const args=calls[0].arguments;
 const attempt={id:args.attemptId,moduleId:'question',answer:args.answer,choiceIndices:[],attemptedAt:'2026-01-01',assessment:{outcome:'partial',feedback:'Consider a rhombus.',followUp:'What about angles?',explanation:false}};
 await frame.locator('main').evaluate((_,attempt)=>window.deliverAssessment({attempts:[attempt]}),attempt);await frame.getByText('What about angles?',{exact:true}).waitFor();await input.fill('My draft');await input.focus();
 await frame.locator('main').evaluate((_,attempt)=>window.deliverAssessment({attempts:[attempt]}),attempt);assert.equal(await input.inputValue(),'My draft');assert.equal(await input.evaluate(el=>el===document.activeElement),true);assert.equal(await frame.getByText('Consider a rhombus.',{exact:true}).count(),1);assert.equal(await frame.getByText('Next module',{exact:true}).count(),0);
});
