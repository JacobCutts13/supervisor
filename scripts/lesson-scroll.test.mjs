import { checkComposerActions } from './composer-geometry.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {buildWidget} from './build-widget.mjs';
import {mountActivity} from './module-host.mjs';

const paragraphs = Array.from({length: 100}, (_, i) => 'Read paragraph ' + i + '.');
const source = paragraphs.join('\n\n');
const quote = paragraphs[80];
const note = {id:'n', moduleId:'first', field:'text', start:source.indexOf(quote), end:source.indexOf(quote)+quote.length,
  quote, messages:[{id:'m',author:'user',body:'First note'}]};
const modules = [
  {id:'diagram',type:'visualizer',content:{title:'Earlier diagram',description:'A labeled diagram',html:'<svg viewBox="0 0 100 100"><text x="10" y="40">Label</text></svg>'}},
  ...['first','next'].map(id => ({id,type:'text',content:{rawText:source}})),
].map(m => ({...m,attempts:[],knowledgeSourceRefs:[]}));

async function lesson(t, reducedMotion, width = 360) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width,height:800}, reducedMotion});
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const result = {content:[],structuredContent:{modules,notes:[note],continuedModuleIds:['diagram']},_meta:{noteWidgetKey:'a'.repeat(64)}};
  const frame = await mountActivity(page,await buildWidget(),{},result,async ({name,arguments:args}) => {
    await gate;
    const saved = name === 'save_note' ? {note:{...note,messages:[...note.messages.filter(m=>m.id !== args.message.id),{...args.message,author:'user'}]}}
      : {modules:[{...modules[1],attempts:[{id:args.attemptId}]}]};
    return {content:[],structuredContent:saved};
  });
  await page.locator('iframe').evaluate(el => {
    el.style.margin = '500px 0';
    scrollTo(0,500);
  });
  return {page,frame,release};
}

function sample() {
  window.positions = [scrollY];
  function record() {
    window.positions.push(scrollY);
    requestAnimationFrame(record);
  }
  requestAnimationFrame(record);
}
async function samples(frame) {
  return frame.locator('body').evaluate(() => window.positions);
}
for (const motion of ['reduce','no-preference']) test('Continue directly reveals next card with '+motion, async t => {
  const {page,frame,release} = await lesson(t,motion);
  const advance = frame.getByRole('button',{name:'Continue →'});
  await advance.focus();
  await frame.locator('body').evaluate(sample);
  await page.evaluate(sample);
  await page.keyboard.press('Enter');
  const next = frame.locator('[data-module-id=next]');
  await next.waitFor();
  await page.waitForTimeout(650);
  const positions = await samples(frame);
  assert.ok(positions[0] > 1000);
  assert.ok(positions.at(-1) > positions[0]);
  assert.ok(positions.every((y,i) => !i || y >= positions[i-1]-1), JSON.stringify(positions));
  assert.ok(await next.evaluate(el => el === document.activeElement && Math.abs(el.parentElement.getBoundingClientRect().top)<2));
  await next.evaluate(() => scrollBy(0,-320));
  const beforeAck = await next.evaluate(() => scrollY);
  release();
  await page.waitForTimeout(250);
  assert.equal(await next.evaluate(() => scrollY),beforeAck);
  assert.ok((await page.evaluate(() => window.positions)).every(y => y === 500));
});

