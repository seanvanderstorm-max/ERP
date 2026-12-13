import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {extract,CATALOG} from '../tools/jobnimbus/extractor.mjs';
import {analyzeRun} from '../tools/jobnimbus/analyzer.mjs';
import {runCli} from '../tools/jobnimbus/analyze.mjs';
const KEY='SYNTHETIC-JOBNIMBUS-SECRET';
const secret='Synthetic-private-customer-name';
const response=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
function fake(spec){return async(url,init)=>{assert.equal(init.method,'GET');const u=new URL(url),family=CATALOG.find(c=>c.path===u.pathname.replace(/^\/api1/,''));const v=spec[family?.family];if(typeof v==='number')return response(v,{});if(v===undefined)return response(404,{});if(typeof v==='function')return v(u);return response(200,family.list===null?v:family.paged?{count:v.length,results:v}:{[family.list]:v});};}
async function fixture(spec,{families=Object.keys(spec),fetchImpl=fake(spec)}={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'roof-jn-analysis-'));
 const runId='2026-11-01T10-00-00-000Z',runDir=path.join(root,'.private','jobnimbus','runs',runId);
 await extract({root,runDir,key:KEY,size:100,delayMs:0,families,fetchImpl});return {root,runId,runDir};
}
async function bytesIn(dir){const files=await fs.readdir(dir,{recursive:true,withFileTypes:true});const result={};for(const entry of files){if(entry.isFile()){const p=path.join(entry.parentPath,entry.name);result[path.relative(dir,p)]=createHash('sha256').update(await fs.readFile(p)).digest('hex');}}return result;}
const readJson=async p=>JSON.parse(await fs.readFile(p,'utf8'));

test('CLI analyzes a saved synthetic run without changing the export or exposing customer/key data',async()=>{
 const {root,runId,runDir}=await fixture({contacts:[{jnid:'c1',display_name:secret}],jobs:[],tasks:403,files:[{jnid:'f1'}]});const before=await bytesIn(runDir);let output='';
 const result=await runCli({root,args:['--run',runId],write:s=>output+=s});assert.equal(result.status,'written');assert.deepEqual(await bytesIn(runDir),before);
 const contents=await fs.readFile(result.reportFile,'utf8');assert.ok(!contents.includes(secret));assert.ok(!contents.includes(KEY));assert.ok(!output.includes(secret));assert.ok(!output.includes(KEY));assert.ok(!output.includes(root));
 const second=await runCli({root,args:['--run',runId],write:()=>{}});assert.notEqual(second.reportFile,result.reportFile);assert.ok(await readJson(second.reportFile));assert.ok(await readJson(result.reportFile));
});

test('CLI refuses traversal, unselected runs, unsafe controls and symlinked run directories',async t=>{
 const {root,runId,runDir}=await fixture({contacts:[{jnid:'c1'}]});const before=await bytesIn(runDir),silent=()=>{};
 for(const id of ['../secret','C:\\temp','2026/11','--controls',''])await assert.rejects(runCli({root,args:['--run',id],write:silent}));
 await assert.rejects(runCli({root,args:['--run',runId,'--controls','../secret.json'],write:silent}));
 await assert.rejects(runCli({root,args:['--run','2026-11-02T00-00-00-000Z'],write:silent}));
 assert.deepEqual(await bytesIn(runDir),before);
 const link=path.join(root,'.private','jobnimbus','runs','2026-11-03T00-00-00-000Z');try{await fs.symlink(runDir,link,'junction');}catch(e){if(['EPERM','EACCES','ENOTSUP'].includes(e.code)){t.diagnostic('Windows sandbox does not permit creating a junction');return;}throw e;}
 await assert.rejects(runCli({root,args:['--run','2026-11-03T00-00-00-000Z'],write:silent}));
});

test('interactive launcher lists safe run IDs and writes a separate private report',async()=>{
 const {root,runId}=await fixture({contacts:[]});let output='';const result=await runCli({root,args:['--interactive'],write:s=>output+=s,readLine:async()=>runId});assert.equal(result.status,'written');assert.match(output,/Available extraction run IDs/);assert.match(output,/Nothing|nothing/);assert.ok(output.includes(runId));
});

