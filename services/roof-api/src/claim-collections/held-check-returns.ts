import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,headPin,id,positive,sha,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {collectionCaseAccess,collectionWrite} from './case-access.js';
import {heldCheckAt} from './held-checks.js';
import {heldCheckPin} from './mortgage-check-pin.js';
import {checklistZone} from './mortgage-checklist.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {sourceDay} from './mortgage-endorsements.js';
import {caseConflict,caseCorrupt} from './mortgage-errors.js';

export const heldReturnTable='roof_ops.held_check_return_event';
function input(p:V):V {
  const common=['action','expectedRevision','expectedSha256','reason','sourceReference','evidence'];
  const recording=p?.action==='record_return';
  exact(p,[...common,...(recording?['checkRevision','checkSha256','returnDate','returnedBy']:['returnSha256'])]);
  if(recording?(!positive(p.checkRevision)||!sha(p.checkSha256)):(p.action!=='void_return'||!sha(p.returnSha256)))
    return bad('Select the current instrument or the exact return being corrected.');
  return {action:p.action,...headPin(p),reason:wording(p.reason,500,'the reason stated for the return or correction'),
    sourceReference:wording(p.sourceReference,200,'the notice reference'),evidence:collectionEvidence(p.evidence),
    ...(recording?{checkRevision:p.checkRevision,checkSha256:p.checkSha256,returnDate:sourceDay(p.returnDate),
      returnedBy:wording(p.returnedBy,200,'the bank or payer reporting the return')}:{returnSha256:p.returnSha256})};
}

function returnFacts(cmd:V,check:V,active:V|null,at:string):V {
  const common={reason:cmd.reason,sourceReference:cmd.sourceReference,evidence:cmd.evidence};
  if(cmd.action==='void_return'){
    if(!active||cmd.returnSha256!==active.event.sha256)return caseConflict('Select the current returned-check notice to correct.');
    return {...common,check:active.check,original:active.event};
  }
  if(active||cmd.checkRevision!==check.revision||cmd.checkSha256!==check.sha256)
    return caseConflict('Refresh this instrument and its return history before recording the notice.');
  if(cmd.returnDate<check.checkDate||cmd.returnDate>calendarDay(at,checklistZone))return bad('Enter the actual return date from issue through today.');
  return {...common,check:heldCheckPin(check),returnDate:cmd.returnDate,returnedBy:cmd.returnedBy};
}

export async function heldReturnHistory(c:PoolClient,claim:string,checkId:string) {
  const {rows}=await c.query('SELECT * FROM '+heldReturnTable+' WHERE claim_id=$1 AND check_id=$2 ORDER BY revision',[claim,checkId]);
  const events:V[]=[],receipts:V[]=[];let active:V|null=null;
  for(const row of rows){
    const e=row.event,p=events.at(-1),d=e?.data;
    if(!e||!d||proposalHash(e)!==row.event_sha256||e.claimId!==claim||e.checkId!==checkId||e.jobId!==row.job_id||
      e.branchId!==row.branch_id||e.id!==row.id||e.actor!==row.actor||e.action!==row.action||e.financialEffect!=='none'||
      e.revision!==row.revision||e.revision!==(p?.revision??0)+1||e.previousSha256!==(p?.sha256??null)||e.previousSha256!==row.previous_sha256||
      d.check?.revision!==row.check_revision||d.check?.sha256!==row.check_sha256||(d.evidence?.versionId??null)!==row.document_version_id)return caseCorrupt();
    const check=await heldCheckAt(c,claim,checkId,row.check_revision);
    if(check.jobId!==e.jobId||check.branchId!==e.branchId||proposalHash(heldCheckPin(check))!==proposalHash(d.check))return caseCorrupt();
    try{
      const cmd=input({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,evidence:d.evidence,reason:d.reason,
        sourceReference:d.sourceReference,...(e.action==='record_return'?{checkRevision:check.revision,checkSha256:check.sha256,
          returnDate:d.returnDate,returnedBy:d.returnedBy}:{returnSha256:d.original.sha256})});
      if(proposalHash({claim,checkId,...cmd})!==row.request_sha256||proposalHash(returnFacts(cmd,check,active,e.createdAt))!==proposalHash(d))return caseCorrupt();
    }catch{return caseCorrupt();}
    await verifyPrivateEvidence(c,e.jobId,d.evidence,false);
    const saved={...e,sha256:row.event_sha256};events.push(saved);receipts.push({event:saved,requestKey:row.request_key,requestSha256:row.request_sha256});
    active=e.action==='record_return'?{...d,event:{id:e.id,revision:e.revision,sha256:row.event_sha256}}:null;
  }
  return {active,events,receipts};
}

