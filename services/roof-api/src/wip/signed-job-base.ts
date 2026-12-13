import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,baseAt,baseHistory,baseManifest,baseTable,corrupt,id,nativeConversionContext,positive,recordBase,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {collectionMember} from '../claim-collections/collection-job-journal.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {mapRow} from '../records/repository.js';

const readGrants=['jobs:read','contracts:read'];
function revision(value:unknown){
  if(typeof value!=='string'||!/^\d{1,10}$/.test(value)||!positive(Number(value)))return bad('Select an existing signed contract revision.');
  return Number(value);
}
export async function signedJobAccess(c:PoolClient,ctx:RequestContext,jobId:string,write=false){
  const now=await collectionMember(c,ctx,readGrants,write);
  for(const g of readGrants)requireGrant(now,g);
  if(write)await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',now.tenantId,now.entityId])]);
  const raw=(await c.query(`SELECT j.*,customer.display_name AS signed_customer_name FROM roof_ops.job j
    JOIN roof_ops.customer customer ON (customer.tenant_id,customer.entity_id,customer.id)=(j.tenant_id,j.entity_id,j.customer_id)
    JOIN roof_ops.branch b ON (b.tenant_id,b.entity_id,b.id)=(j.tenant_id,j.entity_id,j.branch_id)
    WHERE j.id=$1 AND j.tenant_id=$2 AND j.entity_id=$3 AND j.branch_id=ANY($4::uuid[]) AND b.disabled_at IS NULL`+
    (write?' FOR SHARE OF j':''),[id(jobId),now.tenantId,now.entityId,now.branchIds])).rows[0];
  if(!raw)throw new ApiError('NOT_FOUND',404,'Job not found in an active assigned branch.');
  const {signed_customer_name:customerName,...rest}=raw,job=mapRow(rest) as V;
  for(const g of readGrants)requireGrant(now,g,job.branchId);
  if(write&&!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[job.branchId])).rowCount)
    throw new ApiError('NOT_FOUND',404,'Job not found in an active assigned branch.');
  return {now,job,customerName:customerName as string};
}
export function visibleSignedBase(base:V|null,now:RequestContext){
  if(base?.evidence.kind==='job_document'&&!now.grants.includes('documents:read'))return {...base,evidence:{kind:'restricted'},evidenceRestricted:true};
  return base;
}

export async function signedJobBasePreservation(c:PoolClient,ctx:RequestContext):Promise<V[]>{
  if(!readGrants.every(g=>ctx.grants.includes(g)))return [];
  const required=(await c.query('SELECT 1 FROM '+baseTable+' WHERE branch_id=ANY($1::uuid[]) LIMIT 1',[ctx.branchIds])).rowCount;
  if(!required)return [];
  const now=await collectionMember(c,ctx,readGrants);
  if(!readGrants.every(g=>now.grants.includes(g)))return [];
  const {rows}=await c.query('SELECT DISTINCT b.job_id,j.customer_id,b.branch_id FROM '+baseTable+' b JOIN roof_ops.job j ON '+
    '(b.tenant_id,b.entity_id,b.job_id,b.branch_id)=(j.tenant_id,j.entity_id,j.id,j.branch_id) WHERE b.branch_id=ANY($1::uuid[]) ORDER BY b.job_id',[now.branchIds]);
  const jobs=new Map(rows.map(job=>[job.job_id,job]));
  const receipts=await baseManifest(c,[...jobs.keys()]);
  return receipts.map(r=>{
    const job=jobs.get(r.event.jobId);if(r.event.branchId!==job.branch_id||r.event.customerId!==job.customer_id)return corrupt();
    if(r.event.evidence.kind==='job_document'&&!now.grants.includes('documents:read'))return {
      id:r.event.id,jobId:r.event.jobId,revision:r.event.revision,sha256:r.event.sha256,evidenceRestricted:true};
    return r;
  });
}

export function registerSignedJobBase(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/jobs/:jobId/signed-base',opts={preHandler:guard};
  for(const mode of ['','/history','/revisions/:revision'])app.get(path+mode,opts,async(req,reply)=>{
    const params=req.params as V,query=req.query as V;exact(query,mode==='/history'?['beforeRevision']:[],[]);
    const value=await withScope(pool,context(req),async c=>{
      const {now,job,customerName}=await signedJobAccess(c,context(req),id(params.jobId));
      function visible(base:V|null){
        if(base&&(base.jobId!==job.id||base.customerId!==job.customerId||base.branchId!==job.branchId))return corrupt();
        return visibleSignedBase(base,now);
      }
      if(mode==='/history'){
        const page=await baseHistory(c,job.id,query.beforeRevision===undefined?undefined:revision(query.beforeRevision));
        return {...page,items:page.items.map(visible)};
      }
      if(mode){
        const base=await baseAt(c,job.id,revision(params.revision));
        if(!base)throw new ApiError('NOT_FOUND',404,'Signed contract revision not found on this job.');
        return {base:visible(base)};
      }
      const base=await baseAt(c,job.id),active=job.state!=='archived';
      return {job:{id:job.id,number:job.number,name:job.name,customerId:job.customerId,customerName},base:visible(base),
        nativeConversion:await nativeConversionContext(c,job),canRecord:active&&now.grants.includes('contracts:create'),
        canReview:!!(active&&base?.status==='recorded'&&base.recordedBy!==now.subject&&now.grants.includes('contracts:accept')&&
          (base.evidence.kind!=='job_document'||now.grants.includes('documents:read')))};
    },true);
    return reply.header('Cache-Control','private, no-store').send(value);
  });
  app.post(path,opts,async(req,reply)=>{
    exact(req.query as V,[]);const ctx=context(req),jobId=id((req.params as V).jobId),key=requestKey(req);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job,customerName}=await signedJobAccess(c,ctx,jobId,true);
      const saved=await recordBase(c,now,job,customerName,req.body as V,key);
      return {...saved,event:visibleSignedBase(saved.event,now)};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
