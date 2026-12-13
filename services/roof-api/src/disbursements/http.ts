import {getSubcontractRetainageAging} from './subcontract-retainage-aging.js';
import {agingDate} from '../commercial/retainage-aging.js';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {disbursementRead,disbursementCommand} from './service.js';
export function registerDisbursements(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 app.get('/v1/supplier-payments/retainage-aging',{preHandler:guard},r=>{
   const q=query(r,['asOf','jobId']);
   if(q.jobId!==undefined&&typeof q.jobId!=='string')throw new ApiError('INVALID_REQUEST',400,'Invalid aging job');
   return getSubcontractRetainageAging(pool,context(r),agingDate(q.asOf),q.jobId);
 });
 for(const [suffix,kind] of [['','list'],['/sources','sources'],['/report','report'],['/:id','get'],['/:id/versions','versions'],['/:id/checks','checks'],['/:id/prepared','prepared']] as const)app.get('/v1/supplier-payments'+suffix,{preHandler:guard},r=>disbursementRead(pool,context(r),kind,{...query(r,kind==='list'?['limit','afterId','kind']:kind==='sources'?[]:kind==='versions'?['limit','afterVersion']:[]),...r.params as object}));for(const action of ['create','update','submit','accept','reject','revise','discard','void'] as const)app.route({method:action==='update'?'PATCH':'POST',url:'/v1/supplier-payments'+(action==='create'?'':action==='update'?'/:id':'/:id/'+action),preHandler:guard,handler:async(r,reply)=>{query(r,[]);const key=r.headers['idempotency-key'],h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');const out=await disbursementCommand(pool,context(r),action,r.body as Record<string,any>,key,(r.params as {id?:string}).id,action==='create'?undefined:m?Number(m[1]??m[2]):NaN);return reply.code(action==='create'&&!out.replayed?201:200).send(out.result);}});}
