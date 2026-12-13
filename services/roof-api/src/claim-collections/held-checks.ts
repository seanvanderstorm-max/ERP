import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {claimJob,claimMember,claimRetained,scopedClaim} from '../claims/service.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {mapRow} from '../records/repository.js';
import {instrumentStatusMap} from './mortgage-case.js';
import {registerHeldReturns} from './held-check-returns.js';
import {instrumentView} from './mortgage-instruments.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {checklistZone} from './mortgage-checklist.js';

type V=Record<string,any>;
const table='roof_ops.claim_held_check_event';
const readGrant='claim-collections:read',writeGrant='claim-collections:write';
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const conflict=(message:string):never=>{throw new ApiError('REVISION_CONFLICT',409,message);};
const corrupt=():never=>{throw new ApiError('HELD_CHECK_INTEGRITY',503,'The held check evidence could not be verified.');};
const none=():never=>{throw new ApiError('NOT_FOUND',404,'Check not found on this claim.');};
const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function uuid(v:unknown){if(typeof v!=='string'||!uuidPattern.test(v))return invalid('A valid record ID is required.');return v.toLowerCase();}
function text(v:unknown,max:number){
  if(typeof v!=='string'||!v.trim()||v.length>max||/[\x00-\x1f\x7f]/.test(v))return invalid('Enter the holder, reference and source as short text.');
  return v.trim();
}
function reference(v:unknown){return text(text(v,100).normalize('NFKC').toUpperCase().replace(/\s+/g,' '),100);}
function date(v:unknown){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'0001-01-01'||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||
    new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v||v>new Date().toISOString().slice(0,10))return invalid('Use a valid source date through today.');
  return v;
}
function cents(v:unknown){if(typeof v!=='string'||!/^[1-9]\d{0,14}$/.test(v))return invalid('Enter a positive amount in whole cents.');return v;}
function parse(p:V,release:boolean):V {
  const required=release?['claimSha256','expectedRevision','expectedSha256','releaseReference','sourceReference','releaseDate','amountCents']:
    ['claimSha256','kind','checkReference','holder','sourceReference','checkDate','faceCents'];
  exact(p,release?[...required,'learnedDate']:required,required);
  if(!sha(p.claimSha256))return invalid('Use the current claim checksum.');
  if(release){
    if(!Number.isSafeInteger(p.expectedRevision)||p.expectedRevision<1||p.expectedRevision>=2147483647||!sha(p.expectedSha256))return invalid('Use the current check revision.');
    return {claimSha256:p.claimSha256,expectedRevision:p.expectedRevision,expectedSha256:p.expectedSha256,releaseReference:reference(p.releaseReference),
      sourceReference:text(p.sourceReference,200),releaseDate:date(p.releaseDate),amountCents:cents(p.amountCents),
      ...(p.learnedDate===undefined?{}:{learnedDate:date(p.learnedDate)})};
  }
  if(!['joint_check','mortgage_held'].includes(p.kind))return invalid('Choose a mortgage-held or joint check.');
  return {claimSha256:p.claimSha256,kind:p.kind,checkReference:reference(p.checkReference),holder:text(p.holder,200),
    sourceReference:text(p.sourceReference,200),checkDate:date(p.checkDate),faceCents:cents(p.faceCents)};
}
function facts(p:V,prior:V|null){
  const source=prior??{...p,checkSourceReference:p.sourceReference};
  const {kind,checkReference,holder,checkSourceReference,checkDate,faceCents}=source;
  const released=prior?BigInt(prior.releasedCents)+BigInt(p.amountCents):0n,remaining=BigInt(faceCents)-released;
  if(remaining<0n)return conflict('The release exceeds the amount still held.');
  return {kind,checkReference,holder,checkSourceReference,checkDate,faceCents,releasedCents:String(released),remainingCents:String(remaining),
    status:remaining===0n?'fully_released':released===0n?'held':'partially_released',
    release:prior?{releaseReference:p.releaseReference,sourceReference:p.sourceReference,releaseDate:p.releaseDate,amountCents:p.amountCents,
      ...(p.learnedDate===undefined?{}:{learnedDate:p.learnedDate})}:null};
}
const select=`SELECT e.*,p.event AS prior_event,p.event_sha256 AS prior_sha,v.snapshot AS claim_snapshot,v.snapshot_sha256 AS claim_sha,v.record_id AS pinned_claim
  FROM ${table} e JOIN roof_ops.insurance_claim_version v ON (v.tenant_id,v.entity_id,v.id)=(e.tenant_id,e.entity_id,e.claim_version_id)
  LEFT JOIN ${table} p ON (p.tenant_id,p.entity_id,p.claim_id,p.check_id,p.revision)=(e.tenant_id,e.entity_id,e.claim_id,e.check_id,e.previous_revision)`;
