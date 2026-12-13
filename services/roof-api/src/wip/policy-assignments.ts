import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,baseAt,headPin,id,positive,sha,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {contractBasePin,contractFactHistory,factVisibility,workpaperConflict,workpaperCorrupt,workpaperHistoryPage,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {factsPin,obligationHistory} from './performance-obligations.js';
import {applicablePolicy,policyPin,policyReviews,workpaperToday} from './policy-reviews.js';
import {policyBranch,policyHistory} from './recognition-policies.js';
import {signedJobAccess} from './signed-job-base.js';

export const assignmentTable='roof_ops.wip_policy_assignment_event';
type Maps=Awaited<ReturnType<typeof obligationHistory>>;
const obligationsPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/obligations/revisions/'+e.revision});
const assignedPolicy=(p:V)=>({...policyPin(p),policyId:p.policyId,name:p.data.name,method:p.data.method,effectiveDate:p.data.effectiveDate,reviewDate:p.data.reviewDate});
const assignedReview=(p:V,r:V,cutoff:string)=>({id:r.id,revision:r.revision,sha256:r.sha256,actor:r.actor,createdAt:r.createdAt,
  apiPath:'/v1/branches/'+p.branchId+'/wip-policies/'+p.policyId+'/reviews?policyRevision='+p.revision+'&asOfDate='+cutoff});
export function accountingCutoff(v:unknown){const day=sourceDay(v);if(day>workpaperToday())return bad('Choose a cutoff through today in America/Chicago.');return day;}
function input(p:V):V{
  exact(p,['action','expectedRevision','expectedSha256','obligationsRevision','obligationsSha256','policyId','policyRevision','policySha256','reviewSha256','reason']);
  const head=headPin(p);if(p.action!=='assign_policy'||!positive(p.obligationsRevision)||!positive(p.policyRevision)||![p.obligationsSha256,p.policySha256,p.reviewSha256].every(sha))
    return bad('Select the exact mapped obligations and independently approved policy.');
  if(!head.expectedRevision&&p.reason!==null)return bad('Leave the initial change reason blank.');
  return {action:p.action,...head,obligationsRevision:p.obligationsRevision,obligationsSha256:p.obligationsSha256,policyId:id(p.policyId),policyRevision:p.policyRevision,
    policySha256:p.policySha256,reviewSha256:p.reviewSha256,reason:head.expectedRevision?wording(p.reason,500,'the reason for this reassignment'):null};
}
export async function policyFamily(c:PoolClient,branchId:string,policyId:string){
  const policies=await policyHistory(c,branchId,policyId);return {policies,reviews:await policyReviews(c,branchId,policyId,policies)};
}
export async function assignmentHistory(c:PoolClient,job:V,cutoff:string,maps:Maps,through?:number){
  const {rows}=await c.query('SELECT *,cutoff::text AS cutoff_day FROM '+assignmentTable+' WHERE job_id=$1 AND cutoff=$2::date AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null]);
  const out:{event:V;source:V;requestKey:string;requestSha256:string}[]=[],families=new Map<string,Awaited<ReturnType<typeof policyFamily>>>();
  for(const r of rows){
    const e=r.event,prev=out.at(-1)?.event,o=maps[r.obligation_revision-1];
    if(!e||!o||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||r.branch_id!==job.branchId||e.branchId!==job.branchId||e.customerId!==job.customerId||r.customer_id!==job.customerId||
      e.actor!==r.actor||e.cutoff!==cutoff||r.cutoff_day!==cutoff||e.financialEffect!=='none'||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||
      e.previousSha256!==r.previous_sha256||e.previousSha256!==(prev?.sha256??null)||o.event.sha256!==r.obligation_sha256||o.event.data.unassigned.length||o.source.signedDate>cutoff||
      proposalHash(e)!==r.event_sha256||proposalHash(e.obligations)!==proposalHash(obligationsPin(o.event))||proposalHash(e.base)!==proposalHash(o.event.base)||proposalHash(e.facts)!==proposalHash(o.event.facts))return workpaperCorrupt();
    let family=families.get(r.policy_id);
    if(!family){family=await policyFamily(c,job.branchId,r.policy_id);families.set(r.policy_id,family);}
    const p=family.policies[r.policy_revision-1]?.event,v=family.reviews.get(r.policy_revision)?.event;
    if(!p||!v||v.decision!=='approve'||v.sha256!==r.review_sha256||p.data.effectiveDate>cutoff||p.data.reviewDate<cutoff||
      proposalHash(e.policy)!==proposalHash(assignedPolicy(p))||proposalHash(e.review)!==proposalHash(assignedReview(p,v,cutoff)))return workpaperCorrupt();
    try{
      const cmd=input({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,obligationsRevision:o.event.revision,obligationsSha256:o.event.sha256,
        policyId:p.policyId,policyRevision:p.revision,policySha256:p.sha256,reviewSha256:v.sha256,reason:e.reason});
      if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256)return workpaperCorrupt();
    }catch{return workpaperCorrupt();}
    out.push({event:{...e,sha256:r.event_sha256},source:o.source,requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return out;
}
function basis(now:RequestContext,cutoff:string,base:V|null,f:V|undefined,o:V|undefined){
  const verified=base?.status==='verified',currentFacts=verified&&f?.base.sha256===base?.sha256,currentMap=currentFacts&&o?.facts.sha256===f?.sha256;
  const allowed=verified&&factVisibility(now,base!),status=!verified?'signed_base_needed':!allowed?'restricted':base!.signedDate>cutoff?'contract_after_cutoff':
    !currentFacts?'facts_needed':!currentMap?'obligations_needed':o!.data.unassigned.length?'unassigned_work':'ready';
  return {basisStatus:status,base:allowed?contractBasePin(base!):null,facts:allowed&&currentFacts?factsPin(f!):null,obligations:allowed&&currentMap?obligationsPin(o!):null,
    unassignedCount:allowed&&currentMap?o!.data.unassigned.length:null};
}
export async function jobWorkpaperMaps(c:PoolClient,jobId:string){const facts=await contractFactHistory(c,jobId);return {facts,maps:await obligationHistory(c,jobId,facts)};}
export function registerAssignments(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const A='/v1/jobs/:jobId/wip-workpaper/assignments',opts={preHandler:guard};
  for(const suffix of ['','/:cutoff','/:cutoff/history','/:cutoff/revisions/:revision'])app.get(A+suffix,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,q=req.query as V,jobId=id(p.jobId);
    exact(q,!suffix?['beforeCutoff','limit']:suffix.endsWith('/history')?['beforeRevision']:[],[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);const {facts,maps}=await jobWorkpaperMaps(c,jobId);
      if(!suffix){
        const before=q.beforeCutoff===undefined?null:sourceDay(q.beforeCutoff),limit=pageLimit(q.limit);
        const {rows}=await c.query('SELECT cutoff::text AS day FROM '+assignmentTable+' WHERE job_id=$1 AND revision=1 AND ($2::date IS NULL OR cutoff<$2) ORDER BY cutoff DESC LIMIT $3',[jobId,before,limit+1]);
        const items:V[]=[];for(const r of rows.slice(0,limit)){
          const last=(await assignmentHistory(c,job,r.day,maps)).at(-1)??workpaperCorrupt(),e=last.event,restricted=!factVisibility(now,last.source);
          items.push({cutoff:r.day,revision:e.revision,sha256:e.sha256,id:e.id,policyName:restricted?null:e.policy.name,method:restricted?null:e.policy.method,restricted});
        }
        return {items,nextBeforeCutoff:rows.length>limit?items.at(-1)!.cutoff:null,financialEffect:'none'};
      }
      const cutoff=accountingCutoff(p.cutoff),before=q.beforeRevision===undefined?undefined:workpaperRevision(q.beforeRevision),rev=p.revision===undefined?undefined:workpaperRevision(p.revision);
      const rows=await assignmentHistory(c,job,cutoff,maps,rev??(before!==undefined?before-1:undefined)),last=rows.at(-1);
      if(rev!==undefined){if(last?.event.revision!==rev)return workpaperMissing();if(!factVisibility(now,last.source))requireGrant(now,'documents:read',job.branchId);return {event:last.event};}
      if(suffix.endsWith('/history'))return workpaperHistoryPage(rows,now);
      const latestRestricted=!!last&&!factVisibility(now,last.source),sources=basis(now,cutoff,await baseAt(c,jobId),facts.at(-1)?.event,maps.at(-1)?.event);
      return {jobId,branchId:job.branchId,cutoff,today:workpaperToday(),revision:last?.event.revision??0,sha256:last?.event.sha256??null,
        latestRestricted,latest:latestRestricted?null:last?.event??null,...sources,canAssign:sources.basisStatus==='ready'&&job.state!=='archived'&&now.grants.includes('finance:write'),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(A+'/:cutoff',opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),key=requestKey(req),cmd=input(req.body as V),hash=proposalHash({jobId,cutoff,...cmd});exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,'finance:write',job.branchId);
      await policyBranch(c,now,job.branchId,'finance:write');
      const {facts,maps}=await jobWorkpaperMaps(c,jobId),rows=await assignmentHistory(c,job,cutoff,maps),prior=rows.at(-1)?.event;
      const used=(await c.query('SELECT id,request_sha256 FROM '+assignmentTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){
        if(used.request_sha256!==hash)return workpaperConflict('This key belongs to another workpaper assignment.');
        const r=rows.find(v=>v.event.id===used.id)??workpaperCorrupt();if(!factVisibility(now,r.source))requireGrant(now,'documents:read',job.branchId);return {event:r.event,replayed:true};
      }
      if(job.state==='archived'||cmd.expectedRevision!==(prior?.revision??0)||cmd.expectedSha256!==(prior?.sha256??null))return workpaperConflict('Refresh this active job and the cutoff assignment before saving.');
      const o=maps.at(-1)?.event,b=await baseAt(c,jobId),state=basis(now,cutoff,b,facts.at(-1)?.event,o);
      if(state.basisStatus==='restricted')requireGrant(now,'documents:read',job.branchId);
      if(state.basisStatus!=='ready'||!o||o.revision!==cmd.obligationsRevision||o.sha256!==cmd.obligationsSha256)return workpaperConflict('Complete the current signed contract facts and obligation mapping for this cutoff first.');
      const family=await policyFamily(c,job.branchId,cmd.policyId),applicable=applicablePolicy(family.policies,family.reviews,cutoff).effective;
      if(!applicable||applicable.policy.revision!==cmd.policyRevision||applicable.policy.sha256!==cmd.policySha256||applicable.review.sha256!==cmd.reviewSha256||applicable.policy.data.reviewDate<workpaperToday())
        return workpaperConflict('Select a currently reviewed branch policy edition effective for this cutoff and still within its review period.');
      if(prior?.obligations.sha256===o.sha256&&prior?.review.sha256===applicable.review.sha256)return workpaperConflict('Change the underlying approved policy or contract basis for a new assignment.');
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,actor:now.subject,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,
        action:cmd.action,createdAt:new Date().toISOString(),base:o.base,facts:o.facts,obligations:obligationsPin(o),policy:assignedPolicy(applicable.policy),review:assignedReview(applicable.policy,applicable.review,cutoff),reason:cmd.reason,financialEffect:'none'};
      const sha256=proposalHash(e);
      await c.query('INSERT INTO '+assignmentTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,actor,previous_revision,previous_sha256,obligation_revision,obligation_sha256,policy_id,policy_revision,review_sha256,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)',[now.tenantId,now.entityId,e.branchId,jobId,e.customerId,cutoff,e.id,e.revision,now.subject,
          prior?.revision??null,e.previousSha256,o.revision,o.sha256,cmd.policyId,cmd.policyRevision,cmd.reviewSha256,e,sha256,key,hash]);
      return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
