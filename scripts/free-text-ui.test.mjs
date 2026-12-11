import { checkComposerActions } from './composer-geometry.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {buildWidget} from './build-widget.mjs';
import {mountActivity} from './module-host.mjs';
async function checkEditableAnswer(frame, name) {
 const input = frame.getByRole('textbox', {name, exact:true});
 await input.waitFor();
 for (const value of ['', 'A draft', '']) {
  await input.fill(value);
  assert.equal(await input.inputValue(), value);
  assert.equal(await input.getAttribute('placeholder'), 'Write your answer…');
  assert.equal(await input.evaluate(el => el.matches(':placeholder-shown')), value === '');
  assert.equal(await frame.getByText(/^(Your answer|Your follow-up response)$/).filter({visible:true}).count(), 0);
 }
}
for (const width of [360,640]) for (const colorScheme of ['light','dark']) test(`written composer and original-card delivery ${width} ${colorScheme}`,async t=>{
 const browser=await chromium.launch();t.after(()=>browser.close());const page=await browser.newPage({viewport:{width,height:800},colorScheme});page.setDefaultTimeout(5000);
 const module={id:'question',type:'freeText',content:{prompt:'Define a square',criteria:'Four equal sides and right angles'},attempts:[],knowledgeSourceRefs:[]};
 let acknowledge;
 const hostReply = new Promise(resolve => { acknowledge = resolve; });
 const messages=[]; const calls=[];let release;const gate=new Promise(r=>release=r);
 // Inject only the transport boundary; assessment remains a host fixture, never a model claim.
 const html=(await buildWidget()).replace('<script>','<script>window.EventSource=class { static CLOSED=2; readyState=0; constructor(){window.disconnect=()=>this.onerror();window.deliverAssessment=data=>this.onmessage({data:JSON.stringify(data)});} close(){} };');
 const frame=await mountActivity(page,html,{}, {content:[],structuredContent:{modules:[module,{id:'next',type:'text',content:{rawText:'Next module'},attempts:[],knowledgeSourceRefs:[]}]},_meta:{attemptEvents:'https://example.com/events'}},async request=>{calls.push(request);await gate;const a=request.arguments;return {content:[],structuredContent:{modules:[{...module,attempts:[{id:a.attemptId,moduleId:a.moduleId,answer:a.answer,choiceIndices:[],attemptedAt:'2026-01-01',assisted:false}]}]}};},async message=>{messages.push(message);if(colorScheme==="dark") await hostReply;return {};});
 const input=frame.getByRole('textbox',{name:'Your answer',exact:true});
 const raw = '  **Four** equal sides  \n\n    and right angles.';

 await frame.getByText('0 of 1 answered',{exact:true}).waitFor();await frame.getByText('Define a square',{exact:true}).evaluate(el=>{
   const range=document.createRange();range.selectNodeContents(el);getSelection().removeAllRanges();getSelection().addRange(range);
   if (window.deliverAssessment) throw Error('Idle composer subscribed');
   if(getSelection().toString()!=='Define a square') throw Error('Assessment cleared prompt selection');
   getSelection().removeAllRanges();
 });
 await checkEditableAnswer(frame, 'Your answer');
 await input.fill('Four equal sides');await input.press('Enter');await input.press('a');assert.equal(calls.length,0);
 await input.evaluate(el=>{el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,isComposing:true,bubbles:true}));el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,repeat:true,bubbles:true}));});assert.equal(calls.length,0);
 await input.fill(raw);
 const original = await input.elementHandle();
 async function checkSubmitted() {
  assert.equal(await original.evaluate(el=>el.isConnected && el.disabled && el.value),raw);
  assert.equal(await frame.getByRole('heading',{name:/Your response/}).count(),0);
  assert.equal(await frame.getByRole('button',{name:/Ask tutor to mark|Reconnect feedback/}).count(),0);
 }
 const submit=frame.getByRole('button',{name:'Submit answer',exact:true});const before=await submit.boundingBox();await checkComposerActions(input, submit);
 const modifier=await input.evaluate(()=>/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl');
 assert.deepEqual(await submit.locator('kbd').allTextContents(),[modifier,'↵']);
 await input.press(width===360?'Meta+Enter':'Control+Enter');await frame.locator('button[aria-busy=true]').waitFor();assert.equal((await submit.boundingBox()).width,before.width);assert.equal((await submit.boundingBox()).height,before.height);assert.equal(await submit.locator('.ui-button-content').evaluate(el=>getComputedStyle(el).opacity),'0');await frame.getByText('1 of 1 answered · 1 saving',{exact:true}).waitFor();assert.equal(await frame.getByText('Next module',{exact:true}).count(),0);
 await checkSubmitted();assert.equal(await frame.getByRole('textbox').count(),1);
 release();if(colorScheme==="light") await frame.getByText(/press Send/).waitFor();await frame.getByText('1 of 1 answered',{exact:true}).waitFor();assert.equal(calls.length,1);const args=calls[0].arguments;
 await input.evaluate(()=>window.disconnect());
 assert.equal(args.answer,raw);assert.equal(messages.length,1);await checkSubmitted();
 const pending = frame.getByRole('button',{name:'Awaiting feedback'});
 await pending.waitFor();
 assert.equal(await pending.isDisabled(),true);
 assert.equal(await frame.getByRole('button',{name:/Continue/}).count(),0);
 if(process.env.SUPERVISOR_MARK_EVIDENCE && colorScheme==='light') await page.screenshot({path:process.env.SUPERVISOR_MARK_EVIDENCE+'/pending-'+width+'.png'});
 await page.emulateMedia({reducedMotion:'reduce'});
 assert.equal(await pending.evaluate(el=>getComputedStyle(el,'::after').animationName),'none');assert.equal(await frame.getByRole('textbox').count(),1);
 const attempt={id:args.attemptId,moduleId:'question',answer:args.answer,choiceIndices:[],attemptedAt:'2026-01-01',assessment:{outcome:'partial',feedback:'Consider a rhombus.',explanation:false}};
 await frame.locator('main').evaluate((_,attempt)=>window.deliverAssessment({attempts:[attempt]}),attempt);await frame.getByText('1 of 1 answered',{exact:true}).waitFor();await checkSubmitted();
 assert.equal(await frame.getByRole('region',{name:'Partially correct'}).isVisible(),true);
 if(process.env.SUPERVISOR_MARK_EVIDENCE && colorScheme==='light') await page.screenshot({path:process.env.SUPERVISOR_MARK_EVIDENCE+'/partial-'+width+'.png'});
 acknowledge();
 assert.equal(await pending.count(),0);
 await frame.getByRole('status').filter({hasText:'Feedback received.'}).waitFor({state:'attached'});
 assert.equal(await frame.locator('textarea:enabled').count(),0);
 assert.equal(await frame.getByText('Next module',{exact:true}).count(),1);
});

