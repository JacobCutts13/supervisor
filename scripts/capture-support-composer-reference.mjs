import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright-core';
import{createServer}from'node:http';import{readFile,writeFile}from'node:fs/promises';
const referenceRoot = process.argv[2];
const supportRoot = process.argv[3];
if (!supportRoot) throw Error('Pass the support-app source directory to record its actual revision');
const revision = execFileSync('git', ['-C', supportRoot, 'rev-parse', 'HEAD'], {encoding:'utf8'}).trim();
if (!referenceRoot) throw Error('Pass the temporary output directory from build-support-composer-reference.mjs');
const server=createServer(async(req,res)=>{try{const p=referenceRoot+new URL(req.url,'http://x').pathname;res.setHeader('Content-Type',p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':p.endsWith('.woff2')?'font/woff2':'text/html');res.end(await readFile(p));}catch{res.statusCode=404;res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const b=await chromium.launch({headless:true});
const file='scripts/fixtures/support-composer.json';const data=JSON.parse(await readFile(file,'utf8'));
for(const width of[360,640])for(const theme of['light','dark']){const p=await b.newPage({viewport:{width,height:900}});await p.goto('http://127.0.0.1:'+server.address().port+'/index.html?theme='+theme);const box=p.locator('textarea');await box.waitFor();await p.evaluate(()=>document.fonts.load('14px Inter'));await p.evaluate(()=>document.fonts.ready);if(!await p.evaluate(()=>document.fonts.check('14px Inter')))throw Error('font absent');
const typography=await box.evaluate(e=>{const s=getComputedStyle(e);return {fontSize:s.fontSize,lineHeight:s.lineHeight};});Object.assign(data[width+'-'+theme].normal.textarea,typography);
await box.fill('First line\nSecond line\nThird line\nFourth line\nFifth line');data[width+'-'+theme].focused.height=(await box.boundingBox()).height;await p.locator('button').focus();data[width+'-'+theme].toolbar.height=(await box.boundingBox()).height;console.log(width,theme,typography,data[width+'-'+theme].focused.height);await p.close();}
data.source=`Actual support-app composer, reset, base and theme CSS at ${revision}; isolated DOM fixture with loaded local Inter, not full React composer`;await writeFile(file,JSON.stringify(data,null,2)+'\n');await b.close();server.close();
