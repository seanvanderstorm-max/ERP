import {bad,id,positive,sha,type V} from '../../claims/amendment-base.js';
import {exact} from '../../estimates/calculation.js';
import {payableRetained} from '../../payables/packet.js';
import {payableMember} from '../../payables/service.js';
import {mapRow} from '../../records/repository.js';
import {conflict} from '../count-journal.js';
import {notFound,type Env} from './journal.js';

export const lineAccess=['finance:read','finance:entity','payables:read'];
export async function payableLine(env:Env,pin:V,kind:'bill'|'credit',purpose:'stock'|'equipment'|'asset'|'prepaid'='stock'){
  exact(pin,['recordId','revision','sha256','allocationId','lineKey']);
  if(!positive(pin.revision)||!sha(pin.sha256)||typeof pin.lineKey!=='string'||!pin.lineKey.length||pin.lineKey.length>160)return bad('Choose an accepted supplier document line.');
  const recordId=id(pin.recordId),allocationId=id(pin.allocationId);
  await payableMember(env.c,env.ctx,'payables:read',false);
  if(purpose!=='prepaid'&&kind==='bill'){
    const used=await env.c.query("SELECT 1 FROM roof_ops.inventory_operation_event WHERE branch_id=$1 AND operation='declare_prepaid_expense' AND event#>>'{data,billLine,recordId}'=$2 AND event#>>'{data,billLine,allocationId}'=$3 AND event#>>'{data,billLine,lineKey}'=$4 LIMIT 1",
      [env.branchId,recordId,allocationId,pin.lineKey]);
    if(used.rowCount)return conflict('This supplier line already supports a prepaid schedule.');
  }
  const row=(await env.c.query('SELECT * FROM roof_ops.payable_record WHERE id=$1 AND kind=$2 FOR SHARE',[recordId,kind])).rows[0];
  if(!row)return notFound();
  const retained=await payableRetained(env.c,mapRow(row)),accepted=retained.effective;
  if(!accepted||retained.root.state!=='accepted'||accepted.snapshot.revision!==pin.revision||accepted.sha256!==pin.sha256)
    return conflict('The supplier document has changed. Select its current accepted edition.');
  const packet=accepted.snapshot.packet,source=packet.source?.effective?.snapshot,calculation=packet.calculation;
  if(source?.branchId!==env.branchId)return notFound();
  const line=calculation.lines.find((entry:V)=>entry.key===pin.lineKey&&entry.allocationId===allocationId);
  if(!line||calculation.currency!=='USD'||!calculation.ready)return conflict('The supplier line must belong to a ready USD document.');
  if(kind==='bill'&&purpose==='stock'){
    const assigned=await env.c.query("SELECT 1 FROM roof_ops.inventory_operation_event WHERE branch_id=$1 AND revision=1 AND operation=ANY($2::text[]) AND event#>>'{data,billLine,recordId}'=$3 AND event#>>'{data,billLine,allocationId}'=$4 AND event#>>'{data,billLine,lineKey}'=$5 LIMIT 1",
      [env.branchId,['reconcile_equipment_rental_charge','allocate_equipment_expense'],recordId,allocationId,pin.lineKey]);
    if(assigned.rowCount)return conflict('This supplier line already supports an equipment charge.');
  }
  if(kind==='bill'){
    const sourceUses=(await env.c.query("SELECT DISTINCT operation FROM roof_ops.inventory_operation_event WHERE branch_id=$1 AND event#>>'{data,billLine,recordId}'=$2 AND event#>>'{data,billLine,allocationId}'=$3 AND event#>>'{data,billLine,lineKey}'=$4",
      [env.branchId,recordId,allocationId,pin.lineKey])).rows.map(r=>r.operation);
    const assetUses=['record_asset_acquisition','add_asset_acquisition_cost'];
    if(purpose==='asset'?sourceUses.some(o=>!assetUses.includes(o)):sourceUses.some(o=>assetUses.includes(o)))
      return conflict('This supplier line is assigned to a different financial purpose.');
  }
  return {pin:{recordId,revision:pin.revision,sha256:pin.sha256,allocationId,lineKey:line.key},line,amount:BigInt(line.amountCents),
    vendorId:calculation.vendorId,jobId:source.jobId,issueId:source.data.issueId,date:calculation.accountingDate,reference:calculation.reference,
    purchaseLineKey:source.data.lines.find((origin:V)=>origin.key===line.sourceLineKey)?.purchaseLineKey??null};
}
