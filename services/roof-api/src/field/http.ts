import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {fieldRead,fieldCommand,carriedFieldBlockers,installedFieldWork} from './service.js';
export function registerField(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 app.get('/v1/field/jobs/:id/installed-work',{preHandler:guard},r=>{
  const q=query(r,['cursor']);if(q.cursor!==undefined&&typeof q.cursor!=='string')throw new ApiError('INVALID_REQUEST',400,'Invalid record cursor');
  return installedFieldWork(pool,context(r),(r.params as {id:string}).id,q.cursor as string|undefined);
 });
 app.get('/v1/field/plans/:id/carried-blockers',{preHandler:guard},r=>{
   const q=query(r,['day','cursor']);if(typeof q.day!=='string'||q.cursor!==undefined&&typeof q.cursor!=='string')throw new ApiError('INVALID_REQUEST',400,'Choose a work date and valid cursor');
   return carriedFieldBlockers(pool,context(r),(r.params as {id:string}).id,q.day,q.cursor as string|undefined);
 });for(const [suffix,kind] of [['','list'],['/sources','sources'],['/:id','get'],['/:id/versions','versions']] as const)app.get('/v1/field'+suffix,{preHandler:guard},r=>fieldRead(pool,context(r),kind,{...query(r,kind==='list'||kind==='sources'?['limit','afterId']:kind==='versions'?['limit','afterVersion']:[]),...r.params as object}));for(const action of ['create','update','submit','accept','reject','revise','discard','void'] as const)app.route({method:action==='update'?'PATCH':'POST',url:'/v1/field'+(action==='create'?'':action==='update'?'/:id':'/:id/'+action),preHandler:guard,handler:async(r,reply)=>{query(r,[]);const key=r.headers['idempotency-key'],h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');const out=await fieldCommand(pool,context(r),action,r.body as Record<string,any>,key,(r.params as {id?:string}).id,action==='create'?undefined:m?Number(m[1]??m[2]):NaN);return reply.code(action==='create'&&!out.replayed?201:200).send(out.result);}});}
