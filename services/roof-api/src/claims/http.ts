import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {claimCommand,claimRead} from './service.js';
import {registerEstimateSources} from './carrier-estimate.js';
import {registerScopeMatches} from './scope-matches.js';
import {registerVarianceWorksheet} from './variance-worksheet.js';
import {registerWorksheetQuestions} from './worksheet-questions.js';
import {registerCustomerAmendments} from './customer-amendments.js';
import {registerCustomerEditions} from './amendment-editions.js';
import {registerAmendmentPresentations} from './amendment-presentations.js';
import {registerAmendmentDecisions} from './amendment-decisions.js';
import {registerSignedInstruments} from './amendment-instrument-routes.js';
import {registerAuthorityReconciliation} from './amendment-authority-reconciliation.js';
import {registerAuthorityQueue} from './amendment-queue-routes.js';
import {registerClaimHandoff} from './handoff.js';
export function registerClaims(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 registerEstimateSources(app,pool,guard,context);
 registerScopeMatches(app,pool,guard,context);
 registerVarianceWorksheet(app,pool,guard,context);
 registerWorksheetQuestions(app,pool,guard,context);
 registerCustomerAmendments(app,pool,guard,context);
 registerCustomerEditions(app,pool,guard,context);
 registerAmendmentPresentations(app,pool,guard,context);
 registerAmendmentDecisions(app,pool,guard,context);
 registerSignedInstruments(app,pool,guard,context);
 registerAuthorityReconciliation(app,pool,guard,context);
 registerAuthorityQueue(app,pool,guard,context);
 registerClaimHandoff(app,pool,guard,context);
 const query=(r:FastifyRequest,allowed:string[])=>{const q=r.query as Record<string,unknown>;if(Object.keys(q).some(k=>!allowed.includes(k)))throw new ApiError('INVALID_REQUEST',400,'Invalid query fields');return q;};
 for(const [suffix,kind] of [['','list'],['/:id','get'],['/:id/versions','versions']] as const)app.get('/v1/claims'+suffix,{preHandler:guard},r=>claimRead(pool,context(r),kind,{...query(r,kind==='list'?['jobId','limit','afterId']:kind==='versions'?['limit','afterVersion']:[]),...r.params as object}));
 for(const action of ['create','update'] as const)app.route({method:action==='create'?'POST':'PATCH',url:'/v1/claims'+(action==='create'?'':'/:id'),preHandler:guard,handler:async(r,reply)=>{
  query(r,[]);const key=r.headers['idempotency-key'],h=r.headers['if-match'],m=typeof h==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(h):null;if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');
  const out=await claimCommand(pool,context(r),action,r.body,key,(r.params as {id?:string}).id,action==='create'?undefined:m?Number(m[1]??m[2]):NaN);return reply.code(action==='create'&&!out.replayed?201:200).send(out.result);
 }});
}
