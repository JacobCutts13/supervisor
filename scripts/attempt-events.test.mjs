import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
test('authenticated event stream limits attempts to its grant and reconnect replays durable marking',async t=>{
 const dir=await mkdtemp(join(process.cwd(),'.events-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 globalThis.__attemptSession={modules:{attempts:[]}};
 await build({entryPoints:['pilot/attempt-http.ts','pilot/attempt-links.ts'],bundle:true,platform:'node',format:'esm',packages:'external',outdir:dir,plugins:[{name:'storage',setup(b){b.onResolve({filter:/session-store\.js$/},()=>({path:'store',namespace:'test'}));b.onResolve({filter:/account\.js$/},()=>({path:'account',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},args=>({contents:args.path==='store'?'export const sessionStore=()=>({load:async()=>{await globalThis.__beforeAttemptRead?.();return {session:globalThis.__attemptSession};}});':'export const accountDeleted=async()=>Boolean(globalThis.__attemptDeleted);'}));}}]});
 const {default:handler}=await import(pathToFileURL(join(dir,'attempt-http.js')));const {attemptLink}=await import(pathToFileURL(join(dir,'attempt-links.js')));
 const old=process.env.PILOT_KEY;process.env.PILOT_KEY='key';t.after(()=>{if(old===undefined)delete process.env.PILOT_KEY;else process.env.PILOT_KEY=old;delete globalThis.__attemptSession;});
 const server=createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});const origin=`http://127.0.0.1:${server.address().port}`;
 assert.equal((await fetch(origin)).status,403);
 const moduleId=randomUUID(),id=randomUUID();const attempt={moduleId,id,answer:'Four sides',choiceIndices:[],attemptedAt:'2026-01-01'};
 globalThis.__attemptSession.modules.attempts=[attempt,{...attempt,id:randomUUID(),moduleId:randomUUID(),answer:'Other module'}];
 const url=attemptLink(origin,'key','a'.repeat(64),[moduleId]);
 async function snapshot(){const controller=new AbortController();const response=await fetch(url,{signal:controller.signal});assert.equal(response.status,200);const reader=response.body.getReader();let text='';try{while(!text.includes('data: ')){const chunk=await reader.read();text+=new TextDecoder().decode(chunk.value);}return JSON.parse(text.split('data: ')[1].split('\n')[0]);}finally{controller.abort();}}
 assert.deepEqual((await snapshot()).attempts,[attempt]);
 attempt.assessment={outcome:'partial',feedback:'Which angles?',explanation:false};assert.deepEqual((await snapshot()).attempts,[attempt]);
 assert.equal((await fetch(url+'bad')).status,403);
 // Erasure can occur while an already-authorized storage read is in flight.
 globalThis.__beforeAttemptRead=async()=>{globalThis.__attemptDeleted=true;};
 const erased=await fetch(url);assert.equal(erased.status,200);
 assert.ok(!(await erased.text()).includes('data: '));
 delete globalThis.__beforeAttemptRead;delete globalThis.__attemptDeleted;
});
