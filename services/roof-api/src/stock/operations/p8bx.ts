import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {decimal,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {amount,field,history,operation,pin,reference,table,type Definition,type Env} from './journal.js';
import {assetField,instant,normal,sourceEquipment} from './p8bp.js';
import {related} from './p8bt.js';
import {metering} from './p8bw.js';
export const maintenance='schedule_equipment_maintenance';
export async function lastMeter(env:Env,equipmentId:string,at:string){
  const records=(await related(env,metering,equipmentId)).filter(r=>r.result.end<=at)
    .sort((a,b)=>b.result.end.localeCompare(a.result.end));
  return records[0]??null;
}
export async function duePage(env:Env,at:string,after:string|null,limit:number){
  const items=[];let cursor=after;
  while(items.length<=limit){
    const rows=(await env.c.query('SELECT record_id FROM '+table+' WHERE branch_id=$1 AND operation=$2 AND revision=1 AND ($3::uuid IS NULL OR record_id>$3) ORDER BY record_id LIMIT 100',[env.branchId,maintenance,cursor])).rows;
    for(const row of rows){
      cursor=row.record_id;
      const trail=await history(env.c,env.branchId,row.record_id),rule=trail.map(x=>x.event).filter(e=>e.result.effectiveAt<=at).at(-1);
      if(!rule)continue;
      const meter=await lastMeter(env,rule.result.equipmentId,at);
      if(meter&&scaled(meter.result.closing)>=scaled(rule.result.dueHours)){
        items.push({rule:pin(rule),equipmentId:rule.result.equipmentId,tag:rule.result.tag,service:rule.result.service,
          dueHours:rule.result.dueHours,currentHours:meter.result.closing,meter:pin(meter)});
        if(items.length>limit)break;
      }
    }
    if(rows.length<100)break;
  }
  return {asOf:at,items:items.slice(0,limit),nextAfterId:items.length>limit?items[limit-1]!.rule.recordId:null};
}
export const actions:Definition[]=[{
  phase:'P8BX',action:maintenance,title:'Schedule preventive equipment maintenance',fields:[assetField(),field('service','Service task','text'),
    field('dueHours','First due meter hours','decimal'),field('repeatHours','Repeat interval hours','decimal'),field('at','Rule effective time with UTC offset','text'),field('evidence','Maintenance schedule evidence','text')],
  async execute(env,d){
    const a=await sourceEquipment(env,d.equipment),service=reference(d.service),dueHours=amount(d.dueHours),repeatHours=positiveAmount(d.repeatHours),effectiveAt=instant(d.at);
    const registered=(await history(env.c,env.branchId,a.recordId,1))[0]!.event;
    if(effectiveAt<registered.result.asset.at)return conflict('The rule cannot precede equipment registration.');
    const identity=proposalHash([a.recordId,normal(service)]);await unused(env,maintenance,identity);
    return {status:'scheduled',data:{equipment:pin(a),service,dueHours,repeatHours,at:effectiveAt,evidence:reference(d.evidence)},
      result:{identity,equipmentId:a.recordId,tag:a.result.asset.tag,service,dueHours,repeatHours,effectiveAt,summary:service+' due at '+dueHours+' hours.'}};
  }
},{
  phase:'P8BX',action:'record_equipment_service',title:'Record preventive equipment service',
  fields:[operation('rule','Maintenance rule',maintenance,'scheduled'),field('at','Service time with UTC offset','text'),field('evidence','Completed service evidence','text')],
  async execute(env,d){
    const r=await pinnedOperation(env,d.rule,maintenance,'scheduled'),effectiveAt=instant(d.at);
    if(effectiveAt<=r.result.effectiveAt)return conflict('The service must follow the current maintenance rule.');
    const meter=await lastMeter(env,r.result.equipmentId,effectiveAt);if(!meter)return conflict('Record the equipment meter observation for this service.');
    const dueHours=decimal(scaled(meter.result.closing)+scaled(r.result.repeatHours));
    return {prior:r,status:'scheduled',data:{rule:pin(r),at:effectiveAt,evidence:reference(d.evidence)},
      result:{...r.result,effectiveAt,dueHours,meter:pin(meter),summary:r.result.service+' serviced; next due at '+dueHours+' hours.'}};
  }
}];
