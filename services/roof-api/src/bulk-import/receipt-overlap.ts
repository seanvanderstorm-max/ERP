import type {Pool} from 'pg';
import {assertContext,requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {recordKind,type RecordKind} from '../domain/records.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {MAX_RECEIPT_BYTES,parseReceiptMappings,validReceiptSourceId} from './receipt-projection.js';

const unavailable=():never=>{throw new ApiError('SERVICE_UNAVAILABLE',503,'Import history could not be reviewed');};
const invalid=():never=>{throw new ApiError('INVALID_REQUEST',400,'Invalid import history review');};
// Bound each fetch and each receipt, not the whole history. A single valid
// 100-row receipt fits below this limit even when all IDs need JSON escaping.
const pageSize=20,reviewDeadlineMs=20000,maxCandidateIds=500;
const kinds:Record<RecordKind,string[]>={
 customers:['bulk-import-v1:customers'],
 properties:['bulk-import-v1:properties','bulk-reviewed-properties-v1','bulk-planned-properties-chunk-v1'],
 jobs:['bulk-import-v1:jobs','bulk-reviewed-jobs-v1','bulk-planned-jobs-chunk-v1']
};

/** Advisory only: receipt IDs have no verified source account. Never return destination IDs. */
export async function reviewReceiptOverlaps(pool:Pool,ctx:RequestContext,input:unknown){
 assertContext(ctx);
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='kind,sourceIds')return invalid();
 const p=input as Record<string,unknown>,kind=recordKind(p.kind);
 if(!Array.isArray(p.sourceIds)||p.sourceIds.length<1||p.sourceIds.length>maxCandidateIds||!p.sourceIds.every(validReceiptSourceId)||new Set(p.sourceIds).size!==p.sourceIds.length)return invalid();
 const ids=p.sourceIds as string[];requireGrant(ctx,kind+':read');requireGrant(ctx,kind+':create');
 if(!uuidPattern.test(ctx.subject))throw new ApiError('FORBIDDEN',403,'Current membership required');
 try{return await withScope(pool,ctx,async c=>{
  const started=performance.now();
  const checkDeadline=()=>{if(performance.now()-started>reviewDeadlineMs)return unavailable();};
  // Every database statement is bounded, including membership/target locks.
  await c.query("SET LOCAL statement_timeout = '5s'");
  const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
  if(!member||!Array.isArray(member.grants)||!member.grants.includes(kind+':read')||!member.grants.includes(kind+':create')||!Array.isArray(member.branch_ids))throw new ApiError('FORBIDDEN',403,'Current membership required');
  const same=(a:readonly string[],b:readonly string[])=>JSON.stringify([...new Set(a)].sort())===JSON.stringify([...new Set(b)].sort());
  if(!same(ctx.grants,member.grants))throw new ApiError('FORBIDDEN',403,'Current membership changed');
  const assigned=new Set((member.branch_ids as string[]).map(x=>x.toLowerCase()));
  const active=[...new Set(ctx.branchIds.map(x=>x.toLowerCase()).filter(x=>assigned.has(x)))].sort();
  if(!active.length||!same(active,ctx.branchIds.map(x=>x.toLowerCase())))throw new ApiError('FORBIDDEN',403,'Current branch access required');
  for(const branch of active){checkDeadline();if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branch])).rowCount)throw new ApiError('FORBIDDEN',403,'Current branch access required');}
  const current=(await c.query('SELECT id FROM roof_ops.branch WHERE id=ANY($1::uuid[]) AND disabled_at IS NULL',[[...assigned]])).rows.map(r=>String(r.id).toLowerCase());
  checkDeadline();
  if(!same(active,current))throw new ApiError('FORBIDDEN',403,'Current branch access changed');
  // Scan a stable snapshot in indexed key order. Do not publish any result
  // until all pages have been checked, including after a match was found.
  const wanted=new Set(ids),matched=new Set<string>();
  let cursorKind:string|null=null,cursorKey:string|null=null;
  for(;;){
   checkDeadline();
   const page:import('pg').QueryResult<{kind:string;key:string;response:unknown}>=await c.query(`SELECT kind,key,CASE WHEN octet_length(response::text)<=$7 THEN response ELSE NULL END AS response
    FROM roof_ops.command_receipt
    WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=ANY($4::text[])
      AND ($5::text IS NULL OR (kind,key)>($5::text,$6::text))
    ORDER BY kind,key LIMIT $8`,[ctx.tenantId,ctx.entityId,'__roofus_bulk_import_v1__',kinds[kind],cursorKind,cursorKey,MAX_RECEIPT_BYTES,pageSize]);
   checkDeadline();
   const destinations=new Set<string>(),bySource=new Map<string,Set<string>>();
   for(const row of page.rows){
   for(const mapping of parseReceiptMappings(kind,row.kind,row.response)){
    if(wanted.has(mapping.sourceId)&&!matched.has(mapping.sourceId)){const id=mapping.destinationId.toLowerCase();destinations.add(id);const matches=bySource.get(mapping.sourceId)??new Set<string>();matches.add(id);bySource.set(mapping.sourceId,matches);}
   }
   }
   // Evaluate only this page's matches, keeping memory bounded. Lock visible
   // targets until commit so concurrent reassignment cannot expose a result.
   if(destinations.size){
   const args=[ctx.tenantId,ctx.entityId,[...destinations],active];
   const sql=kind==='customers'?`SELECT id FROM roof_ops.customer WHERE tenant_id=$1 AND entity_id=$2 AND id=ANY($3::uuid[]) AND disabled_at IS NULL`:
    kind==='properties'?`SELECT p.id FROM roof_ops.property p JOIN roof_ops.customer c ON c.tenant_id=p.tenant_id AND c.entity_id=p.entity_id AND c.id=p.customer_id WHERE p.tenant_id=$1 AND p.entity_id=$2 AND p.id=ANY($3::uuid[]) AND c.disabled_at IS NULL`:
    `SELECT j.id FROM roof_ops.job j JOIN roof_ops.customer c ON c.tenant_id=j.tenant_id AND c.entity_id=j.entity_id AND c.id=j.customer_id JOIN roof_ops.property p ON p.tenant_id=j.tenant_id AND p.entity_id=j.entity_id AND p.id=j.property_id AND p.customer_id=j.customer_id WHERE j.tenant_id=$1 AND j.entity_id=$2 AND j.id=ANY($3::uuid[]) AND j.branch_id=ANY($4::uuid[]) AND j.state<>'archived' AND c.disabled_at IS NULL`;
    const rows=await c.query(sql,kind==='jobs'?args:args.slice(0,3));checkDeadline();
    const visible=new Set(rows.rows.map(r=>String(r.id).toLowerCase())),selected=new Set<string>();
    // Lock at most one representative per candidate ID. A source ID can have
    // arbitrarily many historical destinations; locking them all is unbounded.
    for(const targets of bySource.values()){const id=[...targets].find(value=>visible.has(value));if(id)selected.add(id);}
    if(selected.size){
     const lockArgs=[ctx.tenantId,ctx.entityId,[...selected],active];
     const lockSuffix=kind==='customers'?' FOR SHARE':kind==='properties'?' FOR SHARE OF p,c':' FOR SHARE OF j,c,p';
     const locked=await c.query(sql+lockSuffix,kind==='jobs'?lockArgs:lockArgs.slice(0,3));checkDeadline();
     const valid=new Set(locked.rows.map(r=>String(r.id).toLowerCase()));
     for(const [source,targets] of bySource)if([...targets].some(id=>valid.has(id)))matched.add(source);
    }
   }
   checkDeadline();
   if(page.rows.length<pageSize)break;
   const last:{kind:string;key:string}=page.rows[page.rows.length-1]!;cursorKind=last.kind;cursorKey=last.key;
  }
  return {kind,scope:{subject:ctx.subject,tenantId:ctx.tenantId,entityId:ctx.entityId,branchIds:ctx.branchIds,grants:ctx.grants},results:ids.map(sourceId=>({sourceId,status:matched.has(sourceId)?'possible_match':'no_visible_match'}))};
 },'repeatable-read');}catch(error){throw safeDatabaseError(error);}
}
