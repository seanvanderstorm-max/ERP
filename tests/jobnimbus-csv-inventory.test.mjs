import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {assessCsv} from '../tools/jobnimbus/csv-inventory.mjs';
import {runCsvInventory} from '../tools/jobnimbus/csv-inventory-cli.mjs';

const control={idColumn:'Record ID #'}, privateText='private-customer-janet';
const csv=Buffer.from('\ufeffRecord ID #,Name,Notes\r\n001,'+privateText+',"first, part\r\nsecond"\r\n001,other,"a ""quoted"" note"\r\n 001,third,ok\r\n ,blank,ok\r\n','utf8');
async function fixture(){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'roof-csv-')),base=path.join(root,'.private','jobnimbus'),source=path.join(base,'csv-source'),controls=path.join(base,'controls');
 await fs.mkdir(source,{recursive:true});await fs.mkdir(controls);await fs.writeFile(path.join(source,'private export.csv'),csv);await fs.writeFile(path.join(controls,'private-settings.json'),JSON.stringify(control));
 return {root,base,source,controls,args:['--csv','private export.csv','--settings','private-settings.json']};
}
test('strict CSV handles BOM, CRLF, quoted commas/newlines and exact IDs without exposing values',()=>{
 const result=assessCsv(csv,control);assert.equal(result.rows,4);assert.equal(result.columns,3);assert.equal(result.utf8Bom,true);assert.equal(result.uniqueIds,2);assert.equal(result.duplicateRows,1);assert.equal(result.duplicateDistinctIds,1);assert.equal(result.missingIds,1);assert.equal(result.sourceCompleteness,'unverified');assert.equal(result.importAuthorized,false);assert.ok(!JSON.stringify(result).includes(privateText));assert.ok(!JSON.stringify(result).includes(control.idColumn));
});
test('explicit no-ID mode counts rows but does not invent identity or completeness',()=>{
 const result=assessCsv(Buffer.from('Name,Zip\nAda,00102\n'),{idColumn:null});assert.equal(result.rows,1);assert.equal(result.identity,'unverified');for(const name of ['uniqueIds','missingIds','duplicateRows','duplicateDistinctIds'])assert.equal(result[name],null);assert.equal(result.sourceCompleteness,'unverified');
});
test('empty data has zero rows but is never declared source-complete',()=>{const r=assessCsv(Buffer.from('Record ID #,Name\n'),control);assert.equal(r.rows,0);assert.equal(r.sourceCompleteness,'unverified');assert.equal(r.utf8Bom,false);});
test('malformed encodings, missing/duplicate headers, malformed quotes and inconsistent rows fail closed',()=>{
 const invalid=[Buffer.from([0xff]),Buffer.from('Record ID #,Record ID #\n1,2\n'),Buffer.from('Name\nA\n'),Buffer.from('Record ID #,Name\n1\n'),Buffer.from('Record ID #,Name\n1,"unterminated'),Buffer.from('Record ID #,Name\n1,"ok"extra'),Buffer.from('Record ID #,Name\n1,not"valid'),Buffer.from('Record ID #,Name\r1,a'),Buffer.from('Record ID #,Name\n1,\0'),Buffer.from('')];
 for(const input of invalid)assert.throws(()=>assessCsv(input,control),{code:'CSV_INVENTORY_INVALID'});
 for(const settings of [{},{idColumn:''},{idColumn:'\n'},{idColumn:1},{idColumn:'Name',extra:true}])assert.throws(()=>assessCsv(Buffer.from('Name\nA\n'),settings),{code:'CSV_INVENTORY_INVALID'});
});
test('byte, field, column and row limits reject rather than truncate',()=>{
 for(const input of [Buffer.alloc(16*1024*1024+1),Buffer.from('Record ID #\n'+('x'.repeat(65537))),Buffer.from(Array.from({length:257},(_,i)=>'column'+i).join(',')),Buffer.from('Record ID #\n'+'a\n'.repeat(100001))])assert.throws(()=>assessCsv(input,control),{code:'CSV_INVENTORY_INVALID'});
});
test('private CLI creates separate aggregate reports while preserving input and never prints names or IDs',async()=>{
 const f=await fixture(),before=await fs.readFile(path.join(f.source,'private export.csv'));let out='';
 const a=await runCsvInventory({root:f.root,args:f.args,write:s=>out+=s}),b=await runCsvInventory({root:f.root,args:f.args,write:()=>{}});
 assert.notEqual(a.reportFile,b.reportFile);assert.deepEqual(await fs.readFile(path.join(f.source,'private export.csv')),before);
 const data=await fs.readFile(a.reportFile,'utf8');for(const value of [privateText,'private export.csv','private-settings.json',control.idColumn,'"001"'])assert.ok(!data.includes(value));assert.ok(!out.includes(f.root));assert.ok(!out.includes('private export.csv'));
 for(const args of [['--csv','../private export.csv','--settings','private-settings.json'],['--csv','private export.csv','--settings','../private-settings.json']])await assert.rejects(runCsvInventory({root:f.root,args,write:()=>{}}));
 const id=()=> 'stable',clock=()=>new Date('2026-11-03T00:00:00Z');await runCsvInventory({root:f.root,args:f.args,write:()=>{},createId:id,clock});await assert.rejects(runCsvInventory({root:f.root,args:f.args,write:()=>{},createId:id,clock}));
});
test('source changed between initial assessment and final check is rejected without report',async()=>{
 const f=await fixture(),original=fs.open,configFile=path.join(f.controls,'private-settings.json'),sourceFile=path.join(f.source,'private export.csv');let changed=false;
 fs.open=async function(p,...args){const h=await original.call(this,p,...args);if(path.resolve(p)===configFile&&!changed){changed=true;await fs.appendFile(sourceFile,'x');}return h;};
 try{await assert.rejects(runCsvInventory({root:f.root,args:f.args,write:()=>{}}));assert.equal(changed,true);await assert.rejects(fs.stat(path.join(f.base,'reports')),{code:'ENOENT'});}finally{fs.open=original;}
});
test('interactive launcher reads two piped answers without printing private filenames', {timeout:10000},async()=>{
 const f=await fixture(),url=new URL('../tools/jobnimbus/csv-inventory-cli.mjs',import.meta.url).href,program=`import {runCsvInventory} from ${JSON.stringify(url)};await runCsvInventory({args:['--interactive'],root:process.argv[1]});`;
 const child=spawn(process.execPath,['--input-type=module','-e',program,f.root],{stdio:['pipe','pipe','pipe']});let output='',error='';child.stdout.on('data',s=>output+=s);child.stderr.on('data',s=>error+=s);child.stdin.end('private export.csv\nprivate-settings.json\n');const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});assert.equal(code,0,error);assert.match(output,/CSV inventory complete/);assert.ok(!output.includes('private export.csv'));
});
test('redirected source, settings or report directories are rejected',async t=>{
 for(const target of ['csv-source','controls','reports']){
  const f=await fixture(),out=path.join(f.root,'outside');await fs.mkdir(out);
  if(target!=='reports'){const existing=path.join(f.base,target),moved=path.join(f.base,target+'-saved');await fs.rename(existing,moved);}
  try{await fs.symlink(out,path.join(f.base,target),'junction');}catch(e){if(['EPERM','EACCES','ENOTSUP'].includes(e.code)){t.diagnostic('Directory junction creation unavailable on this system');return;}throw e;}
  await assert.rejects(runCsvInventory({root:f.root,args:f.args,write:()=>{}}));assert.deepEqual(await fs.readdir(out),[]);
 }
});
test('replacing a validated source directory during input reads is rejected',async t=>{
 const f=await fixture(),outside=path.join(f.root,'outside'),trial=path.join(f.root,'link-check');await fs.mkdir(outside);await fs.writeFile(path.join(outside,'private export.csv'),'Record ID #,Name\nexternal,private\n');
 try{await fs.symlink(outside,trial,'junction');await fs.unlink(trial);}catch(e){if(['EPERM','EACCES','ENOTSUP'].includes(e.code)){t.diagnostic('Directory junction creation unavailable on this system');return;}throw e;}
 const original=fs.open,configFile=path.join(f.controls,'private-settings.json');let swapped=false;
 fs.open=async function(p,...args){const handle=await original.call(this,p,...args);if(path.resolve(p)===configFile&&!swapped){swapped=true;await fs.rename(f.source,f.source+'-saved');await fs.symlink(outside,f.source,'junction');}return handle;};
 try{await assert.rejects(runCsvInventory({root:f.root,args:f.args,write:()=>{}}));assert.equal(swapped,true);await assert.rejects(fs.stat(path.join(f.base,'reports')),{code:'ENOENT'});}finally{fs.open=original;}
});
test('report directory swaps before opening or before writing do not expose report contents',async t=>{
 for(const timing of ['before-open','before-write']){
  const f=await fixture(),outside=path.join(f.root,'outside'),trial=path.join(f.root,'link-check'),reports=path.join(f.base,'reports');await fs.mkdir(outside);
  try{await fs.symlink(outside,trial,'junction');await fs.unlink(trial);}catch(e){if(['EPERM','EACCES','ENOTSUP'].includes(e.code)){t.diagnostic('Directory junction creation unavailable on this system');return;}throw e;}
  const original=fs.open;let attempted=false;
  const swap=async()=>{attempted=true;await fs.rename(reports,reports+'-saved');await fs.symlink(outside,reports,'junction');};
  fs.open=async function(p,...args){
   const reportFile=path.dirname(path.resolve(p))===reports&&path.basename(p).startsWith('csv-inventory-');
   if(reportFile&&timing==='before-open')await swap();
   const handle=await original.call(this,p,...args);
   if(reportFile&&timing==='before-write'){const write=handle.writeFile.bind(handle);handle.writeFile=async(...x)=>{await swap();return write(...x);};}
   return handle;
  };
  try{await assert.rejects(runCsvInventory({root:f.root,args:f.args,write:()=>{}}));assert.equal(attempted,true);
   for(const name of await fs.readdir(outside)){const content=await fs.readFile(path.join(outside,name));assert.equal(content.length,0,'No report contents may be written outside the private directory');}
  }finally{fs.open=original;}
 }
});
test('replacing the report filename after writing rejects and truncates the original file',async t=>{
 const f=await fixture(),reports=path.join(f.base,'reports'),original=fs.open;let replaced=false,backup;
 fs.open=async function(p,...args){const handle=await original.call(this,p,...args);
  if(path.dirname(path.resolve(p))===reports&&path.basename(p).startsWith('csv-inventory-')){
   const write=handle.writeFile.bind(handle);handle.writeFile=async(...x)=>{await write(...x);backup=String(p)+'-moved';try{await fs.rename(p,backup);}catch(e){if(['EPERM','EACCES','EBUSY'].includes(e.code)){t.diagnostic('Operating system prevented moving open file');throw e;}throw e;}await fs.writeFile(p,'foreign');replaced=true;};
  }return handle;};
 try{await assert.rejects(runCsvInventory({root:f.root,args:f.args,write:()=>{}}));if(replaced)assert.equal((await fs.stat(backup)).size,0);}
 finally{fs.open=original;}
});