for (const width of [360,640]) for (const theme of ['light','dark']) test(`written assessment hierarchy, mixed progress and notes ${width} ${theme}`, async t=>{
 const browser=await chromium.launch();t.after(()=>browser.close());const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(5000);
 const prompt='A worker loses power.\n\nWalk through recovery.';
 const module={id:'written',type:'freeText',content:{prompt,criteria:'Reason clearly'},knowledgeSourceRefs:[{anchor:{page:1}}],attempts:[]};
 const choice={id:'choice',type:'multipleChoice',content:{prompt:'Choose one',choices:['One','Two']},knowledgeSourceRefs:[],attempts:[{id:'mc',choiceIndices:[0],correct:true}]};
 const outcomes=['correct','partial','incorrect','unassessable'];
 module.attempts=outcomes.map((outcome,i)=>({id:'a'+i,moduleId:module.id,answer:i===3?'First line\r\n  **Response** 3':'Response '+i,choiceIndices:[],attemptedAt:'2026-01-01',assessment:{outcome,feedback:'Feedback '+i,followUp:i===2?'Explain your reasoning.':undefined,explanation:false}}));
 const writes=[];
 const frame=await mountActivity(page,await buildWidget(),{}, {content:[],structuredContent:{modules:[module,choice],notes:[]},_meta:{noteWidgetKey:'synthetic',evidencePreviews:{written:[{title:'Source',page:1,excerpt:'Recovery.'}]}}},async request=>{writes.push(request);const a=request.arguments;return {content:[],structuredContent:{note:{id:a.noteId,...a.passage,messages:[{...a.message,author:"user"}],unread:false}}};},undefined,{theme});
 await frame.getByText('2 of 2 answered',{exact:true}).waitFor();
 assert.equal(await frame.getByText(/Set complete/).count(),0);
 for(const label of ['Correct','Partially correct','Incorrect','Not yet assessable']) await frame.getByRole('region',{name:label,exact:true}).waitFor();
 assert.equal(await frame.locator('[data-assessment-id]:focus').count(),0,'reopened feedback does not take focus');
 assert.equal(await frame.getByRole('button',{name:'Source 1',exact:true}).count(),1,'module provenance is not falsely repeated on learner answers');
 const paragraphs=frame.locator('.question-prompt .markdown-paragraph');
 assert.equal(await paragraphs.count(),2);const first=await paragraphs.nth(0).boundingBox(),second=await paragraphs.nth(1).boundingBox();assert.ok(second.y>=first.y+first.height+12);
 assert.equal(await frame.locator('.question-prompt').evaluate(el=>getComputedStyle(el).fontSize),'14px');
 const styles=await frame.locator('.assessment').evaluateAll(els=>els.map(el=>({background:getComputedStyle(el).backgroundColor,border:getComputedStyle(el).borderColor})));
 assert.notDeepEqual(styles[0],styles[1]);assert.notDeepEqual(styles[0],styles[2]);assert.deepEqual(styles[1],styles[3]);
 for(const [text,field] of [['**Response** 3','answer:a3'],['Feedback 3','feedback:a3'],['Explain your reasoning.','followUp:a2'],['Walk through recovery.','prompt']]) {
  const beforeSave = writes.length;
  const geometry=await frame.locator('[data-module-id=written]').boundingBox();
  const passage=frame.getByText(text,{exact:field!=='answer:a3'});await passage.scrollIntoViewIfNeeded();await passage.evaluate((el,quote)=>{const range=document.createRange();const start=el.textContent.indexOf(quote);range.setStart(el.firstChild,start);range.setEnd(el.firstChild,start+quote.length);getSelection().removeAllRanges();getSelection().addRange(range);el.closest('.markdown').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));},text);
  const box=frame.getByRole('textbox',{name:'Add a note'});await box.fill('Check this');await frame.getByRole('button',{name:/Save/}).click();await frame.locator('mark').filter({hasText:text}).waitFor();
  assert.equal((await frame.locator('[data-module-id=written]').boundingBox()).height,geometry.height,'saving a note retains card geometry');
  const saves = writes.slice(beforeSave).filter(call => call.name === 'save_note' && call.arguments.passage);
  assert.equal(saves.length, 1);
  const savedPassage = saves[0].arguments.passage;
  assert.equal(savedPassage.field,field);assert.equal(savedPassage.quote,text);
  if(field==='answer:a3') {
   assert.equal(savedPassage.start,14);
   assert.equal(await frame.locator('mark').filter({hasText:text}).evaluate(el=>getComputedStyle(el).whiteSpace),'pre-wrap');
  }
  if(field==='prompt')assert.equal(savedPassage.start,prompt.indexOf('Walk'));
  assert.equal(await frame.locator('mark').filter({hasText:text}).evaluate(el=>el===document.activeElement),true);
 }
 assert.equal(await frame.locator('main').evaluate(el=>el.scrollWidth>document.documentElement.clientWidth),false);
 if(process.env.SUPERVISOR_UI_EVIDENCE){const {mkdir,writeFile}=await import('node:fs/promises');const dir=process.env.SUPERVISOR_UI_EVIDENCE;await mkdir(dir,{recursive:true});const height=await frame.locator("main").evaluate(el=>el.scrollHeight);await page.locator("iframe").evaluate((el,height)=>el.style.height=(height+24)+"px",height);await frame.locator("main").evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:`${dir}/written-${width}-${theme}.png`,fullPage:true});await writeFile(`${dir}/written-${width}-${theme}.json`,JSON.stringify({width,theme,styles,paragraphs:[first,second]},null,2));}
});

