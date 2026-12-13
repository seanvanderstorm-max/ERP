import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {withScope} from '../db/scope.js';
import {financeMember} from '../finance/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {actions,forms} from './catalog.js';
import {bad,conflict,corrupt,edition,exact,exchange,id,missing,pin,project,table,type Env,type Message,type V} from './model.js';
function unpack(r:V){
 const x=r.envelope;if(proposalHash(x)!==r.sha256||x.tenantId!==r.tenant_id||x.id!==r.id||x.fromEntityId!==r.from_entity_id||x.toEntityId!==r.to_entity_id||x.fromWorkbookId!==r.from_workbook_id||x.toWorkbookId!==r.to_workbook_id||x.sourceEvent.id!==x.fromWorkbookId||x.sourceEvent.revision!==r.from_revision||x.sourceEvent.sha256!==r.from_sha256||x.kind!==r.kind)return corrupt();
 return {...x,sha256:r.sha256};}
export async function inboxPin(env:Env,p:V,kind:string){exact(p,['id','sha256']);
 const row=(await env.c.query('SELECT * FROM '+exchange+' WHERE id=$1 AND to_entity_id=$2 AND kind=$3',[id(p.id),env.ctx.entityId,kind])).rows[0];
 if(!row||row.sha256!==p.sha256)return conflict('Choose an addressed exchange record and its original fingerprint.');return unpack(row);}
async function addressed(env:Env){return (await env.c.query('SELECT * FROM '+exchange+' WHERE to_entity_id=$1 AND to_workbook_id=$2 ORDER BY from_entity_id,from_workbook_id,from_revision,id',[env.ctx.entityId,env.workbookId])).rows.map(unpack);}
export async function loadGroup(c:PoolClient,ctx:RequestContext,workbookId:string,through?:number):Promise<Env>{
 const rows=(await c.query('SELECT * FROM '+table+' WHERE workbook_id=$1 AND ($2::int IS NULL OR revision<=$2) ORDER BY revision',[id(workbookId),through??null])).rows;
 if(!rows.length)return missing();
 const history:V[]=[];for(const r of rows){const e=r.event,prior=history.at(-1);
   if(proposalHash(e)!==r.event_sha256||proposalHash(r.command)!==r.request_sha256||e.id!==r.id||e.tenantId!==ctx.tenantId||e.entityId!==ctx.entityId||e.actor!==r.actor||e.action!==r.action||e.workbookId!==workbookId||e.revision!==r.revision||e.revision!==history.length+1||e.priorSha256!==(prior?.sha256??null)||e.priorSha256!==r.previous_sha256)return corrupt();
   history.push({...e,sha256:r.event_sha256});}
 const env:Env={c,ctx,workbookId,history,book:project(history),incoming:[]};
 for(const e of history){const rule=actions.find(x=>x.action===e.action);if(!rule)return corrupt();await rule.retained?.(env,e);}
 env.incoming=await addressed(env);return env;}
async function deliver(c:PoolClient,ctx:RequestContext,e:V,m:Message){
 const envelope={...m,id:randomUUID(),tenantId:ctx.tenantId,fromEntityId:ctx.entityId,fromWorkbookId:e.workbookId,sourceEvent:edition(e)};
 await c.query('INSERT INTO '+exchange+' (tenant_id,id,from_entity_id,from_workbook_id,from_revision,from_sha256,to_entity_id,to_workbook_id,kind,envelope,sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
 [ctx.tenantId,envelope.id,ctx.entityId,e.workbookId,e.revision,e.sha256,m.toEntityId,m.toWorkbookId,m.kind,envelope,proposalHash(envelope)]);}
