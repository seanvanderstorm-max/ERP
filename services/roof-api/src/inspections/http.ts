import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {inspectionCommand,inspectionRead} from './service.js';
export function registerInspections(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 const base='/v1/inspections';
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 for(const [suffix,kind]of [['','list'],['/checklist','checklist'],['/inspectors','inspectors'],['/:id','get'],['/:id/history','history']] as const)app.get(base+suffix,{preHandler:guard},r=>inspectionRead(pool,context(r),kind,{...query(r,kind==='list'?['limit','afterId']:kind==='history'?['limit','afterRevision']:[]),...r.params as object}));
 for(const [method,suffix,action]of [['POST','','create'],['PATCH','/checklist','checklist.configure'],['PATCH','/:id','update'],['POST','/:id/complete','complete'],['POST','/:id/cancel','cancel'],['POST','/:id/reopen','reopen']] as const)app.route({method,url:base+suffix,preHandler:guard,handler:async(r,reply)=>{
  query(r,[]);const key=r.headers['idempotency-key'];if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');
  const match=r.headers['if-match'],m=typeof match==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(match):null;
  const result=await inspectionCommand(pool,context(r),action,r.body as Record<string,unknown>,key,(r.params as {id?:string}).id,m?Number(m[1]??m[2]):undefined);
  return reply.code(action==='create'&&!result.replayed?201:200).send(result.result);
 }});
}