test('interactive mode handles no runs without creating a report',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'roof-jn-empty-'));await fs.mkdir(path.join(root,'.private','jobnimbus','runs'),{recursive:true});let output='';
 const result=await runCli({root,args:['--interactive'],write:s=>output+=s,readLine:async()=>{throw Error('Unexpected prompt');}});assert.equal(result.status,'no_runs');assert.match(output,/No extracted runs/);await assert.rejects(fs.stat(path.join(root,'.private','jobnimbus','reports')),{code:'ENOENT'});
});
const family=(report,name)=>report.families.find(x=>x.family===name);
test('family inventory distinguishes complete, empty, blocked, unavailable and unselected areas',async()=>{
 const {runDir}=await fixture({contacts:[{jnid:'c1'}],jobs:[],tasks:403,activities:404,files:[{jnid:'f1'}]});const r=await analyzeRun({runDir});
 assert.equal(family(r,'contacts').status,'verified');assert.equal(family(r,'jobs').status,'zero_records');assert.equal(family(r,'jobs').records,0);assert.equal(family(r,'tasks').status,'permission_blocked');assert.equal(family(r,'activities').status,'not_available');assert.equal(family(r,'budgets').status,'not_selected');assert.equal(family(r,'files').attachmentBytesIncluded,false);assert.notEqual(r.state,'verified');
});

test('a normally terminated paginated extract without source count stays unverified',async()=>{
 const {runDir}=await fixture({contacts:[{jnid:'c1'}]},{families:['contacts'],fetchImpl:async()=>response(200,{results:[{jnid:'c1'}]})});const report=await analyzeRun({runDir});assert.equal(family(report,'contacts').status,'unverified_count');assert.notEqual(report.state,'verified');
});

test('duplicate and missing source IDs are counted and do not prove completeness',async()=>{
 const {runDir}=await fixture({contacts:[{jnid:'c1'},{jnid:'c1'},{display_name:'unknown'}]});const report=await analyzeRun({runDir});const c=family(report,'contacts');assert.equal(c.duplicateIds,1);assert.equal(c.missingIds,1);assert.notEqual(report.state,'verified');
});

test('blank and whitespace-only IDs are missing without normalizing nonempty IDs',async()=>{
 const entries=['','','  ',' i ','i'].map(jnid=>({jnid,total:'3.00',currency:'USD'}));
 const {runDir}=await fixture({invoices:entries});const control={family:'invoices',field:'total',currency:'USD',currencyField:'currency',amountUnit:'decimal_dollars'};
 const report=await analyzeRun({runDir,controls:[control]});const f=family(report,'invoices');
 assert.equal(f.status,'incomplete');assert.equal(f.missingIds,3);assert.equal(f.uniqueIds,2);assert.equal(f.duplicateIds,0);assert.ok(f.issues.includes('missing_source_ids'));
 assert.notEqual(report.state,'verified');assert.equal(report.controls[0].status,'partial');assert.equal(report.controls[0].observedSumCents,'1500');
});

test('unsupported original ID types never produce verified rows or complete controls',async()=>{
 const entries=[{},[],true,1.2,9007199254740992,12,' valid ',0,''].map(jnid=>({jnid,total:'3.00',currency:'USD'}));
 const {runDir}=await fixture({invoices:entries});const control={family:'invoices',field:'total',currency:'USD',currencyField:'currency',amountUnit:'decimal_dollars'};
 const report=await analyzeRun({runDir,controls:[control]});const f=family(report,'invoices');
 assert.equal(f.status,'incomplete');assert.equal(f.missingIds,6);assert.equal(f.uniqueIds,3);assert.notEqual(report.state,'verified');assert.equal(report.controls[0].status,'partial');
});

