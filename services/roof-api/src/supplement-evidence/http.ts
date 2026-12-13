import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {evidenceCommand,evidenceRead} from './service.js';
export function registerSupplementEvidence(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 for(const [suffix,kind] of [['/queue','queue'],['','list'],['/:id','get'],['/:id/versions','versions']] as const)app.get('/v1/supplement-evidence'+suffix,{preHandler:guard},r=>evidenceRead(pool,context(r),kind,{...query(r,kind==='queue'?['status','through','cursor','limit','mine']:kind==='list'?['supplementId','limit','afterId']:kind==='versions'?['limit','afterVersion']:[]),...r.params as object}));
 for(const action of ['create','update'] as const)app.route({method:action==='create'?'POST':'PATCH',url:'/v1/supplement-evidence'+(action==='create'?'':'/:id'),preHandler:guard,handler:async(r,reply)=>{
  query(r,[]);const key=r.headers['idempotency-key'],h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');
  const out=await evidenceCommand(pool,context(r),action,r.body,key,(r.params as {id?:string}).id,action==='create'?undefined:m?Number(m[1]??m[2]):NaN);return reply.code(action==='create'&&!out.replayed?201:200).send(out.result);
 }});
}
