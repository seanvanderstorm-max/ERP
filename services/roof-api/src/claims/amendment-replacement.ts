import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {proposalHash} from '../proposals/presentation.js';
import {conflict,type V} from './amendment-base.js';

export const pinEvent=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256});
export const generation=(p:V)=>p.activeFromPresentationRevision??1;
export function canReplace(prior:V|null,current:V,edition:V|null,d:V|null){
  if(!prior||!edition||current.status!=='approved_for_presentation'||current.sha256!==edition.approvalSha256)return false;
  if(!d||['pending','counteroffer_pending'].includes(d.decisionStatus))return true;
  return d.action==='accept_counter_terms'&&edition.id!==prior.editionId&&current.acceptedCounter?.decisionSha256===d.sha256;
}
export function replacementPins(prior:V,d:V|null,approved:V){
  return {replacesPresentation:pinEvent(prior),replacesDecision:d?pinEvent(d):null,
    counteroffer:approved.acceptedCounter?.counteroffer??null};
}
export function resetFacts(p:V,prior:V|null,customerId:string){
  if(p.action!=='replace'||proposalHash(p.replacesDecision)!==proposalHash(prior?pinEvent(prior):null))
    return conflict('The previous decision does not match the replacement presentation.');
  return {id:p.decisionEventId,claimId:p.claimId,jobId:p.jobId,branchId:p.branchId,amendmentId:p.amendmentId,customerId,
    revision:(prior?.revision??0)+1,previousSha256:prior?.sha256??null,actor:p.actor,createdAt:p.createdAt,action:'replace_presentation',decisionStatus:'pending',
    presentation:pinEvent(p),edition:{id:p.editionId,revision:p.editionRevision,sha256:p.editionSha256,contentSha256:p.contentSha256},replacementReason:p.replacementReason,
    replacesPresentation:p.replacesPresentation,replacesDecision:p.replacesDecision,counteroffer:p.counteroffer,financialEffect:'none'};
}
export const resetDigest=(p:V)=>proposalHash({action:'replace_presentation',presentationId:p.id,presentationSha256:p.sha256});
export async function appendReset(c:PoolClient,ctx:RequestContext,p:V,prior:V|null,customerId:string){
  const e=resetFacts(p,prior,customerId),hash=proposalHash(e);
  await c.query(`INSERT INTO roof_ops.customer_amendment_decision(tenant_id,entity_id,claim_id,job_id,branch_id,amendment_id,id,revision,previous_revision,previous_sha256,actor,action,decision_status,
    presentation_revision,presentation_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
    [ctx.tenantId,ctx.entityId,e.claimId,e.jobId,e.branchId,e.amendmentId,e.id,e.revision,prior?.revision??null,e.previousSha256,e.actor,e.action,e.decisionStatus,
      p.revision,p.sha256,e,hash,'replacement/'+p.id,resetDigest(p)]);
}
