import {bad,positive,sha,type V} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {decimal,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {amount,field,history,operation,pin,reason,reference,type Definition,type Env} from './journal.js';
import {assetField,sourceEquipment} from './p8bp.js';
import {related} from './p8bt.js';
export const metering='record_equipment_meter_usage';
async function readings(env:Env,equipmentId:string,start:string,end:string,from:unknown,to:unknown,exclude?:string){
  const opening=amount(from),closing=amount(to);
  if(scaled(closing)<scaled(opening))return conflict('The closing meter cannot be below the starting meter.');
  const records=await related(env,metering,equipmentId);
  for(const event of records){
    if(event.recordId===exclude)continue;const r=event.result;
    if(r.start<end&&start<r.end)return conflict('This equipment usage interval overlaps an earlier meter record.');
    if(r.end<=start&&scaled(r.closing)>scaled(opening)||end<=r.start&&scaled(closing)>scaled(r.opening))
      return conflict('The readings are inconsistent with the adjacent equipment meter history.');
  }
  return {opening,closing,usageHours:decimal(scaled(closing)-scaled(opening))};
}
export const actions:Definition[]=[{
  phase:'P8BW',action:metering,title:'Record equipment meter usage',
  fields:[assetField(),field('returned','Closed custody interval','equipment_interval'),field('opening','Opening meter hours','decimal'),
    field('closing','Closing meter hours','decimal'),field('evidence','Meter reading evidence','text')],
  async execute(env,d){
    const a=await sourceEquipment(env,d.equipment),returned=d.returned;
    if(!returned||returned.recordId!==a.recordId||!positive(returned.revision)||!sha(returned.sha256))return bad('Select a closed custody interval for this equipment.');
    const e=(await history(env.c,env.branchId,a.recordId,returned.revision)).at(-1)?.event;
    if(!e||e.action!=='inspect_equipment_return'||e.sha256!==returned.sha256||!e.result.checkout)return conflict('The selected return does not close a verified checkout.');
    const start=e.result.departedAt,end=e.result.returnedAt,reading=await readings(env,a.recordId,start,end,d.opening,d.closing);
    const identity=proposalHash(pin(e));await unused(env,metering,identity);
    return {status:'recorded',data:{equipment:pin(a),returned:pin(e),opening:reading.opening,closing:reading.closing,evidence:reference(d.evidence)},
      result:{identity,equipmentId:a.recordId,returned:pin(e),checkout:e.result.checkout,start,end,...reading,summary:a.result.asset.tag+' recorded '+reading.usageHours+' hours.'}};
  }
},{
  phase:'P8BW',action:'correct_equipment_meter',title:'Correct an opening meter observation',review:true,
  fields:[operation('usage','Meter interval',metering,'recorded'),field('opening','Corrected opening hours','decimal'),field('evidence','Correction evidence','text'),field('reason','Correction reason','textarea')],
  async execute(env,d){
    const prior=await pinnedOperation(env,d.usage,metering,'recorded'),r=prior.result,opening=amount(d.opening);
    if(prior.actor===env.ctx.subject||opening===r.opening)return conflict('An independent reviewer must confirm a changed opening reading.');
    if((await related(env,'apply_equipment_hourly_rate',r.equipmentId)).some(line=>line.result.usageId===prior.recordId))return conflict('This meter interval already supports an internal job charge.');
    const reading=await readings(env,r.equipmentId,r.start,r.end,opening,r.closing,prior.recordId);
    return {prior,status:'recorded',data:{usage:pin(prior),opening,evidence:reference(d.evidence),reason:reason(d.reason)},
      result:{...r,...reading,corrects:pin(prior),summary:'Corrected measured use: '+reading.usageHours+' hours.'}};
  }
}];
