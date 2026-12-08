import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

test('agent text preserves Markdown and Unicode, retries and ownership, and rejects fake PDF anchors', async t => {
  const dir = await mkdtemp(join(process.cwd(), '.text-test-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  await build({entryPoints:['pilot/sources.ts','pilot/server.ts','pilot/state.ts'],bundle:true,packages:'external',platform:'node',format:'esm',outdir:dir});
  const { createSourceAccess } = await import(pathToFileURL(join(dir,'sources.js')));
  const files = new Map();
  const store = {
    listIds: async user => [...files.keys()].filter(k => k.startsWith(user+'/')).map(k=>k.slice(user.length+1)),
    getFile: async (user,id) => files.get(user+'/'+id) ?? null,
    saveText: async (user,id,title,content) => {
      const file = {title,format:'text',pageCount:0,digest:'test'};
      files.set(user+'/'+id,{file,bytes:Buffer.from(content)});
      return file;
    },
  };
  const access = createSourceAccess('alice','key','https://example.com',store);
  const { createServer } = await import(pathToFileURL(join(dir,'server.js')));
  const { initial } = await import(pathToFileURL(join(dir,'state.js')));
  let session = initial();
  const server = createServer({load:async()=>({session}),save:async next=>{session=next;}}, '', access);
  const client = new Client({name:'text-test',version:'1'});
  const [local,remote] = InMemoryTransport.createLinkedPair();
  await server.connect(remote);
  await client.connect(local);
  t.after(()=>client.close());
  assert.ok((await client.listTools()).tools.some(tool=>tool.name === 'create_knowledge_source'));
  const content = '# Café 🦉\r\n\n  **Exact**\ttext\n<script>alert(1)</script>\n';
  const [first,retry] = await Promise.all([access.createText('Notes',content),access.createText('Notes',content)]);
  assert.equal(first.knowledgeSourceId,retry.knowledgeSourceId);
  assert.equal(files.size,1);
  const created = await client.callTool({name:'create_knowledge_source',arguments:{title:'Notes',content}});
  assert.equal(created.structuredContent.knowledgeSourceId,first.knowledgeSourceId);
  const read = await client.callTool({name:'read_knowledge_source',arguments:{knowledgeSourceId:first.knowledgeSourceId}});
  assert.equal(read.structuredContent.content,content);
  assert.equal(read.structuredContent.pages,undefined);

  assert.equal((await access.readPages(first.knowledgeSourceId)).content,content);
  await access.validateRefs([{knowledgeSourceId:first.knowledgeSourceId,snippet:'**Exact**\ttext'}]);
  await assert.rejects(access.validateRefs([{knowledgeSourceId:first.knowledgeSourceId,anchor:{type:'pdf',page:1}}]));
  await assert.rejects(access.validateRefs([{knowledgeSourceId:first.knowledgeSourceId,snippet:'made up'}]));
  const display = content => client.callTool({name:'create_modules',arguments:{modules:[{type:'text',content}]}});
  const inline = await display({rawText:content});
  assert.equal(inline._meta.rawText[inline.structuredContent.modules[0].id], content);
  const article = await display({knowledgeSourceId:first.knowledgeSourceId});
  assert.equal(article._meta.rawText[article.structuredContent.modules[0].id], content);
  const longText = "🦉".repeat(50000);
  const batch = await client.callTool({name:"create_modules",arguments:{modules:
    Array.from({length:12}, () => ({type:"text",content:{rawText:longText}})),
  }});
  assert.equal(Object.keys(batch._meta.rawText).length, 12);
  assert.ok(Object.values(batch._meta.rawText).every(body => body === longText));
  const modelBytes = Buffer.byteLength(JSON.stringify([batch.content, batch.structuredContent]));
  assert.ok(modelBytes < 10000);
  t.diagnostic(`12 inline modules: ${modelBytes} model-visible bytes, ${Buffer.byteLength(JSON.stringify(batch))} bytes on the wire`);
  assert.ok((await display({})).isError);
  assert.ok((await display({rawText:'Ambiguous',knowledgeSourceId:first.knowledgeSourceId})).isError);
  const original = 'Unrelated introduction. '.repeat(100) + 'Cafe\u0301\t  important\r\npassage 🦉.';
  const cited = await access.createText('Long source', original);
  const createModule = () => client.callTool({name:'create_modules',arguments:{modules:[{
    type:'text',content:{rawText:'A short summary.'},
    knowledgeSourceRefs:[{knowledgeSourceId:cited.knowledgeSourceId,snippet:'Café important passage 🦉.'}],
  }]}});
  const result = await createModule();
  assert.ok(!result.isError, JSON.stringify(result));
  const moduleId = result.structuredContent.modules[0].id;
  assert.equal(result._meta.evidencePreviews[moduleId][0].excerpt, 'Cafe\u0301\t  important\r\npassage 🦉.');
  assert.equal(result._meta.evidencePreviews[moduleId][0].page, undefined);
  assert.ok(!result._meta.evidenceUrls[moduleId][0].includes('#page='));
  files.delete('alice/' + cited.knowledgeSourceId);
  const replay = await createModule();
  assert.equal(replay.structuredContent.modules[0].id, moduleId);
  assert.deepEqual(replay._meta.evidencePreviews[moduleId], [null]);
  assert.deepEqual(replay._meta.evidenceUrls[moduleId], [null]);
  const other = createSourceAccess('bob','key','https://example.com',store);
  await assert.rejects(other.readPages(first.knowledgeSourceId));
  assert.notEqual((await other.createText('Notes',content)).knowledgeSourceId,first.knowledgeSourceId);
  for (const value of ['', ' \n', '🦉'.repeat(70000)]) await assert.rejects(access.createText('Notes',value));
  assert.notEqual((await access.createText('Other title',content)).knowledgeSourceId,first.knowledgeSourceId);
  if (process.env.SUPERVISOR_SEARCH_TEST_URL) {
    process.env.DATABASE_URL = process.env.SUPERVISOR_SEARCH_TEST_URL;
    const hits = await access.search('Exact');
    assert.ok(hits.sources.some(source => source.knowledgeSourceId === first.knowledgeSourceId));
    const passage = hits.sources.find(source => source.knowledgeSourceId === first.knowledgeSourceId).passages[0];
    assert.equal(passage.anchor, undefined);
    assert.ok(!passage.url.includes('#page='));
  }
});
