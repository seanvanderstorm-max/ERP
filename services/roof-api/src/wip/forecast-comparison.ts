import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,type V} from '../claims/amendment-base.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {costCategory} from './cost-inventory.js';
import {forecastAccess,forecastHistory,forecastPin,type ForecastReceipt} from './forecast-basis.js';
import {accountingCutoff} from './policy-assignments.js';
import {costCategories} from './recognition-policies.js';
import {signedJobAccess} from './signed-job-base.js';

const difference=(a:V,b:V,k:string)=>BigInt(b[k]??'0')-BigInt(a[k]??'0');
function effects(a:V,b:V,eligible:boolean){
  const keys=eligible?['eligibleActualCents','eligibleCommitmentCents','eligibleRemainingEstimateCents','eligibleOverlapCents','eligibleForecastCents']:
    ['actualCents','commitmentCents','remainingEstimateCents','overlapCents','forecastCents'];
  const [actual,commitment,estimate,overlap,total]=keys.map(k=>difference(a,b,k)) as [bigint,bigint,bigint,bigint,bigint];
  if(actual+commitment+estimate-overlap!==total)return workpaperCorrupt();
  return {actualCents:String(actual),commitmentCents:String(commitment),estimateCents:String(estimate),overlapCents:String(-overlap)};
}
function movement(a:V,b:V){
  return {effects:effects(a,b,false),eligibleEffects:effects(a,b,true),forecastChangeCents:String(difference(a,b,'forecastCents')),
    eligibleForecastChangeCents:String(difference(a,b,'eligibleForecastCents'))};
}
function sourceState(r:ForecastReceipt,category:string){
  const e=r.event,row=e.categories.find((c:V)=>c.category===category)??workpaperCorrupt();
  const fingerprint=proposalHash({row:{overlapCents:'0',eligibleOverlapCents:'0',...row},
    commitments:e.commitments.filter((g:V)=>g.source.category===category),overlaps:(e.overlaps??[]).filter((o:V)=>o.category===category),
    actuals:r.cl.event.items.filter((v:V)=>costCategory(v.source.category)===category),
    adjustments:r.adjustments.filter(v=>v.source&&costCategory(v.source.category)===category).map(v=>v.sha256)});
  return {row,fingerprint};
}
export function compareForecasts(revisions:ForecastReceipt[]){
  const from=revisions[0]!.event,to=revisions.at(-1)!.event;
  const editions=revisions.map(({event:e})=>({...forecastPin(e),actor:e.actor,createdAt:e.createdAt,reason:e.reason}));
  const categories=costCategories.map(category=>{
    const first=sourceState(revisions[0]!,category),reasons:V[]=[];let previous=first;
    for(const r of revisions.slice(1)){
      const state=sourceState(r,category);if(state.fingerprint!==previous.fingerprint)reasons.push({revision:r.event.revision,reason:r.event.reason,basis:state.row.basis});previous=state;
    }
    return {category,changed:reasons.length>0,from:first.row,to:previous.row,...movement(first.row,previous.row),reasons};
  });
  const totals=movement(from.totals,to.totals);
  for(const name of ['forecastChangeCents','eligibleForecastChangeCents'] as const)if(categories.reduce((n,c)=>n+BigInt(c[name]),0n)!==BigInt(totals[name]))return workpaperCorrupt();
  const data={format:'roofus-wip-forecast-revision-comparison-v1',jobId:to.jobId,cutoff:to.cutoff,from:forecastPin(from),to:forecastPin(to),fromTotals:from.totals,toTotals:to.totals,
    editions,categories,totals};return {...data,sha256:proposalHash(data)};
}
export function registerForecastComparison(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/jobs/:jobId/wip-workpaper/forecasts/:cutoff/compare',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V,ctx=context(req),jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff);exact(q,['fromRevision','toRevision']);
    const from=workpaperRevision(q.fromRevision),to=workpaperRevision(q.toRevision);if(from>=to)return bad('Choose two distinct forecast editions in chronological order.');
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const history=await forecastHistory(c,job,cutoff,to);if(history.at(-1)?.event.revision!==to)return workpaperMissing();const used=history.slice(from-1,to);
      if(used.some(r=>!forecastAccess(now,r).visible))return {comparison:null,restricted:true,financialEffect:'none'};
      return {comparison:compareForecasts(used),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
