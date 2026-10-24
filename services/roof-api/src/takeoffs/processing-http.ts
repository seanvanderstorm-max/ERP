import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {processingRead,processingCommand,runProcessingTask} from './processing.js';
export function registerProcessing(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid processing query');return q;};
 const revision=(r:FastifyRequest)=>{const h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;return m?Number(m[1]??m[2]):NaN;};
 app.get('/v1/takeoffs/:id/processing',{preHandler:guard},r=>processingRead(pool,context(r),'list',{...query(r,['afterId','limit']),...r.params as object}));
 for(const [suffix,kind]of [['','get'],['/events','events']]as const)app.get('/v1/takeoff-processing/:id'+suffix,{preHandler:guard},r=>processingRead(pool,context(r),kind,{...query(r,kind==='events'?['afterVersion','limit']:[]),...r.params as object}));
 for(const [path,action]of [['/v1/takeoffs/:id/processing','enqueue'],['/v1/takeoff-processing/:id/retry','retry'],['/v1/takeoff-processing/:id/cancel','cancel']]as const)app.post(path,{preHandler:guard},async(r,reply)=>{query(r,[]);const key=r.headers['idempotency-key'];if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');const result=await processingCommand(pool,context(r),action,(r.params as {id:string}).id,revision(r),r.body as Record<string,unknown>,key);return reply.code(action==='enqueue'&&!result.replayed?201:200).send(result.result);});
 // No result payload or lease token is accepted from an HTTP client.
 app.post('/v1/takeoff-processing/:id/run',{preHandler:guard},r=>{query(r,[]);exact(r.body as object,[]);return runProcessingTask(pool,context(r),(r.params as {id:string}).id);});
}
