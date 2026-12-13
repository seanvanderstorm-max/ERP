import type {V} from '../../claims/amendment-base.js';
import {conflict} from '../count-journal.js';
import {oneOf} from './common.js';
import {field,history,lockBranch,pin,reason,reference,table,type Definition,type Env} from './journal.js';
import {assetField,instant,sourceEquipment} from './p8bp.js';
import {booking,related} from './p8bt.js';
export const defect='report_equipment_defect';
export async function defectFacts(env:Env,equipmentId:string,at:string){
  const reports=await related(env,defect,equipmentId);
  return reports.filter(e=>e.result.reportedAt<=at).map(e=>({event:e,
    active:e.status!=='cleared'||e.result.clearedAt>at}));
}
export async function effectiveCondition(env:Env,asset:V,at:string){
  const facts=await defectFacts(env,asset.recordId,at),unit=asset.result.asset;
  if(facts.some(x=>x.active&&x.event.result.severity==='blocks_use'))return 'defective';
  if(unit.condition==='defective'&&facts.some(x=>!x.active&&x.event.result.sourceConditionRevision===unit.conditionRevision&&x.event.result.severity==='blocks_use'))return 'ready';
  return unit.condition;
}
export async function assertDispatchable(env:Env,event:V){
  const now=new Date().toISOString(),condition=await effectiveCondition(env,event,now);
  if(condition!=='ready'){
    const blocks=(await defectFacts(env,event.recordId,now)).filter(x=>x.active&&x.event.result.severity==='blocks_use');
    return conflict('Equipment '+event.result.asset.tag+' is '+condition+(blocks.length?' under defect '+blocks[0]!.event.recordId:'.'));
  }
}
export async function assertEquipmentBookingReady(env:Env,equipmentId:string){
  const asset=(await history(env.c,env.branchId,equipmentId)).at(-1)?.event;
  if(!asset)return conflict('The booked equipment is unavailable.');
  await assertDispatchable(env,asset);
}
export async function guardProductionEquipment(env:Env,planId:string,proposed:V){
  await lockBranch(env);
  const ids=await env.c.query('SELECT record_id FROM '+table+
    " WHERE branch_id=$1 AND operation=$2 AND revision=1 AND event#>>'{result,plan,id}'=$3 ORDER BY record_id",[env.branchId,booking,planId]);
  for(const row of ids.rows){
    const latest=(await history(env.c,env.branchId,row.record_id)).at(-1)!.event,r=latest.result;
    if(latest.status!=='approved')continue;
    if(r.crewId!==proposed.crewId||!proposed.intervals.some((i:V)=>i.start<=r.start&&r.end<=i.end))
      return conflict('Release or revise equipment booking '+latest.recordId+' before changing its crew or scheduled interval.');
    await assertEquipmentBookingReady(env,r.equipmentId);
  }
}
export const actions:Definition[]=[{
  phase:'P8BY',action:defect,title:'Record an equipment defect',
  fields:[assetField(),{...field('severity','Dispatch effect','select'),choices:['blocks_use','advisory']},
    field('at','Observation time with UTC offset','text'),field('description','Observed defect','textarea'),field('evidence','Inspection evidence','text')],
  async execute(env,d){
    const a=await sourceEquipment(env,d.equipment),at=instant(d.at);
    if(at<a.result.asset.at)return conflict('The observation cannot precede the selected custody edition.');
    const severity=oneOf(d.severity,['blocks_use','advisory']),description=reason(d.description),evidence=reference(d.evidence);
    return {status:'active',data:{equipment:pin(a),severity,at,description,evidence},result:{equipmentId:a.recordId,tag:a.result.asset.tag,
      severity,description,reportedAt:at,sourceConditionRevision:a.result.asset.conditionRevision??null,summary:a.result.asset.tag+' · '+description}};
  }
}];
