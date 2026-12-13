import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,baseAt,headPin,id,positive,sha,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {contractFactHistory,factVisibility,printedCode,workpaperConflict,workpaperCorrupt,workpaperHistoryPage,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {signedJobAccess} from './signed-job-base.js';

export const obligationTable='roof_ops.wip_obligation_event';
export const factsPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/contract-facts/revisions/'+e.revision});
const workOf=(e:V)=>e.data.clauses.filter((v:V)=>v.kind==='work') as V[];
function parse(p:V):V{
  exact(p,['action','expectedRevision','expectedSha256','factsRevision','factsSha256','obligations','reason']);
  const head=headPin(p);
  if(p.action!=='assign_obligations'||!positive(p.factsRevision)||!sha(p.factsSha256))return bad('Select the verified contract facts edition.');
  if(!Array.isArray(p.obligations)||p.obligations.length>100||head.expectedRevision===0&&!p.obligations.length)return bad('Identify at least one obligation on the first mapping, up to 100 per edition.');
  const seen=new Set<string>(),used=new Set<string>(),obligations=p.obligations.map((v:V)=>{
    exact(v,['code','title','description','workCodes']);const code=printedCode(v.code);
    if(seen.has(code)||!Array.isArray(v.workCodes)||!v.workCodes.length||v.workCodes.length>100)return bad('Each distinct obligation must identify at least one covered work component.');
    seen.add(code);const workCodes=v.workCodes.map((value:unknown)=>{const work=printedCode(value);if(used.has(work))return bad('A work component can be assigned only once in this contract edition.');used.add(work);return work;});
    return {code,title:wording(v.title,200,'the obligation name'),description:sourceParagraph(v.description,1000,'the promised work'),workCodes};
  });
  if(!head.expectedRevision&&p.reason!==null)return bad('Leave the first mapping’s change reason blank.');
  return {action:p.action,...head,factsRevision:p.factsRevision,factsSha256:p.factsSha256,obligations,reason:head.expectedRevision?wording(p.reason,500,'the reason for revising this mapping'):null};
}
function coverage(facts:V,cmd:V){
  const work=workOf(facts),available=new Set(work.map(w=>w.code)),used=new Set<string>();
  for(const item of cmd.obligations)for(const code of item.workCodes){
    if(!available.has(code))return workpaperConflict('Select a stated work component from the cited facts edition.');used.add(code);
  }
  return {obligations:cmd.obligations,unassigned:work.filter(w=>!used.has(w.code)),reason:cmd.reason};
}
export async function obligationHistory(c:PoolClient,jobId:string,facts:Awaited<ReturnType<typeof contractFactHistory>>,through?:number){
  const rows=(await c.query('SELECT * FROM '+obligationTable+' WHERE job_id=$1 AND ($2::int IS NULL OR revision<=$2) ORDER BY revision',[jobId,through??null])).rows;
  const out:{event:V;source:V;requestKey:string;requestSha256:string}[]=[];
  for(const r of rows){
    const e=r.event,prior=out.at(-1)?.event,f=facts[r.facts_revision-1];
    if(!f||f.event.sha256!==r.facts_sha256||!e||e.jobId!==jobId||e.jobId!==r.job_id||e.id!==r.id||e.actor!==r.actor||e.branchId!==r.branch_id||e.customerId!==r.customer_id||
      e.customerId!==f.event.customerId||e.branchId!==f.event.branchId||e.revision!==r.revision||e.revision!==(prior?.revision??0)+1||e.previousSha256!==r.previous_sha256||
      e.previousSha256!==(prior?.sha256??null)||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||proposalHash(factsPin(f.event))!==proposalHash(e.facts)||proposalHash(f.event.base)!==proposalHash(e.base))return workpaperCorrupt();
    try{
      const cmd=parse({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,factsRevision:e.facts.revision,factsSha256:e.facts.sha256,obligations:e.data.obligations,reason:e.data.reason});
      if(proposalHash({jobId,...cmd})!==r.request_sha256||proposalHash(coverage(f.event,cmd))!==proposalHash(e.data))return workpaperCorrupt();
    }catch{return workpaperCorrupt();}
    out.push({event:{...e,sha256:r.event_sha256},source:f.source,requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return out;
}
export function registerObligations(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const O='/v1/jobs/:jobId/wip-workpaper/obligations',options={preHandler:guard};
  for(const suffix of ['','/history','/revisions/:revision'])app.get(O+suffix,options,async(req,reply)=>{
    const ctx=context(req),params=req.params as V,jobId=id(params.jobId),q=req.query as V;exact(q,suffix==='/history'?['beforeRevision']:[],[]);
    const before=q.beforeRevision===undefined?undefined:workpaperRevision(q.beforeRevision),revision=params.revision===undefined?undefined:workpaperRevision(params.revision);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const facts=await contractFactHistory(c,jobId),records=await obligationHistory(c,jobId,facts,revision??(before===undefined?undefined:before-1)),last=records.at(-1);
      if(revision!==undefined){
        if(last?.event.revision!==revision)return workpaperMissing();if(!factVisibility(now,last.source))requireGrant(now,'documents:read',job.branchId);return {event:last.event};
      }
      if(suffix==='/history')return workpaperHistoryPage(records,now);
      const f=facts.at(-1),b=await baseAt(c,jobId),validFacts=!!f&&b?.status==='verified'&&b.sha256===f.event.base.sha256;
      const visible=!!f&&factVisibility(now,f.source),sourceCurrent=!!(validFacts&&last&&f!.event.sha256===last.event.facts.sha256);
      const latestRestricted=!!last&&!factVisibility(now,last.source),workComponents=validFacts&&visible?workOf(f!.event):[];
      return {facts:validFacts?factsPin(f!.event):null,workComponents,revision:last?.event.revision??0,sha256:last?.event.sha256??null,latestRestricted,
        latest:latestRestricted?null:last?.event??null,sourceCurrent,currentObligations:sourceCurrent&&visible?last!.event.data.obligations:[],
        unassigned:sourceCurrent&&visible?last!.event.data.unassigned:workComponents,canSave:!!workComponents.length&&now.grants.includes('finance:write')&&job.state!=='archived',financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(O,options,async(req,reply)=>{
    const ctx=context(req),jobId=id((req.params as V).jobId),key=requestKey(req),cmd=parse(req.body as V);exact(req.query as V,[]);const digest=proposalHash({jobId,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,'finance:write',job.branchId);
      const facts=await contractFactHistory(c,jobId),records=await obligationHistory(c,jobId,facts),head=records.at(-1)?.event;
      const dup=(await c.query('SELECT job_id,id,request_sha256 FROM '+obligationTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(dup){
        if(dup.job_id!==jobId||dup.request_sha256!==digest)return workpaperConflict('This key belongs to another obligation mapping.');
        const r=records.find(i=>i.event.id===dup.id);if(!r)return workpaperCorrupt();if(!factVisibility(now,r.source))requireGrant(now,'documents:read',job.branchId);return {event:r.event,replayed:true};
      }
      if(job.state==='archived'||(head?.revision??0)!==cmd.expectedRevision||(head?.sha256??null)!==cmd.expectedSha256)return workpaperConflict('Refresh the active job and its current obligations.');
      const f=facts.at(-1),b=await baseAt(c,jobId);if(!f||f.event.revision!==cmd.factsRevision||f.event.sha256!==cmd.factsSha256||b?.status!=='verified'||f.event.base.sha256!==b.sha256)return workpaperConflict('Select current contract facts from the currently verified signed agreement.');
      if(!factVisibility(now,f.source))requireGrant(now,'documents:read',job.branchId);
      if(!workOf(f.event).length)return workpaperConflict('Cite the promised work in the signed contract before mapping obligations.');
      const data=coverage(f.event,cmd);
      if(head?.facts.sha256===f.event.sha256&&proposalHash(cmd.obligations)===proposalHash(head!.data.obligations))return workpaperConflict('Change the mapping or its supported facts edition before saving.');
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,actor:now.subject,createdAt:new Date().toISOString(),revision:cmd.expectedRevision+1,
        previousSha256:cmd.expectedSha256,action:cmd.action,facts:factsPin(f.event),base:f.event.base,data,financialEffect:'none'},hash=proposalHash(e);
      await c.query('INSERT INTO '+obligationTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,id,revision,actor,previous_revision,previous_sha256,facts_revision,facts_sha256,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,e.id,e.revision,e.actor,head?.revision??null,e.previousSha256,
        f.event.revision,f.event.sha256,e,hash,key,digest]);return {event:{...e,sha256:hash},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