export async function writeGroup(pool:Pool,ctx:RequestContext,input:V,key:string){
 exact(input,['action','data','workbook'],['action','data']);const rule=actions.find(x=>x.action===input.action);
 if(!rule)return bad('Choose an available group reporting action.');
 const create=rule.scope==='new'||rule.scope==='inbox';
 const target=create?(input.workbook===undefined?null:bad('Open a new workbook for this action.')):pin(input.workbook);
 exact(input.data,rule.fields.map(f=>f.key),rule.fields.filter(f=>!f.optional).map(f=>f.key));
 return withScope(pool,ctx,async c=>{
   const now=await financeMember(c,ctx,rule.grant??(rule.review?'finance:review':'finance:write'));
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['group-reporting',ctx.tenantId])]);
   const hash=proposalHash(input);
   const old=(await c.query('SELECT workbook_id,revision,request_sha256 FROM '+table+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
   if(old){if(old.request_sha256!==hash)return conflict('This request was already used with different input.');
    const env=await loadGroup(c,now,old.workbook_id);return {event:env.history[old.revision-1]!,replayed:true};}
   const idNew=randomUUID();
   const env:Env=target?await loadGroup(c,now,target.id):{c,ctx:now,history:[],incoming:[],book:{},workbookId:idNew};
   const prev=env.history.at(-1);if(target&&(!prev||prev.sha256!==target.sha256||prev.revision!==target.revision))return conflict('This workbook changed. Open the latest edition.');
   if(target&&rule.scope!=='either'&&rule.scope!==env.book.kind)return bad('Choose the correct reporting workbook.');
   const outcome=await rule.execute(env,input.data);
   const event={id:idNew,tenantId:now.tenantId,entityId:now.entityId,workbookId:env.workbookId,revision:env.history.length+1,priorSha256:prev?.sha256??null,action:rule.action,phase:rule.phase,actor:now.subject,createdAt:new Date().toISOString(),data:outcome.data,result:outcome.result};
   const sha256=proposalHash(event);
   await c.query('INSERT INTO '+table+' (tenant_id,entity_id,workbook_id,id,revision,actor,action,previous_revision,previous_sha256,event,event_sha256,request_key,command,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
     [now.tenantId,now.entityId,env.workbookId,idNew,event.revision,now.subject,rule.action,prev?.revision??null,event.priorSha256,event,sha256,key,input,hash]);
   const saved={...event,sha256};
   for(const m of outcome.messages??[])await deliver(c,now,saved,m);return {event:saved,replayed:false};});}
export async function readGroup(pool:Pool,ctx:RequestContext,kind:'list'|'forms'|'inbox'|'detail',q:V){
 return withScope(pool,ctx,async c=>{const now=await financeMember(c,ctx,'finance:read',false);
   if(kind==='forms'){exact(q,[]);return {forms:forms.filter(f=>now.grants.includes(actions.find(r=>r.action===f.action)!.grant??(f.review?'finance:review':'finance:write')))};}
   if(kind==='detail'){const env=await loadGroup(c,now,id(q.id));return {workbook:env.book,history:env.history,latest:env.history.at(-1)!,incoming:env.incoming};}
   exact(q,['afterId','limit'],[]);const limit=pageLimit(q.limit),after=q.afterId===undefined?null:id(q.afterId);
   if(kind==='inbox'){const rows=(await c.query('SELECT * FROM '+exchange+' WHERE to_entity_id=$1 AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT $3',[now.entityId,after,limit+1])).rows;
    const items=rows.slice(0,limit).map(unpack);return {items,nextAfterId:rows.length>limit?items.at(-1)!.id:null};}
   let cursor=after;const items:V[]=[];
   do{const rows=(await c.query('SELECT workbook_id FROM '+table+' WHERE revision=1 AND ($1::uuid IS NULL OR workbook_id>$1) ORDER BY workbook_id LIMIT $2',[cursor,limit+1])).rows;
    for(const row of rows){cursor=String(row.workbook_id);try{const {book}=await loadGroup(c,now,cursor);items.push({id:book.id,title:book.title,kind:book.kind,state:book.state,revision:book.revision,sha256:book.sha256,periodStart:book.periodStart,periodEnd:book.periodEnd});}
     catch(e){if(!(e instanceof ApiError&&[403,404].includes(e.status)))throw e;}if(items.length>limit)break;}if(rows.length<=limit)break;}while(items.length<=limit);
   return {items:items.slice(0,limit),nextAfterId:items.length>limit?items[limit-1]!.id:null};},true);}
