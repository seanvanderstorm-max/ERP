import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {estimateCommand,estimateRead,previewEstimate} from './service.js';
export function registerEstimates(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 const base='/v1/estimates';
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 const revision=(r:FastifyRequest)=>{const value=r.headers['if-match'],m=typeof value==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(value):null;return m?Number(m[1]??m[2]):NaN;};
 for(const [suffix,kind]of [['','list'],['/:id','get'],['/:id/versions','versions'],['/:id/takeoff-sources','takeoff-sources']] as const)app.get(base+suffix,{preHandler:guard},r=>estimateRead(pool,context(r),kind,{...query(r,['list','takeoff-sources'].includes(kind)?['afterId','limit']:kind==='versions'?['afterVersion','limit']:[]),...r.params as object}));
 app.post(base+'/:id/preview',{preHandler:guard},r=>{query(r,[]);return previewEstimate(pool,context(r),(r.params as {id:string}).id,revision(r),r.body as Record<string,unknown>);});
 for(const [method,suffix,action]of [['POST','','create'],['PATCH','/:id','update'],['POST','/:id/submit','submit'],['POST','/:id/approve','approve'],['POST','/:id/reject','reject'],['POST','/:id/revise','revise'],['POST','/:id/rebase','rebase'],['POST','/:id/alternatives','alternative'],['POST','/:id/bind-takeoff','bind_takeoff'],['POST','/:id/unbind-takeoff','unbind_takeoff']] as const)app.route({method,url:base+suffix,preHandler:guard,handler:async(r,reply)=>{
  query(r,[]);const key=r.headers['idempotency-key'];if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');
  const result=await estimateCommand(pool,context(r),action,r.body as Record<string,unknown>,key,(r.params as {id?:string}).id,action==='create'?undefined:revision(r));
  return reply.code(['create','alternative'].includes(action)&&!result.replayed?201:200).send(result.result);
 }});
}