for (const width of [360,640]) for (const keyboard of [true,false]) test(width+'px note post retains reading position via '+(keyboard?'keyboard':'click'),async t => {
  const {page,frame,release} = await lesson(t,'no-preference',width);
  const mark = frame.locator('mark').first();
  await mark.evaluate(el => el.scrollIntoView({block:'center'}));
  await mark.press('Enter');
  const edit = frame.getByRole('button',{name:'Edit note',exact:true});
  await edit.waitFor();
  const box = frame.getByRole('textbox');
  const bounds = await edit.boundingBox();
  assert.ok(bounds.width === 24 && bounds.height === 24);
  assert.equal(await edit.textContent(),'');
  assert.equal(await edit.getAttribute('title'),'Edit note');
  if (!keyboard) {
    await edit.press('Enter');
    assert.equal(await box.inputValue(),'First note');
  }
  await box.focus();
  await checkComposerActions(box, frame.getByRole('button',{name:keyboard ? "Reply" : "Save edit"}), frame.getByRole('button',{name:'Cancel',exact:true}));
  await box.fill('A wrapped note '.repeat(8)+'\nSecond line.');
  await frame.locator('body').evaluate(sample);
  await page.evaluate(sample);
  if (keyboard) await box.press(await box.evaluate(() => /Mac/.test(navigator.platform)?'Meta+Enter':'Control+Enter'));
  else await frame.getByRole('button',{name:keyboard ? "Reply" : "Save edit"}).click();
  await page.waitForTimeout(100);
  const pending = await samples(frame);
  assert.ok(pending[0]>1000 && pending.every(y=>y===pending[0]),JSON.stringify(pending));
  if (!keyboard) {
    await mark.evaluate(() => scrollBy(0,-230));
    await page.evaluate(() => {
      const hostButton = document.createElement('button');
      hostButton.textContent = 'Host action';
      document.body.append(hostButton);
      hostButton.focus({preventScroll:true});
    });
  }
  const expected = await mark.evaluate(() => scrollY);
  const passageOffset = await mark.evaluate(el => el.getBoundingClientRect().top);
  const offset = (await samples(frame)).length;
  release();
  await box.waitFor({state:'hidden'});
  await page.waitForTimeout(200);
  assert.ok((await samples(frame)).slice(offset).every(y=>y===expected),JSON.stringify(await samples(frame)));
  assert.equal(await mark.evaluate(el => el.getBoundingClientRect().top),passageOffset);
  const outer = await page.evaluate(() => window.positions);
  assert.ok(outer[0] > 0 && outer.every(y=>y===outer[0]),JSON.stringify(outer));
  if (keyboard) assert.ok(await mark.evaluate(el => document.activeElement === el));
  else assert.equal(await page.evaluate(() => document.activeElement.textContent),'Host action');
  await mark.press('Enter');
  const posted = edit.last();
  assert.ok(await posted.evaluate(el => el.parentElement.scrollWidth <= el.parentElement.clientWidth));
  await posted.press('Enter');
  assert.match(await box.inputValue(),/Second line/);
});

for (const width of [360,800]) test('revealed questions have separate cards at '+width, async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width,height:800}});
  const choice = {id:'q',type:'multipleChoice',content:{prompt:'First question',choices:['Yes','No']},
    attempts:[{id:'a',choiceIndices:[0],correctIndices:[0],correct:true,rationale:'First feedback'}],knowledgeSourceRefs:[]};
  const written = {id:'w',type:'freeText',content:{prompt:'Explain your answer'},attempts:[],knowledgeSourceRefs:[]};
  const batch = [modules[0],choice,modules[1],{...choice,id:'q2',content:{...choice.content,prompt:'Second question'}}];
  const result = modules => ({content:[],structuredContent:{modules,continuedModuleIds:['diagram','q','first','q2']}});
  const frame = await mountActivity(page,await buildWidget(),{},result(batch),()=>{throw Error('unexpected write')});
  const cards = frame.locator('main > article');
  const progress = frame.getByRole('status',{name:'Lesson progress'});
  await progress.filter({hasText:'2 of 2 answered'}).waitFor();
  assert.equal(await frame.getByText('Question 2',{exact:true}).count(),1);
  await page.evaluate(result=>window.deliverToolResult(result),result([...batch,written]));
  await frame.getByText('Explain your answer').waitFor();
  assert.equal(await cards.count(),5);
  assert.ok(await cards.first().getByRole('heading',{name:'Earlier diagram',level:2}).isVisible());
  assert.equal(await progress.textContent(),'2 of 3 answered');
  assert.equal(await frame.getByText('2 of 3 answered',{exact:true}).count(),1);
  assert.equal(await cards.nth(2).getByText(/^Question /).count(),0);
  const prompts = ['First question','Second question','Explain your answer'];
  for (let i=0;i<3;i++) {
    const card = cards.nth([1,3,4][i]);
    assert.equal(await card.getByRole('heading').count(),1);
    assert.ok(await card.getByRole('heading',{name:prompts[i],exact:true,level:2}).isVisible());
    assert.ok(await card.getByText('Question '+(i+1),{exact:true}).isVisible());
    assert.equal(await card.getByText('First feedback',{exact:true}).count(),i<2?1:0);
    if (i) {
      const previous = await cards.nth([1,3,4][i-1]).boundingBox();
      assert.ok((await card.boundingBox()).y > previous.y + previous.height);
    }
  }
});
