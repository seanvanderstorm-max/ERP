import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {collectionMember,pageLimit} from '../claim-collections/collection-job-journal.js';
import {id,type V} from '../claims/amendment-base.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {mapRow} from '../records/repository.js';
import {documentedJobActual} from './cost-coverage.js';
import {forecastHistory} from '../wip/forecast-basis.js';
import {accountingCutoff} from '../wip/policy-assignments.js';
import {varianceTrace} from './variance-trace.js';
import {costRetained} from './packet.js';
import {costAccess} from './service.js';

async function budgetAt(c:PoolClient,job:V,cutoff:string){
  const {rows}=await c.query(
    'SELECT r.* FROM roof_ops.cost_record r JOIN roof_ops.cost_version v '+
    'ON (r.tenant_id,r.entity_id,r.id,r.effective_revision)=(v.tenant_id,v.entity_id,v.record_id,v.number) '+
    "WHERE r.job_id=$1 AND r.branch_id=$2 AND r.kind='variance' AND v.snapshot#>>'{data,asOf}'=$3 ORDER BY r.id",
    [job.id,job.branchId,cutoff]);
  const sources=[];
  for(const raw of rows){
    const retained=await costRetained(c,mapRow(raw));
    const receipt=retained.effective!;
    sources.push({recordId:receipt.id,versionId:receipt.versionId,sha256:receipt.sha256,
      estimateVersionId:receipt.snapshot.data.budgetVersionId,amountCents:receipt.snapshot.packet.calculation.currentBudgetCents as string});
  }
  if(!sources.length)return {budgetStatus:'missing',budgetCents:null,budgetSource:null};
  const first=sources[0]!;
  if(sources.some(x=>x.estimateVersionId!==first.estimateVersionId||x.amountCents!==first.amountCents))
    return {budgetStatus:'conflicting_reviews',budgetCents:null,budgetSource:null};
  return {budgetStatus:'reviewed',budgetCents:first.amountCents,budgetSource:first};
}

export function comparedCost(budgetCents:string|null,actualCents:string|null){
  return budgetCents===null||actualCents===null?null:String(BigInt(actualCents)-BigInt(budgetCents));
}
export async function jobBudgetActuals(pool:Pool,ctx:RequestContext,q:V){
  exact(q,['cutoff','afterId','limit','jobId'],['cutoff']);
  const cutoff=accountingCutoff(q.cutoff),after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit);
  const jobId=q.jobId===undefined?null:id(q.jobId);
  const grants=['jobs:read','contracts:read','finance:read','cost:read'];
  return withScope(pool,ctx,async c=>{
    const now=await collectionMember(c,ctx,grants);
    for(const grant of grants)requireGrant(now,grant);
    costAccess(now);
    const {rows}=await c.query(
      'SELECT j.* FROM roof_ops.job j JOIN roof_ops.branch b ON (b.tenant_id,b.entity_id,b.id)=(j.tenant_id,j.entity_id,j.branch_id) '+
      'WHERE b.disabled_at IS NULL AND j.branch_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR j.id>$2) AND ($4::uuid IS NULL OR j.id=$4) ORDER BY j.id LIMIT $3',
      [now.branchIds,after,limit+1,jobId]);
    const items=[];
    for(const raw of rows.slice(0,limit)){
      const job=mapRow(raw) as V,budget=await budgetAt(c,job,cutoff);
      const receipt=(await forecastHistory(c,job,cutoff)).at(-1);
      const actual=await documentedJobActual(c,now,job,cutoff,receipt);
      items.push({jobId:job.id,title:job.name,number:job.number,cutoff,...budget,...actual,
        ...(jobId?{trace:budget.budgetSource?await varianceTrace(c,now,job,budget.budgetSource):null}:{}),varianceCents:comparedCost(budget.budgetCents,actual.actualCents)});
    }
    return {cutoff,items,nextAfterId:rows.length>limit?items.at(-1)!.jobId:null,currency:'USD',financialEffect:'none'};
  },true);
}
export function registerJobBudgetActuals(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/job-costs/budget-actuals',{preHandler:guard},async(req,reply)=>
    reply.header('Cache-Control','private, no-store').send(await jobBudgetActuals(pool,context(req),req.query as V)));
}
