import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {collectionCaseAccess,collectionWrite} from './case-access.js';
import {collectionJobAccess} from './collection-job-journal.js';
import {applicationCapacity,applicationCounterparts,externalInUse} from './collection-application-capacity.js';
import {checkExternalVerification,externalCandidate,externalHistory,externalInput,externalPage,externalTable,externalTransition} from './collection-external-applications.js';
import {nativeApplicationRows} from './collection-native-applications.js';
import {fileConflict,fileCorrupt} from './depreciation-errors.js';

export function requireAccountingSources(now:RequestContext,branch:string){
  requireGrant(now,'cash:read',branch);requireGrant(now,'billing:read',branch);
}
const notFound=():never=>{throw new ApiError('NOT_FOUND',404,'This source observation was not found on the selected job.');};
async function onJob(c:PoolClient,job:V,sourceId:string){
  if(!(await c.query('SELECT 1 FROM '+externalTable+' WHERE source_id=$1 AND job_id=$2 AND revision=1',[sourceId,job.id])).rowCount)return notFound();
  const state=await externalHistory(c,sourceId);if(!state.item||state.item.jobId!==job.id||state.item.customerId!==job.customerId||state.item.branchId!==job.branchId)return fileCorrupt();
  return {...state,item:state.item};
}
async function rights(c:PoolClient,item:V,now:RequestContext,writable:boolean){
  return {...item,canReview:writable&&item.status==='awaiting_review'&&item.record.actor!==now.subject&&(item.record.evidence.kind!=='job_document'||now.grants.includes('documents:read')),
    canVoid:writable&&item.status==='verified'&&!await externalInUse(c,item.sourceId)};
}
function pageSize(v:unknown){
  if(v===undefined)return 25;
  if(typeof v!=='string'||!/^[1-9]\d{0,2}$/.test(v)||Number(v)>100)return bad('Choose up to 100 applications per page.');return Number(v);
}
function cursor(kind:string,value:unknown):{applicationId:string;invoiceId:string}|null{
  if(value===undefined)return null;
  if(typeof value!=='string'||value.length>250||!/^[a-zA-Z0-9_-]+$/.test(value))return bad('Use a valid application cursor.');
  try{
    const parts=Buffer.from(value,'base64url').toString('utf8').split('|'),[k,a,i]=parts;
    if(parts.length!==3||k!==kind||!a||!i||kind==='external'&&a!==i)return bad('Use a cursor for the selected source register.');return {applicationId:id(a),invoiceId:id(i)};
  }catch{return bad('Use a valid application cursor.');}
}
export function registerCollectionApplications(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  for(const parent of ['claims','jobs'] as const)registerApplicationRegister(app,pool,guard,context,parent);
}
function registerApplicationRegister(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext,parent:'claims'|'jobs'){
  const P='/v1/'+parent+'/:id/collection-applications',opts={preHandler:guard},access=parent==='claims'?collectionCaseAccess:collectionJobAccess;
  for(const detail of [false,true])app.get(P+'/external'+(detail?'/:sourceId':''),opts,async(request,reply)=>{
    const params=request.params as V,claim=id(params.id),q=request.query as V;exact(q,detail?[]:['afterId','limit'],[]);
    const sourceId=detail?id(params.sourceId):null,after=q.afterId===undefined?null:id(q.afterId),limit=pageSize(q.limit),ctx=context(request);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await access(c,ctx,claim);requireAccountingSources(now,job.branchId);
      const writable=job.state!=='archived'&&now.grants.includes(collectionWrite);
      if(sourceId){const state=await onJob(c,job,sourceId);return {item:await rights(c,state.item,now,writable),events:state.events};}
      const page=await externalPage(c,job.id,after,limit+1),items:V[]=[];for(const s of page.slice(0,limit))items.push(await rights(c,s,now,writable));
      return {items,nextAfterId:page.length>limit?items.at(-1)!.sourceId:null,canRecord:writable};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.get(P+'/candidates',opts,async(request,reply)=>{
    const claim=id((request.params as V).id),q=request.query as V;exact(q,['kind','role','limit','after'],['kind']);
    if(!['roofus','external'].includes(q.kind)||q.role!==undefined&&!['carrier','homeowner','other'].includes(q.role))return bad('Choose a supported source register and payer role.');
    const role=q.role??'carrier',limit=pageSize(q.limit),after=cursor(q.kind,q.after),ctx=context(request);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await access(c,ctx,claim);requireAccountingSources(now,job.branchId);
      const rows=q.kind==='roofus'?await nativeApplicationRows(c,job,after,limit+1,role):(await externalPage(c,job.id,after?.applicationId??null,limit+1,role)).map(externalCandidate);
      const page=rows.slice(0,limit),mirrors=await applicationCounterparts(c,job,q.kind,page);
      const items:V[]=[];for(const candidate of page){
        const cap=await applicationCapacity(c,job,candidate,undefined,mirrors);items.push({...candidate,matchedCents:cap.matchedCents,availableCents:cap.availableCents,
          ...(cap.ambiguous?{availabilityIssue:'Conflicting receipt or application identities require reconciliation.'}:{})});
      }
      const last=items.at(-1)?.source;return {items,nextCursor:rows.length>limit?Buffer.from([q.kind,last.applicationId??last.sourceId,last.invoiceId??last.sourceId].join('|')).toString('base64url'):null};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const record of [true,false])app.post(P+'/external'+(record?'':'/:sourceId'),opts,async(request,reply)=>{
    exact(request.query as V,[]);const params=request.params as V,claim=id(params.id),sourceId=record?null:id(params.sourceId),ctx=context(request),key=requestKey(request);
    const cmd=externalInput(request.body as V,record);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await access(c,ctx,claim,true);requireAccountingSources(now,job.branchId);
      const digest=proposalHash({jobId:job.id,sourceId,...cmd}),dup=(await c.query('SELECT * FROM '+externalTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(dup){
        if(dup.job_id!==job.id||dup.request_sha256!==digest)return fileConflict('This key belongs to a different external accounting observation.');
        const replay=(await onJob(c,job,dup.source_id)).events.find(v=>v.id===dup.id);if(!replay)return fileCorrupt();return {event:replay,replayed:true};
      }
      if(job.state==='archived')return fileConflict('Archived jobs cannot accept new accounting observations.');
      const state=sourceId?await onJob(c,job,sourceId):null,prior=state?.item;
      if(prior&&(cmd.expectedRevision!==prior.revision||cmd.expectedSha256!==prior.sha256))return fileConflict('The source observation changed. Review its current edition.');
      const evidence=record?cmd.evidence:prior?.record.evidence;
      if(evidence?.kind==='job_document'&&(record||cmd.action==='verify')){requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,job.id,evidence,record);}
      const eventId=randomUUID(),{action,...fields}=cmd,data=record?fields:{reason:cmd.reason};
      const e={id:eventId,sourceId:sourceId??eventId,jobId:job.id,customerId:job.customerId,branchId:job.branchId,revision:(prior?.revision??0)+1,previousSha256:prior?.sha256??null,
        actor:now.subject,action,createdAt:new Date().toISOString(),data,financialEffect:'none'},hash=proposalHash(e),entry={...e,sha256:hash};
      externalTransition(entry,prior??null);
      if(cmd.action==='verify')await checkExternalVerification(c,prior!);
      if(cmd.action==='void'&&await externalInUse(c,prior!.sourceId))return fileConflict('Correct its active collection matches before voiding the external source.');
      await c.query('INSERT INTO '+externalTable+'(tenant_id,entity_id,job_id,customer_id,branch_id,source_id,id,revision,previous_revision,previous_sha256,actor,action,document_version_id,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',
        [now.tenantId,now.entityId,job.id,job.customerId,job.branchId,e.sourceId,e.id,e.revision,prior?.revision??null,e.previousSha256,now.subject,e.action,data.evidence?.versionId??null,e,hash,key,digest]);
      return {event:entry,replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
