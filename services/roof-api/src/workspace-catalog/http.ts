import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {workspaceCatalog,workspaceCatalogCheck} from './service.js';

export function registerWorkspaceCatalog(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 app.post('/v1/workspace-catalog/check',{preHandler:guard},r=>{
  const body=r.body;
  if(Object.keys(r.query as object).length||!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||!Object.hasOwn(body,'kinds'))throw new ApiError('INVALID_REQUEST',400,'Invalid catalog check');
  return workspaceCatalogCheck(pool,context(r),(body as {kinds:unknown}).kinds);
 });
 app.get('/v1/workspace-catalog/:kind',{preHandler:guard},r=>{
  const query=r.query as Record<string,unknown>;
  if(Object.keys(query).some(k=>!['limit','cursor'].includes(k))||Object.values(query).some(v=>typeof v!=='string'))throw new ApiError('INVALID_REQUEST',400,'Invalid catalog parameters');
  return workspaceCatalog(pool,context(r),(r.params as {kind:string}).kind,query);
 });
}
