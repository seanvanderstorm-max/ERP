import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,type V} from '../claims/amendment-base.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {forecastAccess,forecastHistory,forecastPin,forecastTable} from './forecast-basis.js';
import {accountingCutoff,assignmentHistory,jobWorkpaperMaps} from './policy-assignments.js';
import {bridgeVisibility,priceBridgeTable,priceHistory} from './price-bridge.js';
import {signedJobAccess} from './signed-job-base.js';

export const priceEditionPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/price-bridges/'+e.cutoff+'/revisions/'+e.revision});
export async function readWorkpaperPair(c:PoolClient,job:V,cutoff:string,priceRevision:number,forecastRevision:number){
  const {maps}=await jobWorkpaperMaps(c,job.id),assignments=await assignmentHistory(c,job,cutoff,maps);
  const price=(await priceHistory(c,job,cutoff,assignments,priceRevision)).at(-1),forecast=(await forecastHistory(c,job,cutoff,forecastRevision)).at(-1);
  if(!price||!forecast||price.event.revision!==priceRevision||forecast.event.revision!==forecastRevision)return workpaperMissing();
  return {price,forecast};
}
export type WorkpaperPair=Awaited<ReturnType<typeof readWorkpaperPair>>;
export async function currentWorkpaperPair(c:PoolClient,job:V,cutoff:string){
  const n=(await c.query('SELECT (SELECT max(revision) FROM '+priceBridgeTable+' WHERE job_id=$1 AND cutoff=$2) AS price,(SELECT max(revision) FROM '+forecastTable+' WHERE job_id=$1 AND cutoff=$2) AS forecast',[job.id,cutoff])).rows[0];
  return n.price&&n.forecast?readWorkpaperPair(c,job,cutoff,n.price,n.forecast):null;
}
export const pairVisible=(now:RequestContext,p:WorkpaperPair)=>bridgeVisibility(now,p.price).visible&&forecastAccess(now,p.forecast).visible;
export function marginPoint(p:WorkpaperPair){
  const price=p.price.event,forecast=p.forecast.event,a=p.forecast.cl.inventory.event.assignment;
  if(proposalHash(a)!==proposalHash(price.data.assignment))return workpaperConflict('Choose a signed price and cost forecast prepared under the same cutoff assignment.');
  const priceCents=price.data.closingCents,forecastCents=forecast.totals.forecastCents;
  return {cutoff:price.cutoff,price:priceEditionPin(price),forecast:forecastPin(forecast),assignment:a,priceCents,forecastCents,marginCents:String(BigInt(priceCents)-BigInt(forecastCents)),
    scope:{job:price.data.jobScope,claim:price.data.claimScope,external:forecast.scope.external}};
}
export function registerMarginMovement(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/jobs/:jobId/wip-workpaper/margin-movement',{preHandler:guard},async(req,reply)=>{
    const ctx=context(req),jobId=id((req.params as V).jobId),q=req.query as V;exact(q,['fromCutoff','fromPriceRevision','fromForecastRevision','toCutoff','toPriceRevision','toForecastRevision']);
    const a=accountingCutoff(q.fromCutoff),b=accountingCutoff(q.toCutoff),ap=workpaperRevision(q.fromPriceRevision),af=workpaperRevision(q.fromForecastRevision),bp=workpaperRevision(q.toPriceRevision),bf=workpaperRevision(q.toForecastRevision);
    if(a>b||a===b&&(ap>bp||af>bf||ap===bp&&af===bf))return bad('Choose two dated positions in order, with at least one later saved edition when comparing one cutoff.');
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const older=await readWorkpaperPair(c,job,a,ap,af),newer=await readWorkpaperPair(c,job,b,bp,bf);
      if(!pairVisible(now,older)||!pairVisible(now,newer))return {comparison:null,restricted:true,financialEffect:'none'};
      const from=marginPoint(older),to=marginPoint(newer),priceEffect=BigInt(to.priceCents)-BigInt(from.priceCents),costEffect=BigInt(from.forecastCents)-BigInt(to.forecastCents),change=BigInt(to.marginCents)-BigInt(from.marginCents);
      if(priceEffect+costEffect!==change)return workpaperCorrupt();
      const data={format:'roofus-wip-margin-movement-v1',jobId,from,to,effects:[{kind:'signed_price',amountCents:String(priceEffect)},{kind:'forecast_cost',amountCents:String(costEffect)}],
        marginChangeCents:String(change),scopeChanged:proposalHash(from.scope)!==proposalHash(to.scope)};
      return {comparison:{...data,sha256:proposalHash(data)},financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
