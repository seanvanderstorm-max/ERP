import {bad,id,positive,sha,type V} from '../../claims/amendment-base.js';
import {effectiveProduction,productionAccess,productionRow} from '../../production/service.js';
import {getRecord} from '../../records/repository.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {field,history,notFound,pin,reference,table,type Definition,type Env} from './journal.js';
import {assetField,instant,register,sourceEquipment} from './p8bp.js';
export const booking='request_equipment_booking';
export const planAccess=['production:read','jobs:read','contracts:read','purchasing:read','material-receipts:read','delivery-resolution:read','documents:read'];
export async function scheduled(env:Env,source:V){
  productionAccess(env.ctx);
  if(!source||!positive(source.revision)||!sha(source.sha256))return bad('Select an approved production plan and its edition.');
  const row=await productionRow(env.c,env.ctx,id(source.id));
  if(row.branchId!==env.branchId||row.kind!=='plan')return notFound();
  const current=await effectiveProduction(env.c,row);
  if(!current||current.state!=='approved'||row.effectiveRevision!==source.revision||proposalHash(current)!==source.sha256)
    return conflict('This approved production plan changed. Select its current edition.');
  const job=await getRecord(env.c,env.ctx,'jobs',current.jobId);
  if(job.branchId!==env.branchId||job.state==='archived')return conflict('The scheduled job is no longer available in this branch.');
  return {plan:current,job:{id:job.id,revision:job.revision},source:{id:row.id,revision:row.effectiveRevision,sha256:source.sha256}};
}
export async function related(env:Env,action:string,equipmentId:string){
  const ids=await env.c.query('SELECT record_id FROM '+table+
    " WHERE branch_id=$1 AND operation=$2 AND revision=1 AND event#>>'{result,equipmentId}'=$3 ORDER BY record_id",
    [env.branchId,action,equipmentId]);
  const items:V[]=[];
  for(const row of ids.rows)items.push((await history(env.c,env.branchId,row.record_id)).at(-1)!.event);
  return items;
}
export const intersects=(a:string,b:string,c:string,d:string)=>a<d&&c<b;
export async function bookings(env:Env,equipmentId:string,start:string,end:string){
  return (await related(env,booking,equipmentId)).filter(e=>intersects(start,end,e.result.start,e.result.end)&&e.status!=='cancelled');
}
export async function availability(env:Env,equipmentId:string,at:string){
  productionAccess(env.ctx);
  const tape=await history(env.c,env.branchId,equipmentId);
  if(tape[0]?.event.operation!==register)return notFound();
  const event=tape.map(x=>x.event).filter(x=>x.result.asset.at<=at).at(-1);
  if(!event)return {asOf:at,equipmentId,state:'unregistered',bookings:[]};
  const {disposedOn}=await import('./disposed.js'),retired=await disposedOn(env,equipmentId);
  if(retired&&retired<=at.slice(0,10))return {asOf:at,equipmentId,equipment:pin(event),tag:event.result.asset.tag,state:'disposed',custody:'disposed',condition:event.result.asset.condition,bookings:[]};
  const upcoming=(await related(env,booking,equipmentId)).filter(e=>e.result.start<=at&&at<e.result.end&&e.status!=='cancelled');
  const asset=event.result.asset,hard=upcoming.find(e=>e.status==='approved');
  const {effectiveCondition}=await import('./p8by.js');
  const condition=await effectiveCondition(env,event,at);
  const state=condition!=='ready'?'held':asset.custody!=='yard'?asset.custody:hard?'reserved':upcoming.length?'requested':'available';
  return {asOf:at,equipmentId,equipment:pin(event),tag:asset.tag,state,custody:asset.custody,condition,
    bookings:upcoming.map(e=>({booking:pin(e),status:e.status,plan:e.result.plan,crewId:e.result.crewId,jobId:e.result.jobId,start:e.result.start,end:e.result.end}))};
}
export const actions:Definition[]=[{
  phase:'P8BT',action:booking,title:'Request an equipment booking',access:planAccess,
  fields:[assetField(),field('plan','Approved production plan','production_plan'),field('start','Booking start with UTC offset','text'),
    field('end','Booking end with UTC offset','text'),field('sourceReference','Booking request reference','text')],
  async execute(env,d){
    const asset=await sourceEquipment(env,d.equipment),scheduledPlan=await scheduled(env,d.plan);
    const start=instant(d.start,false),end=instant(d.end,false);
    if(end<=start||!scheduledPlan.plan.data.intervals.some((i:V)=>i.start<=start&&end<=i.end))
      return conflict('Choose a positive interval inside a scheduled crew work period.');
    const sourceReference=reference(d.sourceReference),common={equipmentId:asset.recordId,plan:scheduledPlan.source,start,end,
      crewId:scheduledPlan.plan.data.crewId,jobId:scheduledPlan.plan.jobId,job:scheduledPlan.job};
    return {status:'requested',data:{equipment:pin(asset),plan:scheduledPlan.source,start,end,sourceReference},
      result:{...common,summary:asset.result.asset.tag+' requested '+start+' through '+end+'.'}};
  }
}];
