import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../../auth/context.js';
import {bad,id,positive,sha,wording,type V} from '../../claims/amendment-base.js';
import {pageLimit} from '../../claim-collections/collection-job-journal.js';
import {withScope} from '../../db/scope.js';
import {ApiError} from '../../domain/errors.js';
import {exact} from '../../estimates/calculation.js';
import {fetchMaterialReceipt,materialReceiptAccess} from '../../material-receipts/service.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockBranch,stockTextKey} from '../count-journal.js';
import {decimal,positiveAmount,scaled} from './balance.js';
import {history,notFound,pin,table,type Env} from './journal.js';
export const receiptField={key:'receipt',label:'Accepted receipt line',type:'receiptLine'};
export const receiptGrants=['purchasing:read','jobs:read','estimates:read','inspections:read','properties:read','customers:read','documents:read'];
async function accepted(env:Env,recordId:string,lock:boolean){
  materialReceiptAccess(env.ctx);
  const r=await fetchMaterialReceipt(env.c,env.ctx,recordId,lock);
  if(r.branchId!==env.branchId)return notFound();
  if(!r.effectiveRevision)return conflict('Select a receipt with an effective accepted edition.');
  const row=(await env.c.query('SELECT number,snapshot,snapshot_sha256 FROM roof_ops.material_receipt_version WHERE record_id=$1 AND number=$2',
    [r.id,r.effectiveRevision])).rows[0];
  const s=row?.snapshot;
  if(!s||s.id!==r.id||s.branchId!==env.branchId||s.state!=='accepted'||s.revision!==r.effectiveRevision||s.reviewedBy===s.preparedBy||
    proposalHash(s)!==row.snapshot_sha256)throw new ApiError('STOCK_RECEIPT_INTEGRITY',503,'The accepted material receipt could not be verified.');
  return {snapshot:s as V,revision:row.number as number,sha256:row.snapshot_sha256 as string};
}
export async function receiptLine(env:Env,value:V){
  exact(value,['recordId','revision','sha256','lineKey']);
  const recordId=id(value.recordId),lineKey=wording(value.lineKey,160,'the receipt line');
  if(!positive(value.revision)||!sha(value.sha256))return bad('Choose an accepted receipt edition.');
  const r=await accepted(env,recordId,true);
  if(r.revision!==value.revision||r.sha256!==value.sha256)return conflict('The effective receipt has changed. Reopen its accepted lines.');
  const line=r.snapshot.calculation.lines.find((l:V)=>l.key===lineKey);
  if(!line)return notFound();
  return {receipt:{recordId,revision:r.revision,sha256:r.sha256,lineKey},snapshot:r.snapshot,line:line as V};
}
export async function allocation(env:Env,r:Awaited<ReturnType<typeof receiptLine>>,kind:'good'|'damaged',qty:string){
  const {rows}=await env.c.query('SELECT record_id,revision FROM '+table+
    " WHERE branch_id=$1 AND event#>>'{result,receiptId}'=$2 AND event#>>'{result,lineKey}'=$3 AND event#>>'{result,intakeCondition}'=$4 ORDER BY entry_sequence",
    [env.branchId,r.receipt.recordId,r.receipt.lineKey,kind]);
  let used=0n;
  for(const row of rows){
    const e=(await history(env.c,env.branchId,row.record_id,row.revision)).at(-1)!.event;
    used+=scaled(e.result.sourceQuantity);
  }
  const limit=scaled(kind==='good'?r.line.received:r.line.damaged);
  if(used+scaled(qty)>limit)return conflict('This admission exceeds the remaining accepted '+kind+' receipt quantity.');
  return decimal(limit-used-scaled(qty));
}
export async function convertReceipt(env:Env,stock:V,line:V,qty:string){
  if(stockTextKey(stock.itemCode)!==stockTextKey(line.key))return conflict('Select stock matching the purchase line item code.');
  if(stockTextKey(stock.unit)===stockTextKey(line.unit))return {baseQuantity:qty,conversion:null};
  const rows=(await env.c.query('SELECT record_id,revision FROM '+table+" WHERE branch_id=$1 AND event->>'action'='approve_unit_conversion' ORDER BY entry_sequence DESC",[env.branchId])).rows;
  for(const row of rows){
    const c=(await history(env.c,env.branchId,row.record_id,row.revision)).at(-1)!.event;
    if(stockTextKey(c.result.itemCode)!==stockTextKey(stock.itemCode)||stockTextKey(c.result.baseUnit)!==stockTextKey(stock.unit)||stockTextKey(c.result.fromUnit)!==stockTextKey(line.unit))continue;
    const n=scaled(qty)*scaled(c.result.basePerUnit);
    if(n%1000n!==0n)return conflict('The receipt conversion exceeds supported stock precision.');
    return {baseQuantity:positiveAmount(decimal(n/1000n)),conversion:pin(c)};
  }
  return conflict('Approve a purchase-unit conversion for this specific item first.');
}
export function registerReceiptLines(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/branches/:branchId/inventory-operations/receipt-lines',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V,branchId=id(p.branchId);exact(q,['afterId','limit'],[]);
    const after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit);
    const result=await withScope(pool,context(req),async c=>{
      const ctx=await stockBranch(c,context(req),branchId),env={ctx,c,branchId};materialReceiptAccess(ctx);
      const rows=(await c.query('SELECT id FROM roof_ops.material_receipt WHERE branch_id=$1 AND effective_revision IS NOT NULL AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT $3',
        [branchId,after,limit+1])).rows;
      const items=[];
      for(const row of rows.slice(0,limit)){
        const r=await accepted(env,row.id,false),s=r.snapshot;
        items.push({id:row.id,revision:r.revision,sha256:r.sha256,title:s.data.title,jobId:s.jobId,
          lines:s.calculation.lines.map((l:V)=>({key:l.key,label:l.label,unit:l.unit,received:l.received,damaged:l.damaged,retained:l.retained}))});
      }
      return {items,nextAfterId:rows.length>limit?items.at(-1)!.id:null};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
