// Local-only analysis of an existing, authorized JobNimbus extraction.
// Never reads a key, contacts the network, modifies the extraction, or imports records.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {constants as fsConstants} from 'node:fs';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {analyzeRun} from './analyzer.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const projectRoot=path.resolve(here,'..','..');
const runPattern=/^[0-9TZ-]{1,80}$/;
const controlsPattern=/^[A-Za-z0-9][A-Za-z0-9_-]{0,59}\.json$/;

async function directory(parent,name,create=false){
 const p=path.join(parent,name);
 if(create){try{await fs.mkdir(p,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}}
 const s=await fs.lstat(p);if(!s.isDirectory()||s.isSymbolicLink())throw Error('UNSAFE_DIRECTORY');
 const [base,resolved]=await Promise.all([fs.realpath(parent),fs.realpath(p)]);
 if(path.dirname(resolved)!==base)throw Error('UNSAFE_DIRECTORY');return p;
}
async function privateDirs(root,{reports=false,controls=false}={}){
 const a=await directory(root,'.private'),b=await directory(a,'jobnimbus');
 const runs=await directory(b,'runs');
 const out={base:b,runs};if(reports)out.reports=await directory(b,'reports',true);if(controls)out.controls=await directory(b,'controls');return out;
}
async function readControls(dir,name){
 if(!controlsPattern.test(name))throw Error('INVALID_CONTROLS');
 const p=path.join(dir,name),s=await fs.lstat(p,{bigint:true});if(!s.isFile()||s.isSymbolicLink()||s.size>65536n)throw Error('INVALID_CONTROLS');
 const resolved=await fs.realpath(p),base=await fs.realpath(dir);if(path.dirname(resolved)!==base)throw Error('INVALID_CONTROLS');
 const h=await fs.open(p,fsConstants.O_RDONLY|(fsConstants.O_NOFOLLOW??0));
 try{
  const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
  const before=await h.stat({bigint:true});if(!before.isFile()||!same(before,s))throw Error('INVALID_CONTROLS');
  const bytes=Buffer.alloc(Number(before.size)+1);let n=0;while(n<bytes.length){const part=await h.read(bytes,n,bytes.length-n,null);if(!part.bytesRead)break;n+=part.bytesRead;}
  const after=await h.stat({bigint:true}),current=await fs.lstat(p,{bigint:true});
  if(n!==Number(before.size)||!same(before,after)||!same(before,current)||current.isSymbolicLink())throw Error('INVALID_CONTROLS');
  return JSON.parse(bytes.subarray(0,n).toString('utf8'));
 }finally{await h.close();}
}
export async function runCli({args,root=projectRoot,write=s=>stdout.write(s),readLine,createId=()=>randomUUID(),clock=()=>new Date()}={}){
 let runId,controlsName,interactive=false;
 for(let i=0;i<args.length;i++){
  if(args[i]==='--run'&&runId===undefined&&i+1<args.length)runId=args[++i];
  else if(args[i]==='--controls'&&controlsName===undefined&&i+1<args.length)controlsName=args[++i];
  else if(args[i]==='--interactive'&&!interactive)interactive=true;
  else throw Error('INVALID_ARGUMENTS');
 }
 if(interactive&&runId!==undefined)throw Error('INVALID_ARGUMENTS');
 if(controlsName!==undefined&&!controlsPattern.test(controlsName))throw Error('INVALID_CONTROLS');
 const dirs=await privateDirs(root,{controls:controlsName!==undefined});
 if(interactive){
  const names=(await fs.readdir(dirs.runs,{withFileTypes:true})).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&runPattern.test(e.name)).map(e=>e.name).sort().reverse();
  if(!names.length){write('No extracted runs found. Run Extract JobNimbus first.\n');return {status:'no_runs'};}
  write('Available extraction run IDs:\n'+names.map(n=>'  '+n).join('\n')+'\n');
  if(!readLine){const rl=createInterface({input:stdin,output:stdout});try{runId=await rl.question('Enter a run ID: ');}finally{rl.close();}}
  else runId=await readLine('Enter a run ID: ');
 }
 if(typeof runId!=='string'||!runPattern.test(runId))throw Error('INVALID_RUN_ID');
 const runDir=await directory(dirs.runs,runId);
 const controls=controlsName===undefined?[]:await readControls(dirs.controls,controlsName);
 const report=await analyzeRun({runDir,controls});
 const reports=await directory(dirs.base,'reports',true);
 const stamp=clock().toISOString().replace(/[:.]/g,'-');
 const destination=path.join(reports,`${runId}-${stamp}-${createId()}.json`);
 await fs.writeFile(destination,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
 write('Analysis complete. A private report was saved in .private/jobnimbus/reports.\n');
 write('Report file: '+path.basename(destination)+'\n');
 write('The report is an assessment of saved export data; nothing was imported or sent to JobNimbus.\n');
 return {status:'written',reportFile:destination,report};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await runCli({args:process.argv.slice(2)});}
 catch{console.error('Analysis could not complete. Check the run ID, private controls file, export integrity and permissions; no source data was changed.');process.exitCode=1;}
}