test('blocked and unavailable statuses require their matching final failure manifest entry',async()=>{
 for(const remove of ['all','blocked']){
  const {runDir}=await fixture({contacts:403,jobs:404});const p=path.join(runDir,'manifest.jsonl'),entries=(await fs.readFile(p,'utf8')).trim().split('\n').map(JSON.parse);
  await fs.writeFile(p,remove==='all'?'':entries.filter(x=>x.family!=='contacts').map(x=>JSON.stringify(x)+'\n').join(''));
  const report=await analyzeRun({runDir});assert.equal(report.state,'invalid');assert.equal(family(report,'contacts').status,'invalid');
  if(remove==='blocked')assert.equal(family(report,'jobs').status,'not_available');
 }
});

test('a resumed blocked extraction accepts matching final failure after reused successful pages',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'roof-jn-blocked-resume-')),runDir=path.join(root,'run');
 const fetchImpl=async url=>new URL(url).searchParams.get('from')==='0'?response(200,{count:2,results:[{jnid:'c1'}]}):response(403,{});
 await extract({root,runDir,key:KEY,size:1,delayMs:0,families:['contacts'],fetchImpl});
 await extract({root,runDir,key:KEY,size:1,delayMs:0,families:['contacts'],fetchImpl});
 const report=await analyzeRun({runDir});assert.equal(family(report,'contacts').status,'permission_blocked');assert.equal(family(report,'contacts').records,1);assert.notEqual(report.state,'verified');
});

test('a later failed request makes a complete family and its controls incomplete',async()=>{
 const {runDir}=await fixture({invoices:[{jnid:'i1',total:'12.30',currency:'USD'}]});const p=path.join(runDir,'manifest.jsonl'),success=await fs.readFile(p,'utf8'),entry=JSON.parse(success.trim());
 const failure=JSON.stringify({...entry,status:403,bytes:2,sha256:createHash('sha256').update('{}').digest('hex')})+'\n';
 const control={family:'invoices',field:'total',currency:'USD',currencyField:'currency',amountUnit:'decimal_dollars'};
 await fs.writeFile(p,failure+success);const recovered=await analyzeRun({runDir,controls:[control]});assert.equal(family(recovered,'invoices').status,'verified');assert.equal(recovered.controls[0].status,'complete');
 await fs.writeFile(p,success+failure);const ambiguous=await analyzeRun({runDir,controls:[control]});assert.equal(family(ambiguous,'invoices').status,'incomplete');assert.ok(family(ambiguous,'invoices').issues.includes('last_manifest_attempt_failed'));assert.equal(ambiguous.controls[0].status,'partial');assert.notEqual(ambiguous.state,'verified');
});

test('a file growing while read is rejected without reading beyond initial size plus one byte',async()=>{
 const {runDir}=await fixture({contacts:[{jnid:'c1'}]});const target=path.join(runDir,'records','contacts.jsonl');const initial=(await fs.stat(target)).size;
 const originalOpen=fs.open;let injected=false,readBytes=0;
 fs.open=async function(p,...args){const handle=await originalOpen.call(this,p,...args);if(path.resolve(p)===target&&!injected){const originalRead=handle.read.bind(handle);handle.read=async function(...readArgs){const result=await originalRead(...readArgs);readBytes+=result.bytesRead;if(!injected){injected=true;await fs.appendFile(target,'unexpected-growth');}return result;};}return handle;};
 try{const report=await analyzeRun({runDir});assert.equal(injected,true);assert.equal(report.state,'invalid');assert.equal(family(report,'contacts').status,'invalid');assert.ok(readBytes<=initial+1);}
 finally{fs.open=originalOpen;}
});

test('resumed manifests containing an identical historical success stay verifiable',async()=>{
 const {runDir}=await fixture({contacts:[{jnid:'c1'}]});const p=path.join(runDir,'manifest.jsonl'),initial=await fs.readFile(p,'utf8');await fs.appendFile(p,initial);const report=await analyzeRun({runDir});assert.equal(family(report,'contacts').status,'verified');
});

