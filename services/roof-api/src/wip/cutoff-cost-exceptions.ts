import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,sha,type V} from '../claims/amendment-base.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {inventoryPin} from './cost-classification.js';
import {groupCosts,inventoryAccess,jobInventories} from './cost-inventory.js';
import {nativeWipCostsAfter} from './native-cost-sources.js';
import {externalCostRows} from './observed-costs.js';
import {accountingCutoff} from './policy-assignments.js';
import {workpaperToday} from './policy-reviews.js';
import {signedJobAccess} from './signed-job-base.js';

export function cutoffExceptions(sources:V[],cutoff:string,selected:V|null){
  const included=new Map<string,V>((selected?.items??[]).map((g:V)=>[g.key,g])),items:V[]=[];
  let earlierServiceCount=0,unknownServiceDateCount=0,conflictingEvidenceCount=0,externallyRecorded=0n,nativeOnly=0n;
  for(const group of groupCosts(sources)){
    const reports:V[]=group.reports,serviceDays=new Set<string>(reports.map(v=>v.serviceDate).filter(Boolean)),accountDays=new Set<string>(reports.map(v=>v.accountingDate));
    const serviceDate=serviceDays.size===1?[...serviceDays][0]!:null,accountingDate=accountDays.size===1?[...accountDays][0]!:null;
    if(serviceDays.size>0&&[...serviceDays].every(day=>day>cutoff))continue;
    const was=included.get(group.key),selectedInCutoff=was?{inventory:inventoryPin(selected!),amountCents:was.source.amountCents}:null;
    const conflict=serviceDays.size>1||group.status==='conflict',source=conflict?null:group.source,amountCents=source?.amountCents??null;
    const bookStatus=source?.bookStatus??null;
    const status=conflict?'conflicting_evidence':serviceDate?'earlier_service':'unknown_service_date';
    const reason=conflict?'The reports disagree about the original cost, accounting date, or service dates. Inspect the dated source evidence.':serviceDate?
      'The actual service date falls on or before the selected cutoff and the accounting date falls afterward.':
      'The accounting date falls after cutoff and no reported service date establishes the period of the work.';
    if(status==='conflicting_evidence')conflictingEvidenceCount++;
    else if(status==='unknown_service_date')unknownServiceDateCount++;
    else{earlierServiceCount++;if(bookStatus==='externally_recorded')externallyRecorded+=BigInt(amountCents);else nativeOnly+=BigInt(amountCents);}
    items.push({key:group.key,status,source,reports,serviceDate,servicePeriod:serviceDate?.slice(0,7)??null,accountingDate,accountingPeriod:accountingDate?.slice(0,7)??null,
      amountCents,bookStatus,selectedInCutoff,reason});
  }
  return {items,totals:{earlierServiceCount,unknownServiceDateCount,conflictingEvidenceCount,externallyRecordedCents:String(externallyRecorded),nativeOnlyCents:String(nativeOnly)}};
}
export function registerCutoffExceptions(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/jobs/:jobId/wip-workpaper/cost-inventories/:cutoff/cutoff-exceptions',{preHandler:guard},async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),q=req.query as V;exact(q,['throughDate','afterKey','limit'],[]);
    const throughDate=q.throughDate===undefined?workpaperToday():accountingCutoff(q.throughDate),limit=pageLimit(q.limit);
    if(throughDate<cutoff)return bad('Choose a review-through date on or after the cutoff.');
    if(q.afterKey!==undefined&&!sha(q.afterKey))return bad('Use the next cost exception cursor.');
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const native=await nativeWipCostsAfter(c,now,job,cutoff,throughDate),external=await externalCostRows(c,now,job,throughDate,cutoff);
      const {records}=await jobInventories(c,job,cutoff),r=records.at(-1),selected=r&&inventoryAccess(now,r).visible?r.event:null;
      const {items,totals}=cutoffExceptions([...native.items,...external],cutoff,selected),next=items.filter(v=>q.afterKey===undefined||v.key>q.afterKey),page=next.slice(0,limit);
      return {jobId,cutoff,throughDate,scope:{native:native.scope,external:now.grants.includes('documents:read')?'available':'restricted'},items:page,
        nextAfterKey:next.length>limit?page.at(-1)!.key:null,totals,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