const requestHash=(id:string,checkId:string|null,p:V)=>proposalHash({claimId:id,checkId,...p});
function eventFrom(row:V):V {
  const e=row.event,prior=row.prior_event,s=row.claim_snapshot;
  if(proposalHash(e)!==row.event_sha256||e.id!==row.id||e.claimId!==row.claim_id||e.jobId!==row.job_id||e.branchId!==row.branch_id||
    e.checkId!==row.check_id||e.checkReference!==row.check_reference||e.actor!==row.actor||e.revision!==row.revision||
    e.previousSha256!==row.previous_sha256||e.previousSha256!==row.prior_sha||e.claimVersionId!==row.claim_version_id||
    row.pinned_claim!==e.claimId||proposalHash(s)!==row.claim_sha||e.claimSha256!==row.claim_sha||s.id!==e.claimId||s.jobId!==e.jobId||s.branchId!==e.branchId||
    e.action!==(prior?'release':'register')||(e.release?.releaseReference??null)!==row.release_reference||
    (prior&&(proposalHash(prior)!==row.prior_sha||prior.revision!==e.revision-1||prior.checkId!==e.checkId)))return corrupt();
  try{
    const data=prior?{claimSha256:e.claimSha256,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...e.release}:
      {claimSha256:e.claimSha256,kind:e.kind,checkReference:e.checkReference,holder:e.holder,sourceReference:e.checkSourceReference,checkDate:e.checkDate,faceCents:e.faceCents};
    const p=parse(data,Boolean(prior)),computed=facts(p,prior);
    for(const [k,v] of Object.entries(computed))if(proposalHash(v)!==proposalHash(e[k]))return corrupt();
    if((prior?p.releaseDate<e.checkDate||p.releaseDate<s.data.lossDate:p.checkDate<s.data.lossDate)||
      (p.learnedDate!==undefined&&(p.learnedDate<p.releaseDate||p.learnedDate>calendarDay(e.createdAt,checklistZone)))||
      requestHash(e.claimId,prior?e.checkId:null,p)!==row.request_sha256)return corrupt();
  }catch{return corrupt();}
  return {...e,sha256:row.event_sha256};
}
export async function heldCheckAt(c:PoolClient,id:string,checkId:string,revision?:number){
  const row=(await c.query(select+' WHERE e.claim_id=$1 AND e.check_id=$2 AND ($3::int IS NULL OR e.revision=$3) ORDER BY e.revision DESC LIMIT 1',[id,checkId,revision??null])).rows[0];
  return row?eventFrom(row):none();
}
export async function heldReleasePage(c:PoolClient,claimId:string,checkId:string,before:number|null,limit:number){
  const {rows}=await c.query(select+' WHERE e.claim_id=$1 AND e.check_id=$2 AND e.revision>1 AND ($3::int IS NULL OR e.revision<$3) ORDER BY e.revision DESC LIMIT $4',
    [claimId,checkId,before,limit]);return rows.map(eventFrom);
}
export async function heldCheckManifest(c:PoolClient,ctx:RequestContext,claimId?:string){
  const scope=' WHERE e.branch_id=ANY($1::uuid[])'+(claimId?' AND e.claim_id=$2':'');
  const {rows}=await c.query(select+scope+' ORDER BY e.claim_id,e.check_id,e.revision',claimId?[ctx.branchIds,claimId]:[ctx.branchIds]);
  const checkedClaims=new Map<string,V>(),heads=new Map<string,V>();
  const items=[];
  for(const row of rows){
      const e=eventFrom(row),prev=heads.get(e.checkId);
      if(e.revision!==(prev?.revision??0)+1||e.previousSha256!==(prev?.sha256??null))return corrupt();
      if(!checkedClaims.has(e.claimId)){
        const raw=(await c.query('SELECT * FROM roof_ops.insurance_claim WHERE id=$1',[e.claimId])).rows[0];if(!raw)return corrupt();
        const claim=mapRow(raw) as V,job=await claimJob(c,ctx,claim.jobId,readGrant,false,true);await claimRetained(c,claim);
        if(claim.branchId!==job.branchId||['branchId','customerId','propertyId'].some(k=>claim.source?.[k]!==job[k]))return corrupt();
        checkedClaims.set(e.claimId,claim);
      }
      const claim=checkedClaims.get(e.claimId)!;if(e.branchId!==claim.branchId||e.jobId!==claim.jobId)return corrupt();
      heads.set(e.checkId,e);items.push({event:e,requestKey:row.request_key,requestSha256:row.request_sha256});
  }
  return items;
}
export function registerHeldChecks(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  registerHeldReturns(app,pool,guard,context);
  const path='/v1/claims/:id/held-checks',opts={preHandler:guard};
  for(const suffix of ['','/:checkId','/:checkId/history'])app.get(path+suffix,opts,async(request,reply)=>{
    const params=request.params as V,id=uuid(params.id),checkId=suffix?uuid(params.checkId):null,ctx=context(request),q=request.query as V;
    const history=suffix.endsWith('/history'),allowed=history?['beforeRevision']:checkId?[]:['afterId','limit'];
    if(Object.keys(q).some(k=>!allowed.includes(k)))return invalid('Unknown check register query field.');
    const after=q.afterId===undefined?null:uuid(q.afterId);
    if(q.limit!==undefined&&(typeof q.limit!=='string'||!/^[1-9]\d{0,2}$/.test(q.limit)||Number(q.limit)>100))return invalid('Choose a page size from 1 to 100.');
    if(q.beforeRevision!==undefined&&(typeof q.beforeRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.beforeRevision)||Number(q.beforeRevision)>2147483647))return invalid('Invalid history cursor.');
    const result=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,readGrant,false),{r}=await scopedClaim(c,now,id,readGrant,false),source=await claimRetained(c,r);
      if(checkId){
        const current=await heldCheckAt(c,id,checkId);
        if(!history){const statuses=await instrumentStatusMap(c,id,[current]);return {claimId:id,claimSha256:source.snapshot_sha256,latest:current,
          instrumentStatus:statuses[current.checkId]??instrumentView(null,current),financialEffect:'none'};}
        const {rows}=await c.query(select+' WHERE e.claim_id=$1 AND e.check_id=$2 AND ($3::int IS NULL OR e.revision<$3) ORDER BY e.revision DESC LIMIT 26',[id,checkId,q.beforeRevision??null]);
        const items=rows.slice(0,25).map(eventFrom);
        return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null};
      }
      const limit=Number(q.limit??25);
      const {rows}=await c.query(select+` WHERE e.id IN (SELECT DISTINCT ON (check_id) id FROM ${table}
        WHERE claim_id=$1 AND ($2::uuid IS NULL OR check_id>$2) ORDER BY check_id,revision DESC LIMIT $3) ORDER BY e.check_id`,[id,after,limit+1]);
      const items=rows.slice(0,limit).map(eventFrom);
      const instrumentStatuses=await instrumentStatusMap(c,id,items);
      return {claimId:id,claimSha256:source.snapshot_sha256,items,nextCursor:rows.length>limit?items.at(-1)!.checkId:null,financialEffect:'none',
        ...(Object.keys(instrumentStatuses).length?{instrumentStatuses}:{})};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const release of [false,true])app.post(path+(release?'/:checkId/releases':''),opts,async(request,reply)=>{
    const params=request.params as V,id=uuid(params.id),checkId=release?uuid(params.checkId):null,ctx=context(request),key=request.headers['idempotency-key'];
    if(Object.keys(request.query as V).length||typeof key!=='string'||!/^[\x21-\x7e]{1,180}$/.test(key))return invalid('A valid Idempotency-Key is required.');
    const data=parse(request.body as V,release),digest=requestHash(id,checkId,data);
    const result=await withScope(pool,ctx,async c=>{
      const now=await claimMember(c,ctx,writeGrant);requireGrant(now,readGrant);
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',now.tenantId,now.entityId])]);
      const {r,job}=await scopedClaim(c,now,id,writeGrant);requireGrant(now,readGrant,r.branchId);
      const source=await claimRetained(c,r);
      const duplicate=(await c.query(select+' WHERE e.actor=$1 AND e.request_key=$2',[now.subject,key])).rows[0];
      if(duplicate){
        if(duplicate.claim_id!==id||duplicate.request_sha256!==digest)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key belongs to another request.');
        return {event:eventFrom(duplicate),replayed:true};
      }
      if(job.state==='archived')throw new ApiError('JOB_ARCHIVED',409,'Archived jobs cannot accept check activity.');
      if(data.claimSha256!==source.snapshot_sha256)return conflict('The claim changed. Refresh before saving.');
      const prior=checkId?await heldCheckAt(c,id,checkId):null;
      if(prior){
        if(prior.revision!==data.expectedRevision||prior.sha256!==data.expectedSha256)return conflict('The held check changed. Refresh before saving.');
        if((await c.query(`SELECT 1 FROM ${table} WHERE claim_id=$1 AND check_id=$2 AND release_reference=$3`,[id,checkId,data.releaseReference])).rowCount)
          return conflict('This release reference is already recorded for this check.');
        if(data.releaseDate<prior.checkDate||data.releaseDate<r.data.lossDate)return invalid('The release date must be on or after the check and loss dates.');
        const status=(await instrumentStatusMap(c,id,[prior]))[prior.checkId];
        if(status?.stop||status?.returnedCheck){
          if(status.stop&&data.releaseDate>=status.stop.stopDate)return conflict('The instrument was stopped. Only a release documented strictly before the stop date can be recorded.');
          if(status.returnedCheck&&data.releaseDate>=status.returnedCheck.returnDate)return conflict('This check was returned. Use a release documented strictly before its return.');
          if(!data.learnedDate)return invalid('Record when staff learned of this earlier documented release.');
          if(data.learnedDate<data.releaseDate||data.learnedDate>calendarDay(new Date().toISOString(),checklistZone))return invalid('Use the actual date staff learned of the release, from release day through today.');
        }else if(data.learnedDate!==undefined)return invalid('A late release requires a recorded stop or return on this instrument.');
      }else {
        if(data.checkDate<r.data.lossDate)return invalid('The check date must be on or after the claim loss date.');
        if((await c.query(`SELECT 1 FROM ${table} WHERE claim_id=$1 AND check_reference=$2 AND revision=1`,[id,data.checkReference])).rowCount)
          return conflict('This check reference is already registered on the claim.');
      }
      const eventId=randomUUID(),e={id:eventId,checkId:checkId??eventId,claimId:id,jobId:r.jobId,branchId:r.branchId,claimVersionId:source.id,claimSha256:source.snapshot_sha256,
        revision:(prior?.revision??0)+1,previousSha256:prior?.sha256??null,action:release?'release':'register',...facts(data,prior),actor:now.subject,createdAt:new Date().toISOString()};
      const hash=proposalHash(e);
      await c.query(`INSERT INTO ${table}(tenant_id,entity_id,claim_id,job_id,branch_id,check_id,id,revision,actor,previous_revision,previous_sha256,claim_version_id,
        check_reference,release_reference,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [now.tenantId,now.entityId,id,e.jobId,e.branchId,e.checkId,e.id,e.revision,e.actor,prior?.revision??null,e.previousSha256,source.id,
          e.checkReference,e.release?.releaseReference??null,e,hash,key,digest]);
      return {event:{...e,sha256:hash},replayed:false};
    });
    return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