test('page corruption, missing page, modified JSONL and truncated JSONL fail integrity',async()=>{
 for(const scenario of ['page_corrupt','page_missing','record_changed','records_truncated']){
  const {runDir}=await fixture({contacts:[{jnid:'c1',display_name:secret},{jnid:'c2'}]});const page=path.join(runDir,'pages','contacts','000000.json'),records=path.join(runDir,'records','contacts.jsonl');
  if(scenario==='page_corrupt')await fs.writeFile(page,'{}');
  if(scenario==='page_missing')await fs.unlink(page);
  if(scenario==='record_changed'){const text=await fs.readFile(records,'utf8');await fs.writeFile(records,text.replace(secret,'Altered-private-customer-name'));}
  if(scenario==='records_truncated'){const text=await fs.readFile(records,'utf8');await fs.writeFile(records,text.split('\n')[0]+'\n');}
  const result=await analyzeRun({runDir});assert.equal(family(result,'contacts').status,'invalid',scenario);assert.equal(result.state,'invalid',scenario);assert.ok(!JSON.stringify(result).includes(secret));
 }
});

test('explicit same-currency decimal-string control sums exact cents and flags mixed or ambiguous values',async()=>{
 const control={family:'invoices',field:'total',currency:'USD',currencyField:'currency',amountUnit:'decimal_dollars'};
 const one=await fixture({invoices:[{jnid:'i1',total:'12.30',currency:'USD'},{jnid:'i2',total:'-1.05',currency:'USD'},{jnid:'i3',total:'0.00',currency:'USD'}]});const ok=await analyzeRun({runDir:one.runDir,controls:[control]});assert.equal(ok.controls[0].status,'complete');assert.equal(ok.controls[0].observedSumCents,'1125');
 const mixed=await fixture({invoices:[{jnid:'i1',total:'12.30',currency:'USD'},{jnid:'i2',total:'100.00',currency:'CAD'},{jnid:'i3',total:0.1,currency:'USD'},{jnid:'i4',currency:'USD'}]});const partial=await analyzeRun({runDir:mixed.runDir,controls:[control]});assert.equal(partial.controls[0].status,'partial');assert.equal(partial.controls[0].currencyMismatch,1);assert.equal(partial.controls[0].invalid,1);assert.equal(partial.controls[0].missing,1);assert.equal(partial.controls[0].observedSumCents,'1230');
 const undeclared=await analyzeRun({runDir:one.runDir});assert.deepEqual(undeclared.controls,[]);
});

test('explicit controls file is confined to private controls and sent only to the local analyzer',async()=>{
 const {root,runId}=await fixture({invoices:[{jnid:'i1',total:'12.30',currency:'USD'}]});const controlsDir=path.join(root,'.private','jobnimbus','controls');await fs.mkdir(controlsDir);await fs.writeFile(path.join(controlsDir,'sales.json'),JSON.stringify([{family:'invoices',field:'total',currency:'USD',currencyField:'currency',amountUnit:'decimal_dollars'}]));let output='';const out=await runCli({root,args:['--run',runId,'--controls','sales.json'],write:s=>output+=s});assert.equal(out.report.controls[0].observedSumCents,'1230');assert.ok(!output.includes(root));
});

test('coherently altered JSONL record and record hash cannot disagree with original page',async()=>{
 const {runDir}=await fixture({contacts:[{jnid:'c1',display_name:'Original'}]});const p=path.join(runDir,'records','contacts.jsonl'),row=JSON.parse((await fs.readFile(p,'utf8')).trim());row.raw.display_name='Altered';row.recordSha256=createHash('sha256').update(JSON.stringify(row.raw)).digest('hex');await fs.writeFile(p,JSON.stringify(row)+'\n');const before=await bytesIn(runDir),report=await analyzeRun({runDir});assert.equal(report.state,'invalid');assert.equal(family(report,'contacts').status,'invalid');assert.deepEqual(await bytesIn(runDir),before);
});

test('conflicting historic successful-page hashes are flagged rather than guessed',async()=>{
 const {runDir}=await fixture({contacts:[{jnid:'c1'}]});const p=path.join(runDir,'manifest.jsonl'),m=JSON.parse((await fs.readFile(p,'utf8')).trim());m.sha256='0'.repeat(64);await fs.appendFile(p,JSON.stringify(m)+'\n');const before=await bytesIn(runDir),r=await analyzeRun({runDir});assert.equal(r.state,'invalid');assert.equal(family(r,'contacts').status,'invalid');assert.deepEqual(await bytesIn(runDir),before);
});

