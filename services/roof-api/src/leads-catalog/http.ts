import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {leadsCatalog,leadsCatalogCheck,leadResponseReconciliation} from './service.js';

export function registerLeadsCatalog(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 app.get('/v1/leads-catalog/response-report',{preHandler:guard},r=>leadResponseReconciliation(pool,context(r),r.query as Record<string,unknown>));
 app.get('/v1/leads-catalog',{preHandler:guard},r=>{
  const query=r.query as Record<string,unknown>;
  if(Object.keys(query).some(k=>!['limit','cursor'].includes(k))||Object.values(query).some(v=>typeof v!=='string'))throw new ApiError('INVALID_REQUEST',400,'Invalid catalog parameters');
  return leadsCatalog(pool,context(r),query);
 });
 app.post('/v1/leads-catalog/check',{preHandler:guard},r=>{
  const body=r.body;
  if(Object.keys(r.query as object).length||!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length)throw new ApiError('INVALID_REQUEST',400,'Invalid catalog check');
  return leadsCatalogCheck(pool,context(r));
 });
}
