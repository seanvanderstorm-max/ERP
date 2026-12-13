import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {recordKind,recordDefinitions,validateCreate,validateUpdate,type RecordKind,type RecordRow} from '../domain/records.js';
type Values=Record<string,unknown>;
export function mapRow(row:Values):RecordRow{
  return Object.fromEntries(Object.entries(row).map(([k,v])=>[k.replace(/_([a-z])/g,(_,x:string)=>x.toUpperCase()),v instanceof Date?v.toISOString():v])) as RecordRow;
}
function scope(ctx:RequestContext){return [ctx.tenantId,ctx.entityId];}
function table(kind:RecordKind){return recordDefinitions[recordKind(kind)].table;}
function checkId(id:string){if(typeof id!=='string'||!uuidPattern.test(id))throw new ApiError('INVALID_REQUEST',400,'UUID required');}
async function fetchRecord(c:PoolClient,ctx:RequestContext,kind:RecordKind,id:string,lock=false):Promise<RecordRow>{
  checkId(id);
  const args:unknown[]=[...scope(ctx),id];
  const branch=kind==='jobs'?' AND branch_id=ANY($4::uuid[])':'';
  if(kind==='jobs')args.push(ctx.branchIds);
  const result=await c.query(`SELECT * FROM roof_ops.${table(kind)} WHERE tenant_id=$1 AND entity_id=$2 AND id=$3${branch}${lock?' FOR UPDATE':''}`,args);
  if(!result.rowCount)throw new ApiError('NOT_FOUND',404,'Record not found');
  return mapRow(result.rows[0]);
}
export async function getRecord(c:PoolClient,ctx:RequestContext,kind:RecordKind,id:string):Promise<RecordRow>{
  requireGrant(ctx,`${recordKind(kind)}:read`);return fetchRecord(c,ctx,kind,id);
}
export async function assertRecordVisible(c:PoolClient,ctx:RequestContext,kind:RecordKind,id:string):Promise<void>{
  await fetchRecord(c,ctx,recordKind(kind),id);
}
export async function listRecords(c:PoolClient,ctx:RequestContext,kind:RecordKind,query:{limit?:number;afterId?:string}):Promise<{records:RecordRow[];nextCursor:string|null}>{
  requireGrant(ctx,`${recordKind(kind)}:read`);
  const limit=query.limit??25;
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new ApiError('INVALID_REQUEST',400,'limit must be between 1 and 100');
  if(query.afterId)checkId(query.afterId);
  const args:unknown[]=[...scope(ctx)];
  let where='tenant_id=$1 AND entity_id=$2';
  if(query.afterId){args.push(query.afterId);where+=` AND id>$${args.length}::uuid`;}
  if(kind==='jobs'){args.push(ctx.branchIds);where+=` AND branch_id=ANY($${args.length}::uuid[])`;}
  args.push(limit+1);
  const result=await c.query(`SELECT * FROM roof_ops.${table(kind)} WHERE ${where} ORDER BY id LIMIT $${args.length}`,args);
  const records=result.rows.slice(0,limit).map(mapRow);
  return {records,nextCursor:result.rows.length>limit?records.at(-1)!.id:null};
}
async function relationships(c:PoolClient,ctx:RequestContext,kind:RecordKind,payload:Values,jobPermission?:string){
  if(kind==='customers')return;
  const customer=await c.query('SELECT id FROM roof_ops.customer WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND disabled_at IS NULL FOR SHARE',[...scope(ctx),payload.customerId]);
  if(!customer.rowCount)throw new ApiError('INVALID_RELATIONSHIP',422,'Customer is unavailable');
  if(kind==='jobs'){
    requireGrant(ctx,jobPermission??'jobs:'+String(payload.__action??'create'),payload.branchId as string);
    const branch=await c.query('SELECT id FROM roof_ops.branch WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND disabled_at IS NULL',[...scope(ctx),payload.branchId]);
    const property=await c.query('SELECT id FROM roof_ops.property WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND customer_id=$4 FOR SHARE',[...scope(ctx),payload.propertyId,payload.customerId]);
    if(!branch.rowCount||!property.rowCount)throw new ApiError('INVALID_RELATIONSHIP',422,'Job relationships are unavailable');
  }
}
export async function insertRecord(c:PoolClient,ctx:RequestContext,kind:RecordKind,input:Values):Promise<RecordRow>{
  kind=recordKind(kind);requireGrant(ctx,`${kind}:create`);
  const payload=validateCreate(kind,input);
  await relationships(c,ctx,kind,payload);
  const fields=recordDefinitions[kind].fields as Record<string,string>;
  const keys=Object.keys(payload),columns=keys.map(k=>fields[k]!);
  const values=[...scope(ctx),randomUUID(),...keys.map(k=>payload[k])];
  try{
    const result=await c.query(`INSERT INTO roof_ops.${table(kind)}(tenant_id,entity_id,id,${columns.join(',')}) VALUES(${values.map((_,i)=>`$${i+1}`).join(',')}) RETURNING *`,values);
    return mapRow(result.rows[0]);
  }catch(error){
    if(['40001','40P01'].includes((error as {code?:string}).code??''))throw error;
    throw safeDatabaseError(error);
  }
}
async function assertJobIdentityDependencies(c:PoolClient,ctx:RequestContext,id:string,current:RecordRow,payload:Values){
  if(['branchId','customerId','propertyId'].some(key=>
    payload[key]!==undefined&&String(payload[key]).toLowerCase()!==String(current[key]).toLowerCase())){
    // Claim intake shares the scheduler and job locks; retained claim identity cannot silently move.
    const claim=await c.query(`SELECT 1 FROM roof_ops.insurance_claim WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT 1 FROM roof_ops.job_amendment_base_event WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT 1 FROM roof_ops.wip_pending_change_event WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT 1 FROM roof_ops.wip_cost_source_event WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT 1 FROM roof_ops.wip_commitment_source_event WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT 1 FROM roof_ops.wip_billing_source_event WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT 1 FROM roof_ops.wip_subcontract_retainage_source_event WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT 1 FROM roof_ops.wip_billing_reconciliation_event WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3 LIMIT 1`,[...scope(ctx),id]);
    if(claim.rowCount)throw new ApiError('JOB_IDENTITY_RETAINED',409,'This job cannot change identity while retained records depend on it.');
    // Conversion locks the same job row before retaining its identity, so a
    // competing edit either precedes conversion or observes its committed link.
    const conversion=await c.query('SELECT 1 FROM roof_ops.contract_conversion WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3 LIMIT 1',[...scope(ctx),id]);
    if(conversion.rowCount)throw new ApiError('JOB_IDENTITY_RETAINED',409,'This job cannot change identity while retained records depend on it.');
  }
  if(['customerId','propertyId'].some(key=>
    payload[key]!==undefined&&String(payload[key]).toLowerCase()!==String(current[key]).toLowerCase())){
    // Documents and operational histories retain the job relationship. Order
    // sources can later move to another job, so include every retained version.
    // Document uploads and order capture also lock this job row before writing.
    const dependency=await c.query(`SELECT 1 FROM (
      SELECT id FROM roof_ops.document WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT id FROM roof_ops.service_ticket WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT id FROM roof_ops.collection_invoice_payer_event WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT id FROM roof_ops.roof_section_event WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT id FROM roof_ops.production_record WHERE tenant_id=$1 AND entity_id=$2 AND kind='plan' AND job_id=$3
      UNION ALL SELECT id FROM roof_ops.completion_record WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT id FROM roof_ops.cost_record WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT id FROM roof_ops.handoff_record WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT p.id FROM roof_ops.purchase_record p
        WHERE p.tenant_id=$1 AND p.entity_id=$2 AND p.kind='order' AND (
          p.job_id=$3 OR EXISTS (SELECT 1 FROM roof_ops.purchase_version v
            WHERE v.tenant_id=p.tenant_id AND v.entity_id=p.entity_id AND v.record_id=p.id
              AND (lower(v.snapshot->>'jobId')=lower($3::text)
                OR lower(v.snapshot#>>'{source,job,id}')=lower($3::text)))
        )
    ) retained LIMIT 1`,[...scope(ctx),id]);
    if(dependency.rowCount)throw new ApiError('JOB_IDENTITY_RETAINED',409,'This job cannot change identity while retained records depend on it.');
  }
  if(payload.branchId!==undefined&&String(payload.branchId).toLowerCase()!==String(current.branchId).toLowerCase()){
    // Access to job-owned documents follows the current job branch, so moving
    // one silently would change access to all retained versions, even retired.
    const documents=await c.query('SELECT 1 FROM roof_ops.document WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3 LIMIT 1',[...scope(ctx),id]);
    if(documents.rowCount)throw new ApiError('JOB_BRANCH_EVIDENCE_LOCKED',409,'This job cannot change branches while retained records depend on it.');
    // These retained roots keep their job and branch for every version. Their
    // writers share the scheduler lock acquired before this job row lock.
    const operational=await c.query(`SELECT 1 FROM (
      SELECT job_id FROM roof_ops.completion_record WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT job_id FROM roof_ops.service_ticket WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT job_id FROM roof_ops.collection_invoice_payer_event WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT job_id FROM roof_ops.roof_section_event WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT job_id FROM roof_ops.cost_record WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
      UNION ALL SELECT job_id FROM roof_ops.handoff_record WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
    ) retained LIMIT 1`,[...scope(ctx),id]);
    if(operational.rowCount)throw new ApiError('JOB_BRANCH_EVIDENCE_LOCKED',409,'This job cannot change branches while retained records depend on it.');
    // Orders hold a shared job lock while capturing their source. An order can
    // later be reassigned, so check every retained version as well as its root.
    const purchase=await c.query(`SELECT 1 FROM roof_ops.purchase_record p
      WHERE p.tenant_id=$1 AND p.entity_id=$2 AND p.kind='order' AND (
        p.job_id=$3 OR EXISTS (
          SELECT 1 FROM roof_ops.purchase_version v
          WHERE v.tenant_id=p.tenant_id AND v.entity_id=p.entity_id AND v.record_id=p.id
            AND (lower(v.snapshot->>'jobId')=lower($3::text)
              OR lower(v.snapshot#>>'{source,job,id}')=lower($3::text))
        )
      ) LIMIT 1`,[...scope(ctx),id]);
    if(purchase.rowCount)throw new ApiError('JOB_BRANCH_EVIDENCE_LOCKED',409,'This job cannot change branches while retained records depend on it.');
    // Production plans retain the original job branch, including draft or
    // cancelled history. The shared scheduler lock serializes capture and edits.
    const plan=await c.query("SELECT 1 FROM roof_ops.production_record WHERE tenant_id=$1 AND entity_id=$2 AND kind='plan' AND job_id=$3 LIMIT 1",[...scope(ctx),id]);
    if(plan.rowCount)throw new ApiError('JOB_BRANCH_EVIDENCE_LOCKED',409,'This job cannot change branches while retained records depend on it.');
    // Retained proofs pin the historic branch, which recovery cannot yet
    // reconstruct after a transfer. Check nested and superseded history too.
    const referenced=await c.query(`SELECT EXISTS(
      SELECT 1 FROM (
        SELECT snapshot AS evidence FROM roof_ops.bank_preparation_version WHERE tenant_id=$1 AND entity_id=$2
        UNION ALL SELECT snapshot FROM roof_ops.bank_review_version WHERE tenant_id=$1 AND entity_id=$2
        UNION ALL SELECT snapshot FROM roof_ops.bank_adjustment_version WHERE tenant_id=$1 AND entity_id=$2
        UNION ALL SELECT snapshot FROM roof_ops.bank_adjustment_shadow_version WHERE tenant_id=$1 AND entity_id=$2
        UNION ALL SELECT payload FROM roof_ops.bank_adjustment_shadow_journal WHERE tenant_id=$1 AND entity_id=$2
      ) retained WHERE EXISTS (SELECT 1 FROM jsonb_path_query(evidence,'strict $.** ? (exists(@.jobId)).jobId'::jsonpath) AS ref(value) WHERE jsonb_typeof(ref.value)='string' AND lower(ref.value #>> '{}')=$3::text)
    ) AS referenced`,[ctx.tenantId,ctx.entityId,id.toLowerCase()]);
    if(referenced.rows[0].referenced)throw new ApiError('JOB_BRANCH_EVIDENCE_LOCKED',409,'This job cannot change branches while retained records depend on it.');
  }
}
export async function checkJobIdentity(c:PoolClient,ctx:RequestContext,id:string,expectedRevision:number,input:Values,permission='jobs:update'){
  requireGrant(ctx,'jobs:read');requireGrant(ctx,permission);
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<1)throw new ApiError('INVALID_REQUEST',400,'Positive revision required');
  const payload=validateUpdate('jobs',input),keys=['branchId','customerId','propertyId'];
  if(Object.keys(payload).length!==keys.length||keys.some(k=>!Object.hasOwn(payload,k)))throw new ApiError('INVALID_REQUEST',400,'Branch, customer and property are required');
  // Use the same lock order as edits and operational writers. The result is
  // advisory after this transaction releases its locks; edits recheck.
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
  const current=await fetchRecord(c,ctx,'jobs',id,true);
  requireGrant(ctx,permission,current.branchId as string);
  if(current.revision!==expectedRevision)throw new ApiError('REVISION_CONFLICT',409,'Record changed; refresh and review');
  await relationships(c,ctx,'jobs',{...current,...payload,__action:'update'},permission);
  if(keys.every(k=>String(payload[k]).toLowerCase()===String(current[k]).toLowerCase()))return {status:'no_change',revision:current.revision,advisory:true};
  try{await assertJobIdentityDependencies(c,ctx,id,current,payload);}
  catch(error){if(error instanceof ApiError&&['JOB_IDENTITY_RETAINED','JOB_BRANCH_EVIDENCE_LOCKED'].includes(error.code))return {status:'retained_dependency',revision:current.revision,advisory:true};throw error;}
  // These composite foreign keys enforce the same identity even when no
  // application-level retained conversion exists (for example, a takeoff).
  const pinned=await c.query(`SELECT 1 FROM (
    SELECT id FROM roof_ops.takeoff WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
    UNION ALL SELECT id FROM roof_ops.contract WHERE tenant_id=$1 AND entity_id=$2 AND job_id=$3
  ) retained LIMIT 1`,[...scope(ctx),id]);
  return {status:pinned.rowCount?'retained_dependency':'allowed_at_check',revision:current.revision,advisory:true};
}

