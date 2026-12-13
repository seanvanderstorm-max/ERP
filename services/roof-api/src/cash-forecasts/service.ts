import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {financeMember} from '../finance/service.js';
import {authorizeJob} from '../documents/service.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {cashAttribution} from './cash-attribution.js';
import {sourcePage} from './sources.js';
import {buildPlan,retained} from './projector.js';
import {actions,forms} from './catalog.js';
import {retainedOpening} from './p9a.js';
import {bad,conflict,corrupt,exact,id,pin,project,table,type Env,type V} from './model.js';
const missing=():never=>{throw new ApiError('NOT_FOUND',404,'Cash plan not found.');};
export async function history(env:Env,planId:string,through?:number,ancestry=new Set<string>()){
  if(ancestry.has(planId))return corrupt();const parents=new Set(ancestry);parents.add(planId);
  const rows=(await env.c.query('SELECT * FROM '+table+' WHERE plan_id=$1 AND ($2::int IS NULL OR revision<=$2) ORDER BY revision',[id(planId),through??null])).rows;
  if(!rows.length)return missing();let prev:V|null=null;
  for(const r of rows){const e=r.event;
    if(proposalHash(e)!==r.event_sha256||proposalHash(r.command)!==r.request_sha256||r.revision!==(prev?.revision??0)+1||e.priorSha256!==(prev?.sha256??null)||r.previous_sha256!==e.priorSha256||
      e.id!==r.id||e.planId!==planId||e.revision!==r.revision||e.actor!==r.actor||e.action!==r.action||e.tenantId!==env.ctx.tenantId||e.entityId!==env.ctx.entityId)return corrupt();
    const current={...e,sha256:r.event_sha256};env.history.push(current);prev=current;}
  const parent=env.history[0]?.result.parent;if(parent){const author=await history({...env,history:[],plan:null},id(parent.id),parent.revision,parents);if(author.history.at(-1)?.sha256!==parent.sha256)return corrupt();}
  env.plan=buildPlan(env.history);await retainedOpening(env);await retained(env);return env;
}
export async function command(pool:Pool,ctx:RequestContext,input:V,key:string){
  exact(input,['action','plan','data'],['action','data']);const rule=actions.find(r=>r.action===input.action);
  if(!rule)return bad('Choose an available forecast action.');
  const target=rule.creates?(input.plan===undefined?null:bad('An opening plan has no earlier edition.')):pin(input.plan);
  const fields=rule.fields.map(f=>f.key);exact(input.data,fields,rule.fields.filter(f=>!f.optional).map(f=>f.key));
  return withScope(pool,ctx,async c=>{
    const now=await financeMember(c,ctx,rule.grant??(rule.review?'finance:review':'finance:write'));
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['cash-forecast',now.tenantId,now.entityId])]);
    // Native billing, applications, supplier commitments and their review commands share this entity lock.
    await c.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',now.tenantId,now.entityId])]);
    const env:Env={c,ctx:now,history:[],plan:null},hash=proposalHash(input);
    const prior=(await c.query('SELECT plan_id,revision,request_sha256 FROM '+table+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
    if(prior){if(prior.request_sha256!==hash)return conflict('This request key belongs to different forecast input.');
      await history(env,prior.plan_id);return {event:env.history[prior.revision-1],replayed:true};}
    if(target){await history(env,target.id);const last=env.history.at(-1)!;
      if(last.revision!==target.revision||last.sha256!==target.sha256)return conflict('This cash plan changed. Reopen its latest edition.');
      if(rule.action!=='approve_opening'&&env.plan!.status==='pending')return conflict('Independently approve the opening before planning cash activity.');}
    const {data,result}=await rule.execute(env,input.data),eventId=randomUUID(),previous=rule.forks?undefined:env.history.at(-1);
    const e={id:eventId,planId:rule.forks?eventId:(target?.id??eventId),revision:(previous?.revision??0)+1,priorSha256:previous?.sha256??null,
      tenantId:now.tenantId,entityId:now.entityId,phase:rule.phase,action:rule.action,actor:now.subject,createdAt:new Date().toISOString(),data,result};
    const sha256=proposalHash(e);
    await c.query('INSERT INTO '+table+' (tenant_id,entity_id,plan_id,id,revision,actor,action,previous_revision,previous_sha256,event,event_sha256,request_key,command,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
      [now.tenantId,now.entityId,e.planId,eventId,e.revision,now.subject,rule.action,previous?.revision??null,e.priorSha256,e,sha256,key,input,hash]);
    return {event:{...e,sha256},replayed:false};
  });
}
export async function read(pool:Pool,ctx:RequestContext,kind:'forms'|'detail'|'list'|'sources',q:V={}){
  return withScope(pool,ctx,async c=>{
    const now=await financeMember(c,ctx,'finance:read',false),env:Env={c,ctx:now,history:[],plan:null};
    if(kind==='forms'){exact(q,[]);return {forms:forms.filter(f=>(actions.find(a=>a.action===f.action)!.readGrants??[]).every(g=>now.grants.includes(g))&&now.grants.includes(actions.find(a=>a.action===f.action)!.grant??(f.review?'finance:review':'finance:write')))};}
    if(kind==='detail'){await history(env,id(q.id));return {cashAttribution:cashAttribution(env.plan!),plan:env.plan!,latest:env.history.at(-1)!,history:env.history};}
    exact(q,kind==='sources'?['kind','jobId','afterId','limit']:['afterId','limit'],kind==='sources'?['kind','jobId']:[]);
    const after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit);
    if(kind==='sources'){
      if(q.kind!=='document')return sourcePage(env,q.kind,id(q.jobId),after,limit);
      const jobId=id(q.jobId);await authorizeJob(c,now,jobId,'documents:read');
      const rows=(await c.query(`SELECT d.id AS "documentId",d.job_id AS "jobId",v.id AS "versionId",v.sha256,v.filename AS label
        FROM roof_ops.document d JOIN roof_ops.document_version v ON (v.tenant_id,v.entity_id,v.document_id,v.number)=(d.tenant_id,d.entity_id,d.id,d.revision)
        WHERE d.job_id=$1 AND d.retired_at IS NULL AND v.scan_state='clean' AND ($2::uuid IS NULL OR d.id>$2) ORDER BY d.id LIMIT $3`,[jobId,after,limit+1])).rows;
      const items=rows.slice(0,limit);return {items,nextAfterId:rows.length>limit?items.at(-1)!.documentId:null};
    }
    const items:V[]=[];let cursor=after;while(items.length<=limit){const rows=(await c.query(`SELECT p.plan_id AS id,p.event#>>'{result,title}' AS title,p.event#>>'{result,startOn}' AS "startOn",
      h.revision,h.event_sha256 AS sha256,CASE WHEN h.revision=1 THEN 'pending' ELSE 'active' END AS status
      FROM `+table+` p CROSS JOIN LATERAL (SELECT revision,event_sha256 FROM `+table+` WHERE plan_id=p.plan_id ORDER BY revision DESC LIMIT 1) h
      WHERE p.revision=1 AND ($1::uuid IS NULL OR p.plan_id>$1) AND (p.event#>>'{data,evidence,jobId}' IS NULL OR ($3 AND EXISTS (
        SELECT 1 FROM roof_ops.job j JOIN roof_ops.branch b ON b.id=j.branch_id WHERE j.id=(p.event#>>'{data,evidence,jobId}')::uuid AND b.disabled_at IS NULL AND b.id=ANY($4::uuid[]))))
      ORDER BY p.plan_id LIMIT $2`,[cursor,limit+1,now.grants.includes('documents:read')&&now.grants.includes('jobs:read'),now.branchIds])).rows;
    for(const r of rows){cursor=r.id;try{const x=await history({...env,history:[]},r.id);items.push({...r,status:x.plan!.status,scenario:!!x.plan!.scenario});}catch(e){if(!(e instanceof ApiError)||![403,404].includes(e.status))throw e;}if(items.length>limit)break;}if(rows.length<=limit)break;}
    return {items:items.slice(0,limit),nextAfterId:items.length>limit?items[limit-1]!.id:null};
  },true);
}
