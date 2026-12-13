// Local-only analysis of relationships in an existing authorized saved export.
// This tool does not contact JobNimbus, modify the export, import, or post data.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {constants as FSC} from 'node:fs';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {analyzeRelationships} from './analyzer.mjs';

const projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const runPattern=/^[0-9TZ-]{1,80}$/;
const rulePattern=/^[A-Za-z0-9][A-Za-z0-9_-]{0,59}\.json$/;
async function directory(parent,name,create=false){
 const p=path.join(parent,name);
 if(create){try{await fs.mkdir(p,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}}
 const s=await fs.lstat(p);if(!s.isDirectory()||s.isSymbolicLink())throw Error('UNSAFE_DIRECTORY');
 const [base,resolved]=await Promise.all([fs.realpath(parent),fs.realpath(p)]);
 if(path.dirname(resolved)!==base)throw Error('UNSAFE_DIRECTORY');return p;
}
async function readRules(dir,name){
 if(!rulePattern.test(name))throw Error('INVALID_RULES');
 const p=path.join(dir,name),first=await fs.lstat(p,{bigint:true});
 if(!first.isFile()||first.isSymbolicLink()||first.size>65536n)throw Error('INVALID_RULES');
 if(path.dirname(await fs.realpath(p))!==await fs.realpath(dir))throw Error('INVALID_RULES');
 const handle=await fs.open(p,FSC.O_RDONLY|(FSC.O_NOFOLLOW??0));
 try{
  const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
  const before=await handle.stat({bigint:true});if(!before.isFile()||!same(before,first))throw Error('INVALID_RULES');
  const bytes=Buffer.alloc(Number(before.size)+1);let n=0;
  while(n<bytes.length){const x=await handle.read(bytes,n,bytes.length-n,null);if(!x.bytesRead)break;n+=x.bytesRead;}
  const after=await handle.stat({bigint:true}),current=await fs.lstat(p,{bigint:true});
  if(n!==Number(before.size)||!same(before,after)||!same(before,current)||current.isSymbolicLink())throw Error('INVALID_RULES');
  const decoded=new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,n));return JSON.parse(decoded);
 }finally{await handle.close();}
}

export async function runRelationshipCli({args,root=projectRoot,write=s=>stdout.write(s),readLine,createId=()=>randomUUID(),clock=()=>new Date()}={}){
 let runId,rulesName,interactive=false;
 for(let i=0;i<args.length;i++){
  if(args[i]==='--run'&&runId===undefined&&i+1<args.length)runId=args[++i];
  else if(args[i]==='--rules'&&rulesName===undefined&&i+1<args.length)rulesName=args[++i];
  else if(args[i]==='--interactive'&&!interactive)interactive=true;
  else throw Error('INVALID_ARGUMENTS');
 }
 if(interactive&&(runId!==undefined||rulesName!==undefined))throw Error('INVALID_ARGUMENTS');
 const privateDir=await directory(root,'.private'),base=await directory(privateDir,'jobnimbus'),runs=await directory(base,'runs'),controls=await directory(base,'controls');
 if(interactive){
  const names=(await fs.readdir(runs,{withFileTypes:true})).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&runPattern.test(e.name)).map(e=>e.name).sort().reverse();
  if(!names.length){write('No extracted runs found. Run Extract JobNimbus first.\n');return {status:'no_runs'};}
  write('Available extraction run IDs:\n'+names.map(n=>'  '+n).join('\n')+'\n');
  if(readLine){runId=await readLine('Enter a run ID: ');rulesName=await readLine('Enter the private relationship rules filename: ');}
  else{
   const rl=createInterface({input:stdin,crlfDelay:Infinity});const input=rl[Symbol.asyncIterator]();
   try{write('Enter a run ID: ');const first=await input.next();if(first.done)throw Error('INPUT_ENDED');runId=first.value;
    write('Enter the private relationship rules filename: ');const second=await input.next();if(second.done)throw Error('INPUT_ENDED');rulesName=second.value;
   }finally{rl.close();}
  }
 }
 if(typeof runId!=='string'||!runPattern.test(runId)||typeof rulesName!=='string'||!rulePattern.test(rulesName))throw Error('INVALID_ARGUMENTS');
 const runDir=await directory(runs,runId),rules=await readRules(controls,rulesName);
 const report=await analyzeRelationships({runDir,rules}),reports=await directory(base,'reports',true);
 const stamp=clock().toISOString().replace(/[:.]/g,'-'),unique=createId();
 if(typeof unique!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(unique))throw Error('INVALID_REPORT_ID');
 const dest=path.join(reports,`${runId}-relationships-${stamp}-${unique}.json`);
 await fs.writeFile(dest,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
 write('Relationship analysis complete. A private aggregate report was saved in .private/jobnimbus/reports.\n');
 write('Report file: '+path.basename(dest)+'\nNo data was imported or sent to JobNimbus.\n');
 return {status:'written',reportFile:dest,report};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await runRelationshipCli({args:process.argv.slice(2)});}
 catch{console.error('Relationship analysis could not complete. Check the run, private rules file, export integrity and permissions; no source data was changed.');process.exitCode=1;}
}
