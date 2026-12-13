import type {V} from '../claims/amendment-base.js';
export function applyStockIntake(rows:V[],allocations:V[],ensure:(code:string,category:string)=>V){
  return rows.map(row=>{
    const overlap=allocations.filter(a=>{
      const source=a.packet.source.effective.snapshot.data;
      return row.receiptRefs.some((ref:V)=>source.operationalRefs.some((r:V)=>r.kind==='receipt'&&r.id===ref.receipt.recordId)&&
        a.packet.calculation.lines.some((line:V)=>line.costCode===row.costCode&&source.lines.some((s:V)=>s.key===line.sourceLineKey&&s.purchaseLineKey===ref.lineKey)));
    });
    if(!overlap.length){
      const code=ensure(row.costCode,'material');code.reviewedCandidateCents=String(BigInt(code.reviewedCandidateCents)+BigInt(row.amountCents));
    }
    return {...row,countedCents:overlap.length?'0':row.amountCents,status:overlap.length?'review_supplier_overlap':'included',
      supplierAllocations:overlap.map(r=>({id:r.id,revision:r.revision}))};
  });
}