test('written save failure is unconfirmed and retry retains the original attempt',async t=>{
 const browser=await chromium.launch();t.after(()=>browser.close());const page=await browser.newPage();
 const module={id:'written',type:'freeText',content:{prompt:'Explain',criteria:'Reason'},knowledgeSourceRefs:[],attempts:[]};const calls=[];
 const frame=await mountActivity(page,await buildWidget(),{}, {content:[],structuredContent:{modules:[module]}},async request=>{calls.push(request);if(calls.length===1)return {isError:true,content:[]};return {content:[],_meta:{attemptEvents:'https://learner.test/events'},structuredContent:{modules:[{...module,attempts:[{id:request.arguments.attemptId,moduleId:module.id,answer:request.arguments.answer,choiceIndices:[]}]}]}};});
 await frame.getByLabel('Your answer').fill('My answer');await frame.getByRole('button',{name:'Submit answer',exact:true}).click();await frame.getByText('0 of 1 answered · 1 not confirmed',{exact:true}).waitFor();await frame.getByRole('button',{name:'Retry saving answer',exact:true}).click();await frame.getByText('1 of 1 answered',{exact:true}).waitFor();assert.equal(calls.length,2);assert.deepEqual(calls[1].arguments,calls[0].arguments);assert.equal(await frame.getByLabel('Your answer').inputValue(),'My answer');await frame.getByText(/Ask your tutor in chat/).waitFor();assert.equal(await frame.getByRole('button',{name:'Awaiting feedback'}).getAttribute('aria-busy'),'true');
});

