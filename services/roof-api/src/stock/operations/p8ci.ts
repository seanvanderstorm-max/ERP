import {type V} from '../../claims/amendment-base.js';
import {financeMember} from '../../finance/service.js';
import {conflict} from '../count-journal.js';
import {oneOf,pinnedOperation,unused} from './common.js';
import {date,field,history,operation,pin,reason,reference,table,type Definition,type Env} from './journal.js';
import {assetField,sourceEquipment} from './p8bp.js';
import {billIdentity,usedBill} from './p8cd.js';
import {lineAccess,payableLine} from './stock-payable-source.js';
import {moneyWrite} from './stock-value-position.js';

export const acquire='record_asset_acquisition',component='add_asset_acquisition_cost';
export const access=[...lineAccess];
export const acquisitionField=()=>operation('acquisition','Asset acquisition',acquire,'assembled');
export async function assetEvents(env:Env,actions:string[],key:string,id:string){
  const rows=(await env.c.query('SELECT record_id,revision FROM '+table+" WHERE branch_id=$1 AND event->>'action'=ANY($2::text[]) AND event#>>ARRAY['result',$3::text]=$4 ORDER BY entry_sequence",
    [env.branchId,actions,key,id])).rows,out:V[]=[];
  for(const r of rows)out.push((await history(env.c,env.branchId,r.record_id,r.revision)).at(-1)!.event);
  return out;
}
export async function packet(env:Env,a:V){
  const extras=await assetEvents(env,[component],'acquisitionId',a.recordId),rows=[];
  for(const e of [a,...extras]){
    const b=await payableLine(env,e.data.billLine,'bill','asset');
    if(b.amount.toString()!==e.result.lineTotalCents||b.vendorId!==e.result.vendorId)return conflict('An accepted acquisition component source changed.');
    rows.push({type:e.result.componentType,description:e.result.description,source:pin(e),billLine:b.pin,supplierDocument:b.reference,vendorId:b.vendorId,
      invoiceDate:b.date,eligibleCents:e.result.eligibleCents,excludedCents:e.result.excludedCents,lineTotalCents:e.result.lineTotalCents});
  }
  return {rows,costCents:String(rows.reduce((n,e)=>n+BigInt(e.eligibleCents),0n))};
}
const billField=()=>field('billLine','Accepted supplier bill line','payable-bill');
async function cost(env:Env,d:V,type:string){
  const b=await payableLine(env,d.billLine,'bill','asset');
  if((await usedBill(env,b.pin)).length||b.amount<=0n)return conflict('Choose a positive supplier line unused by another financial record.');
  const tax=BigInt(b.line.taxCents),excluded=oneOf(d.taxTreatment,['include_nonrecoverable','exclude_tax'])==='exclude_tax'?tax:0n;
  if(b.amount<=excluded)return conflict('The line has no eligible acquisition cost.');
  return {bill:b,details:{billKey:billIdentity(b.pin),vendorId:b.vendorId,sourceJobId:b.jobId,supplierDocument:b.reference,invoiceDate:b.date,componentType:type,
    description:reference(d.description),lineTotalCents:String(b.amount),eligibleCents:String(b.amount-excluded),excludedCents:String(excluded),taxCents:String(tax),freightCents:String(b.line.freightCents)}};
}
const costFields=[billField(),field('description','Purchased item or service','text'),{...field('taxTreatment','Amount retained for asset review','select'),choices:['exclude_tax','include_nonrecoverable']},field('evidence','Acquisition support and eligibility','textarea')];
export const actions:Definition[]=[{
  phase:'P8CI',action:acquire,title:'Assemble a fixed-asset acquisition',access,actionGrants:moneyWrite,fields:[assetField(),field('acquiredOn','Acquisition date','date'),...costFields],
  async execute(env,d){
    await financeMember(env.c,env.ctx,'finance:write',false);
    const a=await sourceEquipment(env,d.equipment),day=date(d.acquiredOn);
    if(a.result.asset.ownership!=='owned')return conflict('Only company-owned equipment can enter the asset acquisition register.');
    await unused(env,acquire,a.recordId);const {bill,details}=await cost(env,d,'purchase');
    return {status:'assembled',data:{equipment:pin(a),acquiredOn:day,billLine:bill.pin,description:details.description,taxTreatment:d.taxTreatment,evidence:reason(d.evidence)},result:{identity:a.recordId,equipmentId:a.recordId,
      tag:a.result.asset.tag,acquiredOn:day,...details,summary:'Acquisition of '+a.result.asset.tag+' from '+bill.reference+'.'}};
  }
},{
  phase:'P8CI',action:component,title:'Add an eligible acquisition component',access,actionGrants:moneyWrite,fields:[acquisitionField(),{...field('componentType','Component category','select'),choices:['delivery','installation','preparation']},...costFields],
  async execute(env,d){
    await financeMember(env.c,env.ctx,'finance:write',false);const a=await pinnedOperation(env,d.acquisition,acquire,'assembled'),kind=oneOf(d.componentType,['delivery','installation','preparation']);
    if((await assetEvents(env,['decide_asset_classification'],'acquisitionId',a.recordId)).length)return conflict('The controller has already classified this acquisition.');
    const position=await packet(env,a),{bill,details}=await cost(env,d,kind);
    const rows=[...position.rows,{type:kind,description:details.description,billLine:bill.pin,eligibleCents:details.eligibleCents,excludedCents:details.excludedCents,supplierDocument:bill.reference}];
    return {status:'added',data:{acquisition:pin(a),billLine:bill.pin,componentType:kind,description:details.description,taxTreatment:d.taxTreatment,evidence:reason(d.evidence)},result:{acquisitionId:a.recordId,equipmentId:a.result.equipmentId,
      tag:a.result.tag,...details,rows,costCents:String(BigInt(position.costCents)+BigInt(details.eligibleCents)),summary:'Added '+kind+' to '+a.result.tag+' using '+bill.reference+'.'}};
  }
}];
