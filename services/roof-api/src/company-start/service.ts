import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {collectionMember} from '../claim-collections/collection-job-journal.js';
import {id,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {ApiError} from '../domain/errors.js';
import {packetStatus,exportPilot,sealPilot} from './pilot-packet.js';
import {pilotCommand,pilotHistory,pilotSummary} from './pilot-decisions.js';
import {weeklyExceptions} from './weekly-exceptions.js';
import {supplierJobTrace} from './supplier-trace.js';
import {jobSalesTrace} from './job-sales-trace.js';
import {startDuplicates} from './duplicates.js';
import {firstCrewWeek} from './crew-week.js';
import {branchDate,latestStart,recordStart} from './journal.js';
import {productionAccess} from '../production/service.js';
import {purchasingAccess} from '../purchasing/service.js';
import {fieldAccess} from '../field/service.js';
import type {DocumentOptions} from '../documents/service.js';
import {scannerQualification} from '../documents/service.js';
import {pilotAuthorizationSummary,recordPilotAuthorization} from './pilot-authorization.js';
export function permitted(now:RequestContext,read:(n:RequestContext)=>void,write?:string){
 try{read(now);if(write)requireGrant(now,write);return true;}catch(e){if(e instanceof ApiError&&e.status===403)return false;throw e;}
}
export async function startBranch(c:PoolClient,ctx:RequestContext,branchId:string,write=false){
 const now=await collectionMember(c,ctx,['jobs:read'],write);requireGrant(now,'jobs:read',id(branchId));
 const branch=(await c.query('SELECT id,name FROM roof_ops.branch WHERE id=$1 AND disabled_at IS NULL',[branchId])).rows[0];
 if(!branch)throw new ApiError('NOT_FOUND',404,'Active branch not found.');return {now,branch};
}
export async function companyStart(pool:Pool,ctx:RequestContext,branchId:string){
 return withScope(pool,ctx,async c=>{const {now,branch}=await startBranch(c,ctx,branchId),tasks:V[]=[];
 async function add(key:string,page:string,label:string,predicate:string){
   const r=await c.query('SELECT EXISTS(SELECT 1 FROM roof_ops.'+predicate+') AS done',[branch.id]);tasks.push({key,page,label,done:r.rows[0].done});
 }
 if(now.grants.includes('jobs:create'))await add('job','Jobs','Create the first job',"job WHERE branch_id=$1 AND state<>'archived'");
 if(permitted(now,productionAccess,'production:write'))await add('crew','Production','Set up the first active crew',"production_record WHERE branch_id=$1 AND kind='crew' AND state='active'");
 if(permitted(now,purchasingAccess,'purchasing:manage-vendors'))await add('vendor','Purchasing','Add the first active supplier',"purchase_record WHERE branch_id=$1 AND kind='vendor' AND state='active'");
 if(permitted(now,fieldAccess,'field:write'))await add('field','Field records','Record the first daily field report',"field_record WHERE branch_id=$1 AND state<>'voided'");
 return {branch,tasks,clock:await latestStart(c,branch.id,'branch_clock'),financialEffect:'none'};
 },true);
}
export function registerCompanyStart(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext,documents:DocumentOptions={}){
 app.get('/v1/company-start/:branchId/pilot-packets',{preHandler:guard},async(req,reply)=>{exact(req.query as V,[]);return reply.header('Cache-Control','private, no-store').send(await packetStatus(pool,context(req),id((req.params as V).branchId)));});
 app.post('/v1/company-start/:branchId/pilot-packets',{preHandler:guard},async(req,reply)=>reply.header('Cache-Control','private, no-store').send(await sealPilot(pool,context(req),id((req.params as V).branchId),req.body as V)));
 app.get('/v1/company-start/:branchId/pilot-packets/:revision',{preHandler:guard},async(req,reply)=>{const p=req.params as V;exact(req.query as V,[]);return reply.header('Cache-Control','private, no-store').send(await exportPilot(pool,context(req),id(p.branchId),Number(p.revision)));});
 app.get('/v1/company-start/:branchId/pilot',{preHandler:guard},async(req,reply)=>{exact(req.query as V,[]);return reply.header('Cache-Control','private, no-store').send(await pilotSummary(pool,context(req),id((req.params as V).branchId)));});
 app.get('/v1/company-start/:branchId/pilot/history',{preHandler:guard},async(req,reply)=>{const q=req.query as V;exact(q,['area','beforeRevision'],['area']);if(typeof q.area!=='string'||q.beforeRevision!==undefined&&typeof q.beforeRevision!=='string')throw new ApiError('INVALID_REQUEST',400,'Choose a valid pilot history scope.');return reply.header('Cache-Control','private, no-store').send(await pilotHistory(pool,context(req),id((req.params as V).branchId),q.area,q.beforeRevision));});
 app.get('/v1/company-start/:branchId/pilot-authorization',{preHandler:guard},async(req,reply)=>{exact(req.query as V,[]);return reply.header('Cache-Control','private, no-store').send(await pilotAuthorizationSummary(pool,context(req),id((req.params as V).branchId),await scannerQualification(documents,'fresh')));});
 app.post('/v1/company-start/:branchId/pilot-authorization',{preHandler:guard},async(req,reply)=>reply.header('Cache-Control','private, no-store').send(await recordPilotAuthorization(pool,context(req),id((req.params as V).branchId),req.body as V,await scannerQualification(documents,'fresh'))));
 app.post('/v1/company-start/:branchId/pilot',{preHandler:guard},async(req,reply)=>reply.header('Cache-Control','private, no-store').send(await pilotCommand(pool,context(req),id((req.params as V).branchId),req.body as V,await scannerQualification(documents,'fresh'))));
 app.get('/v1/company-start/:branchId/exceptions',{preHandler:guard},async(req,reply)=>{exact(req.query as V,[]);return reply.header('Cache-Control','private, no-store').send(await weeklyExceptions(pool,context(req),id((req.params as V).branchId)));});
 app.get('/v1/jobs/:jobId/supplier-trace',{preHandler:guard},async(req,reply)=>{exact(req.query as V,[]);return reply.header('Cache-Control','private, no-store').send(await supplierJobTrace(pool,context(req),id((req.params as V).jobId)));});
 app.get('/v1/jobs/:jobId/sales-trace',{preHandler:guard},async(req,reply)=>{exact(req.query as V,[]);return reply.header('Cache-Control','private, no-store').send(await jobSalesTrace(pool,context(req),id((req.params as V).jobId)));});
 app.get('/v1/company-start/:branchId/duplicates',{preHandler:guard},async(req,reply)=>reply.header('Cache-Control','private, no-store').send(await startDuplicates(pool,context(req),id((req.params as V).branchId),req.query as V)));
 app.get('/v1/company-start/:branchId/crew-week',{preHandler:guard},async(req,reply)=>{const q=req.query as V;exact(q,['week']);return reply.header('Cache-Control','private, no-store').send(await firstCrewWeek(pool,context(req),id((req.params as V).branchId),q.week));});
 app.post('/v1/company-start/:branchId/clock',{preHandler:guard},async(req,reply)=>{const branchId=id((req.params as V).branchId),p=req.body as V;exact(p,['zone','instant','businessDate','revision','requestId']);const day=branchDate(p.zone,p.instant);if(day!==p.businessDate)throw new ApiError('INVALID_REQUEST',400,'Confirm the previewed branch date.');
 const event=await withScope(pool,context(req),async c=>{const {now}=await startBranch(c,context(req),branchId,true);for(const g of ['finance:write','finance:entity'])requireGrant(now,g,branchId);
 return recordStart(c,now,branchId,'branch_clock',p.revision,p.requestId,{zone:p.zone,instant:p.instant,businessDate:day});});return reply.header('Cache-Control','private, no-store').send(event);});
 app.get('/v1/company-start/:branchId',{preHandler:guard},async(req,reply)=>{exact(req.query as V,[]);return reply.header('Cache-Control','private, no-store').send(await companyStart(pool,context(req),id((req.params as V).branchId)));});
}