for (const delivered of [false, true]) test(`written marking recovers when the host ${delivered ? 'accepts but never marks' : 'rejects the request'}`, async t => {
 const browser = await chromium.launch();
 t.after(() => browser.close());
 const page = await browser.newPage();
 await page.clock.install();
 const module = {id:'written',type:'freeText',content:{prompt:'Explain',criteria:'Give a reason'},attempts:[],knowledgeSourceRefs:[]};
 const writes = [];
 const html = (await buildWidget()).replace('<script>', '<script>window.EventSource=class { close(){} };');
 const frame = await mountActivity(page, html, {}, {content:[],structuredContent:{modules:[module]}}, async request => {
  writes.push(request.arguments);
  const {attemptId,answer} = request.arguments;
  return {content:[],_meta:{attemptEvents:'https://learner.test/events'},structuredContent:{modules:[{...module,attempts:[{id:attemptId,moduleId:module.id,answer,choiceIndices:[]}]}]}};
 }, async () => ({isError:!delivered}));
 const field = frame.getByRole('textbox',{name:'Your answer'});
 await field.fill('Exact answer');
 await field.press('Control+Enter');
 if (delivered) {
  await frame.getByText(/press Send/).waitFor();
  await page.clock.fastForward(65_000);
 }
 await frame.getByText(/Ask your tutor in chat/).waitFor();
 assert.equal(await frame.getByRole('button',{name:'Submit answer'}).count(),0);
 assert.equal(await field.inputValue(),'Exact answer');
 assert.equal(await field.isDisabled(),true);
 assert.equal(writes.length,1);
});

for(const theme of ['light','dark']) test(`marked last written answer stays in place ${theme}`,async t=>{
 const browser=await chromium.launch();t.after(()=>browser.close());
 for(const outcome of ['correct','partial','incorrect','unassessable']){
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const module={id:'written',type:'freeText',content:{prompt:'Explain',criteria:'Reason'},knowledgeSourceRefs:[],attempts:[{id:'a',moduleId:'written',answer:'Response',choiceIndices:[],assessment:{outcome,feedback:'Assessment',explanation:true}}]};
  let calls=0;const frame=await mountActivity(page,await buildWidget(),{}, {content:[],structuredContent:{modules:[module]}},async request=>{calls++;assert.equal(request.arguments.continue,true);return {content:[],structuredContent:{modules:[module],continuedModuleIds:[module.id]}};},undefined,{theme});
  await frame.getByText('1 of 1 answered',{exact:true}).waitFor();assert.equal(await frame.getByRole('button',{name:/Continue/}).count(),0);
  assert.equal(await frame.getByRole('textbox',{name:'Your answer'}).isDisabled(),true);assert.equal(await frame.getByRole('textbox',{name:'Your answer'}).inputValue(),'Response');assert.equal(await frame.getByRole('button',{name:'Submit answer',exact:true}).count(),0);assert.equal(await frame.getByRole('region').count(),1);assert.equal(calls,0);
  await page.close();
 }
});

