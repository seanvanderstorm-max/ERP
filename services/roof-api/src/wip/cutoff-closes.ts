import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,headPin,id,sha,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {closeCandidate,closeProofVisible,currentCloseProof,historicalCloseProof,type CloseProof} from './close-evidence.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {accountingCutoff} from './policy-assignments.js';
import {signedJobAccess} from './signed-job-base.js';

export const closeTable='roof_ops.wip_cutoff_close_event';
export const closePin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/positions/'+e.cutoff+'/close/revisions/'+e.revision});
function input(p:V):V{
  const h=headPin(p),keys=['action','expectedRevision','expectedSha256','reason'],reason=sourceParagraph(p.reason,1000,'the close, correction or review basis');
  if(p.action==='prepare_close'){exact(p,[...keys,'candidateSha256']);if(!sha(p.candidateSha256))return bad('Select the complete cutoff snapshot.');return {action:p.action,...h,candidateSha256:p.candidateSha256,reason};}
  const review=['review_close','review_reopen'].includes(p.action);
  exact(p,[...keys,'targetId','targetSha256',...(review?['decision']:[])]);
  if(!review&&p.action!=='request_reopen'||!sha(p.targetSha256)||review&&!['accept','return'].includes(p.decision))return bad('Select the exact close or reopening request and a supported decision.');
  return {action:p.action,...h,targetId:id(p.targetId),targetSha256:p.targetSha256,...(review?{decision:p.decision}:{}),reason};
}
export type CloseReceipt={event:V;proof:CloseProof;requestKey:string;requestSha256:string};
export const closeVisible=(now:RequestContext,r:CloseReceipt)=>closeProofVisible(now,r.proof);
export function closeState(rows:CloseReceipt[]){
  const last=rows.at(-1),frozen=rows.filter(r=>r.event.action==='review_close'&&r.event.decision==='accept').at(-1),reopen=rows.filter(r=>r.event.action==='review_reopen'&&r.event.decision==='accept').at(-1);
  const reopened=!!reopen&&reopen.event.revision>(frozen?.event.revision??0),pending=last&&['prepare_close','request_reopen'].includes(last.event.action)?last:undefined;
  const status=pending?(pending.event.action==='prepare_close'?'close_pending':'reopen_pending'):reopened?'reopened':frozen?'frozen':'open';
  return {last,frozen,reopen:reopened?reopen:undefined,pending,status};
}
export async function closeHistory(c:PoolClient,job:V,cutoff:string,through?:number){
  const {rows}=await c.query('SELECT *,cutoff::text AS day FROM '+closeTable+' WHERE job_id=$1 AND cutoff=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null]);
  const out:CloseReceipt[]=[],proofs=new Map<string,CloseProof>();
  for(const r of rows){
    const e=r.event,prior=closeState(out),last=prior.last?.event;
    if(!e||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||e.customerId!==job.customerId||r.customer_id!==job.customerId||e.cutoff!==cutoff||r.day!==cutoff||
      e.revision!==r.revision||e.revision!==(last?.revision??0)+1||e.previousSha256!==r.previous_sha256||e.previousSha256!==(last?.sha256??null)||e.actor!==r.actor||
      e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||e.candidate.position.revision!==r.position_revision||e.candidate.position.sha256!==r.position_sha256||
      proposalHash(e.priorClose)!==proposalHash(prior.frozen?closePin(prior.frozen.event):null)||proposalHash(e.reopen)!==proposalHash(prior.reopen?closePin(prior.reopen.event):null))return workpaperCorrupt();
    let proof=proofs.get(e.candidate.sha256);if(!proof){proof=await historicalCloseProof(c,job,cutoff,e.candidate);proofs.set(e.candidate.sha256,proof);}
    if(proposalHash(closeCandidate(proof))!==proposalHash(e.candidate))return workpaperCorrupt();
    const head={action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,reason:e.reason};let cmd:V;
    if(e.action==='prepare_close'){
      if(!['open','reopened'].includes(prior.status)||e.target!==null||e.decision!==null||prior.frozen?.event.candidate.sha256===e.candidate.sha256)return workpaperCorrupt();
      cmd=input({...head,candidateSha256:e.candidate.sha256});
    }else{
      const t=e.action==='request_reopen'?prior.frozen?.event:prior.pending?.event,required=e.action==='request_reopen'?'frozen':e.action==='review_close'?'close_pending':'reopen_pending';
      if(!t||prior.status!==required||t.candidate.sha256!==e.candidate.sha256||proposalHash(closePin(t))!==proposalHash(e.target)||
        (e.action==='request_reopen'?e.decision!==null:e.actor===t.actor))return workpaperCorrupt();
      cmd=input({...head,targetId:t.id,targetSha256:t.sha256,...(e.action==='request_reopen'?{}:{decision:e.decision})});
    }
    if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256)return workpaperCorrupt();
    out.push({event:{...e,sha256:r.event_sha256},proof,requestKey:r.request_key,requestSha256:r.request_sha256});
  }return out;
}
export async function effectiveFrozenPosition(c:PoolClient,job:V,cutoff:string){
  return closeState(await closeHistory(c,job,cutoff)).frozen?.proof.rollforward.closing;
}
export async function closePreservation(c:PoolClient,now:RequestContext){
  if(!['jobs:read','contracts:read','finance:read'].every(g=>now.grants.includes(g)))return [];
  const list=(await c.query('SELECT DISTINCT x.job_id,x.cutoff::text AS day,j.branch_id,j.customer_id FROM '+closeTable+' x JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id)=(x.tenant_id,x.entity_id,x.job_id,x.branch_id,x.customer_id) WHERE x.branch_id=ANY($1::uuid[]) ORDER BY job_id,day',[now.branchIds])).rows;
  const out:V[]=[];for(const j of list)for(const r of await closeHistory(c,{id:j.job_id,branchId:j.branch_id,customerId:j.customer_id},j.day))out.push(closeVisible(now,r)?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:
    {id:r.event.id,jobId:j.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});return out;
}
export function registerCutoffCloses(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const Z='/v1/jobs/:jobId/wip-workpaper/positions/:cutoff/close',opts={preHandler:guard};
  for(const suffix of ['','/revisions/:revision'])app.get(Z+suffix,opts,async(req,reply)=>{
    const p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),rev=p.revision===undefined?undefined:workpaperRevision(p.revision),ctx=context(req);exact(req.query as V,[]);
    const s=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const v=closeState(await closeHistory(c,job,cutoff,rev)),visible=(r:CloseReceipt|undefined)=>r&&closeVisible(now,r)?r.event:null;
      if(rev!==undefined){if(v.last?.event.revision!==rev)return workpaperMissing();return visible(v.last)?{event:v.last.event}:{event:null,restricted:true};}
      const current=await currentCloseProof(c,now,job,cutoff),candidate=current.proof?closeCandidate(current.proof):null,active=job.state!=='archived',write=active&&now.grants.includes('finance:write');
      const canReview=!!visible(v.pending)&&active&&v.pending!.event.actor!==now.subject&&now.grants.includes('finance:review');
      return {jobId,cutoff,revision:v.last?.event.revision??0,sha256:v.last?.event.sha256??null,status:v.status,state:current.state,candidate,latest:visible(v.last),latestRestricted:!!v.last&&!visible(v.last),
        frozen:visible(v.frozen),pending:visible(v.pending),canPrepare:!!candidate&&write&&['open','reopened'].includes(v.status)&&(!v.frozen||!!visible(v.frozen)&&v.frozen.event.candidate.sha256!==candidate.sha256),
        canReview,canAccept:canReview&&(v.status==='reopen_pending'||v.pending?.event.candidate.sha256===candidate?.sha256),canRequestReopen:write&&v.status==='frozen'&&!!visible(v.frozen),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(s);
  });
  app.post(Z,opts,async(req,reply)=>{
    exact(req.query as V,[]);const p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),ctx=context(req),cmd=input(req.body as V),key=requestKey(req),hash=proposalHash({jobId,cutoff,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,cmd.action.startsWith('review_')?'finance:review':'finance:write',job.branchId);
      const h=await closeHistory(c,job,cutoff),v=closeState(h),last=v.last?.event,old=(await c.query('SELECT id,request_sha256 FROM '+closeTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(old){if(old.request_sha256!==hash)return workpaperConflict('This request key belongs to another close or reopening.');const r=h.find(i=>i.event.id===old.id)??workpaperCorrupt();return closeVisible(now,r)?{event:r.event,replayed:true}:{event:null,restricted:true,replayed:true};}
      if(job.state==='archived'||cmd.expectedRevision!==(last?.revision??0)||cmd.expectedSha256!==(last?.sha256??null))return workpaperConflict('Refresh this active cutoff and its latest close state.');
      let candidate:V,target=null,decision=null;
      if(cmd.action==='prepare_close'){
        if(!['open','reopened'].includes(v.status)||v.frozen&&!closeVisible(now,v.frozen))return workpaperConflict('An independently approved reopening is required to replace a frozen cutoff.');
        const c0=await currentCloseProof(c,now,job,cutoff);if(!c0.proof)return workpaperConflict('Reconcile the current accepted workpaper and required source evidence before closing.');
        candidate=closeCandidate(c0.proof);if(candidate.sha256!==cmd.candidateSha256||v.frozen?.event.candidate.sha256===candidate.sha256)return workpaperConflict('Choose the current corrected evidence for this close.');
      }else{
        const t=cmd.action==='request_reopen'?v.frozen:v.pending,required=cmd.action==='request_reopen'?'frozen':cmd.action==='review_close'?'close_pending':'reopen_pending';
        if(v.status!==required||!t||!closeVisible(now,t)||cmd.targetId!==t.event.id||cmd.targetSha256!==t.event.sha256||cmd.action.startsWith('review_')&&t.event.actor===now.subject)
          return workpaperConflict('Select the exact cutoff action and obtain an independent review.');
        candidate=t.event.candidate;target=closePin(t.event);decision=cmd.decision??null;
        if(cmd.action==='review_close'&&decision==='accept'){
          const current=await currentCloseProof(c,now,job,cutoff);if(!current.proof||closeCandidate(current.proof).sha256!==candidate.sha256)return workpaperConflict('The pending close sources changed. Return it and prepare the corrected evidence.');
        }
      }
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,
        createdAt:new Date().toISOString(),action:cmd.action,reason:cmd.reason,decision,target,priorClose:v.frozen?closePin(v.frozen.event):null,reopen:v.reopen?closePin(v.reopen.event):null,candidate,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+closeTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,position_revision,position_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',
        [now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,last?.revision??null,e.previousSha256,now.subject,candidate.position.revision,candidate.position.sha256,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
