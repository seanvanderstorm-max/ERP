import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {supplementCommand,supplementRead} from './service.js';
import {uuidPattern} from '../auth/context.js';
import {readContractReconciliation,reconciliationHistory,writeContractReconciliation} from './contract-reconciliation.js';
import {registerWorksheetLinks} from './worksheet-links.js';
import {registerSupplementPackage} from './package-preview.js';
import {registerPackageDiscrepancies} from './package-discrepancies.js';
import {registerPackageEditions} from './package-editions.js';
import {registerPackageReviews} from './package-reviews.js';
import {registerPackageSubmissions} from './package-submissions.js';
import {registerCorrespondence} from './submission-correspondence.js';
import {registerDeterminations} from './submission-determinations.js';
import {registerDeterminationAllocations} from './determination-allocations.js';
import {registerLifecycle} from './submission-lifecycle.js';
import {registerInformationRequestQueue} from './information-request-queue.js';
import {registerCarrierCoverSheet} from './carrier-cover-sheet.js';
export function registerSupplements(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 registerWorksheetLinks(app,pool,guard,context);
 registerSupplementPackage(app,pool,guard,context);
 registerPackageDiscrepancies(app,pool,guard,context);
 registerPackageEditions(app,pool,guard,context);
 registerPackageReviews(app,pool,guard,context);
 registerPackageSubmissions(app,pool,guard,context);
 registerCorrespondence(app,pool,guard,context);
 registerDeterminations(app,pool,guard,context);
 registerDeterminationAllocations(app,pool,guard,context);
 registerLifecycle(app,pool,guard,context);
 registerInformationRequestQueue(app,pool,guard,context);
 registerCarrierCoverSheet(app,pool,guard,context);
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 const path='/v1/supplements/:id/contract-reconciliation',params={type:'object',required:['id'],properties:{id:{type:'string',pattern:uuidPattern.source}}};
 const selected=(r:FastifyRequest)=>(r.params as {id:string}).id.toLowerCase();
 app.get(path,{preHandler:guard,schema:{params}},r=>{query(r,[]);return readContractReconciliation(pool,context(r),selected(r));});
 app.get(path+'/history',{preHandler:guard,schema:{params}},r=>{
  const q=query(r,['limit','beforeRevision']);
  const bounded=(v:unknown,max:number)=>{if(typeof v!=='string'||!/^\d{1,10}$/.test(v)||Number(v)<1||Number(v)>max)throw new ApiError('INVALID_REQUEST',400,'Invalid history page');return Number(v);};
  return reconciliationHistory(pool,context(r),selected(r),q.beforeRevision===undefined?null:bounded(q.beforeRevision,2147483647),q.limit===undefined?25:bounded(q.limit,100));
 });
 app.post(path,{preHandler:guard,schema:{params}},async(r,reply)=>{
  query(r,[]);const key=r.headers['idempotency-key'];
  if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');
  const out=await writeContractReconciliation(pool,context(r),selected(r),r.body as Record<string,any>,key);
  return reply.code(out.replayed?200:201).send(out);
 });
 for(const [suffix,kind] of [['/queue','queue'],['','list'],['/:id','get'],['/:id/versions','versions']] as const)app.get('/v1/supplements'+suffix,{preHandler:guard},r=>supplementRead(pool,context(r),kind,{...query(r,kind==='queue'?['cursor','limit']:kind==='list'?['claimId','limit','afterId']:kind==='versions'?['limit','afterVersion']:[]),...r.params as object}));
 for(const action of ['create','update'] as const)app.route({method:action==='create'?'POST':'PATCH',url:'/v1/supplements'+(action==='create'?'':'/:id'),preHandler:guard,handler:async(r,reply)=>{
  query(r,[]);const key=r.headers['idempotency-key'],h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');
  const out=await supplementCommand(pool,context(r),action,r.body,key,(r.params as {id?:string}).id,action==='create'?undefined:m?Number(m[1]??m[2]):NaN);return reply.code(action==='create'&&!out.replayed?201:200).send(out.result);
 }});
}
