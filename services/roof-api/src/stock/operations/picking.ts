import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../../auth/context.js';
import {bad,id,positive,type V} from '../../claims/amendment-base.js';
import {pageLimit} from '../../claim-collections/collection-job-journal.js';
import {withScope} from '../../db/scope.js';
import {exact} from '../../estimates/calculation.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockBranch,stockTextKey} from '../count-journal.js';
import {availability} from './availability.js';
import {decimal,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {amount,date,field,history,operation,pin,reference,type Definition,type Env} from './journal.js';
import {jobSource} from './p8n.js';
import {cursor,reservationReport} from './pick-report.js';
import {ensureCommitmentDate,jobAccess,reserve,reservedState} from './reservations.js';
export async function preparePick(env:Env,d:V,action:string,origin:V|null,requested?:string){
  const r=await pinnedOperation(env,d.reservation,reserve,'reserved'),q=requested?amount(d.quantity):positiveAmount(d.quantity),day=date(d.effectiveDate),evidence=reference(d.evidence);
  const first=(await history(env.c,env.branchId,r.recordId,1))[0]!.event,from=origin??(await history(env.c,env.branchId,first.data.opening.recordId,first.data.opening.revision)).at(-1)!.event;
  if(day<r.result.effectiveDate||stockTextKey(from.result.stock.itemCode)!==stockTextKey(r.result.stock.itemCode)||stockTextKey(from.result.baseUnit)!==stockTextKey(r.result.baseUnit))
    return conflict('Pick the reserved SKU and unit on or after the reservation.');
  await ensureCommitmentDate(env,r.stockId,day);
  const state=(await reservedState(env,r))!,remaining=scaled(state.remaining)-scaled(q);
  if(remaining<0n||requested&&scaled(requested)>scaled(state.remaining))return conflict('This pick exceeds outstanding job demand.');
  const same=from.stockId===r.stockId,a=await availability(env,from.stockId,day);
  if(!same){await ensureCommitmentDate(env,from.stockId,day);if(scaled(a.available)<scaled(q))return conflict('The alternate bin cannot supply its portion.');}
  const identity=proposalHash([r.recordId,stockTextKey(evidence)]);await unused(env,action,identity);
  return {stockId:r.stockId,status:'picked',data:{reservation:pin(r),sourceBin:pin(from),quantity:q,effectiveDate:day,evidence},result:{identity,jobId:r.result.jobId,jobNumber:r.result.jobNumber,
    fromStockId:from.stockId,stock:from.result.stock,pickedQuantity:q,remainingToPick:decimal(remaining),baseQuantity:q,baseUnit:r.result.baseUnit,effectiveDate:day,
    commitmentChange:same?'0':'-'+q,extraCommitments:same?[]:[{stockId:from.stockId,quantity:q}],summary:'Picked '+q+' '+r.result.baseUnit+' for '+r.result.jobNumber+'.'}};
}
export const pickFields=[operation('reservation','Open reservation',reserve,'reserved'),field('quantity','Picked quantity','decimal'),field('effectiveDate','Pick date','date'),field('evidence','Pick ticket reference','text')];
export const singlePick:Definition={phase:'P8Z',action:'pick_reserved_stock',title:'Confirm a pick from the reserved bin',access:jobAccess,fields:pickFields,
  execute:(env,d)=>preparePick(env,d,'pick_reserved_stock',null)};
export function registerJobPickList(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/branches/:branchId/inventory-operations/job-pick-list',{preHandler:guard},async(req,reply)=>{
    const q=req.query as V,branchId=id((req.params as V).branchId);exact(q,['cutoff','jobId','jobRevision','afterId','limit'],['cutoff','jobId','jobRevision']);
    const day=date(q.cutoff),revision=Number(q.jobRevision);
    if(String(revision)!==q.jobRevision||!positive(revision))return bad('Enter a valid job edition.');
    const result=await withScope(pool,context(req),async c=>{const ctx=await stockBranch(c,context(req),branchId);requireGrant(ctx,'jobs:read',branchId);
      const env={c,ctx,branchId},job=await jobSource(env,{id:q.jobId,revision});return reservationReport(env,day,cursor(q.afterId),pageLimit(q.limit),job.id);},true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
