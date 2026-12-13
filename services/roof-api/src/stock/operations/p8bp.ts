import {bad,date,id,wording,type V} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {oneOf,pinnedOperation,unused} from './common.js';
import {field,history,notFound,operation,pin,reference,table,type Definition,type Env} from './journal.js';

export const register='register_equipment';
export const assetField=()=>operation('equipment','Equipment',register,'registered');
export const sourceEquipment=(env:Env,value:V)=>pinnedOperation(env,value,register,'registered');
export const place=(value:unknown)=>wording(value,160,'the equipment location');
export const normal=(value:string)=>value.normalize('NFKC').trim().replace(/\s+/g,' ').toUpperCase();
export function instant(value:unknown,actual=true){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value))
    return bad('Enter a dated time with an explicit UTC offset.');
  date(value.slice(0,10));
  const time=Date.parse(value);
  if(!Number.isFinite(time)||actual&&time>Date.now())return bad('Enter a valid observed time through now.');
  return new Date(time).toISOString();
}
export function later(value:unknown,baseline:string){
  const at=instant(value);
  if(at<=baseline)return conflict('The effective time must follow the last recorded change to this equipment.');
  return at;
}
export async function custodian(env:Env,value:unknown){
  const memberId=id(value);
  const r=await env.c.query('SELECT 1 FROM roof_ops.identity_member WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND $4=ANY(branch_ids) AND disabled_at IS NULL',
    [env.ctx.tenantId,env.ctx.entityId,memberId,env.branchId]);
  if(!r.rowCount)return notFound();
  return memberId;
}
export function updateAsset(prior:V,data:V,patch:V,summary:string,more:V={}){
  return {prior,status:'registered',data:{...data,equipment:pin(prior)},
    result:{...more,asset:{...prior.result.asset,...patch},summary}};
}
export async function assetPage(env:Env,search:string,after:string|null,limit:number){
  const ids=await env.c.query('SELECT root.record_id FROM '+table+' root CROSS JOIN LATERAL (SELECT j.event FROM '+table+
    ' j WHERE j.branch_id=root.branch_id AND j.record_id=root.record_id ORDER BY j.revision DESC LIMIT 1) curr '+
    'WHERE root.branch_id=$1 AND root.operation=$2 AND root.revision=1 AND ($3::uuid IS NULL OR root.record_id>$3) '+
    "AND ($4='' OR strpos(lower(concat_ws(' ',curr.event#>>'{result,asset,tag}',curr.event#>>'{result,asset,serial}',curr.event#>>'{result,asset,name}',curr.event#>>'{result,asset,location}')),lower($4))>0) "+
    'ORDER BY root.record_id LIMIT $5',[env.branchId,register,after,search,limit+1]);
  const items=[];
  for(const row of ids.rows.slice(0,limit)){
    const latest=(await history(env.c,env.branchId,row.record_id)).at(-1)!.event;
    const {effectiveCondition}=await import('./p8by.js');
    const condition=await effectiveCondition(env,latest,new Date().toISOString());
    const {disposedOn}=await import('./disposed.js'),retired=await disposedOn(env,latest.recordId);
    items.push({equipment:pin(latest),...latest.result.asset,condition,...(retired?{custody:'disposed',disposedOn:retired}:{})});
  }
  return {items,nextAfterId:ids.rows.length>limit?items.at(-1)!.equipment.recordId:null};
}
export const actions:Definition[]=[{
  phase:'P8BP',action:register,title:'Register equipment',fields:[
    field('tag','Equipment tag','text'),field('serial','Serial number','text'),field('name','Equipment description','text'),
    {...field('ownership','Ownership','select'),choices:['owned','rented']},field('ownerReference','Owner or rental source','text'),
    field('custodianId','Custodian','member'),field('location','Current location','text'),field('at','Custody start with UTC offset','text')],
  async execute(env,d){
    const tag=wording(d.tag,96,'the equipment tag'),serial=wording(d.serial,128,'the serial number'),name=wording(d.name,160,'the equipment description');
    const identity=proposalHash(normal(serial));await unused(env,register,identity);
    if((await env.c.query('SELECT 1 FROM '+table+" WHERE branch_id=$1 AND operation=$2 AND revision=1 AND event#>>'{result,asset,tagKey}'=$3",
      [env.branchId,register,normal(tag)])).rowCount)return conflict('This equipment tag is already registered in this branch.');
    const asset={tag,tagKey:normal(tag),serial,name,ownership:oneOf(d.ownership,['owned','rented']),ownerReference:reference(d.ownerReference),
      holderId:await custodian(env,d.custodianId),location:place(d.location),at:instant(d.at),custody:'yard',condition:'ready'};
    return {status:'registered',data:{tag,serial,name,ownership:asset.ownership,ownerReference:asset.ownerReference,custodianId:asset.holderId,location:asset.location,at:asset.at},
      result:{identity,asset,summary:tag+' · '+serial+' · '+asset.location}};
  }
}];
