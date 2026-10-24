import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {contractRead,contractCommand,type ContractOptions} from './service.js';
export function registerContracts(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext,o:ContractOptions={}){
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 const revision=(r:FastifyRequest)=>{const h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;return m?Number(m[1]??m[2]):NaN;};
 for(const [suffix,kind]of [['','list'],['/:id','get'],['/:id/versions','versions']]as const)app.get('/v1/contracts'+suffix,{preHandler:guard},r=>contractRead(pool,context(r),kind,{...query(r,kind==='list'?['afterId','limit']:kind==='versions'?['afterVersion','limit']:[]),...r.params as object},o));
 app.get('/v1/jobs/:id/contract-handoff',{preHandler:guard},r=>{query(r,[]);return contractRead(pool,context(r),'job',r.params as Record<string,string>,o);});
 for(const [suffix,action]of [['','record'],['/:id/accept','accept'],['/:id/convert','convert'],['/:id/void','void']]as const)app.post('/v1/contracts'+suffix,{preHandler:guard},async(r,reply)=>{query(r,[]);const key=r.headers['idempotency-key'];if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');const result=await contractCommand(pool,context(r),action,r.body as Record<string,unknown>,key,(r.params as {id?:string}).id,action==='record'?undefined:revision(r),o);return reply.code(action==='record'&&!result.replayed?201:200).send(result.result);});
}
