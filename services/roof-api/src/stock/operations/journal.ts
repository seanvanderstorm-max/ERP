import {randomUUID} from 'node:crypto';
import {stockFinanceContext} from './finance-scope.js';
import type {PoolClient} from 'pg';
import type {RequestContext} from '../../auth/context.js';
import {bad,id,positive,sha,wording,type V} from '../../claims/amendment-base.js';
import {collectionMember} from '../../claim-collections/collection-job-journal.js';
import {ApiError} from '../../domain/errors.js';
import {quantity,quantityText} from '../../material-receipts/calculation.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,countDay,countHistory} from '../count-journal.js';

export const table='roof_ops.inventory_operation_event';
export const notFound=():never=>{throw new ApiError('NOT_FOUND',404,'This inventory record was not found.');};
const corrupt=():never=>{throw new ApiError('INVENTORY_INTEGRITY',503,'The saved inventory event could not be verified.');};
export type Env={c:PoolClient;ctx:RequestContext;branchId:string};
export type Change={status:string;data:V;result:V;stockId?:string|null;assigneeId?:string|null;prior?:V};
export type Field={key:string;label:string;type:string;referenceActions?:string[];referenceStatuses?:string[];choices?:string[]};
export type Definition={phase:string;action:string;title:string;fields:Field[];review?:boolean;access?:string[];actionGrants?:string[];execute:(env:Env,data:V)=>Promise<Change>};
export const field=(key:string,label:string,type:string):Field=>({key,label,type});
export const operation=(key:string,label:string,action:string,status:string):Field=>({key,label,type:'operation',referenceActions:[action],referenceStatuses:[status]});
export function amount(value:unknown){
  if(typeof value!=='string'||!/^(0|[1-9]\d{0,11})(\.\d{1,3})?$/.test(value))return bad('Enter a nonnegative stock quantity with up to three decimal places.');
  return quantityText(quantity(value));
}
export const reason=(value:unknown)=>wording(value,1000,'the reason');
export const reference=(value:unknown)=>wording(value,240,'the evidence reference');
export const date=countDay;
export const canonical=(from:V)=>Object.fromEntries(['usable','damaged','quarantined','thirdParty'].map(k=>[k,amount(from[k])]));
export const stockFields=[field('stockId','Stock count','stock'),field('sourceRevision','Accepted edition','integer'),field('sourceSha256','Accepted edition checksum','sha256')];
export async function source(env:Env,data:V){
  const stockId=id(data.stockId);
  if(!positive(data.sourceRevision)||!sha(data.sourceSha256))return bad('Choose an accepted count edition and checksum.');
  const event=(await countHistory(env.c,env.branchId,stockId,data.sourceRevision)).at(-1)?.event;
  if(!event)return notFound();
  if(event.revision!==data.sourceRevision||event.status!=='accepted'||event.sha256!==data.sourceSha256)return conflict('The source edition must be an accepted count with the selected checksum.');
  return event;
}
type Receipt={event:V;command:V;requestKey:string;requestSha256:string};
export async function history(c:PoolClient,branchId:string,recordId:string,through?:number):Promise<Receipt[]>{
  const rows=(await c.query('SELECT * FROM '+table+' WHERE branch_id=$1 AND record_id=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[branchId,recordId,through??null])).rows;
  const result:Receipt[]=[];
  for(const row of rows){
    const e=row.event,prev=result.at(-1)?.event;
    if(!e||e.id!==row.id||e.recordId!==recordId||e.branchId!==branchId||e.actor!==row.actor||e.operation!==row.operation||
      e.stockId!==row.stock_id||e.assigneeId!==row.assigned_to||e.status!==row.status||e.financialEffect!=='none'||e.revision!==row.revision||
      e.revision!==(prev?.revision??0)+1||e.previousSha256!==(prev?.sha256??null)||row.previous_sha256!==e.previousSha256||
      row.previous_revision!==(prev?.revision??null)||(!prev?(e.id!==recordId||e.action!==e.operation):(e.operation!==prev.operation||e.stockId!==prev.stockId||e.assigneeId!==prev.assigneeId))||
      !row.command||row.command.action!==e.action||proposalHash({branchId,...row.command})!==row.request_sha256||proposalHash(e)!==row.event_sha256)return corrupt();
    result.push({event:{...e,sha256:row.event_sha256},requestKey:row.request_key,requestSha256:row.request_sha256,command:row.command});
  }
  return result;
}
export async function priorOperation(env:Env,recordId:unknown,operation:string,status:string){
  const rows=await history(env.c,env.branchId,id(recordId)),latest=rows.at(-1)?.event;
  if(!latest)return notFound();
  if(latest.operation!==operation||latest.status!==status)return conflict('Choose an eligible '+operation.replaceAll('_',' ')+' record.');
  return latest;
}
export function pin(e:V){return {recordId:e.recordId,revision:e.revision,sha256:e.sha256};}
export async function lockBranch(env:Env){
  await env.c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['inventory-operations',env.ctx.tenantId,env.ctx.entityId,env.branchId])]);
}
export async function submit(env:Env,command:V,key:string,phase:string,execute:()=>Promise<Change>){
  const {ctx,c,branchId}=env,requestHash=proposalHash({branchId,...command});
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['inventory-idempotency',ctx.tenantId,ctx.entityId,ctx.subject,key])]);
  await lockBranch(env);
  const seen=(await c.query('SELECT request_sha256,record_id,revision FROM '+table+' WHERE actor=$1 AND request_key=$2',[ctx.subject,key])).rows[0];
  if(seen){
    if(seen.request_sha256!==requestHash)return conflict('This request key was used for another inventory operation.');
    const event=(await history(c,branchId,seen.record_id,seen.revision)).at(-1)?.event;
    if(!event)return corrupt();
    return {event,replayed:true};
  }
  if(command.action==='replay_field_scan'){const {previousScan}=await import('./p8ae.js');const previous=await previousScan(env,command);if(previous)return {event:previous,replayed:true};}
  if(command.data?.equipment?.recordId&&['transfer_equipment_custody','request_equipment_booking','checkout_booked_equipment','start_equipment_rental'].includes(command.action)){
    const {disposedOn}=await import('./disposed.js');if(await disposedOn(env,id(command.data.equipment.recordId)))return conflict('Disposed equipment is no longer available for new custody or scheduling.');
  }
  const change=await execute(),prior=change.prior,eventId=randomUUID();
  if(prior){const {sameReadScope}=await import('./common.js');if(!sameReadScope(prior.operation,command.action))return conflict('Create a separate restricted record for this operation.');}
  const e={id:eventId,recordId:prior?.recordId??eventId,operation:prior?.operation??command.action,phase,action:command.action,
    revision:(prior?.revision??0)+1,previousSha256:prior?.sha256??null,branchId,stockId:prior?.stockId??change.stockId??null,
    assigneeId:prior?.assigneeId??change.assigneeId??null,actor:ctx.subject,createdAt:new Date().toISOString(),status:change.status,
    data:change.data,result:change.result,financialEffect:'none'},digest=proposalHash(e);
  await c.query('INSERT INTO '+table+'(tenant_id,entity_id,branch_id,record_id,id,revision,stock_id,assigned_to,actor,operation,status,'+
    'previous_revision,previous_sha256,event,event_sha256,request_key,command,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)',
    [ctx.tenantId,ctx.entityId,branchId,e.recordId,e.id,e.revision,e.stockId,e.assigneeId,e.actor,e.operation,e.status,prior?.revision??null,
      e.previousSha256,e,digest,key,command,requestHash]);
  return {event:{...e,sha256:digest},replayed:false};
}
export async function preserveOperations(c:PoolClient,ctx:RequestContext){
  const grants=['material-receipts:read','material-receipts:export'];
  if(!grants.every(g=>ctx.grants.includes(g)))return [];
  const rows=(await c.query('SELECT e.branch_id,e.record_id,e.operation FROM '+table+' e JOIN roof_ops.branch b ON (b.tenant_id,b.entity_id,b.id)=(e.tenant_id,e.entity_id,e.branch_id) '+
    'WHERE e.branch_id=ANY($1::uuid[]) AND b.disabled_at IS NULL AND e.revision=1 ORDER BY e.branch_id,e.record_id',[ctx.branchIds])).rows;
  if(!rows.length)return [];
  await import('./catalog.js');
  const {visible}=await import('./common.js');
  const active=await stockFinanceContext(c,await collectionMember(c,ctx,grants));
  if(!grants.every(g=>active.grants.includes(g)))return [];
  const {closeOperations,mayReadClose}=await import('./close-read-scope.js');
  const canReadClose=await mayReadClose(c,active);
  const out:Receipt[]=[];
  for(const row of rows)if(active.branchIds.includes(row.branch_id)&&visible(active,row.operation)&&(!closeOperations.has(row.operation)||canReadClose))out.push(...await history(c,row.branch_id,row.record_id));
  return out;
}
