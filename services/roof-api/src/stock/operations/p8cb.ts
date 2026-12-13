import {bad,date as day,id,positive,type V} from '../../claims/amendment-base.js';
import {exact} from '../../estimates/calculation.js';
import {fetchPurchase,purchasingAccess} from '../../purchasing/service.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {oneOf} from './common.js';
import {date,field,notFound,pin,reference,type Definition,type Env} from './journal.js';
import {assetField,sourceEquipment} from './p8bp.js';
import {related} from './p8bt.js';
import {cents} from './stock-value-math.js';
import {financialRead,moneyWrite} from './stock-value-position.js';
export const rental='start_equipment_rental';
export const purchasingGrants=['purchasing:read','jobs:read','estimates:read','inspections:read','properties:read','customers:read'];
export const rentalAccess=[...financialRead,...purchasingGrants];
export async function supplier(env:Env,value:V){
  exact(value,['id','revision']);purchasingAccess(env.ctx);
  const r=await fetchPurchase(env.c,env.ctx,id(value.id),'vendor');
  if(r.branchId!==env.branchId)return notFound();
  if(!positive(value.revision)||r.revision!==value.revision||r.state!=='active')return conflict('Select the current active supplier edition.');
  const v=(await env.c.query('SELECT snapshot_sha256,snapshot FROM roof_ops.purchase_version WHERE record_id=$1 AND number=$2',[r.id,r.revision])).rows[0];
  if(!v||proposalHash(v.snapshot)!==v.snapshot_sha256||proposalHash(r)!==v.snapshot_sha256)return conflict('The supplier evidence could not be verified.');
  return {id:r.id,revision:r.revision,sha256:v.snapshot_sha256,name:r.data.name};
}
export const previousDate=(s:string)=>new Date(Date.parse(s+'T00:00:00Z')-86400000).toISOString().slice(0,10);
export function rentalDays(start:string,end:string,calendar:string){
  if(end<start)return 0;
  const from=new Date(start+'T00:00:00Z'),days=Math.round((Date.parse(end+'T00:00:00Z')-from.getTime())/86400000)+1;
  if(calendar==='all_days')return days;
  let total=Math.floor(days/7)*5;
  for(let i=0;i<days%7;i++){const dow=(from.getUTCDay()+i)%7;if(dow!==0&&dow!==6)total++;}
  return total;
}
export function accrued(terms:V,end:string):bigint{
  if(end<terms.onHire)return 0n;
  return BigInt(Math.max(terms.minimumDays,rentalDays(terms.onHire,end,terms.calendar)))*BigInt(terms.dailyCents);
}
export const actions:Definition[]=[{
  phase:'P8CB',action:rental,title:'Record equipment rental terms and on-hire',access:rentalAccess,actionGrants:moneyWrite,
  fields:[assetField(),field('supplier','Rental supplier','equipment_vendor'),field('onHire','First billable day','date'),field('expectedOffHire','Expected last billable day','date'),
    {...field('calendar','Billable calendar','select'),choices:['all_days','weekdays']},field('minimumDays','Minimum billable days','integer'),
    field('dailyCents','Daily rental rate','money'),field('agreement','Signed rental agreement','text')],
  async execute(env,d){
    const a=await sourceEquipment(env,d.equipment),s=await supplier(env,d.supplier),onHire=date(d.onHire),expectedOffHire=day(d.expectedOffHire);
    if(a.result.asset.ownership!=='rented'||expectedOffHire<onHire)return conflict('Select rented equipment and an expected end on or after its first billable day.');
    if(!Number.isSafeInteger(d.minimumDays)||d.minimumDays<0||d.minimumDays>3660)return bad('Enter a minimum from zero through 3,660 billable days.');
    const q=cents(d.dailyCents);if(q<=0n)return bad('Enter a positive rental day rate.');
    const existing=await related(env,rental,a.recordId);
    if(existing.some(r=>r.status!=='off_hire_confirmed'||r.result.offHireOn>=onHire))return conflict('This equipment already has an overlapping or unconfirmed rental.');
    const terms={onHire,expectedOffHire,minimumDays:d.minimumDays,dailyCents:String(q),calendar:oneOf(d.calendar,['all_days','weekdays']),agreement:reference(d.agreement)};
    return {status:'on_hire',data:{equipment:pin(a),supplier:s,...terms},result:{equipmentId:a.recordId,tag:a.result.asset.tag,supplier:s,...terms,
      minimumCents:String(BigInt(terms.minimumDays)*q),expectedTermCents:String(accrued(terms,expectedOffHire)),summary:a.result.asset.tag+' on hire from '+s.name+'.'}};
  }
}];
