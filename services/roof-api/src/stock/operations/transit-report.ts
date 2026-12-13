import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../../auth/context.js';
import {id,type V} from '../../claims/amendment-base.js';
import {pageLimit} from '../../claim-collections/collection-job-journal.js';
import {withScope} from '../../db/scope.js';
import {exact} from '../../estimates/calculation.js';
import {stockBranch} from '../count-journal.js';
import {decimal} from './balance.js';
import {date,pin,table,type Env} from './journal.js';
import {cursor} from './pick-report.js';
import {dispatch,shipmentState,transfer,transferHistory} from './transfers.js';
export async function transferReport(env:Env,id:string,day:string){
  const events=await transferHistory(env,id,day),request=events.find(e=>e.action===transfer);
  if(!request)return null;
  const shipments=events.filter(e=>e.action===dispatch);
  const sum={sent:0n,received:0n,returned:0n,lost:0n,pending:0n,shortage:0n,refused:0n};
  for(const s of shipments){
    const state=shipmentState(events,s);
    for(const k of Object.keys(sum) as (keyof typeof sum)[])sum[k]+=state[k];
  }
  return {transfer:pin(request),itemCode:request.result.source.itemCode,origin:request.result.source.location,destination:request.result.destination.location,
    unit:request.result.baseUnit,dispatched:decimal(sum.sent),received:decimal(sum.received),returned:decimal(sum.returned),lost:decimal(sum.lost),inTransit:decimal(sum.pending),
    shortage:decimal(sum.shortage),refused:decimal(sum.refused),events:events.map(e=>({action:e.action,...pin(e)}))};
}
export async function transitPage(env:Env,day:string,after:string|null,limit:number,all=false){
  const raw=(await env.c.query('SELECT record_id FROM '+table+" WHERE branch_id=$1 AND event->>'action'=$2 AND event#>>'{result,effectiveDate}'<=$3 "+
    'AND ($4::uuid IS NULL OR record_id>$4) ORDER BY record_id LIMIT $5',[env.branchId,transfer,day,after,limit+1])).rows;
  const scanned=raw.slice(0,limit),rows=[];
  for(const row of scanned){
    const result=await transferReport(env,row.record_id,day);
    if(result&&(all||result.inTransit!=='0'))rows.push(result);
  }
  return {cutoff:day,rows,nextAfterId:raw.length>limit?scanned.at(-1)!.record_id:null,financialEffect:'none'};
}
export function registerTransit(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  for(const report of ['in-transit','transfer-reconciliation'])app.get('/v1/branches/:branchId/inventory-operations/'+report,{preHandler:guard},async(req,reply)=>{
    const branchId=id((req.params as V).branchId),q=req.query as V;exact(q,['cutoff','afterId','limit'],['cutoff']);
    const day=date(q.cutoff),after=cursor(q.afterId),limit=pageLimit(q.limit);
    const result=await withScope(pool,context(req),async c=>{const ctx=await stockBranch(c,context(req),branchId);return transitPage({c,ctx,branchId},day,after,limit,report==='transfer-reconciliation');},true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
