import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {leadFollowups} from './service.js';

export function registerLeadFollowups(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 app.get('/v1/lead-followups',{preHandler:guard},request=>{
  const q=request.query as Record<string,unknown>;
  if(Object.keys(q).some(k=>!['through','limit'].includes(k))||Object.values(q).some(v=>typeof v!=='string'))throw new ApiError('INVALID_REQUEST',400,'Invalid follow-up parameters');
  return leadFollowups(pool,context(request),q);
 });
}
