import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {access,current} from '../commercial/schedule.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {financeMember} from '../finance/service.js';
import {financeProof} from '../finance/packet.js';
import {proposalHash} from '../proposals/presentation.js';

export type Values=Record<string,any>;
export type Stage='forecast'|'measurement'|'billing';
export type Derive=(c:PoolClient,ctx:RequestContext,basis:Values,cutoff:string,input:Values,previous:Values|null)=>Promise<Values>;
export type Wire=[FastifyInstance,Pool,(r:FastifyRequest)=>Promise<void>,(r:FastifyRequest)=>RequestContext];
export const invalid=(message:string):never=>{throw new ApiError('INVALID_WIP',422,message);};
export const conflict=(message:string):never=>{throw new ApiError('WIP_CONFLICT',409,message);};
const corrupt=():never=>{throw new ApiError('WIP_INTEGRITY',503,'WIP evidence failed verification');};
const transitions={prepare:'draft',submit:'in_review',accept:'accepted',return:'returned'} as const;
type Action=keyof typeof transitions;
const permission={prepare:'write',submit:'submit',accept:'review',return:'review'} as const;
export const note=(v:unknown)=>estimateText(v,1000,true);
export function cents(v:unknown):string {
  if(typeof v!=='string'||!/^(0|[1-9]\d{0,14})$/.test(v))return invalid('Enter a nonnegative amount in whole cents within the WIP calculation range');
  return v;
}
export function day(value:unknown):string {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return invalid('Select a valid cutoff date');
  const dt=new Date(value+'T00:00:00Z');
  if(!Number.isFinite(+dt)||dt.toISOString().slice(0,10)!==value||value>new Date().toISOString().slice(0,10))return invalid('A cutoff must be a valid date through today');
  return value;
}
export function decode(row:Values):Values{
  const e=row.event;
  if(!e||e.id!==row.id||e.revision!==row.revision||e.actor!==row.actor||e.action!==row.action||e.kind!==row.kind||
     e.contractId!==row.contract_id||e.basis.contractVersionId!==row.contract_version_id||
     !Object.hasOwn(transitions,e.action)||transitions[e.action as Action]!==e.state||
     proposalHash({previousSha256:row.previous_sha256,event:e})!==row.event_sha256)return corrupt();
  return {...e,sha256:row.event_sha256};
}
export async function accepted(c:PoolClient,contractId:string,kind:Stage,cutoff?:string){
  const row=(await c.query(`SELECT * FROM roof_ops.wip_review_event WHERE contract_id=$1 AND kind=$2 AND action='accept'
    AND ($3::text IS NULL OR event->>'cutoff'<=$3::text) ORDER BY revision DESC LIMIT 1`,[contractId,kind,cutoff??null])).rows[0];
  return row?decode(row):null;
}
export function pin(event:Values){return {id:event.id,kind:event.kind,revision:event.revision,sha256:event.sha256,cutoff:event.cutoff};}
export async function wipAccess(c:PoolClient,ctx:RequestContext,grant='read'){
  const now=await access(c,ctx);
  return financeMember(c,now,'finance:'+grant);
}
export function stageRead(ctx:RequestContext,kind:Stage){
  if(kind==='measurement')requireGrant(ctx,'shadow:read');
  if(kind==='billing')requireGrant(ctx,'ar-shadow:read');
}
async function state(c:PoolClient,ctx:RequestContext,id:string,kind:Stage){
  const {basis,active}=await current(c,ctx,id);
  const row=(await c.query('SELECT * FROM roof_ops.wip_review_event WHERE contract_id=$1 AND kind=$2 ORDER BY revision DESC LIMIT 1',[id,kind])).rows[0];
  const latest=row?decode(row):null,effective=await accepted(c,id,kind);
  return {basis,active,basisSha256:proposalHash(basis),latest,effective,revision:latest?.revision??0,financialEffect:'none'};
}

