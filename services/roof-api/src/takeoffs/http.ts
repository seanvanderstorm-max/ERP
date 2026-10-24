import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {takeoffRead,takeoffCommand} from './service.js';
export function registerTakeoffs(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 const revision=(r:FastifyRequest)=>{const h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;return m?Number(m[1]??m[2]):NaN;};
 for(const [suffix,kind]of [['','list'],['/:id','get'],['/:id/versions','versions'],['/:id/handoff','handoff']]as const)app.get('/v1/takeoffs'+suffix,{preHandler:guard},r=>takeoffRead(pool,context(r),kind,{...query(r,kind==='list'?['afterId','limit']:kind==='versions'?['afterVersion','limit']:[]),...r.params as object}));
 for(const [suffix,action]of [['','create'],['/:id/revise','revise'],['/:id/process','process'],['/:id/review','review']]as const)app.post('/v1/takeoffs'+suffix,{preHandler:guard},async(r,reply)=>{query(r,[]);const key=r.headers['idempotency-key'];if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');const result=await takeoffCommand(pool,context(r),action,r.body as Record<string,unknown>,key,(r.params as {id?:string}).id,action==='create'?undefined:revision(r));return reply.code(action==='create'&&!result.replayed?201:200).send(result.result);});
}
