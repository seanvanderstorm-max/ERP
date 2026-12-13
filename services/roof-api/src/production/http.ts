import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {crewReliability} from './crew-reliability.js';
import {crewVisits,visitOutcome} from './crew-visits.js';
import {productionRead,productionCommand} from './service.js';
export function registerProduction(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 app.post('/v1/production/:id/visit-outcomes',{preHandler:guard},r=>{
  query(r,[]);const key=r.headers['idempotency-key'];if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Stable request key required');
  return visitOutcome(pool,context(r),(r.params as {id:string}).id,r.body as Record<string,unknown>,key);
 });
 app.get('/v1/production/crew-reliability',{preHandler:guard},r=>{
  const q=query(r,['week']);if(typeof q.week!=='string')throw new ApiError('INVALID_REQUEST',400,'A starting date is required');return crewReliability(pool,context(r),q.week);
 });
 app.get('/v1/production/crew-visits',{preHandler:guard},r=>{
  const q=query(r,['day','cursor']);if(q.day!==undefined&&typeof q.day!=='string'||q.cursor!==undefined&&typeof q.cursor!=='string')throw new ApiError('INVALID_REQUEST',400,'Invalid schedule query');
  return crewVisits(pool,context(r),q.day as string|undefined,q.cursor as string|undefined);
 });for(const [suffix,kind] of [['','list'],['/:id','get'],['/:id/versions','versions'],['/:id/readiness','readiness']] as const)app.get('/v1/production'+suffix,{preHandler:guard},r=>productionRead(pool,context(r),kind,{...query(r,kind==='list'?['limit','afterId','kind']:kind==='versions'?['limit','afterVersion']:[]),...r.params as object}));for(const action of ['create','update','submit','approve','reject','revise','discard'] as const)app.route({method:action==='update'?'PATCH':'POST',url:'/v1/production'+(action==='create'?'':action==='update'?'/:id':'/:id/'+action),preHandler:guard,handler:async(r,reply)=>{query(r,[]);const key=r.headers['idempotency-key'],h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');const out=await productionCommand(pool,context(r),action,r.body as Record<string,any>,key,(r.params as {id?:string}).id,action==='create'?undefined:m?Number(m[1]??m[2]):NaN);return reply.code(action==='create'&&!out.replayed?201:200).send(out.result);}});}