test('a selected successful but unexpected-shape response still has its retained bytes verified',async()=>{
 const {runDir}=await fixture({contacts:[]},{families:['contacts'],fetchImpl:async()=>response(200,{unexpected:'shape'})});const original=await analyzeRun({runDir});assert.equal(family(original,'contacts').sourceStatus,'unexpected_shape');assert.notEqual(original.state,'verified');await fs.writeFile(path.join(runDir,'pages','contacts','000000.json'),'{}');const before=await bytesIn(runDir),tampered=await analyzeRun({runDir});assert.equal(tampered.state,'invalid');assert.equal(family(tampered,'contacts').status,'invalid');assert.deepEqual(await bytesIn(runDir),before);
});

test('a count-matched final full page verifies without inventing an extra page',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'roof-jn-full-')),runDir=path.join(root,'run');await extract({root,runDir,key:KEY,size:2,delayMs:0,families:['contacts'],fetchImpl:fake({contacts:[{jnid:'c1'},{jnid:'c2'}]})});const r=await analyzeRun({runDir});assert.equal(family(r,'contacts').status,'verified');assert.equal(family(r,'contacts').pages,1);assert.equal(family(r,'contacts').records,2);
});

test('a declared control for an unselected family serializes unavailable with no invented sum',async()=>{
 const {runDir}=await fixture({contacts:[{jnid:'c1'}]});const r=await analyzeRun({runDir,controls:[{family:'invoices',field:'total',currency:'USD',currencyField:'currency',amountUnit:'decimal_dollars'}]});assert.equal(r.controls.length,1);assert.equal(r.controls[0].status,'unavailable');assert.equal(r.controls[0].observedSumCents,null);assert.doesNotThrow(()=>JSON.stringify(r));
});

test('symlinked reports and controls directories cannot redirect private inputs or outputs',async t=>{
 const {root,runId,runDir}=await fixture({contacts:[{jnid:'c1'}]}),base=path.join(root,'.private','jobnimbus'),outside=path.join(root,'elsewhere');await fs.mkdir(outside);
 try{await fs.symlink(outside,path.join(base,'reports'),'junction');}catch(e){if(['EPERM','EACCES','ENOTSUP'].includes(e.code)){t.skip('Windows sandbox does not permit creating a junction');return;}throw e;}
 const before=await bytesIn(runDir);await assert.rejects(runCli({root,args:['--run',runId],write:()=>{}}));assert.deepEqual(await fs.readdir(outside),[]);assert.deepEqual(await bytesIn(runDir),before);
 await fs.symlink(outside,path.join(base,'controls'),'junction');await assert.rejects(runCli({root,args:['--run',runId,'--controls','controls.json'],write:()=>{}}));
});

test('malformed UTF-8 in raw pages or JSONL fails even if replacement decoding would otherwise match',async()=>{
 for(const kind of ['page','record']){
  const {runDir}=await fixture({contacts:[{jnid:'c1',display_name:'\uFFFD'}]});const p=path.join(runDir,kind==='page'?'pages/contacts/000000.json':'records/contacts.jsonl');const data=await fs.readFile(p),mark=Buffer.from('\uFFFD','utf8'),at=data.indexOf(mark);assert.notEqual(at,-1);const altered=Buffer.concat([data.subarray(0,at),Buffer.from([0xff]),data.subarray(at+mark.length)]);await fs.writeFile(p,altered);
  if(kind==='page'){const manifest=path.join(runDir,'manifest.jsonl'),m=JSON.parse((await fs.readFile(manifest,'utf8')).trim());m.bytes=altered.length;m.sha256=createHash('sha256').update(altered).digest('hex');await fs.writeFile(manifest,JSON.stringify(m)+'\n');}
  const before=await bytesIn(runDir),report=await analyzeRun({runDir});assert.equal(report.state,'invalid',kind);assert.equal(family(report,'contacts').status,'invalid',kind);assert.deepEqual(await bytesIn(runDir),before);
 }
});
