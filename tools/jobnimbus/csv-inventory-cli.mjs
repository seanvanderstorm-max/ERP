// Offline private report inventory. No account access, import or financial effects.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {constants as FSC} from 'node:fs';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {assessCsv} from './csv-inventory.mjs';

const projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const simple=(name,extension)=>typeof name==='string'&&name.length<=120&&/^[A-Za-z0-9][A-Za-z0-9 _().-]*$/.test(name)&&!name.includes('..')&&name===name.trim()&&name.toLowerCase().endsWith(extension);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
async function dir(parent,name,create=false){
 const p=path.join(parent,name);if(create){try{await fs.mkdir(p,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}}
 const st=await fs.lstat(p);if(!st.isDirectory()||st.isSymbolicLink()||path.dirname(await fs.realpath(p))!==await fs.realpath(parent))throw Error('UNSAFE_DIRECTORY');return p;
}
async function anchor(p){const stat=await fs.lstat(p,{bigint:true});if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('UNSAFE_DIRECTORY');return {path:p,stat,real:await fs.realpath(p)};}
async function verifyAnchors(anchors){for(const old of anchors){const current=await fs.lstat(old.path,{bigint:true});if(!current.isDirectory()||current.isSymbolicLink()||current.dev!==old.stat.dev||current.ino!==old.stat.ino||await fs.realpath(old.path)!==old.real)throw Error('CHANGED_DIRECTORY');}}
async function readSafe(parent,name,limit){
 const p=path.join(parent,name),first=await fs.lstat(p,{bigint:true});if(!first.isFile()||first.isSymbolicLink()||first.size>BigInt(limit)||path.dirname(await fs.realpath(p))!==await fs.realpath(parent))throw Error('UNSAFE_FILE');
 const handle=await fs.open(p,FSC.O_RDONLY|(FSC.O_NOFOLLOW??0));
 try{const before=await handle.stat({bigint:true});if(!before.isFile()||!same(first,before))throw Error('UNSAFE_FILE');
  const data=Buffer.alloc(Number(before.size)+1);let n=0;while(n<data.length){const r=await handle.read(data,n,data.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}
  const after=await handle.stat({bigint:true}),current=await fs.lstat(p,{bigint:true});if(n!==Number(before.size)||!same(before,after)||!same(before,current)||current.isSymbolicLink())throw Error('CHANGED_FILE');
  return {bytes:data.subarray(0,n),metadata:before};
 }finally{await handle.close();}
}
export async function runCsvInventory({args,root=projectRoot,write=s=>stdout.write(s),readLine,clock=()=>new Date(),createId=()=>randomUUID()}={}){
 let csv,settings,interactive=false;
 for(let i=0;i<args.length;i++){
  if(args[i]==='--csv'&&csv===undefined&&i+1<args.length)csv=args[++i];
  else if(args[i]==='--settings'&&settings===undefined&&i+1<args.length)settings=args[++i];
  else if(args[i]==='--interactive'&&!interactive)interactive=true;
  else throw Error('INVALID_ARGUMENTS');
 }
 if(interactive&&(csv!==undefined||settings!==undefined))throw Error('INVALID_ARGUMENTS');
 const privateDir=await dir(root,'.private'),base=await dir(privateDir,'jobnimbus'),sourceDir=await dir(base,'csv-source'),controls=await dir(base,'controls');
 const anchors=await Promise.all([root,privateDir,base,sourceDir,controls].map(anchor));
 if(interactive){
  if(readLine){csv=await readLine('Enter the CSV filename: ');settings=await readLine('Enter the private settings filename: ');}
  else{const rl=createInterface({input:stdin,output:stdout});try{const lines=rl[Symbol.asyncIterator]();stdout.write('Enter the CSV filename: ');csv=(await lines.next()).value;stdout.write('Enter the private settings filename: ');settings=(await lines.next()).value;}finally{rl.close();}}
 }
 if(!simple(csv,'.csv')||!simple(settings,'.json'))throw Error('INVALID_ARGUMENTS');
 await verifyAnchors(anchors);
 const first=await readSafe(sourceDir,csv,16*1024*1024),config=await readSafe(controls,settings,65536);
 let rules;try{rules=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(config.bytes));}catch{throw Error('INVALID_SETTINGS');}
 const report=assessCsv(first.bytes,rules);
 await verifyAnchors(anchors);
 const [last,lastRules]=await Promise.all([readSafe(sourceDir,csv,16*1024*1024),readSafe(controls,settings,65536)]);
 if(!same(first.metadata,last.metadata)||digest(first.bytes)!==digest(last.bytes)||!same(config.metadata,lastRules.metadata)||digest(config.bytes)!==digest(lastRules.bytes))throw Error('CHANGED_INPUT');
 await verifyAnchors(anchors);
 const reports=await dir(base,'reports',true),reportAnchor=await anchor(reports),unique=createId(),stamp=clock().toISOString().replace(/[:.]/g,'-');
 if(typeof unique!=='string'||!/^[A-Za-z0-9-]{1,80}$/.test(unique)||!/^[0-9TZ-]{1,80}$/.test(stamp))throw Error('INVALID_REPORT_ID');
 await verifyAnchors([...anchors,reportAnchor]);
 const dest=path.join(reports,`csv-inventory-${stamp}-${unique}.json`);
 // Pin the newly created file handle before writing any report contents. A
 // later path swap cannot redirect the bytes to a replacement report folder.
 const output=await fs.open(dest,FSC.O_WRONLY|FSC.O_CREAT|FSC.O_EXCL|(FSC.O_NOFOLLOW??0),0o600);
 const verifyOutput=async()=>{
  const [opened,current]=await Promise.all([output.stat({bigint:true}),fs.lstat(dest,{bigint:true})]);
  if(!opened.isFile()||!current.isFile()||current.isSymbolicLink()||!same(opened,current)||path.dirname(await fs.realpath(dest))!==reportAnchor.real)throw Error('CHANGED_OUTPUT');
 };
 try{await verifyAnchors([...anchors,reportAnchor]);await verifyOutput();
  await output.writeFile(JSON.stringify(report,null,2)+'\n');
  try{await verifyAnchors([...anchors,reportAnchor]);await verifyOutput();}catch(e){await output.truncate(0);throw e;}
 }finally{await output.close();}
 write('CSV inventory complete. A private aggregate report was saved in .private/jobnimbus/reports.\nNo data was imported or sent to JobNimbus.\n');
 return {status:'written',reportFile:dest,report};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await runCsvInventory({args:process.argv.slice(2)});}catch{console.error('CSV inventory could not complete. Check the private input, settings, format and permissions. No source data was changed.');process.exitCode=1;}
}
