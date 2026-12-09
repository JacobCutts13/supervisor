import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mountActivity } from "./module-host.mjs";
import { chromium } from "playwright-core";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const origin = process.env.SUPERVISOR_TEST_ORIGIN ?? "https://supervisor-jacobcutts.vercel.app";
const endpoint = new URL("/api/mcp", origin);
const signingKey = process.env.PILOT_KEY ?? readFileSync(".invite-signing-key");
const clients = [];
const browser = await chromium.launch({ channel: "chrome" });
const fact = "A leap year has 366 days because it includes February 29.";
const summaryText = "Leap years include one extra day.";
const prompt = "How many days are in a leap year?";
const rationale = "A leap year includes February 29, bringing the total to 366.";

function credential() {
  const id = randomBytes(16).toString("hex");
  return id + "." + createHmac("sha256", signingKey).update(id).digest("hex");
}

async function connect(token) {
  const client = new Client({ name: "supervisor-learner-test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(endpoint, {
    requestInit: { headers: { Authorization: "Bearer " + token } },
  }));
  clients.push(client);
  return client;
}

async function call(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert.ok(!result.isError, name + ": " + result.content?.[0]?.text);
  return result;
}

async function rejected(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert.equal(result.isError, true, name + " should reject this operation");
}

async function makePdf() {
  const page = await browser.newPage();
  try {
    await page.setContent('<main style="break-after:page">Calendars</main><main style="break-after:page"><svg width="220" height="100"><path d="M10 10 L180 10 L100 80 Z" fill="steelblue"/></svg></main><main><svg width="220" height="100"><rect x="10" y="15" width="180" height="70" fill="steelblue"/><text x="35" y="50">Calendar cycle</text></svg><div>Figure 1. Calendar cycle.</div><div>' + fact + '</div><div>Repeated label. Repeated label.</div><p>The calendar continues</p></main><main style="break-before:page">across the boundary.</main>');
    return await page.pdf();
  } finally {
    await page.close();
  }
}

async function upload(client, bytes) {
  const started = (await call(client, "upload_knowledge_source")).structuredContent;
  const page = await browser.newPage();
  try {
    await page.goto(started.uploadUrl);
    await page.locator('input[type=file]').setInputFiles({
      name: "Calendars.pdf", mimeType: "application/pdf", buffer: bytes,
    });
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === "POST"),
      page.getByRole("button", { name: "Upload PDF" }).click(),
    ]);
    assert.ok(response.ok(), "browser upload failed: HTTP " + response.status());
    assert.equal((await response.json()).knowledgeSourceId, started.knowledgeSourceId);
  } finally {
    await page.close();
  }
  return started.knowledgeSourceId;
}


