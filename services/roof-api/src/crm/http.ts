import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {crmCommand,crmRead} from './service.js';
export function registerCrm(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 const base='/v1/crm';
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 for(const kind of ['stages','owners','leads'] as const)app.get(`${base}/${kind}`,{preHandler:guard},r=>crmRead(pool,context(r),kind,query(r,kind==='leads'?['limit','afterId']:[])));
 app.get(`${base}/leads/duplicates`,{preHandler:guard},r=>crmRead(pool,context(r),'duplicates',query(r,['customerId','propertyId','branchId'])));
 app.get(`${base}/leads/:id`,{preHandler:guard},r=>crmRead(pool,context(r),'lead',r.params as Record<string,unknown>));
 app.get(`${base}/leads/:id/activities`,{preHandler:guard},r=>crmRead(pool,context(r),'activities',{...query(r,['afterRevision','limit']),...r.params as object}));
 for(const spec of [
  {method:'POST',url:'/leads',action:'create'},
  {method:'PATCH',url:'/leads/:id',action:'update'},
  {method:'POST',url:'/leads/:id/activities',action:'note'},
  {method:'POST',url:'/leads/:id/contacts',action:'contact'},
  {method:'POST',url:'/leads/:id/contact-corrections',action:'contact.correct'},
  {method:'POST',url:'/leads/:id/callback-handoff/offer',action:'callback.offer'},
  {method:'POST',url:'/leads/:id/callback-handoff/accept',action:'callback.accept'},
  {method:'POST',url:'/leads/:id/callback-handoff/cancel',action:'callback.cancel'},
  {method:'POST',url:'/leads/:id/callback-handoff/reschedule',action:'callback.reschedule'},
  {method:'PATCH',url:'/stages/:id',action:'stage.configure'},
 ] as const)app.route({method:spec.method,url:base+spec.url,preHandler:guard,handler:async(r,reply)=>{
  const key=r.headers['idempotency-key'];if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');
  const match=r.headers['if-match'],parsed=typeof match==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(match):null;
  const revision=parsed?Number(parsed[1]??parsed[2]):undefined;
  const outcome=await crmCommand(pool,context(r),spec.action,r.body as Record<string,unknown>,key,(r.params as {id?:string}).id,revision);
  return reply.code(!outcome.replayed&&['create','note','contact','contact.correct'].includes(spec.action)?201:200).send(outcome.result);
 }});
}