for (const changed of [false, true]) test(`save a selected passage across a ${changed ? 'substantive' : 'replayed'} assessment snapshot`, async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const attempt = {id:'a', moduleId:'written', answer:'Four sides', choiceIndices:[]};
  const module = {id:'written', type:'freeText', content:{prompt:'Define a square', criteria:'Explain'}, knowledgeSourceRefs:[], attempts:[attempt]};
  const html = (await buildWidget()).replace('<script>', '<script>window.EventSource=class { constructor(){window.deliver=data=>this.onmessage({data:JSON.stringify(data)});} close(){} };');
  const writes = [];
  const frame = await mountActivity(page, html, {}, {content:[], structuredContent:{modules:[module], notes:[]}, _meta:{noteWidgetKey:'synthetic', attemptEvents:'https://example.com/events'}}, async request => {
    const args = request.arguments;
    writes.push(args);
    return {content:[], structuredContent:{note:{id:args.noteId, ...args.passage, messages:[{...args.message, author:'user'}], unread:false}}};
  });
  const snapshot = changed ? {...attempt, assessment:{outcome:'partial', feedback:'Consider the angles.', explanation:false}} : attempt;
  const prompt = frame.getByText('Define a square', {exact:true});
  await prompt.evaluate((el, incoming) => {
    const range = document.createRange();
    range.setStart(el.firstChild, 9);
    range.setEnd(el.firstChild, 15);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    window.deliver({attempts:[incoming]});
  }, snapshot);
  assert.equal(await prompt.evaluate(() => getSelection().toString()), 'square');
  await prompt.evaluate(el => el.closest('.markdown').dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true})));
  await frame.getByRole('textbox', {name:'Add a note'}).fill('Check the definition');
  await frame.getByRole('button', {name:/Save/}).click();
  await frame.locator('mark').filter({hasText:'square'}).waitFor();
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].passage, {moduleId:'written', field:'prompt', start:9, end:15, quote:'square'});
  assert.equal(writes[0].message.body, 'Check the definition');
  if (changed) await frame.getByText('Consider the angles.', {exact:true}).waitFor();
});

for (const marked of [true, false]) test(`restored pending feedback recovers quietly with a ${marked ? 'durable mark' : 'fresh grant'} and closes`, async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const attempt = {id:'saved', moduleId:'written', answer:'My answer', choiceIndices:[]};
  const module = {id:'written', type:'freeText', content:{prompt:'Explain', criteria:'Reason'}, knowledgeSourceRefs:[], attempts:[attempt]};
  const blank = {...module, id:'blank', attempts:[]};
  const html = (await buildWidget()).replace('<script>', `<script>
    window.streams = [];
    window.EventSource = class {
      static CLOSED = 2;
      constructor(url) { this.url = url; window.streams.push(this); }
      close() { this.closed = true; }
    };`);
  const calls = [];
  const frame = await mountActivity(page, html, {}, {content:[], structuredContent:{modules:[module, blank], continuedModuleIds:['written']}, _meta:{attemptEvents:'initial'}}, async request => {
    calls.push(request.arguments);
    return {content:[], structuredContent:{modules:[{...module, attempts:[marked ? {...attempt, assessment:{outcome:'correct', feedback:'Exactly.'}} : attempt]}]}, _meta:{attemptEvents:'renewed'}};
  });
  const draft = frame.locator('#answer-blank');
  await draft.fill('unfinished');
  await draft.evaluate(el => {
    el.setSelectionRange(2, 5);
    if (window.streams.length !== 1) throw Error('Expected one pending subscription');
    const source = window.streams[0];
    source.readyState = 0;
    source.onerror();
    source.onmessage({data:JSON.stringify({attempts:[]})});
  });
  const chatter = frame.getByText(/reconnect|retry feedback|connection interrupted/i);
  assert.equal(await chatter.count(), 0);
  assert.equal(calls.length, 0);
  await draft.evaluate(() => { const source = window.streams[0]; source.readyState = 2; source.onerror(); });
  if (!marked) {
    const child = page.frames().find(f => f.parentFrame());
    await child.waitForFunction(() => window.streams.at(-1)?.url === 'renewed');
    await draft.evaluate((_, attempt) => window.streams.at(-1).onmessage({data:JSON.stringify({
      attempts:[{...attempt, assessment:{outcome:'correct', feedback:'Exactly.'}}]
    })}), attempt);
  }
  await frame.getByText('Exactly.', {exact:true}).waitFor();
  assert.deepEqual(calls, [{moduleId:'written', attemptId:'saved', answer:'My answer', previousAttemptId:undefined}]);
  assert.equal(await chatter.count(), 0);
  assert.deepEqual(await draft.evaluate(el => [window.streams.length, window.streams.every(stream => stream.closed), el.value, el === document.activeElement, el.selectionStart, el.selectionEnd]), [marked ? 1 : 2, true, 'unfinished', true, 2, 5]);
});

