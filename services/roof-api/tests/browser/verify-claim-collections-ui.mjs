import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import {build} from 'esbuild';

const root=path.resolve('../..');
// Bundle the isolated fixture in memory. A Vite dev server attempted dependency
// discovery over the whole workspace and stalled in this Windows environment.
// The loopback-only server never serves source files or touches any database.
const output=await build({entryPoints:[path.join(root,'services/roof-api/tests/browser/claim-collections-harness.jsx')],absWorkingDir:root,bundle:true,write:false,format:'esm',platform:'browser',jsx:'automatic'});
const bundle=output.outputFiles[0].contents;
const server=http.createServer((req,res)=>{
 if(req.url==='/collection-test'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><html><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');return;}
 if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});res.end(bundle);return;}
 res.writeHead(404);res.end();
});
await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
const origin=`http://127.0.0.1:${server.address().port}/`;console.log('Fixture server ready');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
console.log('Browser ready');
try{
 const page=await browser.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'collection-test',{waitUntil:'domcontentloaded',timeout:12000});console.log('Fixture page opened');const section=page.getByRole('region',{name:'Reported collection observations'});
 // Two submit events in the same JavaScript turn must not race React state:
 // while the first command is held, the second must not dispatch at all.
 await section.getByRole('button',{name:'New collection observation'}).click();await page.getByLabel('Collection observation title').fill('Rapid submit');
 await page.evaluate(()=>{window.fixture.holdSave=true;const form=document.querySelector('.protected-form form');form.requestSubmit();form.requestSubmit();});
 await page.waitForFunction(()=>typeof window.fixture.releaseSave==='function',null,{timeout:12000});
 assert.equal(await page.evaluate(()=>window.fixture.keys.length),1,'rapid duplicate submit must dispatch only one command');
 await page.evaluate(()=>window.fixture.releaseSave());await page.getByText('Rapid submit',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.fixture.records.length),1);await page.reload();
 await section.getByRole('button',{name:'New collection observation'}).click();
 await page.getByLabel('Collection observation title').fill('Mortgage check');
 await page.getByText('Do not enter bank account numbers, policy numbers, Social Security numbers or medical information.',{exact:true}).waitFor();
 await page.getByLabel('Collection category').selectOption('mortgage_endorsement');
 await page.getByLabel('Collection party role').selectOption('mortgagee');
 await page.getByLabel('Collection amount reported').fill('100.25');
 await page.getByLabel('Collection funds stage').selectOption('check_reported_received');
 await page.getByRole('button',{name:'Save observation',exact:true}).click();
 await page.getByText('The save may have completed.',{exact:false}).waitFor();
 assert.equal(await page.getByLabel('Collection observation title').isDisabled(),true,'uncertain save must lock edits');
 await page.getByRole('button',{name:'Retry same observation save'}).click();
 await page.getByText('Mortgage check',{exact:true}).waitFor();
 const saved=await page.evaluate(()=>({keys:window.fixture.keys,records:window.fixture.records.length,amount:window.fixture.records[0].data.amountCents}));
 assert.equal(saved.keys.length,2);assert.equal(saved.keys[0],saved.keys[1],'post-save access failure must retain the same command identity');assert.equal(saved.records,1);assert.equal(saved.amount,'10025');
 await page.getByRole('button',{name:'Use read only'}).click();await section.getByRole('button',{name:'Refresh observations'}).waitFor();
 assert.equal(await section.getByRole('button',{name:'New collection observation'}).count(),0,'write requires both dedicated and claim write grants');
 await page.evaluate(()=>{window.fixture.badPage=true;});await section.getByRole('button',{name:'Refresh observations'}).click();await section.getByRole('alert').waitFor();assert.equal(await section.getByText('Mortgage check',{exact:true}).count(),0,'incomplete list must not be shown');
 await page.reload();await section.getByRole('button',{name:'New collection observation'}).click();
 await page.getByLabel('Collection observation title').fill('Invalid amount');await page.getByLabel('Collection amount reported').fill('1.234');await page.getByRole('button',{name:'Save observation',exact:true}).click();
 assert.equal(await page.evaluate(()=>window.fixture.keys.length),0,'invalid amount must not reach the command');
 await page.getByLabel('Collection amount reported').fill('');await page.evaluate(()=>{window.fixture.failNextSession=true;});await page.getByRole('button',{name:'Save observation',exact:true}).click();
 await page.getByText('Session changed',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.fixture.keys.length),0,'pre-send authorization failure must not invoke the command');
 assert.equal(await page.getByLabel('Collection observation title').isDisabled(),false,'pre-send denial must not make the save uncertain');
 await page.evaluate(()=>{window.fixture.failAfterCommit=true;});await page.getByRole('button',{name:'Save observation',exact:true}).click();await page.getByText('The save may have completed.',{exact:false}).waitFor();
 await page.getByRole('button',{name:'Retry same observation save'}).click();await page.getByText('Invalid amount',{exact:true}).waitFor();
 const networkRetry=await page.evaluate(()=>({keys:window.fixture.keys,records:window.fixture.records.length}));assert.equal(networkRetry.keys.length,2);assert.equal(networkRetry.keys[0],networkRetry.keys[1]);assert.equal(networkRetry.records,1,'post-commit transport failure must not create a duplicate');
 await page.reload();await section.getByRole('button',{name:'New collection observation'}).click();
 await page.evaluate(()=>{window.fixture.holdSave=true;});await page.getByLabel('Collection observation title').fill('Pending observation');await page.getByRole('button',{name:'Save observation',exact:true}).click();
 await page.waitForFunction(()=>typeof window.fixture.releaseSave==='function',null,{timeout:12000});await page.getByRole('button',{name:'Revoke collection access'}).click();await page.evaluate(()=>window.fixture.releaseSave());
 await page.waitForFunction(()=>!document.querySelector('[aria-label="Reported collection observations"]'),null,{timeout:12000});assert.equal(await page.getByText('Observation saved',{exact:true}).count(),0,'late result must not repopulate a revoked scope');
 await page.reload();await section.getByText('A prior save may have completed.',{exact:false}).waitFor();assert.equal(await section.getByRole('button',{name:'New collection observation'}).count(),0,'revoked-scope save leaves a warning on return');await page.evaluate(()=>sessionStorage.clear());await page.reload();await section.getByRole('button',{name:'New collection observation'}).click();
 await page.evaluate(()=>{window.fixture.holdSave=true;});await page.getByLabel('Collection observation title').fill('Old claim pending');await page.getByRole('button',{name:'Save observation',exact:true}).click();
 await page.waitForFunction(()=>typeof window.fixture.releaseSave==='function',null,{timeout:12000});await page.getByRole('button',{name:'Switch job and claim'}).click();await page.evaluate(()=>window.fixture.releaseSave());
 await section.getByText('No collection observations recorded for this claim.',{exact:true}).waitFor();assert.equal(await page.getByText('Observation saved',{exact:true}).count(),0,'late save must not repopulate a different job or claim');
 await page.reload();await section.getByText('A prior save may have completed.',{exact:false}).waitFor();assert.equal(await section.getByRole('button',{name:'New collection observation'}).count(),0,'previous-claim save leaves a warning on return');await page.evaluate(()=>sessionStorage.clear());await page.reload();await section.getByRole('button',{name:'New collection observation'}).click();
 await page.evaluate(()=>{window.fixture.holdSave=true;});await page.getByLabel('Collection observation title').fill('Prior user pending');await page.getByRole('button',{name:'Save observation',exact:true}).click();
 await page.waitForFunction(()=>typeof window.fixture.releaseSave==='function',null,{timeout:12000});await page.getByRole('button',{name:'Switch user'}).click();await page.evaluate(()=>window.fixture.releaseSave());
 await page.waitForFunction(()=>window.currentScope.subject.endsWith('000000000009'),null,{timeout:12000});await section.getByRole('button',{name:'Refresh observations'}).waitFor();
 assert.equal(await page.getByText('Observation saved',{exact:true}).count(),0,'late save must not set completion state under another user');
 assert.deepEqual(errors,[]);console.log('PASS collection observations: pre/post-send failures, retry identity, validation, privacy, permissions, malformed pages and scope/claim changes');
}finally{await browser.close();await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
