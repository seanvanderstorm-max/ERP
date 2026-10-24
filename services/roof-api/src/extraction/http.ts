import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {qualificationRead} from './qualification.js';
import {extractionAvailability,extractionRead,extractionCommand,runExtraction} from './service.js';
import type {ExtractionOptions} from './contract.js';
export function registerExtraction(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext,options:ExtractionOptions){
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid extraction query');return q;};
 app.get('/v1/extraction/qualification',{preHandler:guard},r=>{query(r,[]);return qualificationRead(context(r),!!options.adapter);});
 app.get('/v1/extraction/contract',{preHandler:guard},r=>{query(r,[]);return extractionAvailability(pool,context(r),options);});
 app.get('/v1/takeoffs/:id/extractions',{preHandler:guard},r=>extractionRead(pool,context(r),'list',(r.params as {id:string}).id,query(r,['afterId','limit'])));
 app.get('/v1/extractions/:id/events',{preHandler:guard},r=>extractionRead(pool,context(r),'events',(r.params as {id:string}).id,query(r,['afterVersion','limit'])));
 for(const [url,action]of [['/v1/takeoffs/:id/extractions','enqueue'],['/v1/extractions/:id/retry','retry'],['/v1/extractions/:id/cancel','cancel'],['/v1/extractions/:id/adopt','adopt']] as const)app.post(url,{preHandler:guard},async(r,reply)=>{query(r,[]);const key=r.headers['idempotency-key'],h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;if(typeof key!=='string'||!m)throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key and If-Match required');const response=await extractionCommand(pool,context(r),options,action,(r.params as {id:string}).id,Number(m[1]??m[2]),r.body as object,key);return reply.code(action==='enqueue'&&!response.replayed?201:200).send(response.result);});
 app.post('/v1/extractions/:id/run',{preHandler:guard},r=>{query(r,[]);exact(r.body as object,[]);return runExtraction(pool,context(r),options,(r.params as {id:string}).id);});
}