try {
  const userToken = credential();
  const client = await connect(userToken);
  const other = await connect(credential());
  const tools = (await client.listTools()).tools;
  const create = tools.find(tool => tool.name === "create_modules");
  assert.ok(create?._meta?.ui?.resourceUri, "create_modules should display an MCP App");
  const app = await client.readResource({ uri: create._meta.ui.resourceUri });

  const pdf = await makePdf();
  const knowledgeSourceId = await upload(client, pdf);
  const source = (await call(client, "read_knowledge_source", { knowledgeSourceId, startPage: 3 })).structuredContent;
  assert.equal(source.pageCount, 4);
  assert.equal(source.pages[0].page, 3);
  assert.ok(source.pages[0].text.includes(fact));
  await rejected(other, "read_knowledge_source", { knowledgeSourceId });

  const sourceReader = { type: "text", content: { knowledgeSourceId, anchor: { type: "pdf", page: 2, endPage: 4 } } };
  const readerArgs = { modules: [sourceReader] };
  const reading = await call(client, "create_modules", readerArgs);
  const readerId = reading.structuredContent.modules[0].id;
  const raw = reading._meta.rawText[readerId];
  const repeated = "Repeated label.";
  const legacyStart = raw.lastIndexOf(repeated);
  assert.ok(legacyStart > raw.indexOf(repeated));
  const legacyId = randomUUID();
  await call(client, "save_note", { noteId: legacyId, widgetKey: reading._meta.noteWidgetKey,
    passage: { moduleId: readerId, field: "text", start: legacyStart, end: legacyStart + repeated.length, quote: repeated } });
  const [standalone, figure] = reading._meta.figures[readerId];
  assert.equal(standalone.label, "Page 2");
  assert.ok(reading._meta.rawText[readerId].startsWith("Figure 1.", figure.offset));
  assert.equal(reading._meta.figures[readerId].length, 2);
  const readerPage = await browser.newPage({ viewport: { width: 360, height: 800 } });
  // Hold the failed lazy request until the learner has an unsaved note.
  let release;
  const pendingImage = new Promise(resolve => { release = resolve; });
  await readerPage.route(standalone.url, async route => {
    await pendingImage;
    await route.fulfill({ status: 403 });
  });
  let renewals = 0;
  const reader = await mountActivity(readerPage, app.contents[0].text, readerArgs, reading, request => {
    if (request.name === "read_knowledge_source") renewals++;
    return client.callTool(request);
  });
  const enlarge = reader.getByRole("button", { name: "Enlarge Figure 1", exact: true });
  await enlarge.locator("img").evaluate(img => img.decode());
  assert.ok(await enlarge.evaluate(el => el.nextSibling.textContent.startsWith("Figure 1.")));
  assert.ok(await reader.locator("main").evaluate(el => el.scrollWidth <= el.clientWidth));
  await enlarge.focus();
  const scroll = await enlarge.evaluate(() => scrollY);
  await enlarge.press("Enter");
  const close = reader.getByRole("button", { name: "Return to reading" });
  await close.waitFor();
  await close.press("Escape");
  assert.ok(await enlarge.evaluate(el => el === document.activeElement));
  assert.equal(await enlarge.evaluate(() => scrollY), scroll);
  await enlarge.evaluate((el, fact) => {
    const walker = document.createTreeWalker(el.closest(".markdown"), NodeFilter.SHOW_TEXT);
    let leaf;
    while ((leaf = walker.nextNode()) && !leaf.textContent.includes(fact)) {}
    if (!leaf) throw Error("Missing source sentence");
    const start = leaf.textContent.indexOf(fact);
    const range = document.createRange();
    range.setStart(leaf, start);
    range.setEnd(leaf, start + fact.length);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    el.closest(".markdown").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  }, fact);
  await reader.getByRole("textbox", { name: "Add a note" }).fill("Synthetic figure note");
  const editor = reader.getByRole("textbox", { name: "Add a note" });
  const beforeRefresh = await editor.evaluate(el => { el.dataset.beforeRenewal = "true"; return scrollY; });
  release();
  const recovered = reader.getByRole("button", { name: "Enlarge Page 2" }).locator("img");
  await recovered.evaluate(img => new Promise((resolve, reject) => {
    if (img.complete && img.naturalWidth) resolve();
    else {
      const timeout = setTimeout(() => reject(Error("Page image did not recover")), 30000);
      img.addEventListener("load", () => { clearTimeout(timeout); resolve(); }, {once:true});
    }
  }));
  assert.equal(renewals, 1);
  assert.equal(await editor.getAttribute("data-before-renewal"), "true");
  assert.equal(await editor.inputValue(), "Synthetic figure note");
  assert.equal(await editor.evaluate(() => scrollY), beforeRefresh);
  await reader.getByRole("button", { name: "Save note", exact: true }).click();
  await reader.locator("mark").filter({ hasText: fact }).waitFor();
  const crossPage = "calendar continues\n\nacross the boundary";
  await reader.locator(".pdf-passage").evaluate((el,quote) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let leaf;
    while ((leaf = walker.nextNode()) && !leaf.textContent.includes(quote)) {}
    if (!leaf) throw Error("Missing continuous paragraph");
    const start = leaf.textContent.indexOf(quote);
    const range = document.createRange();
    range.setStart(leaf,start);
    range.setEnd(leaf,start + quote.length);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  }, crossPage);
  await reader.getByRole("textbox", {name:"Add a note"}).fill("Physical page continuation");
  await reader.getByRole("button", {name:"Save note",exact:true}).click();
  await reader.locator("mark").filter({hasText:"calendar continues"}).waitFor();
  const returningReader = await connect(userToken);
  const reopened = await call(returningReader, "create_modules", readerArgs);
  assert.equal(reopened.structuredContent.modules[0].id, readerId);
  const note = reopened.structuredContent.notes.find(n => n.quote === fact);
  assert.equal(note.start, reading._meta.rawText[readerId].indexOf(fact));
  assert.equal(note.messages[0].body, "Synthetic figure note");
  assert.equal(reopened.structuredContent.notes.find(n => n.id === legacyId)?.start, legacyStart);
  const crossNote = reopened.structuredContent.notes.find(n => n.quote === crossPage);
  assert.equal(crossNote?.start,raw.indexOf(crossPage));
  const hits = await call(returningReader,"search_knowledge",{query:"calendar boundary"});
  assert.ok(hits.structuredContent.notes.some(n => n.id === crossNote.id));
  const citations = await call(returningReader,"search_knowledge",{query:"boundary"});
  assert.ok(citations.structuredContent.sources.some(s => s.knowledgeSourceId === knowledgeSourceId && s.passages.some(p => p.anchor?.page === 4)));
  await readerPage.close();
  const reopenedPage = await browser.newPage();
  const reopenedFrame = await mountActivity(reopenedPage, app.contents[0].text, readerArgs, reopened, request => returningReader.callTool(request));
  await reopenedFrame.locator("mark").filter({ hasText: fact }).waitFor();
  await reopenedFrame.getByRole("button", { name: "Enlarge Figure 1" }).locator("img").evaluate(img => img.decode());
  await reopenedPage.close();

  const ref = { knowledgeSourceId, anchor: { type: "pdf", page: 3 }, snippet: fact };
  const summary = { type: "text", content: { rawText: summaryText }, knowledgeSourceRefs: [ref] };
  const question = {
    type: "multipleChoice",
    content: { prompt, choices: ["365", "366"], correctIndices: [1], rationale },
    knowledgeSourceRefs: [ref],
  };
  await rejected(client, "create_modules", { modules: [summary, {
    ...question, knowledgeSourceRefs: [{ ...ref, anchor: { type: "pdf", page: 2 } }],
  }] });
  const args = { modules: [summary, question] };
  const created = await call(client, "create_modules", args);
  const [savedSummary, savedQuestion] = created.structuredContent.modules;
  assert.equal(savedSummary.type, "text");
  assert.equal(savedQuestion.type, "multipleChoice");
  assert.ok(!("rationale" in savedQuestion.content));
  assert.ok(!("correctIndices" in savedQuestion.content));
  await rejected(other, "show_module", { moduleId: savedQuestion.id });
  await rejected(other, "answer_question", { moduleId: savedQuestion.id, attemptId: randomUUID(), choiceIndices: [1] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  let lostAttempt;
  let answerError;
  const frame = await mountActivity(page, app.contents[0].text, args, created, async request => {
    const reply = await client.callTool(request);
    if (reply.isError && request.name === "answer_question") answerError = reply.content?.[0]?.text;
    if (!lostAttempt && request.name === "answer_question" && request.arguments.choiceIndices && !reply.isError) {
      lostAttempt = request.arguments;
      throw Error("Simulated a lost response after the answer was saved");
    }
    return reply;
  });
  await frame.getByText(summaryText, { exact: true }).waitFor();
  await frame.getByRole("button", { name: "Continue →", exact: true }).click();
  await frame.getByText(prompt, { exact: true }).waitFor();
  assert.equal(await frame.getByRole("heading", { name: "Text", exact: true }).count(), 1);
  assert.equal(await frame.getByRole("heading", { name: prompt, exact: true }).count(), 1);
  assert.equal(await frame.getByText(rationale, { exact: false }).count(), 0);
  await frame.getByRole("button", { name: "365", exact: true }).click();
  const reload = frame.getByRole("button", { name: "Retry saving answer" });
  await reload.waitFor();
  assert.ok(lostAttempt, answerError ?? "The selected answer must be saved before simulating a lost response");
  await reload.click();
  await frame.getByText(rationale, { exact: false }).first().waitFor().catch(async error => {
    throw Error("Answer recovery failed. Visible activity: " + await frame.locator("main").innerText(), { cause: error });
  });
  await call(client, "answer_question", lostAttempt);
  await rejected(client, "answer_question", { ...lostAttempt, choiceIndices: [1] });
  await frame.getByRole("button", { name: "Source 1", exact: true }).first().click();
  await frame.getByRole("dialog").getByRole("button", { name: "Open original" }).click();
  await page.waitForFunction(() => Boolean(window.openedSource));
  const evidence = new URL(await page.evaluate(() => window.openedSource));
  await page.close();

  const fresh = await connect(userToken);
  const resumed = (await call(fresh, "answer_question", lostAttempt)).structuredContent.modules;
  assert.deepEqual(resumed.map(m => m.id), [savedQuestion.id]);
  assert.equal(resumed[0].attempts.length, 1);
  assert.deepEqual(resumed[0].attempts[0].choiceIndices, [0]);
  assert.equal(resumed[0].attempts[0].correct, false);
  assert.equal(resumed[0].attempts[0].rationale, rationale);
  assert.equal(evidence.hash, "#page=3");
  const download = await fetch(evidence);
  assert.equal(download.status, 200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), pdf);
  const followup = {
    ...question,
    content: { prompt: "Which date accounts for the extra day?", choices: ["January 31", "February 29"], correctIndices: [1], rationale },
  };
  const next = await call(fresh, "create_modules", { modules: [followup] });
  assert.equal(next.structuredContent.modules.length, 1);
  console.log("PASS PDF upload/read, mixed modules, lost answer response, same-ID retry and learner isolation");
} finally {
  await Promise.allSettled(clients.map(client => client.close()));
  await browser.close();
}
