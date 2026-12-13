import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {invoicePayerSplit} from './payer-split.js';
import {uuidPattern} from '../auth/context.js';
import {cashRead,cashCommand} from './service.js';
export function registerCash(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 app.get('/v1/cash-preparation/invoices/:id/payer-split',{preHandler:guard,schema:{querystring:{type:'object',additionalProperties:false},params:{type:'object',properties:{id:{type:'string',pattern:uuidPattern.source}},required:['id']}}},r=>invoicePayerSplit(pool,context(r),(r.params as {id:string}).id.toLowerCase()));
 app.get('/v1/cash-preparation/invoices/:id/payer-responsibility/:version/:source',{preHandler:guard},async(r,reply)=>{
  const {id,version,source}=r.params as Record<string,string>;
  if(![id,version,source].every(v=>typeof v==='string'&&uuidPattern.test(v)))throw new ApiError('INVALID_REQUEST',400,'Select a verified invoice and payer statement.');
  return reply.header('Cache-Control','private, no-store').send(await invoicePayerSplit(pool,context(r),id!,{version:version!,source:source!}));
 });
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};for(const [suffix,kind] of [['','list'],['/sources','sources'],['/report','report'],['/:id','get'],['/:id/versions','versions'],['/:id/checks','checks'],['/:id/prepared','prepared']] as const)app.get('/v1/cash-preparation'+suffix,{preHandler:guard},r=>cashRead(pool,context(r),kind,{...query(r,kind==='list'?['limit','afterId','kind']:kind==='sources'?[]:kind==='versions'?['limit','afterVersion']:[]),...r.params as object}));for(const action of ['create','update','submit','accept','reject','revise','discard','void'] as const)app.route({method:action==='update'?'PATCH':'POST',url:'/v1/cash-preparation'+(action==='create'?'':action==='update'?'/:id':'/:id/'+action),preHandler:guard,handler:async(r,reply)=>{query(r,[]);const key=r.headers['idempotency-key'],h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');const out=await cashCommand(pool,context(r),action,r.body as Record<string,any>,key,(r.params as {id?:string}).id,action==='create'?undefined:m?Number(m[1]??m[2]):NaN);return reply.code(action==='create'&&!out.replayed?201:200).send(out.result);}});}
