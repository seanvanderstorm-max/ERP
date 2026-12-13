import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,sha,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {datedAdjustments} from './cost-adjustments.js';
import {currentForecastBasis,forecastAccess,forecastHistory,forecastInput,forecastTable,forecastValues} from './forecast-basis.js';
import {nativeWipCommitments} from './native-commitments.js';
import {datedCommitments} from './observed-commitments.js';
import {accountingCutoff} from './policy-assignments.js';
import {signedJobAccess} from './signed-job-base.js';

export function registerForecastDetails(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const F='/v1/jobs/:jobId/wip-workpaper/forecasts/:cutoff',opts={preHandler:guard};
  for(const suffix of ['','/commitments','/revisions/:revision'])app.get(F+suffix,opts,async(req,reply)=>{
    const p=req.params as V,ctx=context(req),jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),q=req.query as V;exact(q,suffix==='/commitments'?['afterKey','limit']:[],[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      if(suffix==='/commitments'){
        const limit=pageLimit(q.limit);if(q.afterKey!==undefined&&!sha(q.afterKey))return bad('Use the next commitment cursor from this register.');
        const actual=await datedCommitments(c,now,job,cutoff),native=await nativeWipCommitments(c,now,job,cutoff);
        const groups:V[]=[...actual.items,...native.items.map((s:V)=>({key:proposalHash(['simulation',s.apiPath,s.economicKey]),status:'simulation',source:s,reports:[s]}))];
        groups.sort((a,b)=>a.key.localeCompare(b.key));const after=groups.filter(r=>q.afterKey===undefined||r.key>q.afterKey),items=after.slice(0,limit);
        return {items,nextAfterKey:after.length>limit?items.at(-1)!.key:null,scope:{...actual.scope,native:native.scope},financialEffect:'none'};
      }
      const rev=p.revision===undefined?undefined:workpaperRevision(p.revision),events=await forecastHistory(c,job,cutoff,rev),r=events.at(-1),v=r?forecastAccess(now,r):null;
      if(rev!==undefined){if(!r||r.event.revision!==rev)return workpaperMissing();return v!.visible?{event:r.event}:{event:null,restricted:true,summary:v!.summary};}
      const h=await datedAdjustments(c,job,cutoff),current=await currentForecastBasis(c,now,job,cutoff,h);
      return {jobId,cutoff,revision:r?.event.revision??0,sha256:r?.event.sha256??null,latest:v?.visible?r!.event:null,latestRestricted:!!r&&!v?.visible,latestSummary:v?.summary??null,
        sourceCurrent:!!r&&current.usable&&r.event.basisSha256===current.basis?.sha256,basis:current.basis,canSave:current.usable&&(!r||!!v?.visible)&&job.state!=='archived'&&now.grants.includes('finance:write'),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(F,opts,async(req,reply)=>{
    const p=req.params as V,ctx=context(req),jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),cmd=forecastInput(req.body as V),key=requestKey(req),hash=proposalHash({jobId,cutoff,...cmd});exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);for(const g of ['finance:read','finance:write'])requireGrant(now,g,job.branchId);
      const events=await forecastHistory(c,job,cutoff),last=events.at(-1),used=(await c.query('SELECT id,request_sha256 FROM '+forecastTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){if(used.request_sha256!==hash)return workpaperConflict('This request key belongs to a different forecast.');const r=events.find(v=>v.event.id===used.id)??workpaperCorrupt(),v=forecastAccess(now,r);
        return v.visible?{event:r.event,replayed:true}:{event:null,restricted:true,summary:v.summary,replayed:true};}
      const current=await currentForecastBasis(c,now,job,cutoff,await datedAdjustments(c,job,cutoff)),b=current.basis;
      if(job.state==='archived'||!current.usable||!b||b.sha256!==cmd.basisSha256||cmd.expectedRevision!==(last?.event.revision??0)||cmd.expectedSha256!==(last?.event.sha256??null)||
        last&&!forecastAccess(now,last).visible)return workpaperConflict('Refresh this forecast and reconcile the reviewed classification and outstanding commitments.');
      if(last?.event.overlaps?.length&&cmd.overlaps===undefined)return workpaperConflict('Review the current overlaps and explicitly retain, replace or remove them in the next forecast.');
      const amounts=forecastValues(b.categories,cmd.categories,cmd.overlaps,current.items);
      if(last?.event.basisSha256===b.sha256&&proposalHash(last.event.categories)===proposalHash(amounts.categories)&&
        proposalHash(last.event.overlaps??[])===proposalHash(amounts.overlaps??[]))return workpaperConflict('Change the forecast assumptions or its reviewed sources before saving a successor.');
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,actor:now.subject,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,action:cmd.action,
        createdAt:new Date().toISOString(),classification:b.classification,adjustment:b.adjustment,basisSha256:b.sha256,scope:b.scope,commitments:current.items,...amounts,reason:cmd.reason,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+forecastTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,classification_revision,classification_sha256,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,last?.event.revision??null,e.previousSha256,
          now.subject,b.classification.revision,b.classification.sha256,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
