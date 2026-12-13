import {authorizeJob} from '../documents/service.js';
import {evidenceSnapshot} from '../material-receipts/service.js';
import {verifyPrivateEvidence,sha} from '../claims/amendment-base.js';
import {bad,cents,conflict,date,exact,field,id,plus,txDay,wording,type Rule,type Env,type V} from './model.js';
export async function documentPin(env:Env,v:V){
  exact(v,['jobId','documentId','versionId','sha256']);const p={jobId:id(v.jobId),documentId:id(v.documentId),versionId:id(v.versionId),sha256:v.sha256};
  await authorizeJob(env.c,env.ctx,p.jobId,'documents:read');
  const doc=await evidenceSnapshot(env.c,p.jobId,p,true);
  if(!sha(p.sha256)||!doc||doc.sha256!==p.sha256)return conflict('Select the clean current version of the opening evidence.');
  return p;
}
export async function retainedOpening(env:Env){const proof=env.history[0]?.data.evidence;
  if(proof){await authorizeJob(env.c,env.ctx,proof.jobId,'documents:read');await verifyPrivateEvidence(env.c,proof.jobId,{...proof,kind:'job_document'},false);}}
export const actions:Rule[]=[{phase:'P9A',action:'propose_opening',title:'Propose opening cash',creates:true,
 fields:[field('title','Plan name','text'),field('startOn','First Monday','date'),field('observedOn','Opening observation date','date'),field('openingCents','Opening cash','cents'),
 field('accountReference','Cash account reference','text'),field('evidenceKind','Opening evidence','select',['private_document','new_company_zero']),field('evidence','Statement evidence','document'),field('reason','Signed declaration','textarea')],
 async execute(env,d){const startOn=date(d.startOn),observedOn=date(d.observedOn),openingCents=cents(d.openingCents,true);
   if(new Date(startOn+'T00:00:00Z').getUTCDay()!==1||plus(startOn,-1)!==observedOn||observedOn>txDay())return bad('Start on a Monday after the observed Sunday closing balance. The observation must already have occurred in Texas.');
   const title=wording(d.title,160,'a plan name'),accountReference=wording(d.accountReference,160,'a cash account reference'),reason=wording(d.reason,1500,'a signed declaration');
   let evidence=null;if(d.evidenceKind==='private_document')evidence=await documentPin(env,d.evidence);
   else if(d.evidenceKind!=='new_company_zero'||d.evidence!==null||openingCents!=='0')return bad('A new-company zero declaration must have an opening amount of zero. Choose a private statement for other balances.');
   return {data:{title,startOn,observedOn,openingCents,accountReference,evidenceKind:d.evidenceKind,evidence,reason},result:{title,startOn,observedOn,status:'pending'}};}
},{phase:'P9A',action:'approve_opening',title:'Approve opening cash',review:true,fields:[field('reason','Review note','textarea')],async execute(env,d){
  const orig=env.history[0]!;if(env.history.length!==1||orig.action!=='propose_opening')return conflict('The opening is already reviewed.');
  if(orig.actor===env.ctx.subject)return conflict('A different controller must independently approve the opening evidence.');
  if(orig.data.evidence)await documentPin(env,orig.data.evidence);
  return {data:{reason:wording(d.reason,1500,'a review note')},result:{status:'active',openingCents:orig.data.openingCents,observation:{id:orig.id,revision:orig.revision,sha256:orig.sha256}}};}}];
