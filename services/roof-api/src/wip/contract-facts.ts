import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,baseAt,headPin,id,positive,sha,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {signedJobAccess} from './signed-job-base.js';

export const contractFactTable='roof_ops.wip_contract_fact_event';
const kinds=['work','acceptance','price'];
export const workpaperConflict=(message:string):never=>{throw new ApiError('WIP_CONFLICT',409,message);};
export const workpaperCorrupt=():never=>{throw new ApiError('WIP_INTEGRITY',503,'The workpaper evidence could not be reproduced.');};
export const workpaperMissing=():never=>{throw new ApiError('NOT_FOUND',404,'This workpaper edition was not found.');};
export function workpaperRevision(v:unknown){if(typeof v!=='string'||!/^\d{1,10}$/.test(v)||!positive(Number(v)))return bad('Choose a positive revision.');return Number(v);}
export function contractBasePin(b:V){return {id:b.id,revision:b.revision,sha256:b.sha256,contractReference:b.contractReference,signedDate:b.signedDate,
  originalAmountCents:b.originalAmountCents,apiPath:'/v1/jobs/'+b.jobId+'/signed-base/revisions/'+b.revision};}
export function printedCode(value:unknown){
  if(typeof value!=='string'||!/^[a-z0-9][a-z0-9-]{0,39}$/i.test(value.trim()))return bad('Use a unique citation code of up to 40 letters, numbers or hyphens.');
  return value.trim().toUpperCase();
}
function input(p:V):V{
  exact(p,['action','expectedRevision','expectedSha256','baseRevision','baseSha256','clauses','notStated','reason']);
  const head=headPin(p);
  if(p.action!=='record_clauses'||!positive(p.baseRevision)||!sha(p.baseSha256))return bad('Choose a verified signed contract edition.');
  if(!Array.isArray(p.clauses)||p.clauses.length<1||p.clauses.length>100||!Array.isArray(p.notStated)||p.notStated.length>2)return bad('Enter 1 to 100 contract citations and identify any unstated categories.');
  const seen=new Set<string>(),covered=new Set<string>();
  const clauses=p.clauses.map((v:V)=>{
    exact(v,['code','kind','locator','wording']);const code=printedCode(v.code);
    if(!kinds.includes(v.kind)||seen.has(code))return bad('Use a distinct code and a valid kind for each cited clause.');seen.add(code);covered.add(v.kind);
    return {code,kind:v.kind,locator:wording(v.locator,200,'the signed page or section'),wording:sourceParagraph(v.wording,4000,'the actual contract wording')};
  });
  const notStated=p.notStated.map((v:V)=>{
    exact(v,['kind','reason']);if(!kinds.includes(v.kind)||covered.has(v.kind))return bad('A cited category cannot also be marked as unstated.');covered.add(v.kind);
    return {kind:v.kind,reason:wording(v.reason,500,'where the missing clause was checked')};
  });
  if(covered.size!==3)return bad('Cite work, acceptance and price terms, or identify where a category was checked and found unstated.');
  if(head.expectedRevision===0&&p.reason!==null)return bad('Leave the change reason blank on the first edition.');
  const reason=head.expectedRevision===0?null:wording(p.reason,500,'the reason for this edition');
  return {action:p.action,...head,baseRevision:p.baseRevision,baseSha256:p.baseSha256,clauses,notStated,reason};
}
function data(cmd:V){return {clauses:cmd.clauses,notStated:cmd.notStated,reason:cmd.reason};}
export function factVisibility(now:RequestContext,b:V){return b.evidence.kind!=='job_document'||now.grants.includes('documents:read');}
export function workpaperHistoryPage(records:{event:V;source:V}[],now:RequestContext){
  const items=records.slice(-25).reverse().map(r=>factVisibility(now,r.source)?r.event:{id:r.event.id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});
  return {items,nextBeforeRevision:records.length>25?items.at(-1)!.revision:null};
}
export async function contractFactHistory(c:PoolClient,jobId:string,through?:number){
  const rows=(await c.query('SELECT * FROM '+contractFactTable+' WHERE job_id=$1 AND ($2::int IS NULL OR revision<=$2) ORDER BY revision',[jobId,through??null])).rows;
  const receipts:{event:V;source:V;requestKey:string;requestSha256:string}[]=[],bases=new Map<number,V>();
  for(const r of rows){
    const e=r.event,prior=receipts.at(-1)?.event;
    if(!e||e.jobId!==jobId||e.jobId!==r.job_id||e.branchId!==r.branch_id||e.customerId!==r.customer_id||e.id!==r.id||e.actor!==r.actor||e.revision!==r.revision||
      e.revision!==(prior?.revision??0)+1||e.previousSha256!==r.previous_sha256||e.previousSha256!==(prior?.sha256??null)||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256)return workpaperCorrupt();
    let base=bases.get(r.base_revision);if(!base){base=await baseAt(c,jobId,r.base_revision)??workpaperCorrupt();bases.set(base.revision,base);}
    if(base.status!=='verified'||base.jobId!==jobId||base.customerId!==e.customerId||base.branchId!==e.branchId||base.sha256!==r.base_sha256||proposalHash(contractBasePin(base))!==proposalHash(e.base))return workpaperCorrupt();
    try{
      const cmd=input({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,baseRevision:r.base_revision,baseSha256:r.base_sha256,...e.data});
      if(proposalHash(data(cmd))!==proposalHash(e.data)||proposalHash({jobId,...cmd})!==r.request_sha256)return workpaperCorrupt();
    }catch{return workpaperCorrupt();}
    receipts.push({event:{...e,sha256:r.event_sha256},source:base,requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return receipts;
}
export function registerContractFacts(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const F='/v1/jobs/:jobId/wip-workpaper/contract-facts',options={preHandler:guard};
  for(const suffix of ['','/history','/revisions/:revision'])app.get(F+suffix,options,async(req,reply)=>{
    const ctx=context(req),params=req.params as V,jobId=id(params.jobId),q=req.query as V;exact(q,suffix==='/history'?['beforeRevision']:[],[]);
    const before=q.beforeRevision===undefined?undefined:workpaperRevision(q.beforeRevision),revision=params.revision===undefined?undefined:workpaperRevision(params.revision);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const records=await contractFactHistory(c,jobId,revision??(before===undefined?undefined:before-1)),last=records.at(-1);
      if(revision!==undefined){
        if(last?.event.revision!==revision)return workpaperMissing();if(!factVisibility(now,last.source))requireGrant(now,'documents:read',job.branchId);return {event:last.event};
      }
      if(suffix==='/history')return workpaperHistoryPage(records,now);
      const b=await baseAt(c,jobId),base=b?.status==='verified'?contractBasePin(b):null,latestRestricted=!!(last&&!factVisibility(now,last.source));
      return {base,revision:last?.event.revision??0,sha256:last?.event.sha256??null,latest:latestRestricted?null:last?.event??null,latestRestricted,
        canSave:!!base&&factVisibility(now,b!)&&job.state!=='archived'&&now.grants.includes('finance:write'),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(F,options,async(req,reply)=>{
    const ctx=context(req),jobId=id((req.params as V).jobId),key=requestKey(req),cmd=input(req.body as V);exact(req.query as V,[]);
    const digest=proposalHash({jobId,...cmd});
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,'finance:write',job.branchId);
      const records=await contractFactHistory(c,jobId),head=records.at(-1)?.event;
      const duplicate=(await c.query('SELECT job_id,id,request_sha256 FROM '+contractFactTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.job_id!==jobId||duplicate.request_sha256!==digest)return workpaperConflict('This request key belongs to another contract facts edition.');
        const r=records.find(i=>i.event.id===duplicate.id);if(!r)return workpaperCorrupt();if(!factVisibility(now,r.source))requireGrant(now,'documents:read',job.branchId);
        return {event:r.event,replayed:true};
      }
      if(job.state==='archived'||(head?.revision??0)!==cmd.expectedRevision||(head?.sha256??null)!==cmd.expectedSha256)return workpaperConflict('Refresh this active job and its contract facts before saving.');
      const b=await baseAt(c,jobId);if(!b||b.status!=='verified'||b.sha256!==cmd.baseSha256||b.revision!==cmd.baseRevision)return workpaperConflict('Select the currently verified signed contract.');
      if(!factVisibility(now,b))requireGrant(now,'documents:read',job.branchId);
      if(head&&head.base.sha256===b.sha256&&proposalHash([cmd.clauses,cmd.notStated])===proposalHash([head.data.clauses,head.data.notStated]))return workpaperConflict('Change a citation, a missing-term finding, or the source contract before saving a successor.');
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,
        action:cmd.action,createdAt:new Date().toISOString(),base:contractBasePin(b),data:data(cmd),financialEffect:'none'},hash=proposalHash(e);
      await c.query('INSERT INTO '+contractFactTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,id,revision,actor,previous_revision,previous_sha256,base_revision,base_sha256,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,e.id,e.revision,e.actor,head?.revision??null,e.previousSha256,
          b.revision,b.sha256,e,hash,key,digest]);
      return {event:{...e,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
