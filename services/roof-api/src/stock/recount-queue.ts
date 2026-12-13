import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,id,wording,type V} from '../claims/amendment-base.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {quantity,quantityText} from '../material-receipts/calculation.js';
import {countDay,countHistory,countTable,stockBranch,stockTextKey,type CountReceipt} from './count-journal.js';
import {deltas} from './variances.js';

type Bucket=keyof ReturnType<typeof deltas>;
const buckets:readonly Bucket[]=['physical','companyOwned','usable','damaged','quarantined','thirdParty'];
export function recountCriterion(q:V){
  const unit=stockTextKey(wording(q.unit,40,'the counted unit'));
  if(!buckets.includes(q.bucket))return bad('Choose a stock quantity to compare.');
  if(typeof q.threshold!=='string'||!/^(0|[1-9]\d{0,11})(\.\d{1,3})?$/.test(q.threshold)||quantity(q.threshold)===0n)
    return bad('Enter a positive threshold of up to twelve whole digits and three decimal places.');
  return {unit,bucket:q.bucket as Bucket,threshold:quantityText(quantity(q.threshold))};
}
// Both inputs are already canonical stock quantities. An aggregate can exceed the per-bucket input limit.
function thousandths(absolute:string){
  const [whole,fraction='']=absolute.split('.');
  return BigInt(whole!)*1000n+BigInt(fraction.padEnd(3,'0'));
}
export function recountCandidate(history:CountReceipt[],cutoff:string,criterion:ReturnType<typeof recountCriterion>){
  const byDate=new Map<string,V>();
  for(const {event} of history){
    if(event.status==='accepted'&&event.data.countDate<=cutoff)byDate.set(event.data.countDate,event);
  }
  const dates=[...byDate.keys()].sort();
  if(dates.length<2)return null;
  const from=byDate.get(dates.at(-2)!)!,to=byDate.get(dates.at(-1)!)!;
  if(stockTextKey(to.data.unit)!==criterion.unit)return null;
  const delta=deltas(from,to),matchedDelta=delta[criterion.bucket];
  if(thousandths(matchedDelta.replace(/^-/u,''))<thousandths(criterion.threshold))return null;
  return {stockId:to.stockId,from,to,delta,matchedDelta};
}

export function registerRecountQueue(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/branches/:branchId/stock-recounts/queue',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['cutoff','unit','bucket','threshold','afterId','limit'],['cutoff','unit','bucket','threshold']);
    const branchId=id(p.branchId),cutoff=countDay(q.cutoff),criterion=recountCriterion(q);
    const after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit);
    const result=await withScope(pool,context(req),async c=>{
      await stockBranch(c,context(req),branchId);
      const {rows}=await c.query('SELECT DISTINCT stock_id FROM '+countTable+
        ' WHERE branch_id=$1 AND count_date<=$2::date AND ($3::uuid IS NULL OR stock_id>$3) ORDER BY stock_id LIMIT $4',
        [branchId,cutoff,after,limit+1]);
      const scanned=rows.slice(0,limit),items=[];
      for(const r of scanned){
        const candidate=recountCandidate(await countHistory(c,branchId,r.stock_id),cutoff,criterion);
        if(candidate)items.push(candidate);
      }
      return {branchId,cutoff,criterion,items,nextAfterId:rows.length>limit?scanned.at(-1)!.stock_id:null,financialEffect:'none'};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
