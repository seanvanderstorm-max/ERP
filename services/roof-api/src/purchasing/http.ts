import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {purchasingRead,purchasingCommand} from './service.js';
import {jobDeliveries,orderLineBalances,affectedBookings} from './job-deliveries.js';
import {deliveryPromises,recordPromise} from './promises.js';
import {issuanceRead,issuanceCommand} from './issuance.js';
import type {IssuanceOptions} from './issuance-contract.js';
export function registerPurchasing(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext,options:IssuanceOptions={}){
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 app.get('/v1/purchasing/issuances/:id/affected-bookings',{preHandler:guard},r=>{query(r,[]);return affectedBookings(pool,context(r),(r.params as {id:string}).id);});
 app.get('/v1/purchasing/issuances/:id/line-balances',{preHandler:guard},r=>{query(r,[]);return orderLineBalances(pool,context(r),(r.params as {id:string}).id);});
 app.get('/v1/purchasing/jobs/:id/overdue-deliveries',{preHandler:guard},r=>{
  const q=query(r,['day','cursor']);
  if(typeof q.day!=='string'||q.cursor!==undefined&&typeof q.cursor!=='string')throw new ApiError('INVALID_REQUEST',400,'A review day and valid cursor are required');
  return jobDeliveries(pool,context(r),(r.params as {id:string}).id,q.day,q.cursor as string|undefined);
 });
 app.get('/v1/purchasing/issuances/:id/delivery-windows',{preHandler:guard},r=>{
  query(r,[]);return deliveryPromises(pool,context(r),(r.params as {id:string}).id);
 });
 app.post('/v1/purchasing/issuances/:id/delivery-windows',{preHandler:guard},async(r,reply)=>{
  query(r,[]);const key=r.headers['idempotency-key'];
  if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');
  const saved=await recordPromise(pool,context(r),(r.params as {id:string}).id,r.body as Record<string,unknown>,key);
  return reply.code(saved.replayed?200:201).send(saved.record);
 });
 for(const [path,kind] of [['/issuance-settings','settings'],['/orders/:id/issuances','list'],['/issuances/:id','get'],['/issuances/:id/events','events']] as const)app.get('/v1/purchasing'+path,{preHandler:guard},r=>issuanceRead(pool,context(r),kind,{...query(r,kind==='list'?['limit','afterId']:kind==='events'?['limit','afterVersion']:[]),...r.params as object},options));
 for(const action of ['authorize','enqueue','cancel','reconcile'] as const)app.post('/v1/purchasing/'+(action==='authorize'?'orders':'issuances')+'/:id/'+action,{preHandler:guard},async(r,reply)=>{
  query(r,[]);const key=r.headers['idempotency-key'],h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');const out=await issuanceCommand(pool,context(r),options,action,(r.params as {id:string}).id,m?Number(m[1]??m[2]):NaN,r.body as Record<string,any>,key);return reply.code(action==='authorize'&&!out.replayed?201:200).send(out.result);
 });
 for(const [path,kind] of [['vendors','vendor'],['orders','order']] as const){
  const base='/v1/purchasing/'+path;
  for(const [suffix,mode] of [['','list'],['/:id','get'],['/:id/versions','versions']] as const)app.get(base+suffix,{preHandler:guard},r=>purchasingRead(pool,context(r),kind,mode,{...query(r,mode==='list'?['limit','afterId']:mode==='versions'?['limit','afterVersion']:[]),...r.params as object}));
  const actions=kind==='vendor'?['create','update'] as const:['create','update','submit','prepare','reject','revise'] as const;
  for(const action of actions)app.route({method:action==='update'?'PATCH':'POST',url:base+(action==='create'?'':action==='update'?'/:id':'/:id/'+action),preHandler:guard,handler:async(r,reply)=>{
   query(r,[]);const key=r.headers['idempotency-key'];if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');const h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;
   const out=await purchasingCommand(pool,context(r),kind,action,r.body as Record<string,any>,key,(r.params as {id?:string}).id,action==='create'?undefined:m?Number(m[1]??m[2]):NaN);return reply.code(action==='create'&&!out.replayed?201:200).send(out.result);
  }});
 }
}
