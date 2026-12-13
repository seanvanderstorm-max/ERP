import type {PoolClient} from 'pg';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {determinationAt} from '../supplements/submission-determinations.js';
import {bad,conflict,corrupt,date,headPin,positive,sha,wording,type V} from './amendment-base.js';
import {personKey} from './amendment-presentations.js';

export const isResponse=(action:string)=>['decline','counteroffer','accept_counter_terms'].includes(action);
export const customerReply=(action:string)=>action==='decline'||action==='counteroffer';
export function responseInput(p:V):V{
  const keys=['action','expectedRevision','expectedSha256'];
  if(p.action==='accept_counter_terms'){
    exact(p,[...keys,'note']);return {action:p.action,...headPin(p),note:wording(p.note,500,'the acceptance note')};
  }
  const counter=p.action==='counteroffer';
  exact(p,[...keys,'presentationRevision','presentationSha256','contentSha256','respondentName','responseDate','sourceReference',...(counter?['counterTerms','proposedNetCents']:[])]);
  if(!customerReply(p.action)||!positive(p.presentationRevision)||!sha(p.presentationSha256)||!sha(p.contentSha256))return bad('Select the exact customer presentation.');
  if(counter&&p.proposedNetCents!==null&&(typeof p.proposedNetCents!=='string'||!/^(0|-?[1-9]\d{0,14})$/.test(p.proposedNetCents)))return bad('Enter the proposed net change in signed whole cents, or leave the amount unspecified.');
  return {action:p.action,...headPin(p),presentationRevision:p.presentationRevision,presentationSha256:p.presentationSha256,contentSha256:p.contentSha256,
    respondentName:wording(p.respondentName,200,'the customer who responded'),responseDate:date(p.responseDate),sourceReference:wording(p.sourceReference,200,'the response source reference'),
    ...(counter?{counterTerms:wording(p.counterTerms,1000,'the customer’s proposed terms'),proposedNetCents:p.proposedNetCents}:{})};
}
const pin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256});
export function responseFacts(cmd:V,prior:V|null,p:V,createdAt:string,actor:string):V{
  if(cmd.action==='accept_counter_terms'){
    if(prior?.decisionStatus!=='counteroffer_pending'||prior.action!=='counteroffer')return conflict('Select the current customer counteroffer.');
    return {decisionStatus:'counter_accepted_awaiting_edition',counteroffer:pin(prior),acceptanceNote:cmd.note,respondentName:prior.respondentName,responseDate:prior.responseDate,
      sourceReference:prior.sourceReference,counterTerms:prior.counterTerms,proposedNetCents:prior.proposedNetCents,recordedBy:prior.recordedBy};
  }
  if(prior&&!['pending','counteroffer_pending','counter_accepted_awaiting_edition'].includes(prior.decisionStatus))return conflict('The customer decision is closed or awaiting verification.');
  if(cmd.presentationRevision!==p.revision||cmd.presentationSha256!==p.sha256||cmd.contentSha256!==p.contentSha256)return conflict('The presented customer copy does not match the response.');
  if(personKey(cmd.respondentName)!==personKey(p.intendedSigner)||cmd.responseDate<p.presentedDate||cmd.responseDate>calendarDay(createdAt,p.timeZone))
    return bad('Use the named customer and the actual response date from presentation through today.');
  const supersedesCounteroffer=prior?.action==='counteroffer'?pin(prior):prior?.action==='accept_counter_terms'?prior.counteroffer:null;
  return {decisionStatus:cmd.action==='decline'?'declined':'counteroffer_pending',respondentName:cmd.respondentName,responseDate:cmd.responseDate,
    sourceReference:cmd.sourceReference,recordedBy:actor,...(supersedesCounteroffer?{supersedesCounteroffer}:{}),
    ...(cmd.action==='counteroffer'?{counterTerms:cmd.counterTerms,proposedNetCents:cmd.proposedNetCents}:{})};
}
export async function observedCarrierDecisions(c:PoolClient,a:V){
  const source=a.supplementEdition;
  const {rows}=await c.query(`SELECT DISTINCT d.submission_id FROM roof_ops.supplement_submission_determination d
    JOIN roof_ops.supplement_package_submission s ON (s.tenant_id,s.entity_id,s.id)=(d.tenant_id,d.entity_id,d.submission_id)
    WHERE d.claim_id=$1 AND d.supplement_id=$2 AND s.edition_id=$3 ORDER BY d.submission_id`,[a.claimId,source.supplementId,source.id]);
  const out=[];for(const row of rows){
    const d=await determinationAt(c,row.submission_id);
    if(!d||d.editionId!==source.id||d.editionSha256!==source.sha256||d.jobId!==a.jobId||d.claimId!==a.claimId)return corrupt();
    out.push({id:d.id,revision:d.revision,sha256:d.sha256,submissionId:d.submissionId,decision:d.decision,
      approvedCents:d.approvedCents,requestedCents:d.requestedCents,determinationDate:d.determinationDate,sourceReference:d.sourceReference});
  }
  return out;
}
