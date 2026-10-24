import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {proposalRead,proposalCommand} from './service.js';
export function registerProposals(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 const revision=(r:FastifyRequest)=>{const h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;return m?Number(m[1]??m[2]):NaN;};
 for(const [suffix,kind]of [['','list'],['/templates','templates'],['/:id','get'],['/:id/versions','versions'],['/:id/preview','preview']] as const)app.get('/v1/proposals'+suffix,{preHandler:guard},r=>proposalRead(pool,context(r),kind,{...query(r,kind==='list'?['limit','afterId']:kind==='versions'?['limit','afterVersion']:[]),...r.params as object}));
 for(const [method,suffix,action]of [['POST','','create'],['PATCH','/:id','update'],['POST','/:id/submit','submit'],['POST','/:id/prepare','prepare'],['POST','/:id/reject','reject'],['POST','/:id/revise','revise'],['POST','/:id/rebase','rebase']]as const)app.route({method,url:'/v1/proposals'+suffix,preHandler:guard,handler:async(r,reply)=>{query(r,[]);const key=r.headers['idempotency-key'];if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');const result=await proposalCommand(pool,context(r),action,r.body as Record<string,unknown>,key,(r.params as {id?:string}).id,action==='create'?undefined:revision(r));return reply.code(action==='create'&&!result.replayed?201:200).send(result.result);}});
}
