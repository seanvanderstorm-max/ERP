import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {runMigrationPlan,parseUniqueJson} from '../tools/jobnimbus/migration-plan-cli.mjs';

const template=JSON.parse(await fs.readFile(new URL('../tools/jobnimbus/migration-plan-template.json',import.meta.url),'utf8'));
async function fixture(t){
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'roofus-migration-review-'));
 t.after(async()=>{const base=path.resolve(os.tmpdir())+path.sep;if(!path.resolve(temp).startsWith(base)||!path.basename(temp).startsWith('roofus-migration-review-'))throw Error('UNSAFE_TEST_CLEANUP');await fs.rm(temp,{recursive:true,force:true});});
 const controls=path.join(temp,'.private','jobnimbus','controls'),reports=path.join(temp,'.private','jobnimbus','reports');await fs.mkdir(controls,{recursive:true});
 const input=path.join(controls,'review.json');await fs.writeFile(input,JSON.stringify(template));return {temp,controls,reports,input};
}
const clock=()=>new Date('2026-11-04T00:00:00Z'),createId=()=> '11111111-1111-4111-8111-111111111111';
test('writes a private unique report, reports counts only, and never overwrites',async t=>{
 const f=await fixture(t);let out='';const options={args:['--input','review.json'],root:f.temp,write:s=>out+=s,clock,createId};
 const result=await runMigrationPlan(options);const text=await fs.readFile(result.reportFile,'utf8'),report=JSON.parse(text);
 assert.equal(report.plan.migrationReady,false);assert.equal(report.plan.sourceCompletenessVerified,false);assert.equal(report.plan.destinationSnapshotVerified,false);
 assert.match(out,/Customers: 1; properties: 1; jobs: 1; rows with issues: 0/);assert.doesNotMatch(out,/SYNTHETIC|00000000/);
 await assert.rejects(runMigrationPlan(options));assert.equal(await fs.readFile(result.reportFile,'utf8'),text);
});
test('rejects traversal, invalid UTF-8, oversized input and duplicate JSON keys',async t=>{
 const f=await fixture(t),opts={root:f.temp,write:()=>{}};
 await assert.rejects(runMigrationPlan({...opts,args:['--input','../review.json']}));
 await fs.writeFile(f.input,Buffer.from([0xc3,0x28]));await assert.rejects(runMigrationPlan({...opts,args:['--input','review.json']}));
 await fs.writeFile(f.input,'{}');await fs.truncate(f.input,16*1024*1024+1);await assert.rejects(runMigrationPlan({...opts,args:['--input','review.json']}));
 await fs.writeFile(f.input,'{"sources":{},"sources":{}}');await assert.rejects(runMigrationPlan({...opts,args:['--input','review.json']}));
 assert.throws(()=>parseUniqueJson('{"a":1,"\\u0061":2}'));assert.throws(()=>parseUniqueJson('{"x":{"a":1,"a":2}}'));assert.deepEqual(parseUniqueJson('{"a":1,"x":{"a":2}}'),{a:1,x:{a:2}});
 await assert.rejects(fs.stat(f.reports));
});
test('refuses changed inputs before creating a report',async t=>{
 const f=await fixture(t);const changed=()=>{writeFileSync(f.input,'{}');return clock();};
 await assert.rejects(runMigrationPlan({args:['--input','review.json'],root:f.temp,write:()=>{},clock:changed,createId}));await assert.rejects(fs.stat(f.reports));
});
test('refuses an input symlink where supported',async t=>{
 const f=await fixture(t),link=path.join(f.controls,'linked.json');
 try{await fs.symlink(f.input,link,'file');}catch(e){if(['EPERM','EACCES','ENOTSUP'].includes(e.code)){t.skip('symlinks unavailable');return;}throw e;}
 await assert.rejects(runMigrationPlan({args:['--input','linked.json'],root:f.temp,write:()=>{}}));
});
test('refuses a report-directory junction or symlink',async t=>{
 const f=await fixture(t);
 const outside=path.join(f.temp,'outside');await fs.mkdir(outside);
 try{await fs.symlink(outside,f.reports,process.platform==='win32'?'junction':'dir');}catch(e){if(['EPERM','EACCES','ENOTSUP'].includes(e.code)){t.skip('junctions unavailable');return;}throw e;}
 await assert.rejects(runMigrationPlan({args:['--input','review.json'],root:f.temp,write:()=>{}}));assert.deepEqual(await fs.readdir(outside),[]);
});
