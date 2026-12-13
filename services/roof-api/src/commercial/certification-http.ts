import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {certificateBilling,changeBillingLink} from './certification-billing.js';
import {certification,invalid,listCertification,requestKey,saveCertification} from './certification.js';

export function registerCertification(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 const path='/v1/contracts/:id/progress-certificates',detail=path+'/:revision';
 const idSchema={type:'string',pattern:uuidPattern.source},revisionSchema={type:'string',pattern:'^[1-9][0-9]{0,9}$'};
 const base={preHandler:guard,schema:{params:{type:'object',required:['id'],properties:{id:idSchema}}}};
 const opts={preHandler:guard,schema:{params:{type:'object',required:['id','revision'],properties:{id:idSchema,revision:revisionSchema}}}};
 const args=(r:FastifyRequest)=>r.params as {id:string;revision:string};
 const number=(v:unknown)=>{if(typeof v!=='string'||!(/^[1-9]\d{0,9}$/).test(v)||Number(v)>2147483647)return invalid('Invalid revision');return Number(v);};
 function before(r:FastifyRequest){const q=r.query as Record<string,unknown>;
  if(Object.keys(q).some(k=>k!=='beforeRevision'))return invalid('Unknown query field');
  return q.beforeRevision===undefined?null:number(q.beforeRevision);
 }
 app.get(detail+'/billing',opts,r=>{
  if(Object.keys(r.query as object).length)return invalid('Unexpected query fields');
  return certificateBilling(pool,context(r),args(r).id.toLowerCase(),number(args(r).revision));
 });
 app.post(detail+'/billing',opts,async(r,reply)=>{
  if(Object.keys(r.query as object).length)return invalid('Unexpected query fields');
  const result=await changeBillingLink(pool,context(r),args(r).id.toLowerCase(),number(args(r).revision),r.body as Record<string,unknown>,requestKey(r.headers['idempotency-key']));
  return reply.code(result.replayed?200:201).send(result);
 });
 app.get(path,base,r=>listCertification(pool,context(r),args(r).id.toLowerCase(),before(r)));
 app.get(detail,opts,r=>certification(pool,context(r),args(r).id.toLowerCase(),number(args(r).revision),before(r)));
 app.post(detail,opts,async(r,reply)=>{
  if(Object.keys(r.query as object).length)return invalid('Unexpected query fields');
  const result=await saveCertification(pool,context(r),args(r).id.toLowerCase(),number(args(r).revision),r.body as Record<string,unknown>,requestKey(r.headers['idempotency-key']));
  return reply.code(result.replayed?200:201).send(result);
 });
}
