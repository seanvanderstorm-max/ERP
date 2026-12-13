import type {PoolClient} from 'pg';
import {stockFinanceContext} from './operations/finance-scope.js';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,headPin,wording,type V} from '../claims/amendment-base.js';
import {collectionMember} from '../claim-collections/collection-job-journal.js';
import {sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {quantity,quantityText} from '../material-receipts/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';

export const countRead='material-receipts:read',countWrite='material-receipts:write',countReview='material-receipts:accept';
export const countTable='roof_ops.stock_count_event';
export const stockTextKey=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
export function countDay(input:unknown){
  const day=sourceDay(input);
  if(day>calendarDay(new Date().toISOString(),'America/Chicago'))return bad('Select a count date through today in Texas.');
  return day;
}
export const missing=():never=>{throw new ApiError('NOT_FOUND',404,'This branch stock count was not found.');};
export const conflict=(message:string):never=>{throw new ApiError('STOCK_COUNT_CONFLICT',409,message);};
const corrupt=():never=>{throw new ApiError('STOCK_COUNT_INTEGRITY',503,'The original stock count or its review could not be verified.');};
const same=(a:unknown,b:unknown)=>proposalHash(a)===proposalHash(b);
const quantityKeys=['usable','damaged','quarantined','thirdParty'];

function counted(v:unknown){
  if(typeof v!=='string'||!/^(0|[1-9]\d{0,11})(\.\d{1,3})?$/.test(v))return bad('Enter nonnegative quantities with up to twelve whole digits and three decimal places.');
  return quantityText(quantity(v));
}
function dataFields(d:V):V{
  if(!d||typeof d!=='object'||Array.isArray(d))return bad('Enter the counted stock, location and count sheet reference.');
  exact(d,['itemCode','itemName','unit','location','bin','countDate','sourceReference','ownershipBasis',...quantityKeys]);
  return {itemCode:wording(d.itemCode,64,'the item code'),itemName:wording(d.itemName,160,'the item name'),unit:wording(d.unit,40,'the counted unit'),
    location:wording(d.location,120,'the physical location'),bin:d.bin===null?null:wording(d.bin,80,'the bin'),
    countDate:sourceDay(d.countDate),sourceReference:wording(d.sourceReference,240,'the count sheet reference'),ownershipBasis:wording(d.ownershipBasis,500,'the ownership basis'),
    ...Object.fromEntries(quantityKeys.map(k=>[k,counted(d[k])]))};
}
export function countCommand(p:V):V{
  if(!p||typeof p!=='object'||Array.isArray(p))return bad('A count or review is required.');
  const head=headPin(p);
  if(p.action==='record_count'){
    exact(p,['action','expectedRevision','expectedSha256','data','reason']);
    if(!head.expectedRevision&&p.reason!==null)return bad('Leave the reason blank for the first count.');
    return {action:p.action,...head,data:dataFields(p.data),reason:head.expectedRevision?wording(p.reason,500,'the reason for this recount or correction'):null};
  }
  exact(p,['action','expectedRevision','expectedSha256','decision','reason']);
  if(p.action!=='review_count'||!['accept','return'].includes(p.decision)||!head.expectedRevision)return bad('Select an existing count and an independent decision.');
  return {action:p.action,...head,decision:p.decision,reason:wording(p.reason,500,'the count review reason')};
}
export function countIdentity(d:V){
  return proposalHash([stockTextKey(d.itemCode),stockTextKey(d.unit),stockTextKey(d.location),d.bin===null?null:stockTextKey(d.bin)]);
}
export function countQuantities(d:V){
  const owned=quantity(d.usable)+quantity(d.damaged)+quantity(d.quarantined);
  return {physical:quantityText(owned+quantity(d.thirdParty)),companyOwned:quantityText(owned),usable:d.usable,damaged:d.damaged,quarantined:d.quarantined,thirdParty:d.thirdParty};
}
export type CountReceipt={event:V;requestKey:string;requestSha256:string};
export async function countHistory(c:PoolClient,branchId:string,stockId:string,through?:number):Promise<CountReceipt[]>{
  const rows=(await c.query('SELECT *,count_date::text AS day FROM '+countTable+' WHERE branch_id=$1 AND stock_id=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[branchId,stockId,through??null])).rows;
  const result:CountReceipt[]=[];
  for(const row of rows){
    const e=row.event,prior=result.at(-1)?.event;
    try{
      if(!e||e.id!==row.id||e.stockId!==stockId||e.branchId!==branchId||e.actor!==row.actor||e.revision!==row.revision||
        e.revision!==(prior?.revision??0)+1||row.previous_revision!==(prior?.revision??null)||row.previous_sha256!==(prior?.sha256??null)||
        e.previousSha256!==row.previous_sha256||e.data.countDate!==row.day||!prior&&e.id!==stockId||e.financialEffect!=='none'||
        proposalHash(e)!==row.event_sha256||!same(dataFields(e.data),e.data)||countIdentity(e.data)!==row.key_sha256||
        prior&&countIdentity(prior.data)!==row.key_sha256||!same(countQuantities(e.data),e.quantities))return corrupt();
      const cmd=e.action==='record_count'?countCommand({action:e.action,data:e.data,reason:e.reason,expectedRevision:e.revision-1,expectedSha256:e.previousSha256}):
        countCommand({action:e.action,decision:e.status==='accepted'?'accept':'return',reason:e.reason,expectedRevision:e.revision-1,expectedSha256:e.previousSha256});
      if(e.action==='record_count'?(e.status!=='pending'||prior?.status==='pending'):
        (!['accepted','returned'].includes(e.status)||prior?.status!=='pending'||e.actor===prior.actor||!same(e.data,prior.data)))return corrupt();
      if(proposalHash({branchId,stockId:prior?stockId:null,...cmd})!==row.request_sha256)return corrupt();
    }catch{return corrupt();}
    result.push({event:{...e,sha256:row.event_sha256},requestKey:row.request_key,requestSha256:row.request_sha256});
  }
  return result;
}
export async function stockBranch(c:PoolClient,ctx:RequestContext,branchId:string,extra?:string){
  const required=extra?[countRead,extra]:[countRead],now=await collectionMember(c,ctx,required,!!extra);
  for(const g of required)requireGrant(now,g,branchId);
  const branch=extra?'SELECT id FROM roof_ops.lock_billing_branch($1)':'SELECT id FROM roof_ops.branch WHERE id=$1 AND disabled_at IS NULL';
  if(!(await c.query(branch,[branchId])).rowCount)return missing();
  return stockFinanceContext(c,now);
}
export async function stockCountPreservation(c:PoolClient,ctx:RequestContext){
  const required=[countRead,'material-receipts:export'];
  if(!required.every(g=>ctx.grants.includes(g)))return [];
  // Older manifests can be restored without a warehouse journal or a provisioned warehouse member.
  const ids=(await c.query('SELECT e.branch_id,e.stock_id FROM '+countTable+' e JOIN roof_ops.branch b ON (b.tenant_id,b.entity_id,b.id)=(e.tenant_id,e.entity_id,e.branch_id) WHERE e.revision=1 AND b.disabled_at IS NULL AND e.branch_id=ANY($1::uuid[]) ORDER BY e.branch_id,e.stock_id',[ctx.branchIds])).rows;
  if(!ids.length)return [];
  const now=await collectionMember(c,ctx,required);
  if(!required.every(g=>now.grants.includes(g)))return [];
  const result:CountReceipt[]=[];
  for(const r of ids)if(now.branchIds.includes(r.branch_id))result.push(...await countHistory(c,r.branch_id,r.stock_id));
  return result;
}
