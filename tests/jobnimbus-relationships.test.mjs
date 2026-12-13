import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {extract,CATALOG} from '../tools/jobnimbus/extractor.mjs';
import {analyzeRun,analyzeRelationships} from '../tools/jobnimbus/analyzer.mjs';
import {runRelationshipCli} from '../tools/jobnimbus/reconcile.mjs';

const response=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const rule={fromFamily:'jobs',fromField:'declared_parent',toFamily:'contacts',required:true};
async function fixture(spec,{families=Object.keys(spec),noCount=false}={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'roof-relationship-'));
 const base=path.join(root,'.private','jobnimbus'),runId='2026-11-03T12-00-00-000Z',runDir=path.join(base,'runs',runId);
 await fs.mkdir(path.join(base,'controls'),{recursive:true});
 await extract({root,runDir,key:'SYNTHETIC-ONLY-SECRET',families,size:100,delayMs:0,fetchImpl:async url=>{
  const u=new URL(url),family=CATALOG.find(c=>c.path===u.pathname.replace(/^\/api1/,'')),v=spec[family?.family];
  if(typeof v==='number')return response(v,{});if(v===undefined)return response(404,{});
  return response(200,noCount?{results:v}:{count:v.length,results:v});
 }});
 return {root,runDir,runId,base};
}
async function contents(dir){const out={};async function walk(d){for(const e of await fs.readdir(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())await walk(p);else out[path.relative(dir,p)]=(await fs.readFile(p)).toString('base64');}}await walk(dir);return out;}

test('declared rules count exact matches, missing, invalid and absent references without exposing private values',async()=>{
 const secret='SYNTHETIC-CUSTOMER-PRIVATE-VALUE';
 const f=await fixture({contacts:[{jnid:'p1',name:secret},{jnid:' P2 '}],jobs:[{jnid:'j1',declared_parent:'p1'},{jnid:'j2',declared_parent:'P2'},{jnid:'j3',declared_parent:' P2 '},{jnid:'j4'},{jnid:'j5',declared_parent:23},{jnid:'j6',declared_parent:null}]});
 const before=await contents(f.runDir),report=await analyzeRelationships({runDir:f.runDir,rules:[rule,{...rule,required:false}]});
 assert.deepEqual(await contents(f.runDir),before);const [a,b]=report.checks;
 assert.equal(a.status,'review_required');assert.deepEqual([a.examined,a.matched,a.requiredMissing,a.invalidReferences,a.notFound],[6,2,2,1,1]);
 assert.deepEqual([b.optionalMissing,b.requiredMissing,b.matched,b.notFound],[2,0,2,1]);
 assert.equal(report.importAuthorized,false);assert.equal(report.providerSnapshotVerified,false);
 const text=JSON.stringify(report);for(const value of [secret,'p1','j1',' P2 ','declared_parent','SYNTHETIC-ONLY-SECRET',f.root])assert.ok(!text.includes(value),value);
 assert.ok(!JSON.stringify(await analyzeRun({runDir:f.runDir})).includes(secret));
});

test('blocked, unselected, count-unverified and duplicate parents cannot prove a relationship absent',async()=>{
 for(const [spec,opts,reason] of [
  [{jobs:[{jnid:'j',declared_parent:'p'}]},{families:['jobs']},'source_or_target_not_verified'],
  [{contacts:403,jobs:[{jnid:'j',declared_parent:'p'}]}, {},'source_or_target_not_verified'],
  [{contacts:[{jnid:'p'}],jobs:[{jnid:'j',declared_parent:'p'}]}, {noCount:true},'source_or_target_not_verified'],
  [{contacts:[{jnid:'p'},{jnid:'p'}],jobs:[{jnid:'j',declared_parent:'p'}]}, {},'ambiguous_duplicate_parent_ids']
 ]){
  const f=await fixture(spec,opts),check=(await analyzeRelationships({runDir:f.runDir,rules:[rule]})).checks[0];
  assert.equal(check.status,'unverified');assert.equal(check.reason,reason);assert.equal(check.notFound,null);assert.equal(check.matched,null);
 }
});

test('empty verified parent is distinct from unavailable and numeric IDs never coerce into matches',async()=>{
 let f=await fixture({contacts:[],jobs:[{jnid:'j',declared_parent:'p'}]});let c=(await analyzeRelationships({runDir:f.runDir,rules:[rule]})).checks[0];assert.equal(c.targetStatus,'zero_records');assert.equal(c.notFound,1);assert.equal(c.status,'review_required');
 f=await fixture({contacts:[{jnid:42}],jobs:[{jnid:'j',declared_parent:'42'}]});c=(await analyzeRelationships({runDir:f.runDir,rules:[rule]})).checks[0];assert.equal(c.status,'unverified');assert.equal(c.reason,'unsupported_source_ids');assert.equal(c.notFound,null);
});