export async function updateRecord(c:PoolClient,ctx:RequestContext,kind:RecordKind,id:string,expectedRevision:number,input:Values):Promise<RecordRow>{
  kind=recordKind(kind);requireGrant(ctx,`${kind}:update`);
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<1)throw new ApiError('INVALID_REQUEST',400,'Positive revision required');
  const payload=validateUpdate(kind,input);
  // Serialize operational captures and identity changes before the job row lock.
  if(kind==='jobs'&&['branchId','customerId','propertyId'].some(key=>Object.hasOwn(payload,key)))await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
  const current=await fetchRecord(c,ctx,kind,id,true);
  if(current.revision!==expectedRevision)throw new ApiError('REVISION_CONFLICT',409,'Record changed; refresh and review');
  await relationships(c,ctx,kind,{...current,...payload,__action:'update'});
  if(kind==='jobs')await assertJobIdentityDependencies(c,ctx,id,current,payload);
  const fields=recordDefinitions[kind].fields as Record<string,string>;
  const keys=Object.keys(payload),args=[...keys.map(k=>payload[k]),...scope(ctx),id,expectedRevision];
  const n=keys.length;
  try{
    const result=await c.query(`UPDATE roof_ops.${table(kind)} SET ${keys.map((k,i)=>`${fields[k]}=$${i+1}`).join(',')},revision=revision+1,updated_at=clock_timestamp() WHERE tenant_id=$${n+1} AND entity_id=$${n+2} AND id=$${n+3} AND revision=$${n+4} RETURNING *`,args);
    if(!result.rowCount)throw new ApiError('REVISION_CONFLICT',409,'Record changed; refresh and review');
    return mapRow(result.rows[0]);
  }catch(error){
    if(['40001','40P01'].includes((error as {code?:string}).code??''))throw error;
    throw safeDatabaseError(error);
  }
}