export async function heldReturnPreservation(c:PoolClient,ctx:RequestContext,claim?:string) {
  const {rows}=await c.query('SELECT claim_id,check_id FROM '+heldReturnTable+' WHERE branch_id=ANY($1::uuid[]) AND revision=1 AND ($2::uuid IS NULL OR claim_id=$2) ORDER BY claim_id,check_id',[ctx.branchIds,claim??null]);
  const receipts:V[]=[];
  for(const row of rows)receipts.push(...(await heldReturnHistory(c,row.claim_id,row.check_id)).receipts);
  return receipts;
}

export function registerHeldReturns(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext) {
  const path='/v1/claims/:id/held-checks/:checkId/returns',options={preHandler:guard};
  app.get(path,options,async(req,reply)=>{
    exact(req.query as V,[]);const ctx=context(req),params=req.params as V,claim=id(params.id),checkId=id(params.checkId);
    const result=await withScope(pool,ctx,async c=>{
      const {job,now}=await collectionCaseAccess(c,ctx,claim),check=await heldCheckAt(c,claim,checkId);
      if(job.id!==check.jobId||job.branchId!==check.branchId)return caseCorrupt();
      const {active,events}=await heldReturnHistory(c,claim,checkId),latest=events.at(-1);
      return {check:heldCheckPin(check),revision:latest?.revision??0,sha256:latest?.sha256??null,active,events,
        canManage:job.state!=='archived'&&now.grants.includes(collectionWrite),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,options,async(req,reply)=>{
    exact(req.query as V,[]);const ctx=context(req),params=req.params as V,claim=id(params.id),checkId=id(params.checkId);
    const key=requestKey(req),cmd=input(req.body as V),digest=proposalHash({claim,checkId,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const {job,now}=await collectionCaseAccess(c,ctx,claim,true),check=await heldCheckAt(c,claim,checkId);
      if(check.jobId!==job.id||check.branchId!==job.branchId)return caseCorrupt();
      const state=await heldReturnHistory(c,claim,checkId),head=state.events.at(-1);
      const used=(await c.query('SELECT id,request_sha256 FROM '+heldReturnTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){
        const original=state.events.find(e=>e.id===used.id);
        if(!original||used.request_sha256!==digest)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to a different return observation.');
        return {event:original,replayed:true};
      }
      if(job.state==='archived'||cmd.expectedRevision!==(head?.revision??0)||cmd.expectedSha256!==(head?.sha256??null))
        return caseConflict('Refresh the job and its return history before recording a notice.');
      if(cmd.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);
      await verifyPrivateEvidence(c,job.id,cmd.evidence,true);
      const at=new Date().toISOString(),data=returnFacts(cmd,check,state.active,at);
      const event={id:randomUUID(),claimId:claim,checkId,jobId:job.id,branchId:job.branchId,actor:now.subject,action:cmd.action,
        revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,createdAt:at,data,financialEffect:'none'};
      const sha256=proposalHash(event);
      await c.query('INSERT INTO '+heldReturnTable+'(tenant_id,entity_id,claim_id,check_id,job_id,branch_id,id,actor,revision,previous_revision,previous_sha256,'+
        'check_revision,check_sha256,document_version_id,action,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)',
        [now.tenantId,now.entityId,claim,checkId,job.id,job.branchId,event.id,now.subject,event.revision,head?.revision??null,event.previousSha256,
          data.check.revision,data.check.sha256,data.evidence.versionId??null,event.action,event,sha256,key,digest]);
      return {event:{...event,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