test('a delayed successful save leaves the learner at the module they moved to', async t => {
 const browser = await chromium.launch();
 t.after(() => browser.close());
 const page = await browser.newPage({viewport:{width:360,height:600}});
 const reading = {id:'earlier',type:'text',content:{rawText:'Earlier passage. '.repeat(450)},attempts:[],knowledgeSourceRefs:[]};
 const question = {id:'written',type:'freeText',content:{prompt:'Explain'},attempts:[],knowledgeSourceRefs:[]};
 const gate = Promise.withResolvers();
 const calls = [];
 const html=(await buildWidget()).replace('<script>','<script>window.EventSource=class { constructor(){window.mark=data=>this.onmessage({data:JSON.stringify(data)});} close(){} };');
 const frame = await mountActivity(page,html,{}, {content:[],structuredContent:{modules:[reading,question,{...reading,id:'later'}],continuedModuleIds:['earlier']},_meta:{attemptEvents:'https://learner.test/events'}}, async ({arguments:args}) => {
   calls.push(args); await gate.promise;
   return {content:[],structuredContent:{modules:[{...question,attempts:[{id:args.attemptId,moduleId:'written',answer:args.answer,choiceIndices:[]}]}]}};
 });
 const input=frame.getByRole('textbox',{name:'Your answer'});
 await input.fill('Original answer');
 await input.evaluate(el=>{for(let i=0;i<3;i++)el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true}));});
 await frame.locator('button[aria-busy=true]').waitFor();
 const earlier=frame.locator('[data-module-id=earlier]');
 await earlier.evaluate(el=>{el.focus();el.scrollIntoView();});
 const previous=await earlier.evaluate(()=>scrollY);
 gate.resolve();
 await frame.getByRole('button',{name:'Awaiting feedback'}).waitFor();
 await input.evaluate((_,id)=>window.mark({attempts:[{moduleId:'written',id,answer:'Original answer',assessment:{outcome:'correct',feedback:'Yes'}}]}),calls[0].attemptId);
 await frame.locator('[data-module-id=later]').waitFor({state:'attached'});
 assert.deepEqual(await earlier.evaluate(el=>[scrollY,el===document.activeElement]),[previous,true]);
 assert.equal(calls.length,1);
});