function command(pool:Pool,ctx:RequestContext,id:string,kind:Stage,derive:Derive,input:Values,key:unknown){
  if(typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key)||!input||!Object.hasOwn(transitions,input.action))return invalid('A valid action and command key are required');
  const action=input.action as Action;
  exact(input,['action','expectedRevision','expectedSha256','basisSha256','notes',...(action==='prepare'?['cutoff','input','evidence']:[])]);
  if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||
     (input.expectedRevision===0?input.expectedSha256!==null:!(/^[0-9a-f]{64}$/.test(input.expectedSha256)))||
     !/^[0-9a-f]{64}$/.test(input.basisSha256))return invalid('A current revision and evidence digest are required');
  const notes=note(input.notes),requestSha=proposalHash({id,kind,input});
  return withScope(pool,ctx,async c=>{
    const now=await wipAccess(c,ctx,permission[action]);stageRead(now,kind);
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
    const view=await state(c,now,id,kind),previous=view.latest;
    const replay=(await c.query('SELECT * FROM roof_ops.wip_review_event WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
    if(replay){
      if(replay.request_sha256!==requestSha)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Command key belongs to a different WIP decision');
      return {event:decode(replay),replayed:true};
    }
    if(!view.active||view.basisSha256!==input.basisSha256||view.revision!==input.expectedRevision||(previous?.sha256??null)!==input.expectedSha256)
      return conflict('The contract or review changed. Refresh before continuing.');
    if(action==='prepare'?previous?.state==='in_review':action==='submit'?previous?.state!=='draft':previous?.state!=='in_review')
      return conflict('The review has changed state');
    if((action==='accept'||action==='return')&&(previous!.preparedBy===now.subject||previous!.actor===now.subject))
      throw new ApiError('SEPARATE_REVIEWER_REQUIRED',403,'Another authorized reviewer must decide this submission');
    const preparing=action==='prepare',cutoff=day(preparing?input.cutoff:previous!.cutoff);
    if(view.effective&&cutoff<view.effective.cutoff)return conflict('Use a cutoff on or after the last accepted review');
    const data=preparing?input.input:previous!.input;
    const ref=preparing?input.evidence:{documentId:previous!.proof.documentId,versionId:previous!.proof.versionId};
    exact(ref,['documentId','versionId']);
    if(!uuidPattern.test(ref.documentId)||!uuidPattern.test(ref.versionId))return invalid('Choose a version of a private job document');
    const proof=action==='return'?previous!.proof:await financeProof(c,now,{...ref,jobId:view.basis.jobId},true);
    const result=action==='return'?previous!.result:await derive(c,now,view.basis,cutoff,data,view.effective);
    if(!preparing&&action!=='return'&&(proposalHash(result)!==proposalHash(previous!.result)||proposalHash(proof)!==proposalHash(previous!.proof)))
      return conflict('The evidence changed. Return the submission and prepare an updated draft.');
    const e={id:randomUUID(),contractId:id,kind,revision:view.revision+1,action,state:transitions[action],
      actor:now.subject,preparedBy:preparing?now.subject:previous!.preparedBy,notes,cutoff,basis:view.basis,
      input:data,proof,result,createdAt:new Date().toISOString()};
    const sha256=proposalHash({previousSha256:previous?.sha256??null,event:e});
    await c.query(`INSERT INTO roof_ops.wip_review_event(tenant_id,entity_id,contract_id,contract_version_id,kind,revision,id,actor,
      action,previous_revision,previous_sha256,request_key,request_sha256,event,event_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [now.tenantId,now.entityId,id,view.basis.contractVersionId,kind,e.revision,e.id,e.actor,action,previous?.revision??null,previous?.sha256??null,key,requestSha,e,sha256]);
    return {event:{...e,sha256},replayed:false};
  });
}

export function registerStage(wire:Wire,kind:Stage,derive:Derive){
  const [app,pool,guard,context]=wire,path='/v1/contracts/:id/commercial-wip/'+kind;
  const options={preHandler:guard,schema:{params:{type:'object',required:['id'],properties:{id:{type:'string',pattern:uuidPattern.source}}}}};
  const selected=(r:FastifyRequest)=>(r.params as {id:string}).id.toLowerCase();
  app.get(path,options,r=>withScope(pool,context(r),async c=>{
    const now=await wipAccess(c,context(r));stageRead(now,kind);
    return state(c,now,selected(r),kind);
  }));
  app.get(path+'/history',options,r=>withScope(pool,context(r),async c=>{
    const now=await wipAccess(c,context(r));stageRead(now,kind);await current(c,now,selected(r));
    const q=r.query as Values;exact(q,['before'],[]);
    const before=q.before===undefined?2147483648:Number(q.before);
    if(!Number.isSafeInteger(before)||before<1||before>2147483648)return invalid('Invalid history cursor');
    const rows=(await c.query('SELECT * FROM roof_ops.wip_review_event WHERE contract_id=$1 AND kind=$2 AND revision<$3::bigint ORDER BY revision DESC LIMIT 26',[selected(r),kind,before])).rows;
    const items=rows.slice(0,25).map(decode);return {items,nextBefore:rows.length>25?items.at(-1)!.revision:null};
  }));
  app.post(path,{...options,bodyLimit:32768},async(r,reply)=>{
    const out=await command(pool,context(r),selected(r),kind,derive,r.body as Values,r.headers['idempotency-key']);
    return reply.code(out.replayed?200:201).send(out);
  });
}
