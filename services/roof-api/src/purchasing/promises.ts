import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {quantity,quantityText} from '../material-receipts/calculation.js';
import {mapRow} from '../records/repository.js';
import {issueRow} from './issuance.js';
import {purchasingAccess} from './service.js';

const columns=`id,revision,issue_id,purchase_revision,shipment_ref,line_key,trim_scale(promised_quantity)::text AS promised_quantity,
  to_char(window_start,'YYYY-MM-DD') AS window_start,to_char(window_end,'YYYY-MM-DD') AS window_end,confirmation_source,actor_id,recorded_at`;

function day(value:unknown){
  if(typeof value!=='string'||!/^20\d\d-\d\d-\d\d$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)
    throw new ApiError('INVALID_REQUEST',400,'Enter a valid calendar date');
  return value;
}

async function latest(c:PoolClient,issueId:string){
  return (await c.query(`SELECT DISTINCT ON (id) ${columns} FROM roof_ops.purchase_delivery_promise WHERE issue_id=$1 ORDER BY id,revision DESC`,[issueId])).rows.map(mapRow);
}

export async function deliveryPromises(pool:Pool,ctx:RequestContext,issueId:string){
  purchasingAccess(ctx);
  return withScope(pool,ctx,async c=>{await issueRow(c,ctx,issueId);const rows=(await c.query(`SELECT ${columns} FROM roof_ops.purchase_delivery_promise WHERE issue_id=$1 ORDER BY recorded_at,id,revision`,[issueId])).rows.map(mapRow);
    const current=new Map<string,Record<string,any>>();
    for(const row of rows){const prior=current.get(row.id);if(!prior||prior.revision<row.revision)current.set(row.id,row);}
    return {records:[...current.values()],history:rows};});
}

export async function recordPromise(pool:Pool,ctx:RequestContext,issueId:string,input:Record<string,unknown>,key:string){
  purchasingAccess(ctx);requireGrant(ctx,'purchasing:write');
  if(!uuidPattern.test(ctx.subject))throw new ApiError('FORBIDDEN',403,'Assigned purchasing member required');
  if(typeof key!=='string'||!key.trim()||key.length>180||key!==key.trim()||/[\x00-\x1f\x7f]/.test(key))throw new ApiError('INVALID_REQUEST',400,'A stable save key is required');
  const fields=['purchaseRevision','shipmentRef','lineKey','quantity','windowStart','windowEnd','confirmationSource'];
  const correcting=input&&Object.hasOwn(input,'promiseId');
  exact(input,correcting?[...fields,'promiseId','expectedRevision']:fields);
  const priorId=correcting?input.promiseId:null,expectedRevision=correcting?input.expectedRevision:0;
  if(correcting&&(typeof priorId!=='string'||!uuidPattern.test(priorId)||!Number.isSafeInteger(expectedRevision)||Number(expectedRevision)<1))throw new ApiError('INVALID_REQUEST',400,'Open a saved window to revise its dates');
  const purchaseRevision=input.purchaseRevision,shipmentRef=estimateText(input.shipmentRef,120,true),lineKey=estimateText(input.lineKey,120,true);
  const amount=quantity(input.quantity),windowStart=day(input.windowStart),windowEnd=day(input.windowEnd);
  const source=estimateText(input.confirmationSource,500,true);
  if(!Number.isSafeInteger(purchaseRevision)||amount<=0n||windowEnd<windowStart)throw new ApiError('INVALID_REQUEST',400,'Choose a positive quantity and an ordered date range');
  const hash=proposalHash({issueId,purchaseRevision,shipmentRef,lineKey,amount:amount.toString(),windowStart,windowEnd,source,...(correcting?{priorId,expectedRevision}:{})});
  try{return await withScope(pool,ctx,async c=>{
    const assignment=(await c.query('SELECT id,branch_ids,grants FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
    if(!assignment)throw new ApiError('FORBIDDEN',403,'Active purchasing assignment required');
    const current={...ctx,branchIds:ctx.branchIds.filter(id=>assignment.branch_ids.includes(id)),grants:ctx.grants.filter(g=>assignment.grants.includes(g))};
    purchasingAccess(current);requireGrant(current,'purchasing:write');
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([ctx.tenantId,ctx.entityId,ctx.subject,key])]);
    const issue=await issueRow(c,current,issueId,true);requireGrant(current,'purchasing:write',issue.branchId);
    const existing=(await c.query(`SELECT request_hash,${columns} FROM roof_ops.purchase_delivery_promise WHERE actor_id=$1 AND command_key=$2`,[ctx.subject,key])).rows[0];
    if(existing){
      if(existing.request_hash!==hash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This save already recorded different terms');
      const {request_hash,...saved}=existing;return {record:mapRow(saved),replayed:true};
    }
    if(!['sent','acknowledged'].includes(issue.state)||issue.purchaseRevision!==purchaseRevision)throw new ApiError('STALE_SOURCE',409,'Open the issued purchase edition again');
    const line=issue.payload.document.lines.find((l:{key:string})=>l.key===lineKey);
    if(!line)throw new ApiError('INVALID_REQUEST',400,'Choose a line on this issued order');
    const shipments=(await latest(c,issueId)).filter(r=>r.lineKey===lineKey);
    const prior=priorId?shipments.find(r=>r.id===priorId):undefined;
    if(correcting){
      if(!prior||prior.revision!==expectedRevision)throw new ApiError('REVISION_CONFLICT',409,'The delivery window changed. Refresh to review its latest revision');
      if(prior.shipmentRef!==shipmentRef||quantity(prior.promisedQuantity)!==amount||prior.purchaseRevision!==purchaseRevision)throw new ApiError('STALE_SOURCE',409,'A revised window must retain its shipment and issued quantity');
      if(prior.windowStart===windowStart&&prior.windowEnd===windowEnd)throw new ApiError('INVALID_REQUEST',400,'Change a delivery date before saving a revision');
    }
    if(!correcting&&shipments.some(r=>r.shipmentRef===shipmentRef))throw new ApiError('DUPLICATE_SHIPMENT',409,'This shipment already has a saved window for this line');
    if(shipments.filter(r=>r.id!==priorId).reduce((sum,r)=>sum+quantity(r.promisedQuantity),amount)>quantity(line.quantity))throw new ApiError('QUANTITY_EXCEEDED',422,'Promised shipments exceed the issued line quantity');
    const row=(await c.query(`INSERT INTO roof_ops.purchase_delivery_promise
      (tenant_id,entity_id,issue_id,id,revision,purchase_revision,shipment_ref,line_key,promised_quantity,window_start,window_end,confirmation_source,actor_id,command_key,request_hash)
      VALUES($1,$2,$3,$4,$15,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING ${columns}`,
      [ctx.tenantId,ctx.entityId,issueId,priorId??randomUUID(),purchaseRevision,shipmentRef,lineKey,quantityText(amount),windowStart,windowEnd,source,ctx.subject,key,hash,Number(expectedRevision)+1])).rows[0];
    return {record:mapRow(row),replayed:false};
  });}catch(error){throw safeDatabaseError(error);}
}
