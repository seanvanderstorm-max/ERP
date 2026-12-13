import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,id,positive,sha,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {policyBranch,policyHistory} from './recognition-policies.js';

export const policyReviewTable='roof_ops.wip_policy_review_event';
type PolicyRecords=Awaited<ReturnType<typeof policyHistory>>;
export function policyPin(p:V){return {id:p.id,revision:p.revision,sha256:p.sha256,apiPath:'/v1/branches/'+p.branchId+'/wip-policies/'+p.policyId+'/revisions/'+p.revision};}
export function workpaperToday(){return calendarDay(new Date().toISOString(),'America/Chicago');}
function input(p:V):V{
  exact(p,['action','policyRevision','policySha256','decision','reason']);
  if(p.action!=='review_policy'||!positive(p.policyRevision)||!sha(p.policySha256)||!['approve','return'].includes(p.decision))return bad('Select the exact policy edition and an approval or return.');
  return {action:p.action,policyRevision:p.policyRevision,policySha256:p.policySha256,decision:p.decision,reason:sourceParagraph(p.reason,1000,'the basis for this review')};
}
const digest=(branchId:string,policyId:string,cmd:V)=>proposalHash({branchId,policyId,...cmd});
export async function policyReviews(c:PoolClient,branchId:string,policyId:string,policies:PolicyRecords){
  const {rows}=await c.query('SELECT * FROM '+policyReviewTable+' WHERE branch_id=$1 AND policy_id=$2 AND policy_revision<=$3 ORDER BY policy_revision',[branchId,policyId,policies.length]);
  const reviews=new Map<number,{event:V;requestKey:string;requestSha256:string}>();
  for(const r of rows){
    const p=policies[r.policy_revision-1]?.event,e=r.event;
    if(!p||p.sha256!==r.policy_sha256||!e||e.id!==r.id||e.policyId!==policyId||e.policyId!==r.policy_id||e.branchId!==branchId||e.branchId!==r.branch_id||
      e.actor!==r.actor||e.actor===p.actor||e.decision!==r.decision||e.revision!==1||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||
      proposalHash(policyPin(p))!==proposalHash(e.policy)||reviews.has(p.revision))return workpaperCorrupt();
    try{
      const cmd=input({action:e.action,policyRevision:r.policy_revision,policySha256:r.policy_sha256,decision:e.decision,reason:e.reason});
      if(cmd.reason!==e.reason||digest(branchId,policyId,cmd)!==r.request_sha256)return workpaperCorrupt();
    }catch{return workpaperCorrupt();}
    reviews.set(p.revision,{event:{...e,sha256:r.event_sha256},requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return reviews;
}
type Reviews=Awaited<ReturnType<typeof policyReviews>>;
export function applicablePolicy(policies:PolicyRecords,reviews:Reviews,day:string){
  let governing:{policy:V;review:V}|null=null;
  for(const {event:policy} of policies){
    const review=reviews.get(policy.revision)?.event;
    if(review?.decision==='approve'&&policy.data.effectiveDate<=day)governing={policy,review};
  }
  return {governing,effective:governing&&governing.policy.data.reviewDate>=day?governing:null};
}
function report(branchId:string,policyId:string,policies:PolicyRecords,reviews:Reviews,selectedRevision:number|undefined,asOfDate:string,now:RequestContext){
  const latest=policies.at(-1)?.event??workpaperMissing(),policy=policies[(selectedRevision??latest.revision)-1]?.event??workpaperMissing();
  const review=reviews.get(policy.revision)?.event??null,{governing,effective}=applicablePolicy(policies,reviews,asOfDate),today=workpaperToday();
  let status='proposed';
  if(review?.decision==='return')status='returned';
  if(review?.decision==='approve'){
    if(governing&&governing.policy.revision>policy.revision)status='superseded';
    else if(asOfDate<policy.data.effectiveDate)status='not_effective';
    else status=policy.data.reviewDate<asOfDate?'expired':'approved';
  }
  const canReview=!review&&policy.revision===latest.revision&&now.grants.includes('finance:review')&&policy.actor!==now.subject;
  return {branchId,policyId,asOfDate,today,latestPolicy:policyPin(latest),selected:{policy,review,status,eligibleForCutoff:effective?.policy.sha256===policy.sha256},
    effective,canReview,canApprove:canReview&&today<=policy.data.reviewDate,financialEffect:'none'};
}
export async function policyReviewPreservation(c:PoolClient,policies:PolicyRecords){
  const groups=new Map<string,PolicyRecords>();
  for(const item of policies){const group=groups.get(item.event.policyId)??[];group.push(item);groups.set(item.event.policyId,group);}
  const out:{event:V;requestKey:string;requestSha256:string}[]=[];
  for(const [id,group] of groups)out.push(...(await policyReviews(c,group[0]!.event.branchId,id,group)).values());
  return out;
}
export function registerPolicyReviews(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const R='/v1/branches/:branchId/wip-policies/:policyId/reviews',opts={preHandler:guard};
  app.get(R,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,branchId=id(p.branchId),policyId=id(p.policyId),q=req.query as V;
    exact(q,['asOfDate','policyRevision'],[]);const day=q.asOfDate===undefined?workpaperToday():sourceDay(q.asOfDate),rev=q.policyRevision===undefined?undefined:workpaperRevision(q.policyRevision);
    const result=await withScope(pool,ctx,async c=>{
      const now=await policyBranch(c,ctx,branchId),policies=await policyHistory(c,branchId,policyId);
      return report(branchId,policyId,policies,await policyReviews(c,branchId,policyId,policies),rev,day,now);
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(R,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,branchId=id(p.branchId),policyId=id(p.policyId),key=requestKey(req),cmd=input(req.body as V),hash=digest(branchId,policyId,cmd);
    exact(req.query as V,[]);const result=await withScope(pool,ctx,async c=>{
      const now=await policyBranch(c,ctx,branchId,'finance:review'),policies=await policyHistory(c,branchId,policyId),p=policies.at(-1)?.event??workpaperMissing();
      const reviews=await policyReviews(c,branchId,policyId,policies),used=(await c.query('SELECT branch_id,policy_id,policy_revision,request_sha256 FROM '+policyReviewTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){
        if(used.branch_id!==branchId||used.policy_id!==policyId||used.request_sha256!==hash)return workpaperConflict('This request key belongs to another policy decision.');
        const saved=reviews.get(used.policy_revision)??workpaperCorrupt();return {event:saved.event,replayed:true};
      }
      if(p.revision!==cmd.policyRevision||p.sha256!==cmd.policySha256||reviews.has(p.revision))return workpaperConflict('Refresh this policy and select its current undecided edition.');
      if(p.actor===now.subject)return workpaperConflict('A different authorized reviewer must decide on this policy.');
      if(cmd.decision==='approve'&&p.data.reviewDate<workpaperToday())return workpaperConflict('The review-through date has passed. Prepare a new policy edition.');
      const e={id:randomUUID(),revision:1,branchId,policyId,policy:policyPin(p),action:cmd.action,decision:cmd.decision,reason:cmd.reason,actor:now.subject,createdAt:new Date().toISOString(),financialEffect:'none'};
      const sha256=proposalHash(e);
      await c.query('INSERT INTO '+policyReviewTable+'(tenant_id,entity_id,branch_id,policy_id,policy_revision,policy_sha256,id,actor,decision,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
        [now.tenantId,now.entityId,branchId,policyId,p.revision,p.sha256,e.id,now.subject,e.decision,e,sha256,key,hash]);
      return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
