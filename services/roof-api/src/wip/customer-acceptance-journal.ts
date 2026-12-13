import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,evidence,headPin,id,positive,sha,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {factVisibility,printedCode,workpaperCorrupt} from './contract-facts.js';
import {priceEditionPin} from './margin-movement.js';
import {assignmentHistory,jobWorkpaperMaps} from './policy-assignments.js';
import {bridgePin,bridgeVisibility,priceHistory} from './price-bridge.js';

export const acceptanceTable='roof_ops.wip_customer_acceptance_event';
export const acceptancePin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/acceptances/'+e.cutoff+'/revisions/'+e.revision});
const details=['mode','signer','acceptedDate','reference','evidence','allocatedCents','allocationBasis'];
export const acceptanceDetails=(cmd:V)=>Object.fromEntries(details.map(k=>[k,cmd[k]]));
export function acceptanceInput(p:V):V{
  const shared=['action','expectedRevision','expectedSha256','reason'],h=headPin(p),reason=sourceParagraph(p.reason,1000,'the supporting basis or correction');
  if(p.action==='review_acceptance'){exact(p,[...shared,'targetId','targetSha256','decision']);if(!sha(p.targetSha256)||!['verify','return'].includes(p.decision))return bad('Choose the exact proposed evidence and a review decision.');
    return {action:p.action,...h,targetId:id(p.targetId),targetSha256:p.targetSha256,decision:p.decision,reason};}
  exact(p,[...shared,'assignmentRevision','assignmentSha256','obligationCode',...details,'priceRevision','priceSha256']);
  const amount=p.allocatedCents,withdraw=p.mode==='withdraw';
  if(p.action!=='record_acceptance'||!['observed','withdraw'].includes(p.mode)||!positive(p.assignmentRevision)||!sha(p.assignmentSha256)||
    withdraw&&(p.signer!==null||p.acceptedDate!==null||amount!==null)|| (amount===null?(p.priceRevision!==null||p.priceSha256!==null||p.allocationBasis!==null):
      (!positive(p.priceRevision)||!sha(p.priceSha256)||typeof amount!=='string'||!/^(0|[1-9]\d{0,14})$/.test(amount))))return bad('Select a mapped obligation and supply a signed price and source basis only for a documented allocation.');
  return {action:p.action,...h,assignmentRevision:p.assignmentRevision,assignmentSha256:p.assignmentSha256,obligationCode:printedCode(p.obligationCode),mode:p.mode,
    signer:withdraw?null:wording(p.signer,200,'the actual customer signatory'),acceptedDate:withdraw?null:sourceDay(p.acceptedDate),reference:wording(p.reference,160,'the signed customer acceptance reference'),
    reason,evidence:evidence(p.evidence),allocatedCents:amount,priceRevision:p.priceRevision,priceSha256:p.priceSha256,allocationBasis:amount===null?null:sourceParagraph(p.allocationBasis,1000,'the basis for the portion assigned to this obligation')};
}
export async function acceptanceContext(c:PoolClient,job:V,cutoff:string){
  const {maps}=await jobWorkpaperMaps(c,job.id),assignments=await assignmentHistory(c,job,cutoff,maps),prices=await priceHistory(c,job,cutoff,assignments);
  return {maps,assignments,prices};
}
export function allocationPrice(p:V){
  const d=p.data;return {...priceEditionPin(p),closingCents:d.closingCents,authoritySha256:proposalHash({base:d.base.sha256,openingCents:d.openingCents,closingCents:d.closingCents,
    changes:d.changes.map((s:V)=>[s.instrumentSha256,s.amountCents,s.effectiveDate]).sort((a:unknown[],b:unknown[])=>JSON.stringify(a).localeCompare(JSON.stringify(b)))})};
}
type Basis=Awaited<ReturnType<typeof acceptanceContext>>;
export type AcceptanceReceipt={event:V;base:V;price:Basis['prices'][number]|null;requestKey:string;requestSha256:string};
export const acceptanceVisible=(now:RequestContext,r:AcceptanceReceipt)=>factVisibility(now,r.base)&&(!r.price||bridgeVisibility(now,r.price).visible)&&(r.event.evidence.kind!=='job_document'||now.grants.includes('documents:read'));
const keyOf=(e:V)=>JSON.stringify([e.obligations.sha256,e.obligation.code]);
export function acceptanceStates(rows:AcceptanceReceipt[]){
  const by=new Map<string,{active:AcceptanceReceipt|null;pending:AcceptanceReceipt|null}>();
  for(const r of rows){const e=r.event,key=keyOf(e),s=by.get(key)??{active:null,pending:null};
    if(e.action==='record_acceptance')s.pending=r;
    else{if(e.decision==='verify')s.active=e.mode==='withdraw'?null:r;s.pending=null;}
    by.set(key,s);}
  return by;
}
export const obligationState=(states:ReturnType<typeof acceptanceStates>,map:V,code:string)=>states.get(JSON.stringify([map.sha256,code]))??{active:null,pending:null};
export function datedAcceptanceRecords(rows:AcceptanceReceipt[],cutoff:string){
  return rows.filter(r=>r.event.cutoff<=cutoff).sort((a,b)=>a.event.cutoff.localeCompare(b.event.cutoff)||a.event.revision-b.event.revision);
}
export async function acceptanceHistory(c:PoolClient,job:V,through?:number){
  const rows=(await c.query('SELECT *,cutoff::text AS day FROM '+acceptanceTable+' WHERE job_id=$1 AND ($2::int IS NULL OR revision<=$2) ORDER BY revision',[job.id,through??null])).rows;
  const records:AcceptanceReceipt[]=[],bases=new Map<string,Basis>(),pending=new Map<string,V>();
  for(const r of rows){
    const e=r.event,prev=records.at(-1)?.event;
    if(!e||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||e.customerId!==job.customerId||r.customer_id!==job.customerId||
      e.cutoff!==r.day||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||e.previousSha256!==r.previous_sha256||e.previousSha256!==(prev?.sha256??null)||e.actor!==r.actor||
      e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||(e.evidence.versionId??null)!==r.document_version_id)return workpaperCorrupt();
    let b=bases.get(e.cutoff);if(!b){b=await acceptanceContext(c,job,e.cutoff);bases.set(e.cutoff,b);}
    const a=b.assignments[r.assignment_revision-1],map=a&&b.maps[a.event.obligations.revision-1]?.event,ob=map?.data.obligations.find((v:V)=>v.code===e.obligation.code);
    const pr=r.price_revision?b.prices[r.price_revision-1]:null;
    if(!a||a.event.sha256!==r.assignment_sha256||!map||!ob||proposalHash(e.obligation)!==proposalHash(ob)||proposalHash(e.obligations)!==proposalHash(a.event.obligations)||
      a.event.policy.method!=='point_in_time_acceptance'||proposalHash(e.policy)!==proposalHash(a.event.policy)||proposalHash(e.assignment)!==proposalHash(bridgePin(a.event))||
      (pr?.event.sha256??null)!==r.price_sha256||proposalHash(e.price)!==proposalHash(pr?allocationPrice(pr.event):null)||pr&&pr.event.data.assignment.sha256!==a.event.sha256)return workpaperCorrupt();
    const head={action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,reason:e.reason},k=keyOf(e),proposal=pending.get(k);let cmd;
    if(e.action==='record_acceptance'){if(proposal||e.cutoff!==e.entryCutoff||e.decision!==null||e.target!==null||e.acceptedDate&&(e.acceptedDate>e.cutoff||e.acceptedDate<a.event.base.signedDate))return workpaperCorrupt();
      cmd=acceptanceInput({...head,assignmentRevision:a.event.revision,assignmentSha256:a.event.sha256,obligationCode:ob.code,...acceptanceDetails(e),priceRevision:r.price_revision,priceSha256:r.price_sha256});pending.set(k,{...e,sha256:r.event_sha256});
    }else{
      if(!proposal||proposal.actor===e.actor||proposalHash(e.target)!==proposalHash(acceptancePin(proposal))||e.assignment.sha256!==proposal.assignment.sha256||proposalHash(e.price)!==proposalHash(proposal.price)||
        proposalHash(acceptanceDetails(e))!==proposalHash(acceptanceDetails(proposal)))return workpaperCorrupt();
      cmd=acceptanceInput({...head,targetId:proposal.id,targetSha256:proposal.sha256,decision:e.decision});pending.delete(k);
    }
    if(proposalHash({jobId:job.id,cutoff:e.entryCutoff,...cmd})!==r.request_sha256)return workpaperCorrupt();await verifyPrivateEvidence(c,job.id,e.evidence,false);
    records.push({event:{...e,sha256:r.event_sha256},base:a.source,price:pr??null,requestKey:r.request_key,requestSha256:r.request_sha256});
  }return records;
}
