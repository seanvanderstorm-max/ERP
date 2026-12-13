import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {collectionObservationCommand,collectionObservationRead} from './service.js';
import {uuidPattern} from '../auth/context.js';
import {deliverClaimExport} from './claim-export.js';
import {registerHeldChecks} from './held-checks.js';
import {registerMortgageCases} from './mortgage-case-routes.js';
import {registerDepreciationFile} from './depreciation-routes.js';
import {registerCollectionApplications} from './collection-application-routes.js';
import {registerCollectionDisputes} from './collection-dispute-routes.js';
import {registerCollectionPromises} from './collection-promise-routes.js';
import {registerCollectionQueue} from './collection-followup-queue.js';
import {registerControllerExceptions} from './collection-controller-exceptions.js';
import {registerCollectionsHandoff} from './collections-handoff.js';

/** Claim observation routes; guard must enforce the application's auth/CSRF contract. */
export function registerClaimCollections(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 registerHeldChecks(app,pool,guard,context);
 registerMortgageCases(app,pool,guard,context);
 registerDepreciationFile(app,pool,guard,context);
 registerCollectionApplications(app,pool,guard,context);
 registerCollectionDisputes(app,pool,guard,context);
 registerCollectionPromises(app,pool,guard,context);
 registerCollectionQueue(app,pool,guard,context);
 registerControllerExceptions(app,pool,guard,context);
 registerCollectionsHandoff(app,pool,guard,context);
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 const empty={type:'object',additionalProperties:false};
 app.post('/v1/claims/:id/collection-observation-export',{preHandler:guard,schema:{
  querystring:empty,body:empty,params:{type:'object',required:['id'],properties:{id:{type:'string',pattern:uuidPattern.source}}}
 }},async(r,reply)=>{
  const {id}=r.params as {id:string};
  await deliverClaimExport(pool,context(r),id.toLowerCase(),async()=>{await guard(r);return context(r);},reply);
 });
 for(const [suffix,kind] of [['','list'],['/:id','get'],['/:id/versions','versions']] as const)app.get('/v1/claim-collection-observations'+suffix,{preHandler:guard},r=>collectionObservationRead(pool,context(r),kind,{...query(r,kind==='list'?['claimId','limit','afterId']:kind==='versions'?['limit','afterVersion']:[]),...r.params as object}));
 for(const action of ['create','update'] as const)app.route({method:action==='create'?'POST':'PATCH',url:'/v1/claim-collection-observations'+(action==='create'?'':'/:id'),preHandler:guard,handler:async(r,reply)=>{
  query(r,[]);const key=r.headers['idempotency-key'],h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;
  if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');
  const out=await collectionObservationCommand(pool,context(r),action,r.body,key,(r.params as {id?:string}).id,action==='create'?undefined:m?Number(m[1]??m[2]):NaN);
  return reply.code(action==='create'&&!out.replayed?201:200).send(out.result);
 }});
}
