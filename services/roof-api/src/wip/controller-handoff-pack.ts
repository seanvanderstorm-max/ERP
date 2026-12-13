import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../claims/amendment-base.js';
import {proposalHash} from '../proposals/presentation.js';
import {billingHistory,billingTable,billingVisible} from './billing-reconciliation.js';
import {closeHistory,closePin,closeState,closeTable,closeVisible,type CloseReceipt} from './cutoff-closes.js';
import {factVisibility} from './contract-facts.js';
import {positionHistory,positionTable,positionVisible} from './contract-positions.js';
import {assignmentHistory,assignmentTable,jobWorkpaperMaps} from './policy-assignments.js';
import {signedJobAccess} from './signed-job-base.js';

export const handoffFormat='roofus-wip-controller-handoff-v1';
export function handoffWorkpaper(job:V,frozen:CloseReceipt):V{
  const proof=frozen.proof,position=proof.rollforward.closing,original=position.proof,v=frozen.event.candidate,m=original.measure;
  return {job:{id:job.id,number:job.number,name:job.name},close:frozen.event,position:position.event,billing:original.billing.event,price:original.price.event,
    forecast:m?.pair.forecast.event??null,measurement:m?.event??null,acceptances:original.acceptances.map(r=>r.event),control:proof.control?.event??null,
    rollforward:proof.rollforward.event,retainage:proof.retainage?.event??null,openItems:proof.items.map(r=>r.event),figures:v.figures,
    sourcePaths:{close:closePin(frozen.event).apiPath,position:v.position.apiPath,billing:v.billing.apiPath,price:v.price.apiPath,forecast:v.forecast?.apiPath??null,measurement:v.measurement?.apiPath??null,
      acceptances:v.acceptances.map((p:V)=>p.apiPath),control:v.control?.apiPath??null,rollforward:v.rollforward.apiPath,retainage:v.retainage?.apiPath??null,openItems:v.openItems.map((p:V)=>p.apiPath)}};
}
export function handoffTotals(rows:V[]){
  const keys=['earnedCents','grossBilledCents','retainedIncludedCents','billedExcludingRetainageCents','positionCents','overbilledCents','underbilledCents','openDifferenceCents'];
  const sums=Object.fromEntries(keys.map(k=>[k,'0']));let controls=0,items=0,external=0n,controlled=0n,difference=0n;
  for(const row of rows){
    for(const k of keys)sums[k]=String(BigInt(sums[k]!)+BigInt(row.figures[k]));
    items+=row.openItems.length;if(row.control){controls++;external+=BigInt(row.figures.externalControlCents);controlled+=BigInt(row.figures.positionCents);difference+=BigInt(row.figures.differenceCents);}
  }
  return {...sums,jobCount:rows.length,controlCount:controls,uncontrolledCount:rows.length-controls,openItemCount:items,
    controlledPositionCents:String(controlled),externalControlCents:controls?String(external):null,differenceCents:controls?String(difference):null};
}
async function knownWorkpaper(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  const pos=(await positionHistory(c,job,cutoff)).at(-1);if(pos)return positionVisible(now,pos);
  const billing=(await billingHistory(c,job,cutoff)).at(-1);if(billing)return billingVisible(now,billing);
  const {maps}=await jobWorkpaperMaps(c,job.id),assignment=(await assignmentHistory(c,job,cutoff,maps)).at(-1);
  return !!assignment&&factVisibility(now,assignment.source);
}
export async function handoffPack(c:PoolClient,now:RequestContext,branchId:string,cutoff:string){
  const candidates=(await c.query('SELECT job_id FROM (SELECT job_id FROM '+closeTable+' WHERE branch_id=$1 AND cutoff=$2 UNION SELECT job_id FROM '+positionTable+
    ' WHERE branch_id=$1 AND cutoff=$2 UNION SELECT job_id FROM '+billingTable+' WHERE branch_id=$1 AND cutoff=$2 UNION SELECT job_id FROM '+assignmentTable+' WHERE branch_id=$1 AND cutoff=$2) jobs ORDER BY job_id',[branchId,cutoff])).rows;
  const workpapers:V[]=[];let knownWithoutAcceptedCloseCount=0,restrictedSourceScope=false;
  for(const candidate of candidates){
    const {job}=await signedJobAccess(c,now,candidate.job_id),v=closeState(await closeHistory(c,job,cutoff));
    if(v.frozen){if(closeVisible(now,v.frozen))workpapers.push(handoffWorkpaper(job,v.frozen));else restrictedSourceScope=true;}
    else if(v.last?closeVisible(now,v.last):await knownWorkpaper(c,now,job,cutoff))knownWithoutAcceptedCloseCount++;else restrictedSourceScope=true;
  }
  const raw={format:handoffFormat,scope:{branchId,cutoff,currency:'USD'},coverage:{population:'branch_jobs_with_cutoff_activity',includedFrozenCount:workpapers.length,knownWithoutAcceptedCloseCount,restrictedSourceScope},
    financialEffect:'none',workpapers,totals:handoffTotals(workpapers)};
  return {...raw,sha256:proposalHash(raw)};
}
