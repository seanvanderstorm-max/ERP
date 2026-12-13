import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {id,type V} from '../claims/amendment-base.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperMissing,workpaperRevision} from './contract-facts.js';
import {costCategory} from './cost-inventory.js';
import {forecastAccess,forecastHistory,forecastPin,type ForecastReceipt} from './forecast-basis.js';
import {accountingCutoff} from './policy-assignments.js';
import {signedJobAccess} from './signed-job-base.js';

export function assessForecastBasis(r:ForecastReceipt){
  const e=r.event,policy=r.cl.event.policy,method=policy.method,t=e.totals;
  const actual=BigInt(t.eligibleActualCents),denominator=BigInt(t.eligibleForecastCents),gross=BigInt(t.forecastCents),exceptions:V[]=[];
  if(denominator<=0n)exceptions.push({code:denominator===0n?'zero_eligible_forecast':'negative_eligible_forecast',severity:'blocking',amountCents:t.eligibleForecastCents,
    message:denominator===0n?'The eligible forecast is zero. A progress percentage requires a positive eligible cost denominator.':'The eligible forecast is negative. Review the included credits, estimates and corrections before measuring progress.'});
  if(actual<0n)exceptions.push({code:'negative_eligible_actual',severity:'blocking',amountCents:t.eligibleActualCents,message:'The eligible actual cost is negative. Review the original classified costs and credits.'});
  if(method!=='cost_to_cost')exceptions.push({code:'method_not_cost_to_cost',severity:'blocking',amountCents:null,message:'The approved policy uses another recognition method for this assignment.'});
  if(gross<=0n)exceptions.push({code:gross===0n?'zero_gross_forecast':'negative_gross_forecast',severity:'review',amountCents:t.forecastCents,
    message:'Review the nonpositive gross estimated final cost against the job sources and category assumptions.'});
  const canMeasure=!exceptions.some(x=>x.severity==='blocking'),progressBasisPoints=canMeasure?String((actual*10000n+denominator/2n)/denominator):null;
  const categories=e.categories.map((d:V)=>({...d,actualSources:r.cl.event.items.filter((i:V)=>costCategory(i.source.category)===d.category),
    commitments:e.commitments.filter((g:V)=>g.source.category===d.category),overlaps:(e.overlaps??[]).filter((o:V)=>o.category===d.category),
    adjustments:r.adjustments.filter(a=>a.source&&costCategory(a.source.category)===d.category).map(a=>({id:a.id,revision:a.revision,sha256:a.sha256,
      apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/cost-classifications/'+e.cutoff+'/adjustments/revisions/'+a.revision}))}));
  const data={format:'roofus-wip-cost-basis-v1',jobId:e.jobId,cutoff:e.cutoff,forecast:forecastPin(e),classification:e.classification,adjustment:e.adjustment,policy,method,
    grossActualCents:t.actualCents,grossForecastCents:t.forecastCents,eligibleActualCents:t.eligibleActualCents,eligibleForecastCents:t.eligibleForecastCents,
    progressBasisPoints,canMeasure,exceptions,categories};return {...data,sha256:proposalHash(data)};
}
export function registerForecastCostBasis(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/jobs/:jobId/wip-workpaper/forecasts/:cutoff/revisions/:revision/cost-basis',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,ctx=context(req),jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),revision=workpaperRevision(p.revision);exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const r=(await forecastHistory(c,job,cutoff,revision)).at(-1);if(r?.event.revision!==revision)return workpaperMissing();
      return forecastAccess(now,r).visible?{assessment:assessForecastBasis(r),financialEffect:'none'}:{assessment:null,restricted:true,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
