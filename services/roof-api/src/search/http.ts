import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {workspaceSearch,workspaceSearchOpen} from './service.js';
export function registerWorkspaceSearch(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 app.post('/v1/workspace-search',{preHandler:guard},r=>{const body=r.body;if(Object.keys(r.query as object).length||!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['query','kind','cursor','limit'].includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid search fields');return workspaceSearch(pool,context(r),body as Record<string,unknown>);});
 app.get('/v1/workspace-search/:kind/:id',{preHandler:guard},r=>{if(Object.keys(r.query as object).length)throw new ApiError('INVALID_REQUEST',400,'Invalid search fields');const {kind,id}=r.params as {kind:string;id:string};return workspaceSearchOpen(pool,context(r),kind,id);});
}
