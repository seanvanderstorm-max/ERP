import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,headPin,id,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {collectionMember,pageLimit} from '../claim-collections/collection-job-journal.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {payeeKey,sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {printedCode,workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';

export const policyTable='roof_ops.wip_policy_event';
const fields=['name','method','effectiveDate','reviewDate','rules','sourceReference','reason'];
export const costCategories=['labor','materials','subcontract','equipment','overhead','other'];
export async function policyBranch(c:PoolClient,ctx:RequestContext,branchId:string,writeGrant?:string){
  const required=['jobs:read','finance:read',...(writeGrant?[writeGrant]:[])],now=await collectionMember(c,ctx,required,!!writeGrant);
  for(const g of required)requireGrant(now,g,branchId);
  const sql=writeGrant?'SELECT id FROM roof_ops.lock_billing_branch($1)':'SELECT id FROM roof_ops.branch WHERE id=$1 AND disabled_at IS NULL';
  if(!(await c.query(sql,[branchId])).rowCount)return workpaperMissing();
  if(writeGrant)await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['wip-policy',ctx.tenantId,ctx.entityId,branchId])]);
  return now;
}
function parse(p:V):V{
  exact(p,['action','expectedRevision','expectedSha256',...fields]);const head=headPin(p);
  if(p.action!=='prepare_policy'||!['cost_to_cost','point_in_time_acceptance'].includes(p.method))return bad('Choose a supported recognition method for the proposed policy.');
  const effectiveDate=sourceDay(p.effectiveDate),reviewDate=sourceDay(p.reviewDate);
  if(reviewDate<effectiveDate)return bad('The review-through date must be on or after the effective date.');
  if(!Array.isArray(p.rules)||!p.rules.length||p.rules.length>100)return bad('Identify 1 to 100 rules for reviewing cost eligibility.');
  const used=new Set<string>(),rules=p.rules.map((r:V)=>{
    exact(r,['code','category','treatment','wording']);const code=printedCode(r.code);
    if(used.has(code)||r.category!=='all'&&!costCategories.includes(r.category)||!['eligible','excluded','review_required'].includes(r.treatment))
      return bad('Use unique rule codes and choose the category and treatment for each rule.');
    used.add(code);return {code,category:r.category,treatment:r.treatment,wording:sourceParagraph(r.wording,1000,'the cost eligibility rule')};
  });
  if(!head.expectedRevision&&p.reason!==null)return bad('Leave the first edition change reason blank.');
  return {action:p.action,...head,name:wording(p.name,160,'the policy name'),method:p.method,effectiveDate,reviewDate,rules,
    sourceReference:wording(p.sourceReference,200,'the policy source or controller reference'),reason:head.expectedRevision?wording(p.reason,500,'the reason for the proposed successor'):null};
}
const digest=(branchId:string,policyId:string|null,cmd:V)=>proposalHash({branchId,policyId,...cmd});
const dataOf=(cmd:V)=>Object.fromEntries(fields.map(k=>[k,cmd[k]]));
export async function policyHistory(c:PoolClient,branchId:string,policyId:string,through?:number){
  const rows=(await c.query('SELECT * FROM '+policyTable+' WHERE branch_id=$1 AND policy_id=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[branchId,policyId,through??null])).rows;
  const receipts:{event:V;requestKey:string;requestSha256:string}[]=[];
  for(const r of rows){
    const e=r.event,prev=receipts.at(-1)?.event;
    if(!e||e.id!==r.id||e.policyId!==r.policy_id||e.policyId!==policyId||e.branchId!==branchId||e.branchId!==r.branch_id||e.actor!==r.actor||e.revision!==r.revision||
      e.revision!==(prev?.revision??0)+1||e.previousSha256!==r.previous_sha256||e.previousSha256!==(prev?.sha256??null)||e.status!=='proposed'||e.financialEffect!=='none'||
      !prev&&e.id!==policyId||proposalHash(e)!==r.event_sha256)return workpaperCorrupt();
    try{
      const cmd=parse({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...e.data});
      if(proposalHash(dataOf(cmd))!==proposalHash(e.data)||digest(branchId,prev?policyId:null,cmd)!==r.request_sha256||payeeKey(e.data.name)!==r.name_key)return workpaperCorrupt();
    }catch{return workpaperCorrupt();}
    receipts.push({event:{...e,sha256:r.event_sha256},requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return receipts;
}
export async function policyPreservation(c:PoolClient,branches:readonly string[]){
  const ids=(await c.query('SELECT branch_id,policy_id FROM '+policyTable+' WHERE branch_id=ANY($1::uuid[]) AND revision=1 ORDER BY branch_id,policy_id',[branches])).rows,items:Awaited<ReturnType<typeof policyHistory>>=[];
  for(const row of ids)items.push(...await policyHistory(c,row.branch_id,row.policy_id));return items;
}
export function registerWipPolicies(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const P='/v1/branches/:branchId/wip-policies',opts={preHandler:guard};
  for(const suffix of ['','/:policyId','/:policyId/history','/:policyId/revisions/:revision'])app.get(P+suffix,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,branchId=id(p.branchId),q=req.query as V;exact(q,!suffix?['afterId','limit']:suffix.endsWith('/history')?['beforeRevision']:[],[]);
    const result=await withScope(pool,ctx,async c=>{
      const now=await policyBranch(c,ctx,branchId),canWrite=now.grants.includes('finance:write');
      if(!suffix){
        const after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit),items:V[]=[];
        const {rows}=await c.query('SELECT policy_id FROM '+policyTable+' WHERE branch_id=$1 AND revision=1 AND ($2::uuid IS NULL OR policy_id>$2) ORDER BY policy_id LIMIT $3',[branchId,after,limit+1]);
        for(const r of rows.slice(0,limit)){const history=await policyHistory(c,branchId,r.policy_id);items.push(history.at(-1)?.event??workpaperCorrupt());}
        return {items,nextAfterId:rows.length>limit?items.at(-1)!.policyId:null,canCreate:canWrite,financialEffect:'none'};
      }
      const policyId=id(p.policyId),before=q.beforeRevision===undefined?undefined:workpaperRevision(q.beforeRevision),revision=p.revision===undefined?undefined:workpaperRevision(p.revision);
      const history=await policyHistory(c,branchId,policyId,revision),latest=history.at(-1)?.event;if(!latest)return workpaperMissing();
      if(revision!==undefined){if(revision!==latest.revision)return workpaperMissing();return {event:latest};}
      if(suffix.endsWith('/history')){const rows=history.filter(r=>before===undefined||r.event.revision<before).reverse(),items=rows.slice(0,25).map(r=>r.event);return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};}
      return {latest,canRevise:canWrite,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const suffix of ['','/:policyId'])app.post(P+suffix,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,branchId=id(p.branchId),policyId=p.policyId?id(p.policyId):null,key=requestKey(req);
    exact(req.query as V,[]);const cmd=parse(req.body as V),hash=digest(branchId,policyId,cmd);
    const result=await withScope(pool,ctx,async c=>{
      const now=await policyBranch(c,ctx,branchId,'finance:write');
      const used=(await c.query('SELECT branch_id,policy_id,id,request_sha256 FROM '+policyTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){
        if(used.branch_id!==branchId||used.request_sha256!==hash)return workpaperConflict('This request key belongs to another policy edition.');
        const r=(await policyHistory(c,branchId,used.policy_id)).find(v=>v.event.id===used.id);if(!r)return workpaperCorrupt();return {event:r.event,replayed:true};
      }
      const history=policyId?await policyHistory(c,branchId,policyId):[],prior=history.at(-1)?.event;
      if(policyId&&!prior)return workpaperMissing();
      if(cmd.expectedRevision!==(prior?.revision??0)||cmd.expectedSha256!==(prior?.sha256??null))return workpaperConflict('Refresh this policy before preparing another edition.');
      const data=dataOf(cmd),nameKey=payeeKey(cmd.name);
      if(prior&&proposalHash({...prior.data,reason:null})===proposalHash({...data,reason:null}))return workpaperConflict('Change the proposed policy terms or sources before saving a successor.');
      const duplicate=await c.query('SELECT policy_id FROM (SELECT DISTINCT ON(policy_id) policy_id,name_key FROM '+policyTable+
        ' WHERE branch_id=$1 ORDER BY policy_id,revision DESC) current WHERE name_key=$2 AND ($3::uuid IS NULL OR policy_id<>$3) LIMIT 1',[branchId,nameKey,policyId]);
      if(duplicate.rowCount)return workpaperConflict('This branch already has a policy with that name.');
      const eventId=randomUUID(),e={id:eventId,policyId:policyId??eventId,branchId,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,action:cmd.action,
        createdAt:new Date().toISOString(),status:'proposed',data,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+policyTable+'(tenant_id,entity_id,branch_id,policy_id,id,revision,actor,previous_revision,previous_sha256,name_key,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
        [now.tenantId,now.entityId,branchId,e.policyId,e.id,e.revision,now.subject,prior?.revision??null,e.previousSha256,nameKey,e,sha256,key,hash]);
      return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
