import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mountActivity } from "./module-host.mjs";
import { buildWidget } from "./build-widget.mjs";

test("grouped updates navigate to a reply and restore the written draft in a clipped sandbox", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:360,height:600}, reducedMotion:"reduce"});
  page.setDefaultTimeout(6000);
  const feedback = id => ({id, type:"freeText", content:{prompt:id}, attempts:[{id:id+"mark", answer:"Response", choiceIndices:[], assessment:{outcome:"correct", feedback:"Long feedback. ".repeat(350)}}]});
  const text = {id:"reading", type:"text", content:{rawText:"Read here. " + "Earlier reading. ".repeat(260)}, attempts:[]};
  const modules = [text, feedback("first"), {id:"practice", type:"freeText", content:{prompt:"Explain"}, attempts:[]}, {...text, id:"spacer", content:{rawText:"More reading. ".repeat(450)}}, feedback("last")].map(m => ({...m,knowledgeSourceRefs:[]}));
  const note = {id:"thread", moduleId:text.id,field:"text", start:0,end:4,quote:"Read",unread:true,messages:[{id:"reply",author:"agent",body:"Reply details. ".repeat(450)}]};
  const calls = [];
  const frame = await mountActivity(page,await buildWidget(),{}, {content:[],structuredContent:{modules,notes:[note,{...note,id:"lower",moduleId:"spacer",start:2800,end:2804,quote:"More",messages:[{id:"lower-reply",author:"agent",body:"Another reply"}]}],continuedModuleIds:modules.map(m=>m.id)},_meta:{noteWidgetKey:"synthetic"}}, async request => {
    calls.push(request.arguments);
    return {content:[],structuredContent:{note}};
  });
  const draft = frame.locator("#answer-practice");
  await draft.fill("An unfinished explanation");
  await draft.evaluate(el => { el.scrollIntoView({block:"start"}); el.setSelectionRange(3,10); });
  await page.evaluate(() => { document.body.style.paddingBottom = "1200px"; window.scrollTo(0, 130); });
  const outerBefore = await page.evaluate(() => scrollY);
  const previous = await draft.evaluate(() => scrollY);
  const above = frame.getByRole("button",{name:"1 unread reply above"});
  await above.waitFor();
  await frame.getByRole("button",{name:"1 unread reply below"}).waitFor();
  if (process.env.SUPERVISOR_MARK_EVIDENCE) await page.screenshot({path:process.env.SUPERVISOR_MARK_EVIDENCE+"/both-directions.png"});
  const topButton = await above.boundingBox();
  const bottomButton = await frame.getByRole("button",{name:"1 unread reply below"}).boundingBox();
  assert.ok(topButton.y < bottomButton.y);
  const lesson = await page.locator("iframe").boundingBox();
  for (const button of [topButton, bottomButton])
    assert.ok(Math.abs(button.x + button.width / 2 - lesson.x - lesson.width / 2) < 2);
  assert.equal(await above.innerText(), "");
  await above.press("Enter");
  await frame.locator('[data-message-id="reply"] p:focus').waitFor();
  await page.locator("iframe").evaluate(el=>{el.style.transform="translateY(1200px)";});
  await page.waitForTimeout(1250);
  assert.equal(calls.some(a=>a.observedReplyId),false);
  await page.locator("iframe").evaluate(el=>{el.style.transform="";});
  // Simulate the host tab hiding and showing while the reply remains mounted.
  await frame.locator("main").evaluate(() => {
    Object.defineProperty(document, "hidden", {configurable:true, value:true});
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(1250);
  assert.equal(calls.some(a=>a.observedReplyId),false);
  await frame.locator("main").evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(1400);
  assert.equal(calls.filter(a=>a.observedReplyId==="reply").length,1);
  await frame.getByRole("button",{name:"Return"}).press("Enter");
  assert.equal(await page.evaluate(()=>scrollY),outerBefore);
  assert.deepEqual(await draft.evaluate(el=>[document.activeElement===el,el.value,el.selectionStart,el.selectionEnd,scrollY]), [true,"An unfinished explanation",3,10,previous]);
});

test("jumping between threads restores the open draft and selects the exact unread reply", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:360,height:600}});
  const modules = ["first","second"].map(id => ({id,type:"text",content:{rawText:"Passage " + id + ". " + "Background. ".repeat(450)},knowledgeSourceRefs:[],attempts:[]}));
  const notes = modules.map(({id},i) => ({id,moduleId:id,field:"text",start:0,end:7,quote:"Passage",unread:i===0,messages:i ? [] : [
    {id:"r1",author:"agent",body:"First reply " + "Description. ".repeat(100)},
    {id:"r2",author:"agent",body:"Later reply " + "Detail. ".repeat(100)}
  ]}));
  const frame = await mountActivity(page,await buildWidget(),{}, {content:[],structuredContent:{modules,notes,continuedModuleIds:["first"]},_meta:{noteWidgetKey:"synthetic"}}, async ({arguments:args}) => ({content:[],structuredContent:{note:notes.find(n=>n.id===args.noteId)}}));
  const origin = frame.locator('[data-module-id=second] mark');
  await origin.press("Enter");
  const draft = frame.getByRole("textbox",{name:"Reply to thread"});
  await draft.fill("Reply in progress");
  const y = await draft.evaluate(el=>{el.setSelectionRange(3,7);return scrollY;});
  await frame.getByRole("button",{name:"2 unread replies above"}).press("Enter");
  await frame.locator('[data-note-id=first] [data-message-id=r1] p:focus').waitFor();
  await frame.getByRole("button",{name:"1 unread reply below"}).press("Enter");
  await frame.locator('[data-note-id=first] [data-message-id=r2] p:focus').waitFor();
  if (process.env.SUPERVISOR_MARK_EVIDENCE) await page.screenshot({path:process.env.SUPERVISOR_MARK_EVIDENCE+"/exact-reply.png"});
  await frame.getByRole("button",{name:"Return"}).press("Enter");
  assert.deepEqual(await draft.evaluate(el=>[el.value,el===document.activeElement,el.selectionStart,el.selectionEnd,scrollY]),["Reply in progress",true,3,7,y]);
});