test('rule digest identifies the exact ordered rules without publishing their field names',async()=>{
 const f=await fixture({contacts:[{jnid:'p'}],jobs:[{jnid:'j',declared_parent:'p'}]});
 const a=await analyzeRelationships({runDir:f.runDir,rules:[rule]}),same=await analyzeRelationships({runDir:f.runDir,rules:[{...rule}]}),other=await analyzeRelationships({runDir:f.runDir,rules:[{...rule,required:false}]});
 assert.equal(a.rulesHashAlgorithm,'sha256-json-array-v1');assert.match(a.rulesSha256,/^[a-f0-9]{64}$/);assert.equal(a.rulesSha256,same.rulesSha256);assert.notEqual(a.rulesSha256,other.rulesSha256);assert.ok(!JSON.stringify(a).includes('declared_parent'));
 assert.equal(a.inspectedInputHashAlgorithm,'sha256-json-path-hash-array-v1');assert.match(a.inspectedInputSha256,/^[a-f0-9]{64}$/);assert.equal(a.inspectedInputSha256,same.inspectedInputSha256);
 await fs.writeFile(path.join(f.runDir,'pages','contacts','000000.json'),'{}');const tampered=await analyzeRelationships({runDir:f.runDir,rules:[rule]});assert.notEqual(a.inspectedInputSha256,tampered.inspectedInputSha256);assert.equal(tampered.checks[0].status,'unverified');
});

test('a source file changed during the analysis is never accepted as a verified family',async()=>{
 const f=await fixture({contacts:[{jnid:'p'}],jobs:[{jnid:'j',declared_parent:'p'}]});const target=path.join(f.runDir,'records','contacts.jsonl'),originalOpen=fs.open;let changed=false;
 fs.open=async function(p,...args){const h=await originalOpen.call(this,p,...args);if(path.resolve(p)===target&&!changed){const read=h.read.bind(h);h.read=async function(...r){const out=await read(...r);if(!changed){changed=true;await fs.appendFile(target,'unexpected-growth');}return out;};}return h;};
 try{const result=await analyzeRelationships({runDir:f.runDir,rules:[rule]});assert.equal(changed,true);assert.equal(result.checks[0].status,'unverified');assert.equal(result.checks[0].notFound,null);}finally{fs.open=originalOpen;}
});

test('an input changed during the final integrity recheck aborts the entire report',async()=>{
 const f=await fixture({contacts:[{jnid:'p'}],jobs:[{jnid:'j',declared_parent:'p'}]});const target=path.join(f.runDir,'records','contacts.jsonl'),originalOpen=fs.open;let opens=0,changed=false;
 fs.open=async function(p,...args){const h=await originalOpen.call(this,p,...args);if(path.resolve(p)===target&&++opens===2){const read=h.read.bind(h);h.read=async function(...r){const out=await read(...r);if(!changed){changed=true;await fs.appendFile(target,'unexpected-growth');}return out;};}return h;};
 try{await assert.rejects(analyzeRelationships({runDir:f.runDir,rules:[rule]}));assert.equal(changed,true);}finally{fs.open=originalOpen;}
});

test('invalid mappings and tampered source pages fail closed without private output',async()=>{
 const f=await fixture({contacts:[{jnid:'p'}],jobs:[{jnid:'j',declared_parent:'p'}]});
 for(const r of [[],[{...rule,fromField:'__proto__'}],[{...rule,fromField:'address.city'}],[{...rule,extra:'x'}],[{...rule,toFamily:'settings'}]])await assert.rejects(analyzeRelationships({runDir:f.runDir,rules:r}));
 await fs.writeFile(path.join(f.runDir,'pages','contacts','000000.json'),'{}');const before=await contents(f.runDir);
 const c=(await analyzeRelationships({runDir:f.runDir,rules:[rule]})).checks[0];assert.equal(c.status,'unverified');assert.equal(c.targetStatus,'invalid');assert.equal(c.notFound,null);assert.deepEqual(await contents(f.runDir),before);
});

