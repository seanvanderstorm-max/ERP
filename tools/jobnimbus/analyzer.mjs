// Offline integrity and reconciliation summary for a P5K JobNimbus run.
// This does not establish source completeness or authenticity; hashes only check retained files.
import fs from 'node:fs/promises';
import path from 'node:path';
import {constants as FSC} from 'node:fs';
import {createHash} from 'node:crypto';
import {CATALOG,ENGINE,OFFSET_WINDOW} from './extractor.mjs';
import {validateRelationshipRules,evaluateRelationships} from './relationships.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const MAX_FILE=64*1024*1024,MAX_TOTAL=256*1024*1024,MAX_ROWS=100000,MAX_MANIFEST=100000;
const familyMap=new Map(CATALOG.map(x=>[x.family,x]));
const legalName=x=>typeof x==='string'&&/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(x)&&!['__proto__','constructor','prototype'].includes(x);
const validControl=c=>c&&typeof c==='object'&&!Array.isArray(c)&&Object.keys(c).sort().join(',')==='amountUnit,currency,currencyField,family,field'&&familyMap.has(c.family)&&legalName(c.field)&&legalName(c.currencyField)&&typeof c.currency==='string'&&/^[A-Z]{3}$/.test(c.currency)&&c.amountUnit==='decimal_dollars';
const bad=()=>Object.assign(new Error('The extraction could not be safely analyzed.'),{code:'ANALYSIS_INVALID'});
function cents(v){if(typeof v!=='string'||!/^[-]?(?:0|[1-9]\d{0,27})(?:\.\d{1,2})?$/.test(v))return null;const neg=v.startsWith('-'),a=(neg?v.slice(1):v).split('.');return (neg?-1n:1n)*(BigInt(a[0])*100n+BigInt((a[1]??'').padEnd(2,'0')));}
function terminalFailure(status){const known={unauthorized:401,permission_blocked:403,not_available:404,rate_limited:429,network_error:0};if(Object.hasOwn(known,status))return known[status];if(/^http_[1-5]\d\d$/.test(status)){const n=Number(status.slice(5));if([200,401,403,404,429].includes(n))throw bad();return n;}return null;}
function text(bytes){try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw bad();}}
function json(bytes){try{return JSON.parse(text(bytes));}catch{throw bad();}}
function lines(bytes,cap=MAX_ROWS){const s=text(bytes);if(s&& !s.endsWith('\n'))throw bad();const arr=s.split('\n');arr.pop();if(arr.length>cap||arr.some(x=>!x))throw bad();return arr.map(x=>json(Buffer.from(x)));}
function queryInfo(query,c){
 if(!c.paged){if(query!=='')throw bad();return {from:0,size:0,file:'single.json',page:'single'};}
 if(typeof query!=='string'||!/^\?from=(?:0|[1-9]\d*)&size=(?:[1-9]\d*)$/.test(query))throw bad();const p=new URLSearchParams(query.slice(1));const from=Number(p.get('from')),size=Number(p.get('size'));if(!Number.isSafeInteger(from)||!Number.isSafeInteger(size)||from<0||from>=OFFSET_WINDOW||size<1||size>1000||from+size>OFFSET_WINDOW)throw bad();return {from,size,file:String(from).padStart(6,'0')+'.json',page:query};
}
async function inspectPath(p,wantDir=false){
 const absolute=path.resolve(p),parsed=path.parse(absolute);let part=parsed.root;
 for(const name of absolute.slice(parsed.root.length).split(path.sep).filter(Boolean)){part=path.join(part,name);const st=await fs.lstat(part);if(st.isSymbolicLink())throw bad();}
 const st=await fs.lstat(absolute);if(wantDir?!st.isDirectory():!st.isFile())throw bad();return st;
}
async function analyzeInternal({runDir,controls=[],evaluate}={}){
 if(typeof runDir!=='string'||!runDir||!Array.isArray(controls)||controls.length>50||controls.some(c=>!validControl(c)))throw bad();
 if(evaluate!==undefined&&typeof evaluate!=='function')throw bad();
 const root=path.resolve(runDir), fingerprints=new Map();let total=0;
 // Only a trusted synchronous evaluator can consume these private in-memory rows;
 // ordinary analysis never returns them. They are evaluated only after rechecking
 // every retained file, so they correspond to the exact verified byte buffers.
 const captured=evaluate?new Map():null;
 async function read(rel,optional=false,again=false){
  if(typeof rel!=='string'||path.isAbsolute(rel)||rel.split(/[\\/]/).some(s=>!s||s==='.'||s==='..'))throw bad();const full=path.join(root,...rel.split('/'));
  try{const before=await inspectPath(full);if(before.size>MAX_FILE||!again&&(total+=before.size)>MAX_TOTAL)throw bad();const f=await fs.open(full,FSC.O_RDONLY|(FSC.O_NOFOLLOW??0));try{const st=await f.stat();if(!st.isFile()||st.size!==before.size||st.ino!==before.ino||st.size>MAX_FILE)throw bad();const buffer=Buffer.allocUnsafe(st.size+1);let used=0;while(used<buffer.length){const {bytesRead}=await f.read(buffer,used,buffer.length-used,used);if(!bytesRead)break;used+=bytesRead;}const after=await f.stat();if(used!==st.size||after.size!==st.size||after.mtimeMs!==st.mtimeMs||after.ctimeMs!==st.ctimeMs)throw bad();const b=buffer.subarray(0,used);if(!again)fingerprints.set(rel,{hash:hash(b),size:b.length,ino:st.ino,mtime:st.mtimeMs,ctime:st.ctimeMs});return b;}finally{await f.close();}}
  catch(e){if(optional&&e?.code==='ENOENT')return null;throw bad();}
 }
 try{
  await inspectPath(root,true);
  const run=json(await read('run.json'));if(!run||run.engine!==ENGINE||run.sourceSystem!=='jobnimbus'||run.readOnly!==true||!run.families||typeof run.families!=='object'||Array.isArray(run.families)||!['complete','incomplete','in_progress'].includes(run.state))throw bad();
  if(Object.keys(run.families).some(k=>!familyMap.has(k)))throw bad();
  const inventoryBytes=await read('inventory.json',true),inventory=inventoryBytes?json(inventoryBytes):null;
  if(inventory&&(!Array.isArray(inventory.families)||inventory.engine!==ENGINE||inventory.state!==run.state||inventory.startedAt!==run.startedAt||inventory.finishedAt!==run.finishedAt||inventory.families.length!==Object.keys(run.families).length||inventory.families.some(x=>!x||!Object.hasOwn(run.families,x.family))))throw bad();
  const manifestBytes=await read('manifest.jsonl',true),manifest=manifestBytes?lines(manifestBytes,MAX_MANIFEST):[];
  if(manifest.some(m=>!m||!familyMap.has(m.family)||m.path!==familyMap.get(m.family).path||!Number.isInteger(m.status)||m.status<0||m.status>599||typeof m.query!=='string'))throw bad();
  const groups=new Map();for(const m of manifest){const c=familyMap.get(m.family);queryInfo(m.query,c);if(!Object.hasOwn(run.families,m.family))throw bad();if(m.status!==200)continue;if(!Number.isSafeInteger(m.bytes)||m.bytes<0||m.bytes>MAX_FILE||typeof m.sha256!=='string'||!/^[0-9a-f]{64}$/.test(m.sha256))throw bad();const key=m.family+'\0'+m.query;const a=groups.get(key)??[];a.push(m);groups.set(key,a);}
  const out=[],controlOut=[];let aggregateInvalid=false;
  for(const c of CATALOG){
   const fam=run.families[c.family],cc=controls.filter(x=>x.family===c.family);
   const sums=cc.map(x=>({family:x.family,field:x.field,currency:x.currency,currencyField:x.currencyField,amountUnit:x.amountUnit,status:'unavailable',records:0,valid:0,missing:0,invalid:0,currencyMismatch:0,observedSumCents:null,_sum:0n}));
   if(!fam){out.push({family:c.family,status:'not_selected',sourceStatus:null,pages:0,records:0,reportedCount:null,uniqueIds:0,duplicateIds:0,missingIds:0,issues:[],...(c.family==='files'?{attachmentBytesIncluded:false}:{})});for(const o of sums){delete o._sum;controlOut.push(o);}continue;}
   const issues=[];let records=0,pages=0,missingIds=0,duplicateIds=0,extractorDuplicateIds=0,reportedCount=null;const ids=new Set(),extractorIds=new Set();let actual=[];
   try{
    if(fam.family!==c.family||fam.path!==c.path||!Number.isSafeInteger(fam.pages)||fam.pages<0||fam.pages>10000||!Number.isSafeInteger(fam.records)||fam.records<0||fam.records>MAX_ROWS||!(fam.reportedCount===null||Number.isSafeInteger(fam.reportedCount)&&fam.reportedCount>=0)||typeof fam.status!=='string')throw bad();
    const familyAttempts=manifest.filter(m=>m.family===c.family),failure=terminalFailure(fam.status);if(failure!==null&&(fam.httpStatus!==failure||familyAttempts.at(-1)?.status!==failure))throw bad();
    // A later failed request cannot establish that an earlier successful page
    // is the complete current extraction, even if cached pages could be reused.
    if(['complete','zero_records'].includes(fam.status)&&familyAttempts.length&&familyAttempts.at(-1).status!==200)issues.push('last_manifest_attempt_failed');
    const inv=inventory?.families.filter(x=>x?.family===c.family)??[];if(inventory&&inv.length!==1)throw bad();if(inv.length&&['status','records','reportedCount','pages','duplicateIds','uniqueIds'].some(k=>inv[0][k]!== (fam[k]??null)))throw bad();
    if(!inventory&&run.state!=='in_progress')throw bad();
    const recBytes=await read('records/'+c.family+'.jsonl');actual=lines(recBytes);records=actual.length;if(records!==fam.records)throw bad();
    const successes=[...groups.entries()].filter(([k])=>k.startsWith(c.family+'\0')).map(([k,v])=>({query:k.slice(c.family.length+1),v,info:queryInfo(k.slice(c.family.length+1),c)})).sort((a,b)=>a.info.from-b.info.from);
    for(const item of successes){if(item.v.some(e=>e.sha256!==item.v[0].sha256||e.bytes!==item.v[0].bytes))throw bad();const rawBytes=await read('pages/'+c.family+'/'+item.info.file);if(rawBytes.length!==item.v[0].bytes||hash(rawBytes)!==item.v[0].sha256)throw bad();item.rawBytes=rawBytes;}
    const selected=successes.slice(0,fam.pages);if(selected.length!==fam.pages)throw bad();if(successes.length>fam.pages)issues.push('historical_success_not_current');let next=0;const expected=[];let lastCount=null;
    for(const item of selected){if(c.paged&&item.info.from!==next)throw bad();const body=json(item.rawBytes),list=c.list===null?[body]:Array.isArray(body?.[c.list])?body[c.list]:null;if(!list||list.length>MAX_ROWS||c.paged&&list.length>item.info.size)throw bad();if(c.paged&&body.count!==undefined&&(!Number.isSafeInteger(body.count)||body.count<0))throw bad();if(c.paged&&Number.isSafeInteger(body.count)){if(lastCount!==null&&lastCount!==body.count)issues.push('source_count_changed');lastCount=body.count;}
     for(const raw of list){const sourceId=c.id?(raw?.[c.id]==null?null:String(raw[c.id])):c.family;expected.push({sourceSystem:'jobnimbus',family:c.family,sourceId,recordSha256:hash(JSON.stringify(raw)),page:item.info.page,raw});}
     pages++;next=item.info.from+item.info.size;
    }
    if(pages!==fam.pages||expected.length!==actual.length)throw bad();
    const counts=new Map();for(const row of expected){const k=hash(JSON.stringify(row));counts.set(k,(counts.get(k)??0)+1);}for(const row of actual){if(!row||row.sourceSystem!=='jobnimbus'||row.family!==c.family||typeof row.recordSha256!=='string'||row.recordSha256!==hash(JSON.stringify(row.raw)))throw bad();const k=hash(JSON.stringify(row)),n=counts.get(k)??0;if(!n)throw bad();counts.set(k,n-1);if(row.sourceId===null)missingIds++;else if(typeof row.sourceId!=='string')throw bad();else{if(extractorIds.has(row.sourceId))extractorDuplicateIds++;extractorIds.add(row.sourceId);const originalId=c.id?row.raw?.[c.id]:c.family;const validId=typeof originalId==='string'&&!!originalId.trim()||typeof originalId==='number'&&Number.isSafeInteger(originalId);if(!validId)missingIds++;else{if(ids.has(row.sourceId))duplicateIds++;ids.add(row.sourceId);}}for(const o of sums){o.records++;const raw=row.raw;if(!raw||typeof raw!=='object'||Array.isArray(raw)||!Object.hasOwn(raw,o.field)||raw[o.field]===null||raw[o.field]===''){o.missing++;continue;}if(!Object.hasOwn(raw,o.currencyField)||raw[o.currencyField]!==o.currency){o.currencyMismatch++;continue;}const v=cents(raw[o.field]);if(v===null){o.invalid++;continue;}o.valid++;o._sum+=v;}}
    if([...counts.values()].some(x=>x!==0)||extractorDuplicateIds!==fam.duplicateIds||fam.uniqueIds!==undefined&&extractorIds.size!==fam.uniqueIds)throw bad();
    reportedCount=fam.reportedCount;if(c.paged&&lastCount!==reportedCount)throw bad();if(reportedCount!==null&&records!==reportedCount&&['complete','zero_records'].includes(fam.status))throw bad();if(fam.status==='zero_records'&&records!==0)throw bad();
   }catch{issues.push('integrity_check_failed');aggregateInvalid=true;}
   const known=/^(?:complete|zero_records|in_progress|partial_offset_window|count_mismatch|unauthorized|permission_blocked|not_available|rate_limited|network_error|unexpected_shape|unparseable_response|http_[1-5]\d\d)$/;const sourceStatus=known.test(fam.status)?fam.status:null;
   let status=sourceStatus;if(!sourceStatus){status='invalid';issues.push('unknown_source_status');aggregateInvalid=true;}else if(issues.includes('integrity_check_failed'))status='invalid';else if(issues.length||missingIds||duplicateIds||run.state==='in_progress')status='incomplete';else if(['complete','zero_records'].includes(status)){if(c.paged&&reportedCount!==null&&records===reportedCount)status=status==='zero_records'?'zero_records':'verified';else status='unverified_count';}
   if(missingIds)issues.push('missing_source_ids');if(duplicateIds)issues.push('duplicate_source_ids');
   const item={family:c.family,status,sourceStatus,pages,records,reportedCount,uniqueIds:ids.size,duplicateIds,missingIds,issues,...(c.family==='files'?{attachmentBytesIncluded:false}:{})};out.push(item);
   if(captured&&(status==='verified'||status==='zero_records'))captured.set(c.family,actual);
   for(const o of sums){const trusted=status!=='invalid'&&run.state!=='in_progress';o.status=trusted&&(status==='verified'||status==='zero_records')&&o.missing===0&&o.invalid===0&&o.currencyMismatch===0&&duplicateIds===0&&missingIds===0?'complete':trusted&&o.valid?'partial':'unavailable';o.observedSumCents=trusted&&o.valid?String(o._sum):null;delete o._sum;controlOut.push(o);}
  }
  // Re-open every retained file after the analysis; reject concurrent edits.
  for(const [rel,prev] of fingerprints){const full=path.join(root,...rel.split('/'));const st=await inspectPath(full);if(st.size!==prev.size||st.ino!==prev.ino||st.mtimeMs!==prev.mtime||st.ctimeMs!==prev.ctime||hash(await read(rel,false,true))!==prev.hash)throw bad();}
  const result={engine:'jobnimbus-analysis-v1',state:aggregateInvalid?'invalid':run.state==='complete'&&out.every(x=>x.status==='verified'||x.status==='zero_records')?'verified':'incomplete',scope:'extraction_only',families:out,controls:controlOut};
  if(!evaluate)return result;
  // Identify the inspected byte set without exposing paths, rows or IDs in reports.
  // This is not a filesystem transaction or an independently verified provider snapshot.
  const inspected=[...fingerprints.entries()].map(([rel,v])=>[rel,v.hash]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  const evaluation=evaluate(result,captured,{algorithm:'sha256-json-path-hash-array-v1',sha256:hash(JSON.stringify(inspected))});
  if(evaluation&&typeof evaluation.then==='function')throw bad();
  return {analysis:result,evaluation};
 }catch{throw bad();}
}
export async function analyzeRun(options={}){return analyzeInternal({...options,evaluate:undefined});}
// Only explicitly declared field rules are accepted; caller-supplied code is never invoked.
export async function analyzeRelationships({runDir,rules}={}){
 const safeRules=validateRelationshipRules(rules);
 const result=await analyzeInternal({runDir,evaluate:(summary,records,input)=>evaluateRelationships(summary,records,safeRules,input)});
 return result.evaluation;
}
