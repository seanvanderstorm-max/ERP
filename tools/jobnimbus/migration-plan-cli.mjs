// Private, offline relationship planning: no network, account access or import.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {constants as FSC} from 'node:fs';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {planRelationships} from './migration-plan.mjs';

const projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const LIMIT=16*1024*1024;
const simple=name=>typeof name==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,59}\.json$/.test(name);
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
// JSON.parse accepts duplicate object keys. Detect them after syntax validation,
// comparing decoded keys so escaped and literal spellings cannot hide ambiguity.
export function parseUniqueJson(text){
 const parsed=JSON.parse(text);let i=0;
 const ws=()=>{while(/[\x20\x09\x0a\x0d]/.test(text[i]??'')&&i<text.length)i++;};
 const string=()=>{const start=i++;while(i<text.length){if(text[i]==='\\'){i+=2;continue;}if(text[i++]==='"')return JSON.parse(text.slice(start,i));}throw Error('INVALID_INPUT');};
 function value(depth){if(depth>64)throw Error('INPUT_TOO_DEEP');ws();
  if(text[i]==='{'){i++;const keys=new Set();ws();if(text[i]==='}'){i++;return;}for(;;){ws();const key=string();if(keys.has(key))throw Error('DUPLICATE_KEY');keys.add(key);ws();i++;value(depth+1);ws();if(text[i++]==='}')return;}}
  if(text[i]==='['){i++;ws();if(text[i]===']'){i++;return;}for(;;){value(depth+1);ws();if(text[i++]===']')return;}}
  if(text[i]==='"'){string();return;}while(i<text.length&&!/[\x20\x09\x0a\x0d,\]}]/.test(text[i]))i++;
 }
 value(0);return parsed;
}
async function dir(parent,name,create=false){
 const p=path.join(parent,name);if(create){try{await fs.mkdir(p,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}}
 const st=await fs.lstat(p);if(!st.isDirectory()||st.isSymbolicLink()||path.dirname(await fs.realpath(p))!==await fs.realpath(parent))throw Error('UNSAFE_DIRECTORY');return p;
}
async function anchor(p){const stat=await fs.lstat(p,{bigint:true});if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('UNSAFE_DIRECTORY');return {path:p,stat,real:await fs.realpath(p)};}
async function verifyAnchors(anchors){for(const a of anchors){const s=await fs.lstat(a.path,{bigint:true});if(!s.isDirectory()||s.isSymbolicLink()||s.dev!==a.stat.dev||s.ino!==a.stat.ino||await fs.realpath(a.path)!==a.real)throw Error('CHANGED_DIRECTORY');}}
async function readSafe(parent,name){
 const p=path.join(parent,name),first=await fs.lstat(p,{bigint:true});
 if(!first.isFile()||first.isSymbolicLink()||first.size>BigInt(LIMIT)||path.dirname(await fs.realpath(p))!==await fs.realpath(parent))throw Error('UNSAFE_FILE');
 const h=await fs.open(p,FSC.O_RDONLY|(FSC.O_NOFOLLOW??0));
 try{
  const before=await h.stat({bigint:true});if(!before.isFile()||!same(first,before))throw Error('UNSAFE_FILE');
  const data=Buffer.alloc(Number(before.size)+1);let n=0;while(n<data.length){const part=await h.read(data,n,data.length-n,null);if(!part.bytesRead)break;n+=part.bytesRead;}
  const after=await h.stat({bigint:true}),current=await fs.lstat(p,{bigint:true});
  if(n!==Number(before.size)||!same(before,after)||!same(before,current)||current.isSymbolicLink())throw Error('CHANGED_FILE');
  return {bytes:data.subarray(0,n),metadata:before};
 }finally{await h.close();}
}
export async function runMigrationPlan({args,root=projectRoot,write=s=>stdout.write(s),readLine,clock=()=>new Date(),createId=()=>randomUUID()}={}){
 let name,interactive=false;
 for(let i=0;i<args.length;i++){
  if(args[i]==='--input'&&name===undefined&&i+1<args.length)name=args[++i];
  else if(args[i]==='--interactive'&&!interactive)interactive=true;
  else throw Error('INVALID_ARGUMENTS');
 }
 if(interactive&&name!==undefined)throw Error('INVALID_ARGUMENTS');
 if(interactive){if(readLine)name=await readLine('Enter the private JSON input filename: ');else{const rl=createInterface({input:stdin,output:stdout});try{name=await rl.question('Enter the private JSON input filename: ');}finally{rl.close();}}}
 if(!simple(name))throw Error('INVALID_ARGUMENTS');
 const privateDir=await dir(root,'.private'),base=await dir(privateDir,'jobnimbus'),controls=await dir(base,'controls');
 const anchors=await Promise.all([root,privateDir,base,controls].map(anchor));await verifyAnchors(anchors);
 const first=await readSafe(controls,name);let input;
 try{input=parseUniqueJson(new TextDecoder('utf-8',{fatal:true}).decode(first.bytes));}catch{throw Error('INVALID_INPUT');}
 const plan=planRelationships(input),now=clock().toISOString(),report={format:'roofus-jobnimbus-relationship-review-v1',inputSha256:hash(first.bytes),createdAt:now,plan};
 const bytes=Buffer.from(JSON.stringify(report,null,2)+'\n','utf8');if(bytes.length>LIMIT)throw Error('OVERSIZED_REPORT');
 await verifyAnchors(anchors);const last=await readSafe(controls,name);
 if(!same(first.metadata,last.metadata)||hash(first.bytes)!==hash(last.bytes))throw Error('CHANGED_INPUT');
 const reports=await dir(base,'reports',true),reportAnchor=await anchor(reports),stamp=now.replace(/[:.]/g,'-'),id=createId();
 if(!/^[0-9TZ-]{1,80}$/.test(stamp)||typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw Error('INVALID_REPORT_ID');
 await verifyAnchors([...anchors,reportAnchor]);
 const dest=path.join(reports,`migration-review-${stamp}-${id}.json`);
 const output=await fs.open(dest,FSC.O_WRONLY|FSC.O_CREAT|FSC.O_EXCL|(FSC.O_NOFOLLOW??0),0o600);
 const verifyOutput=async()=>{const [opened,current]=await Promise.all([output.stat({bigint:true}),fs.lstat(dest,{bigint:true})]);if(!opened.isFile()||!current.isFile()||current.isSymbolicLink()||!same(opened,current)||path.dirname(await fs.realpath(dest))!==reportAnchor.real)throw Error('CHANGED_OUTPUT');};
 try{await verifyAnchors([...anchors,reportAnchor]);await verifyOutput();
  try{await output.writeFile(bytes);await verifyAnchors([...anchors,reportAnchor]);await verifyOutput();}catch(e){await output.truncate(0);throw e;}
 }finally{await output.close();}
 const issueRows=[...plan.customers,...plan.properties,...plan.jobs].filter(row=>row.issues.length>0).length;
 write(`Relationship review completed: ${plan.status}. Customers: ${plan.customers.length}; properties: ${plan.properties.length}; jobs: ${plan.jobs.length}; rows with issues: ${issueRows}; global issues: ${plan.globalIssues.length}.\n`);
 write('A sensitive report was saved in .private/jobnimbus/reports. Report file: '+path.basename(dest)+'\nNothing was imported or sent to JobNimbus.\n');
 return {status:'written',reportFile:dest};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await runMigrationPlan({args:process.argv.slice(2)});}catch{console.error('Relationship review could not complete. Check the private input, format, size and permissions. No source data was changed.');process.exitCode=1;}
}
