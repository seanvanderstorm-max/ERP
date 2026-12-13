import type {PoolClient} from 'pg';
import type {V} from '../claims/amendment-base.js';
import {history,pin,table} from '../stock/operations/journal.js';

export async function equipmentIntakeRows(c:PoolClient,job:V,cutoff:string){
  const {rows}=await c.query('SELECT record_id FROM '+table+
    " WHERE branch_id=$1 AND operation='prepare_equipment_job_handoff' AND status='delivered'"+
    " AND (event#>>'{result,jobId}'=$2 OR EXISTS (SELECT 1 FROM jsonb_array_elements(event#>'{result,lines}') l WHERE l->>'sourceJobId'=$2)) ORDER BY record_id",
    [job.branchId,job.id]);
  const lines:V[]=[];
  for(const row of rows){
    const e=(await history(c,job.branchId,row.record_id)).at(-1)!.event;
    for(const l of e.result.lines){
      if(l.effectiveDate>cutoff)continue;
      const incoming=e.result.jobId===job.id;
      if(!incoming&&l.sourceJobId!==job.id)continue;
      lines.push({handoff:pin(e),source:l.source,kind:l.kind,direction:incoming?'received':'reassigned',effectiveDate:l.effectiveDate,
        sameSourceJob:e.result.jobId===l.sourceJobId,allocationId:l.supplierLine?.allocationId??null,lineKey:l.supplierLine?.lineKey??null,
        costCode:l.costCode,category:l.costCategory,amountCents:l.kind==='internal'?l.internalCents:l.externalCents});
    }
  }
  return lines;
}
export function applyEquipmentIntake(lines:V[],allocations:V[],ensure:(code:string,category:string)=>V){
  return lines.map(l=>{
    const prior=allocations.find(a=>a.id===l.allocationId)?.packet.calculation.lines.find((row:V)=>row.key===l.lineKey);
    let amount=BigInt(l.amountCents),status='included';
    if(l.direction==='reassigned'){
      amount=prior?-amount:0n;status=prior?'moved_to_recipient':'source_outside_period';
    }else if(l.kind!=='internal'&&l.sameSourceJob&&prior){
      amount=0n;status='already_in_native_cost';
    }
    if(amount!==0n){
      const row=ensure(l.costCode,l.category);
      row.reviewedCandidateCents=String(BigInt(row.reviewedCandidateCents)+amount);
    }
    return {...l,status,countedCents:String(amount)};
  });
}
