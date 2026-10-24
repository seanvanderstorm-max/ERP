import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import type {DeliveryOptions,ProviderEvent} from './adapter.js';
import {deliveryRead,deliveryCommand,dispatchDelivery,deliveryCallback,recipientRead,recipientAction} from './service.js';
export function registerDeliveries(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext,o:DeliveryOptions={}){
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 const revision=(r:FastifyRequest)=>{const h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;return m?Number(m[1]??m[2]):NaN;};
 const key=(r:FastifyRequest)=>{const k=r.headers['idempotency-key'];if(typeof k!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');return k;};
 for(const [suffix,kind]of [['','list'],['/:id','get'],['/:id/versions','versions'],['/:id/artifact','artifact']] as const)app.get('/v1/deliveries'+suffix,{preHandler:guard},async(r,reply)=>{const result=await deliveryRead(pool,context(r),kind,{...query(r,kind==='list'?['afterId','limit']:kind==='versions'?['afterVersion','limit']:[]),...r.params as object},o);if(kind==='artifact'){const a=result as {html:string;sha256:string};return reply.header('content-disposition','attachment; filename="synthetic-proposal.html"').header('content-security-policy',"default-src 'none'; sandbox").type('application/octet-stream').send(Buffer.from(a.html,'utf8'));}return result;});
 for(const [suffix,action]of [['','create'],['/:id/authorize','authorize'],['/:id/withdraw','withdraw'],['/:id/expire','expire'],['/:id/links','link']]as const)app.post('/v1/deliveries'+suffix,{preHandler:guard},async(r,reply)=>{query(r,[]);const result=await deliveryCommand(pool,context(r),action,r.body as Record<string,unknown>,key(r),(r.params as {id?:string}).id,action==='create'?undefined:revision(r),o);return reply.code(action==='create'&&!result.replayed?201:200).send(result.result);});
 app.post('/v1/deliveries/:id/dispatch',{preHandler:guard},async r=>{query(r,[]);if(r.body&&Object.keys(r.body as object).length)throw new ApiError('INVALID_REQUEST',400,'Dispatch has no editable payload');return (await dispatchDelivery(pool,context(r),(r.params as {id:string}).id,revision(r),key(r),o)).result;});
 app.post('/v1/delivery-events',async r=>{query(r,[]);const signature=r.headers['x-provider-signature'];if(typeof signature!=='string')throw new ApiError('INVALID_EVENT_SIGNATURE',401,'Provider signature required');const result=await deliveryCallback(pool,r.body as ProviderEvent,signature,o);return {accepted:true,replayed:result.replayed};});
 const token=(r:FastifyRequest)=>{const h=r.headers.authorization;if(typeof h!=='string'||!h.startsWith('Bearer '))throw new ApiError('LINK_UNAVAILABLE',404,'Recipient link is unavailable');return h.slice(7);};
 app.get('/v1/recipient-delivery',async(r,reply)=>{query(r,[]);reply.header('content-security-policy',"default-src 'none'; frame-ancestors 'none'");return recipientRead(pool,token(r),o);});
 app.post('/v1/recipient-delivery/actions',async r=>{query(r,[]);return recipientAction(pool,token(r),r.body as Record<string,unknown>,key(r),o);});
}
