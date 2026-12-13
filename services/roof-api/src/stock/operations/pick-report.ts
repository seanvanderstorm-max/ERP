import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../../auth/context.js';
import {requireGrant} from '../../auth/context.js';
import {id,type V} from '../../claims/amendment-base.js';
import {pageLimit} from '../../claim-collections/collection-job-journal.js';
import {withScope} from '../../db/scope.js';
import {exact} from '../../estimates/calculation.js';
import {stockBranch} from '../count-journal.js';
import {scaled} from './balance.js';
import {date,history,pin,table,type Env} from './journal.js';
import {reserve,reservedState} from './reservations.js';
export const cursor=(value:unknown)=>value===''||value===undefined?null:id(value);
export async function reservationReport(env:Env,cutoff:string,after:string|null,limit:number,jobId:string|null){
  const raw=(await env.c.query('SELECT record_id FROM '+table+
    " WHERE branch_id=$1 AND operation=$2 AND revision=1 AND ($3::uuid IS NULL OR record_id>$3) AND ($4::text IS NULL OR event#>>'{result,jobId}'=$4) "+
    "AND event#>>'{result,effectiveDate}'<=$5 ORDER BY record_id LIMIT $6",[env.branchId,reserve,after,jobId,cutoff,limit+1])).rows;
  const scanned=raw.slice(0,limit),rows=[];
  for(const row of scanned){
    const first=(await history(env.c,env.branchId,row.record_id,1))[0]!.event,state=await reservedState(env,first,cutoff);
    if(!state||state.head.status!=='reserved'||scaled(state.remaining)<=0n||(!jobId&&state.head.result.dueDate>=cutoff))continue;
    const h=state.head,r=h.result;
    rows.push({reservation:pin(h),jobId:r.jobId,jobNumber:r.jobNumber,itemCode:r.stock.itemCode,location:r.stock.location,bin:r.stock.bin,
      unit:r.baseUnit,dueDate:r.dueDate,authorized:r.authorizedQuantity,picked:state.picked,remaining:state.remaining,pickSources:state.picks.map(pin)});
  }
  return {cutoff,rows,nextAfterId:raw.length>limit?scanned.at(-1)!.record_id:null,financialEffect:'none'};
}
export function registerOverdue(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/branches/:branchId/inventory-operations/overdue-reservations',{preHandler:guard},async(req,reply)=>{
    const q=req.query as V,branchId=id((req.params as V).branchId);exact(q,['cutoff','afterId','limit'],['cutoff']);
    const day=date(q.cutoff),after=cursor(q.afterId),limit=pageLimit(q.limit);
    const result=await withScope(pool,context(req),async c=>{const ctx=await stockBranch(c,context(req),branchId);requireGrant(ctx,'jobs:read',branchId);
      return reservationReport({ctx,c,branchId},day,after,limit,null);},true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
