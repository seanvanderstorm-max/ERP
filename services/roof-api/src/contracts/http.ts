import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {uuidPattern} from '../auth/context.js';
import {registerCertification} from '../commercial/certification-http.js';
import {getSchedule,scheduleHistory,saveSchedule} from '../commercial/schedule.js';
import {getProgress,progressHistory,saveProgress} from '../commercial/progress.js';
import {getReconciliation,reconciliationHistory,saveReconciliation} from '../commercial/reconciliation.js';
import {contractRead,contractCommand,type ContractOptions} from './service.js';
export function registerContracts(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext,o:ContractOptions={}){
 registerCertification(app,pool,guard,context);
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 const path='/v1/contracts/:id/commercial-schedule',params={type:'object',required:['id'],properties:{id:{type:'string',pattern:uuidPattern.source}}};
 const selected=(r:FastifyRequest)=>(r.params as {id:string}).id.toLowerCase();
 for(const [selectedPath,get,history,save] of [[path,getSchedule,scheduleHistory,saveSchedule],['/v1/contracts/:id/commercial-progress',getProgress,progressHistory,saveProgress],['/v1/contracts/:id/commercial-reconciliation',getReconciliation,reconciliationHistory,saveReconciliation]] as const){
 app.get(selectedPath,{preHandler:guard,schema:{params}},r=>{query(r,[]);return get(pool,context(r),selected(r));});
 app.get(selectedPath+'/history',{preHandler:guard,schema:{params}},r=>{
  const q=query(r,['beforeRevision','limit']);
  const page=(x:unknown,max:number)=>{if(typeof x!=='string'||!/^\d{1,10}$/.test(x)||Number(x)<1||Number(x)>max)throw new ApiError('INVALID_REQUEST',400,'Invalid schedule history page');return Number(x);};
  return history(pool,context(r),selected(r),q.beforeRevision===undefined?null:page(q.beforeRevision,2147483647),q.limit===undefined?25:page(q.limit,100));
 });
 // A reconciliation can contain one allocation for each pair of 100 original and 100 revised items.
 app.post(selectedPath,{preHandler:guard,schema:{params},...(save===saveReconciliation?{bodyLimit:2_500_000}:{})},async(r,reply)=>{
  query(r,[]);const key=r.headers['idempotency-key'];if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');
  const out=await save(pool,context(r),selected(r),r.body as Record<string,unknown>,key);
  return reply.code(out.replayed?200:201).send(out);
 });
 }
 const revision=(r:FastifyRequest)=>{const h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;return m?Number(m[1]??m[2]):NaN;};
 for(const [suffix,kind]of [['','list'],['/:id','get'],['/:id/versions','versions']]as const)app.get('/v1/contracts'+suffix,{preHandler:guard},r=>contractRead(pool,context(r),kind,{...query(r,kind==='list'?['afterId','limit']:kind==='versions'?['afterVersion','limit']:[]),...r.params as object},o));
 app.get('/v1/jobs/:id/contract-handoff',{preHandler:guard},r=>{query(r,[]);return contractRead(pool,context(r),'job',r.params as Record<string,string>,o);});
 for(const [suffix,action]of [['','record'],['/:id/accept','accept'],['/:id/convert','convert'],['/:id/void','void']]as const)app.post('/v1/contracts'+suffix,{preHandler:guard},async(r,reply)=>{query(r,[]);const key=r.headers['idempotency-key'];if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');const result=await contractCommand(pool,context(r),action,r.body as Record<string,unknown>,key,(r.params as {id?:string}).id,action==='record'?undefined:revision(r),o);return reply.code(action==='record'&&!result.replayed?201:200).send(result.result);});
}
