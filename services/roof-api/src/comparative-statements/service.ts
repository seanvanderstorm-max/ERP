import {ApiError} from '../domain/errors.js';
import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {financeMember} from '../finance/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {actions} from './catalog.js';
import {bad,conflict,corrupt,exact,id,missing,pin,project,table,type Env,type V} from './model.js';

export async function loadComparison(c:PoolClient,ctx:RequestContext,workbookId:string,through?:number):Promise<Env>{
  const rows=(await c.query('SELECT * FROM '+table+' WHERE workbook_id=$1 AND ($2::int IS NULL OR revision<=$2) ORDER BY revision',[id(workbookId),through??null])).rows;
  if(!rows.length)return missing();
  const history:V[]=[];
  for(const row of rows){
    const event=row.event,prior=history.at(-1)?.sha256??null;
    if(proposalHash(event)!==row.event_sha256||proposalHash(row.command)!==row.request_sha256||event.revision!==history.length+1||
      event.revision!==row.revision||event.id!==row.id||event.actor!==row.actor||event.action!==row.action||
      event.tenantId!==ctx.tenantId||event.entityId!==ctx.entityId||event.workbookId!==workbookId||event.priorSha256!==prior||row.previous_sha256!==prior)return corrupt();
    history.push({...event,sha256:row.event_sha256});
  }
  const env:Env={c,ctx,history,workbookId,book:project(history)};
  for(const e of history){const action=actions.find(r=>r.action===e.action);if(!action)return corrupt();await action.retained?.(env,e);}
  return env;
}
export async function writeComparison(pool:Pool,ctx:RequestContext,input:V,key:string){
  exact(input,['action','data','workbook'],['action','data']);
  const rule=actions.find(r=>r.action===input.action);if(!rule)return bad('Choose an available comparative statement action.');
  const target=rule.scope==='new'?(input.workbook===undefined?null:bad('A new comparison has no prior edition.')):pin(input.workbook);
  exact(input.data,rule.fields.map(f=>f.key),rule.fields.filter(f=>!f.optional).map(f=>f.key));
  return withScope(pool,ctx,async c=>{
    const now=await financeMember(c,ctx,rule.grant??(rule.review?'finance:review':'finance:write'));
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['comparative-statement',ctx.tenantId,ctx.entityId])]);
    const hash=proposalHash(input),old=(await c.query('SELECT workbook_id,revision,request_sha256 FROM '+table+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
    if(old){if(old.request_sha256!==hash)return conflict('This request key was used with different input.');
      const env=await loadComparison(c,now,old.workbook_id);return {event:env.history[old.revision-1],replayed:true};}
    const eventId=randomUUID();
    const env:Env=target?await loadComparison(c,now,target.id):{c,ctx:now,history:[],workbookId:eventId,book:{}};
    const previous=env.history.at(-1);if(target&&(!previous||previous.sha256!==target.sha256||previous.revision!==target.revision))return conflict('The comparison changed. Review the latest edition and retry.');
    const {data,result}=await rule.execute(env,input.data);
    const event={id:eventId,workbookId:env.workbookId,tenantId:now.tenantId,entityId:now.entityId,actor:now.subject,createdAt:new Date().toISOString(),
      action:rule.action,phase:rule.phase,revision:env.history.length+1,priorSha256:previous?.sha256??null,data,result};
    const sha256=proposalHash(event);
    await c.query('INSERT INTO '+table+' (tenant_id,entity_id,workbook_id,id,revision,actor,action,previous_revision,previous_sha256,event,event_sha256,request_key,command,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
      [now.tenantId,now.entityId,env.workbookId,eventId,event.revision,now.subject,rule.action,previous?.revision??null,event.priorSha256,event,sha256,key,input,hash]);
    return {event:{...event,sha256},replayed:false};
  });
}
export async function readComparison(pool:Pool,ctx:RequestContext,kind:'list'|'forms'|'detail',q:V){
  return withScope(pool,ctx,async c=>{
    const now=await financeMember(c,ctx,'finance:read',false);
    if(kind==='forms'){exact(q,[]);return {forms:actions.filter(r=>now.grants.includes(r.grant??(r.review?'finance:review':'finance:write')))
      .map(({phase,action,title,scope,fields,review})=>({phase,action,title,scope,fields,review}))};}
    if(kind==='detail'){const env=await loadComparison(c,now,id(q.id));return {workbook:env.book,history:env.history,latest:env.history.at(-1)};}
    exact(q,['afterId','limit','search'],[]);const limit=pageLimit(q.limit),after=q.afterId===undefined?null:id(q.afterId);
    if(q.search!==undefined&&(typeof q.search!=='string'||q.search.length>160))return bad('Enter a comparison name of at most 160 characters.');
    const items:V[]=[];
    let cursor=after;
    while(items.length<=limit){
      const rows=(await c.query('SELECT workbook_id FROM '+table+" WHERE revision=1 AND ($1::uuid IS NULL OR workbook_id>$1) AND ($3='' OR strpos(lower(event#>>'{data,title}'),lower($3))>0) ORDER BY workbook_id LIMIT $2",
        [cursor,limit+1,(q.search??'').trim()])).rows;
      for(const row of rows){
        cursor=String(row.workbook_id);
        try{
          const {book}=await loadComparison(c,now,cursor);
          items.push({id:book.id,title:book.title,state:book.state,revision:book.revision,sha256:book.sha256,periodStart:book.periodStart,periodEnd:book.periodEnd});
        }catch(error){
          if(!(error instanceof ApiError&&[403,404].includes(error.status)))throw error;
        }
        if(items.length>limit)break;
      }
      if(rows.length<=limit)break;
    }
    return {items:items.slice(0,limit),nextAfterId:items.length>limit?items[limit-1]!.id:null};
  },true);
}
