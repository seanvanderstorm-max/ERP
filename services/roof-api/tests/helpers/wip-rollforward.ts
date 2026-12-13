import {randomUUID} from 'node:crypto';
import {assignPolicy,assignmentPath} from './wip-assignment.js';
import {billingLine} from './wip-billing-reconciliation.js';
import {observedCost} from './wip-cost-inventory.js';
import {positionDecision,positionDraft,positionFixture} from './wip-position.js';
import {changePath} from './wip-price.js';
import {wipSaved,type V} from './wip-workpaper.js';
export const saveRollforward=(s:V)=>({action:'save_rollforward',expectedRevision:s.revision,expectedSha256:s.sha256,candidateSha256:s.candidate.sha256,reason:'Reconciled the accepted beginning and ending balances and their dated source movements.'});
export async function twoPeriodFixture(){
  const f=await positionFixture();try{
    const earlier=await f.decidePosition(await f.preparePosition()),day='2025-11-30',root='/wip-workpaper/',P=root+'positions/'+day,R=P+'/rollforward',B=root+'billings/'+day,M=root+'measurements/'+day;
    const get=async(path:string)=>(await f.get(path)).json();wipSaved(await f.post(assignmentPath+'/'+day,assignPolicy(f.obligations,f.policy,f.review)));
    const p=wipSaved(await f.post(changePath,{...f.observed('November roof uplift','1000000','6'.repeat(64)),signedDate:'2025-11-02',effectiveDate:'2025-11-02'}));wipSaved(await f.verify(p));
    await f.record(observedCost({reference:'NOV-LABOR',accountingDate:'2025-11-10',serviceDate:'2025-11-08',amountCents:'800000'}));
    const W=root+'cost-inventories/'+day,K=root+'cost-classifications/'+day,F=root+'forecasts/'+day,price=root+'price-bridges/'+day;
    wipSaved(await f.post(W,f.select((await get(W+'/candidates')).items,await get(W))));const cl=await get(K);
    wipSaved(await f.post(K,f.command(cl.rows.map((r:V)=>({key:r.key,disposition:r.source.category==='labor'?'eligible':r.source.category==='materials'?'excluded':'awaiting_evidence',ruleCode:r.applicableRules[0]??null,reason:'Checked the independently accepted source and selected policy.'})),cl)));
    wipSaved(await f.post(price,f.bridgeCommand(await get(price))));wipSaved(await f.post(F,f.prepare(await get(F),{labor:{remainingEstimateCents:'6000000',eligibleRemainingEstimateCents:'6000000',basis:'Remaining eligible job cost estimate.'}})));
    const m=wipSaved(await f.post(M,f.prepareMeasurement(await get(M))));wipSaved(await f.post(M,f.measureDecision(await get(M),m),randomUUID(),'reviewer'));
    await f.recordBill(billingLine({documentKey:'INV-NOV',reference:'INV-NOV',billingDate:'2025-11-12',grossCents:'500000',retainedCents:'50000'}));wipSaved(await f.post(B,f.saveBills(await get(B))));
    const pc=wipSaved(await f.post(P,positionDraft(await get(P)))),later=wipSaved(await f.post(P,positionDecision(await get(P),pc),randomUUID(),'reviewer'));
    return {...f,earlier,later,day,laterPosition:P,R,getRoll:()=>get(R)};
  }catch(e){await f.close();throw e;}
}