for (const activation of ['Control+Enter','Meta+Enter','click','host scroll']) test('delayed feedback aligns in a clipped lesson and focuses once with '+activation, async t => {
 const browser = await chromium.launch();
 t.after(() => browser.close());
 const hostScroll = activation === 'host scroll';
 const reducedMotion = activation === 'Meta+Enter' || hostScroll ? 'reduce' : 'no-preference';
 const page = await browser.newPage({viewport:{width:360,height:600},reducedMotion});
 page.setDefaultTimeout(5000);
 const modules = [
   {id:'reading',type:'text',content:{rawText:'Background. '.repeat(420)}},
   {id:'written',type:'freeText',content:{prompt:'Initial response'}},
   {id:'next',type:'text',content:{rawText:'Next passage. '.repeat(250)}},
 ].map(m=>({...m,knowledgeSourceRefs:[],attempts:[]}));
 if (activation === "click") modules.pop(); // Final question has no next module.
 const requested = Promise.withResolvers(), saved = Promise.withResolvers();
 let writes = 0, attemptId;
 const html=(await buildWidget()).replace('<script>','<script>window.EventSource=class { constructor(){window.mark=data=>this.onmessage({data:JSON.stringify(data)});} close(){} };');
 const frame = await mountActivity(page,html,{}, {content:[],structuredContent:{modules,continuedModuleIds:['reading']},_meta:{attemptEvents:'https://learner.test/events'}}, async ({arguments:args}) => {
   writes++;attemptId=args.attemptId;requested.resolve();await saved.promise;
   return {content:[],structuredContent:{modules:[{...modules[1],attempts:[{id:args.attemptId,moduleId:'written',answer:args.answer,choiceIndices:[]}]}]}};
 });
 const input=frame.getByRole('textbox',{name:'Your answer'});
 const iframe=page.locator('iframe');
 if (hostScroll) await iframe.evaluate(el=>{el.style.height='8000px';});
 else await iframe.evaluate(el=>Object.assign(el.style,{position:'fixed',top:'-100px',height:'680px'}));
 const visibleTop=-(await iframe.boundingBox()).y;
 await input.fill('One answer');
 if (hostScroll) await input.evaluate(el=>el.scrollIntoView({block:'center'}));
 // Settle the fixture's host layout before submitting within the clipped viewport.
 await page.waitForTimeout(300);
 await input.evaluate(el=>{
   window.headingVisits=0;
   document.addEventListener('focusin',event=>{if(event.target.matches('[data-assessment-id]')) window.headingVisits++;});
 });
 if(activation==='click') await frame.getByRole('button',{name:'Submit answer',exact:true}).click();
 else await input.press(hostScroll?'Control+Enter':activation);
 await requested.promise;
 assert.equal(await frame.locator('[data-module-id=next]').count(),0);
 saved.resolve();
 await frame.getByRole('button',{name:'Awaiting feedback'}).waitFor();
 assert.equal(await frame.locator('[data-module-id=next]').count(),0);
 const mark={attempts:[{moduleId:'written',id:attemptId,answer:'One answer',
   assessment:{outcome:'correct',feedback:'An explanation. '.repeat(activation==='click'?2:170)}}]};
 const initialScroll=await input.evaluate((_,result)=>{
   window.positions=[];
   const record=()=>{window.positions.push(scrollY);requestAnimationFrame(record);};
   const initial=scrollY;
   window.mark(result);
   requestAnimationFrame(record);
   return initial;
 },mark);
 const feedback=frame.getByRole('region',{name:'Correct',exact:true});
 const heading=feedback.getByRole('heading',{name:'Correct'});
 if (hostScroll) {
   assert.ok(Math.abs((await feedback.boundingBox()).y)<=1);
   assert.equal(await feedback.evaluate(()=>scrollY),0);
   assert.ok(await heading.evaluate(el=>el===document.activeElement));
   assert.equal(writes,1);
   return;
 }
 const geometry=await feedback.evaluate(async (el,visibleTop)=>{
   const scroller=document.scrollingElement;
   const target=scrollY+el.getBoundingClientRect().top-visibleTop;
   const max=scroller.scrollHeight-scroller.clientHeight;
   const expected=Math.min(max,target);
   const deadline=performance.now()+2000;
   while (Math.abs(scrollY-expected)>1 && performance.now()<deadline)
     await new Promise(resolve=>requestAnimationFrame(resolve));
   const rect=el.getBoundingClientRect();
   return {y:scrollY,target,max,top:rect.top,height:rect.height,positions:window.positions};
 },visibleTop);
 assert.ok(Math.abs(geometry.y-Math.min(geometry.max,geometry.target))<=1,JSON.stringify(geometry));
 assert.ok(geometry.y>initialScroll,JSON.stringify(geometry));
 const next=frame.locator('[data-module-id=next]');
 if(activation==='click') {
   assert.ok(geometry.target>geometry.max);
   assert.equal(await next.count(),0);
 } else {
   assert.ok(Math.abs(geometry.top-visibleTop)<=1 && geometry.height>600,JSON.stringify(geometry));
   assert.ok(await next.evaluate(el=>el.closest('article').previousElementSibling.contains(document.activeElement)));
   assert.equal(geometry.positions.some(y=>y>initialScroll && y<geometry.y),reducedMotion==='no-preference');
 }
 assert.ok(await heading.evaluate(el=>el===document.activeElement));
 const afterReplay=await heading.evaluate((el,result)=>{
   const before=scrollY;
   window.mark(result);
   return {before,after:scrollY,focused:el===document.activeElement,visits:window.headingVisits};
 },mark);
 assert.deepEqual(afterReplay,{before:afterReplay.before,after:afterReplay.before,focused:true,visits:1});
 assert.equal((await iframe.boundingBox()).y,-visibleTop);
 assert.equal(writes,1);
});
