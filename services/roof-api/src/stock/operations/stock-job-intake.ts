import type {PoolClient,Pool} from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {id,type V} from '../../claims/amendment-base.js';
import type {RequestContext} from '../../auth/context.js';
import {collectionMember,pageLimit} from '../../claim-collections/collection-job-journal.js';
import {withScope} from '../../db/scope.js';
import {exact} from '../../estimates/calculation.js';
import {getRecord} from '../../records/repository.js';
import {history,table} from './journal.js';

export async function intakeRows(c:PoolClient,job:V,cutoff:string|null,after:string|null=null,limit:number|null=null){
  const q=await c.query('SELECT record_id FROM '+table+" WHERE branch_id=$1 AND operation='handoff_inventory_job_cost' AND revision=1 AND event#>>'{result,jobId}'=$2 "+
    "AND ($3::text IS NULL OR event#>>'{result,effectiveDate}'<=$3) AND ($4::uuid IS NULL OR record_id>$4) ORDER BY record_id LIMIT $5",
    [job.branchId,job.id,cutoff,after,limit===null?null:limit+1]);
  const rows=[];
  for(const row of limit===null?q.rows:q.rows.slice(0,limit)){
    const event=(await history(c,job.branchId,row.record_id,1))[0]!.event,s=event.result;
    rows.push({id:event.recordId,sha256:event.sha256,source:event.data.source,kind:s.kind,jobId:s.jobId,costCode:s.costCode,quantity:s.quantity,unit:s.unit,
      effectiveDate:s.effectiveDate,amountCents:s.amountCents,receiptRefs:s.receiptRefs});
  }
  return {items:rows,nextAfterId:limit!==null&&q.rows.length>limit?rows.at(-1)!.id:null};
}
export function registerJobIntake(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/jobs/:jobId/inventory-cost-intake',{preHandler:guard},async(req,reply)=>{
    const q=req.query as V;exact(q,['afterId','limit'],[]);
    const jobId=id((req.params as V).jobId),after=q.afterId?id(q.afterId):null,limit=pageLimit(q.limit);
    const result=await withScope(pool,context(req),async c=>{
      const ctx=await collectionMember(c,context(req),['jobs:read','cost:read']);
      const {costAccess}=await import('../../job-costs/service.js');costAccess(ctx);
      const job=await getRecord(c,ctx,'jobs',jobId);return intakeRows(c,job,null,after,limit);
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