test('private CLI confines inputs and creates separate aggregate-only report without overwriting',async()=>{
 const f=await fixture({contacts:[{jnid:'p',name:'secret-name'}],jobs:[{jnid:'j',declared_parent:'p'}]});const controls=path.join(f.base,'controls');await fs.writeFile(path.join(controls,'links.json'),JSON.stringify([rule]));
 let output='';const args=['--run',f.runId,'--rules','links.json'],before=await contents(f.runDir),clock=()=>new Date('2026-11-03T12:00:00Z');
 const fixed=()=> '00000000-0000-4000-8000-000000000001';const first=await runRelationshipCli({root:f.root,args,write:s=>output+=s,createId:fixed,clock});assert.equal(first.report.checks[0].status,'observed_consistent');assert.deepEqual(await contents(f.runDir),before);
 assert.ok(!output.includes(f.root));assert.ok(!JSON.stringify(first.report).includes('secret-name'));assert.ok(!JSON.stringify(first.report).includes('declared_parent'));
 await assert.rejects(runRelationshipCli({root:f.root,args,write:()=>{},createId:fixed,clock}));
 await assert.rejects(runRelationshipCli({root:f.root,args,write:()=>{},createId:()=> '../../outside',clock}));
 for(const bad of [['--run','../other','--rules','links.json'],['--run',f.runId,'--rules','../links.json']])await assert.rejects(runRelationshipCli({root:f.root,args:bad,write:()=>{}}));
 assert.deepEqual(await contents(f.runDir),before);
});

test('interactive mode reads both piped answers from one input stream', {timeout:10000},async()=>{
 const f=await fixture({contacts:[{jnid:'p'}],jobs:[{jnid:'j',declared_parent:'p'}]});await fs.writeFile(path.join(f.base,'controls','links.json'),JSON.stringify([rule]));
 const url=new URL('../tools/jobnimbus/reconcile.mjs',import.meta.url).href;
 const program=`import {runRelationshipCli} from ${JSON.stringify(url)}; await runRelationshipCli({args:['--interactive'],root:process.argv[1]});`;
 const child=spawn(process.execPath,['--input-type=module','-e',program,f.root],{stdio:['pipe','pipe','pipe']});let output='',error='';
 child.stdout.on('data',v=>output+=v);child.stderr.on('data',v=>error+=v);child.stdin.end(f.runId+'\nlinks.json\n');
 const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});assert.equal(code,0,error);assert.match(output,/Relationship analysis complete/);assert.ok(!output.includes(f.root));
 const reports=await fs.readdir(path.join(f.base,'reports'));assert.equal(reports.length,1);const report=JSON.parse(await fs.readFile(path.join(f.base,'reports',reports[0]),'utf8'));assert.equal(report.checks[0].matched,1);
});

test('symlinked controls or reports cannot redirect private rules or report writes',async t=>{
 const f=await fixture({contacts:[{jnid:'p'}],jobs:[{jnid:'j',declared_parent:'p'}]}),outside=path.join(f.root,'outside');await fs.mkdir(outside);
 try{await fs.symlink(outside,path.join(f.base,'reports'),'junction');}catch(e){if(['EPERM','EACCES','ENOTSUP'].includes(e.code)){t.skip('Windows sandbox does not permit creating a junction');return;}throw e;}
 await fs.writeFile(path.join(f.base,'controls','links.json'),JSON.stringify([rule]));const args=['--run',f.runId,'--rules','links.json'];
 await assert.rejects(runRelationshipCli({root:f.root,args,write:()=>{}}));assert.deepEqual(await fs.readdir(outside),[]);
 const g=await fixture({contacts:[],jobs:[]});await fs.rmdir(path.join(g.base,'controls'));await fs.symlink(outside,path.join(g.base,'controls'),'junction');await assert.rejects(runRelationshipCli({root:g.root,args:['--run',g.runId,'--rules','links.json'],write:()=>{}}));
});

test('symlinked saved run or rules file cannot redirect analysis outside the private tree',async t=>{
 const f=await fixture({contacts:[{jnid:'p'}],jobs:[{jnid:'j',declared_parent:'p'}]}),root=await fs.mkdtemp(path.join(os.tmpdir(),'roof-rel-links-'));
 const base=path.join(root,'.private','jobnimbus'),runs=path.join(base,'runs'),controls=path.join(base,'controls');await fs.mkdir(runs,{recursive:true});await fs.mkdir(controls);await fs.writeFile(path.join(controls,'links.json'),JSON.stringify([rule]));
 try{await fs.symlink(f.runDir,path.join(runs,f.runId),'junction');}catch(e){if(['EPERM','EACCES','ENOTSUP'].includes(e.code)){t.skip('Windows sandbox does not permit creating a junction');return;}throw e;}
 await assert.rejects(runRelationshipCli({root,args:['--run',f.runId,'--rules','links.json'],write:()=>{}}));
 const another=await fixture({contacts:[{jnid:'p'}],jobs:[{jnid:'j',declared_parent:'p'}]});
 try{await fs.symlink(path.join(controls,'links.json'),path.join(another.base,'controls','linked.json'),'file');}
 catch(e){if(['EPERM','EACCES','ENOTSUP'].includes(e.code)){t.diagnostic('File symlink creation unavailable; directory junction checks passed.');return;}throw e;}
 await assert.rejects(runRelationshipCli({root:another.root,args:['--run',another.runId,'--rules','linked.json'],write:()=>{}}));
});
