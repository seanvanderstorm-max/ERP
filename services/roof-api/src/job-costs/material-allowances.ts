import type {V} from '../claims/amendment-base.js';
export function materialAllowances(packet:V,cutoff:string){
 const rows:V[]=packet.calculation.rows.filter((r:V)=>r.category==='material').map((r:V)=>({code:r.costCode,label:r.label,budgetCents:r.currentBudgetCents,committedCents:'0'}));
 const unmapped:V[]=[];
 for(const issue of packet.issues){
   const e=issue.history.filter((v:V)=>v.occurredAt.slice(0,10)<=cutoff).at(-1);
   if(!e||e.snapshot.state==='cancelled')continue;
   const s=e.snapshot,doc=s.payload.document;
   for(const line of doc.lines){
     const match=s.purchaseSnapshot.source.estimateVersionId===packet.budget.versionId&&rows.find(r=>r.code===line.key);
     if(match)match.committedCents=String(BigInt(match.committedCents)+BigInt(line.costCents));
     else unmapped.push({order:doc.purchaseOrderNumber??issue.id,line:line.label,amountCents:line.costCents});
   }
   const charges=BigInt(doc.taxCents)+BigInt(doc.chargeCents);
   if(charges)unmapped.push({order:doc.purchaseOrderNumber??issue.id,line:'Order tax and charges',amountCents:String(charges)});
 }
 return {rows:rows.map(r=>({code:r.code,label:r.label,budgetCents:r.budgetCents,committedCents:r.committedCents,remainingCents:String(BigInt(r.budgetCents)-BigInt(r.committedCents))})),unmapped};
}