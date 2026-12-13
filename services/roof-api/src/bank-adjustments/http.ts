import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {bankAdjustmentRead,bankAdjustmentCommand,actions} from './service.js';

export function registerBankAdjustments(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 const query=(r:FastifyRequest)=>{if(Object.keys(r.query as Record<string,unknown>).length)throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');};
 for(const [suffix,kind] of [['','list'],['/sources','sources'],['/:id','get'],['/:id/versions','versions'],['/:id/export','export'],['/:id/handoff','handoff']] as const)app.get('/v1/bank-adjustments'+suffix,{preHandler:guard},r=>{query(r);return bankAdjustmentRead(pool,context(r),kind,r.params as VParams);});
 for(const action of actions)app.route({method:action==='update'?'PATCH':'POST',url:'/v1/bank-adjustments'+(action==='create'?'':action==='update'?'/:id':'/:id/'+action),preHandler:guard,handler:async(r,reply)=>{
  query(r);const key=r.headers['idempotency-key'],h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;
  if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');
  const out=await bankAdjustmentCommand(pool,context(r),action,r.body as Record<string,any>,key,(r.params as {id?:string}).id,action==='create'?undefined:m?Number(m[1]??m[2]):NaN);
  return reply.code(action==='create'&&!out.replayed?201:200).send(out.result);
 }});
}
type VParams={id?:string};
