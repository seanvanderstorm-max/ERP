import {payeeKey} from '../claim-collections/mortgage-endorsements.js';
import type {V} from '../material-receipts/calculation.js';
export function reviewPayerResponsibility(item:V,allocations:V[]){
 const r=item.record,source=r.portions as V[],belongs=(a:V,p:V)=>a.fundingKind==='receipt'&&a.payer?.role===p.payerRole&&payeeKey(a.payer.name)===payeeKey(p.payerName);
 const unassigned=allocations.filter(a=>!source.some(p=>belongs(a,p)));
 const payers=source.map(p=>{
  const applications=allocations.filter(a=>belongs(a,p)),total=applications.reduce((s,a)=>s+BigInt(a.amountCents),0n);
  const atStatement=applications.filter(a=>a.applicationDate<=r.balanceAsOf).reduce((s,a)=>s+BigInt(a.amountCents),0n);
  const assigned=BigInt(p.assignedCents),outstanding=BigInt(p.outstandingCents);
  const reconciled=!unassigned.length&&assigned-outstanding===atStatement&&total<=assigned;
  return {...p,appliedCents:String(total),remainingCents:reconciled?String(assigned-total):null,applications};
 });
 return {sourceId:item.sourceId,asOf:r.balanceAsOf,sourceReference:r.sourceReference,payers,unassigned};
}