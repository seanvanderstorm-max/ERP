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
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {accountingCutoff} from './policy-assignments.js';
import {currentPositionCandidate,historicalPositionProof,positionProofVisible,type PositionProof} from './position-evidence.js';
import {signedJobAccess} from './signed-job-base.js';

export const positionTable='roof_ops.wip_contract_position_event';
export const positionPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/positions/'+e.cutoff+'/revisions/'+e.revision});
function input(p:V):V{
  const h=headPin(p),keys=['action','expectedRevision','expectedSha256','reason'],reason=sourceParagraph(p.reason,1000,'the preparation or independent review basis');
  if(p.action==='prepare_position'){exact(p,[...keys,'candidateSha256']);if(!sha(p.candidateSha256))return bad('Choose the exact position to prepare.');return {action:p.action,...h,candidateSha256:p.candidateSha256,reason};}
  exact(p,[...keys,'targetId','targetSha256','decision']);if(p.action!=='review_position'||!sha(p.targetSha256)||!['accept','return'].includes(p.decision))return bad('Choose the prepared position and a review decision.');
  return {action:p.action,...h,targetId:id(p.targetId),targetSha256:p.targetSha256,decision:p.decision,reason};
}
export type PositionReceipt={event:V;proof:PositionProof;requestKey:string;requestSha256:string};
export const positionVisible=(now:RequestContext,r:PositionReceipt)=>positionProofVisible(now,r.proof);
export async function positionHistory(c:PoolClient,job:V,cutoff:string,through?:number){
  const rows=(await c.query('SELECT *,cutoff::text AS day FROM '+positionTable+' WHERE job_id=$1 AND cutoff=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null])).rows;
  const records:PositionReceipt[]=[],proofs=new Map<string,PositionProof>();
  for(const r of rows){
    const e=r.event,last=records.at(-1)?.event;
    if(!e||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||e.customerId!==job.customerId||r.customer_id!==job.customerId||
      e.cutoff!==cutoff||r.day!==cutoff||e.revision!==r.revision||e.revision!==(last?.revision??0)+1||e.previousSha256!==r.previous_sha256||e.previousSha256!==(last?.sha256??null)||
      e.actor!==r.actor||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||e.candidate.billing.revision!==r.billing_revision||e.candidate.billing.sha256!==r.billing_sha256)return workpaperCorrupt();
    let proof=proofs.get(e.candidate.sha256);if(!proof){proof=await historicalPositionProof(c,job,cutoff,e.candidate);proofs.set(e.candidate.sha256,proof);}
    if(proposalHash(proof.candidate)!==proposalHash(e.candidate))return workpaperCorrupt();
    const common={action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,reason:e.reason};let cmd:V;
    if(e.action==='prepare_position'){
      if(e.target!==null||e.decision!==null||last?.action==='prepare_position')return workpaperCorrupt();cmd=input({...common,candidateSha256:e.candidate.sha256});
    }else{
      if(last?.action!=='prepare_position'||last.actor===e.actor||e.candidate.sha256!==last.candidate.sha256||proposalHash(positionPin(last))!==proposalHash(e.target))return workpaperCorrupt();
      cmd=input({...common,targetId:e.target.id,targetSha256:e.target.sha256,decision:e.decision});
    }
    if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256)return workpaperCorrupt();
    records.push({event:{...e,sha256:r.event_sha256},proof,requestKey:r.request_key,requestSha256:r.request_sha256});
  }return records;
}
export async function positionPreservation(c:PoolClient,now:RequestContext){
  if(!['jobs:read','contracts:read','finance:read'].every(g=>now.grants.includes(g)))return [];
  const list=(await c.query('SELECT DISTINCT x.job_id,x.cutoff::text AS day,j.branch_id,j.customer_id FROM '+positionTable+' x JOIN roof_ops.job j ON (j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id)=(x.tenant_id,x.entity_id,x.job_id,x.branch_id,x.customer_id) WHERE x.branch_id=ANY($1::uuid[]) ORDER BY job_id,day',[now.branchIds])).rows;
  const out:V[]=[];for(const j of list)for(const r of await positionHistory(c,{id:j.job_id,branchId:j.branch_id,customerId:j.customer_id},j.day))out.push(positionVisible(now,r)?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:
    {id:r.event.id,jobId:j.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});return out;
}
export function registerContractPositions(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const P='/v1/jobs/:jobId/wip-workpaper/positions/:cutoff',opts={preHandler:guard};
  for(const suffix of ['','/revisions/:revision'])app.get(P+suffix,opts,async(req,reply)=>{
    const p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),rev=p.revision===undefined?undefined:workpaperRevision(p.revision),ctx=context(req);exact(req.query as V,[]);
    const s=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const h=await positionHistory(c,job,cutoff,rev),last=h.at(-1),visible=(r:PositionReceipt|undefined)=>r&&positionVisible(now,r)?r.event:null;
      if(rev!==undefined){if(last?.event.revision!==rev)return workpaperMissing();return visible(last)?{event:last.event}:{event:null,restricted:true};}
      const a=h.filter(r=>r.event.decision==='accept').at(-1),pending=last?.event.action==='prepare_position'?last:undefined;
      const current=await currentPositionCandidate(c,now,job,cutoff),candidate=current.proof?.candidate??null,canReview=!!pending&&!!visible(pending)&&job.state!=='archived'&&now.grants.includes('finance:review')&&pending.event.actor!==now.subject;
      return {jobId,cutoff,revision:last?.event.revision??0,sha256:last?.event.sha256??null,candidate,state:current.state,latest:visible(last),latestRestricted:!!last&&!visible(last),
        accepted:visible(a),pending:visible(pending),canPrepare:!!candidate&&!pending&&job.state!=='archived'&&now.grants.includes('finance:write')&&a?.event.candidate.sha256!==candidate.sha256,
        canReview,canAccept:canReview&&candidate?.sha256===pending?.event.candidate.sha256,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(s);
  });
  app.post(P,opts,async(req,reply)=>{
    exact(req.query as V,[]);const p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),ctx=context(req),cmd=input(req.body as V),key=requestKey(req),hash=proposalHash({jobId,cutoff,...cmd});
    const s=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,cmd.action==='prepare_position'?'finance:write':'finance:review',job.branchId);
      const h=await positionHistory(c,job,cutoff),last=h.at(-1),old=(await c.query('SELECT id,request_sha256 FROM '+positionTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(old){if(old.request_sha256!==hash)return workpaperConflict('This key belongs to another position or review.');const r=h.find(i=>i.event.id===old.id)??workpaperCorrupt();return positionVisible(now,r)?{event:r.event,replayed:true}:{event:null,restricted:true,replayed:true};}
      if(job.state==='archived'||(last?.event.revision??0)!==cmd.expectedRevision||(last?.event.sha256??null)!==cmd.expectedSha256)return workpaperConflict('Refresh this active job and dated position before acting.');
      const pending=last?.event.action==='prepare_position'?last:undefined;let candidate:V,target=null,decision=null;
      if(cmd.action==='prepare_position'){
        const current=await currentPositionCandidate(c,now,job,cutoff);
        if(pending||!current.proof||current.proof.candidate.sha256!==cmd.candidateSha256||h.filter(r=>r.event.decision==='accept').at(-1)?.event.candidate.sha256===cmd.candidateSha256)
          return workpaperConflict('Reconcile the current billing and approved earned sources before preparing a changed position.');
        candidate=current.proof.candidate;
      }else{
        if(!pending||!positionVisible(now,pending)||pending.event.actor===now.subject||pending.event.id!==cmd.targetId||pending.event.sha256!==cmd.targetSha256)return workpaperConflict('An independent reviewer must review the exact pending position.');
        candidate=pending.event.candidate;target=positionPin(pending.event);decision=cmd.decision;
        if(decision==='accept'&&(await currentPositionCandidate(c,now,job,cutoff)).proof?.candidate.sha256!==candidate.sha256)return workpaperConflict('The source position changed. Return this edition and prepare the current evidence.');
      }
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,createdAt:new Date().toISOString(),
        action:cmd.action,candidate,target,decision,reason:cmd.reason,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+positionTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,billing_revision,billing_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',
        [now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,last?.event.revision??null,e.previousSha256,now.subject,candidate.billing.revision,candidate.billing.sha256,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(s.replayed?200:201).header('Cache-Control','private, no-store').send(s);
  });
}
