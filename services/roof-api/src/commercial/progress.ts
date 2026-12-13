import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {access,current} from './schedule.js';
import {progressSources} from './progress-source.js';
import {eventFrom} from './progress-event.js';
import {acceptedCarry} from './reconciliation.js';
import {prepareRetainageRelease,progressRetainage,releaseLimit} from './progress-retainage.js';

type V=Record<string,any>;
const permissions={prepare:'commercial-schedules:write',submit:'commercial-schedules:submit',accept:'commercial-schedules:review',return:'commercial-schedules:review'};
type Action=keyof typeof permissions;
const states={prepare:'draft',submit:'in_review',accept:'accepted',return:'returned'} as const;
const hash=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const cents=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9][0-9]{0,17})$/.test(v);
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const conflict=(message:string):never=>{throw new ApiError('REVISION_CONFLICT',409,message);};
const corrupt=():never=>{throw new ApiError('PROGRESS_INTEGRITY',503,'Retained commercial application evidence could not be verified');};
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;

async function view(c:PoolClient,ctx:RequestContext,contractId:string){
  const {basis,active,schedule,latest,effective}=await progressSources(c,ctx,contractId);
  const changed=!!effective&&effective.scheduleSha256!==schedule?.sha256;
  const carry=changed?await acceptedCarry(c,contractId,effective!,schedule):null;
  const unmapped=changed&&!carry;
  const blockedReason=!schedule?'An accepted schedule of values is required.':unmapped?'The accepted schedule changed after prior accepted work. Reconciliation is required before further applications.':!active?'This job is archived.':null;
  const lines:V[]=!schedule||unmapped?[]:schedule.lines.map((line:V,i:number)=>{
    const prior=carry?carry.lines[i]:effective?.lines[i];
    if(effective&&(!prior||prior.key!==line.key||prior.scheduledCents!==line.scheduledCents||!cents(prior.toDateCents)||BigInt(prior.toDateCents)>BigInt(line.scheduledCents)))return corrupt();
    const previousCents=prior?.toDateCents??'0';
    const previousStoredCents=prior?.storedCents??'0';
    if(!cents(previousStoredCents)||BigInt(previousStoredCents)>BigInt(previousCents))return corrupt();
    return {...line,previousCents,previousStoredCents,previousInstalledCents:String(BigInt(previousCents)-BigInt(previousStoredCents)),remainingCents:String(BigInt(line.scheduledCents)-BigInt(previousCents))};
  });
  const scheduleSha256=schedule?.sha256??null, scheduleRevision=schedule?.revision??null;
  const basisSha256=proposalHash({contractId,contractSnapshotSha256:basis.contractSnapshotSha256,scheduleSha256,priorAcceptedSha256:effective?.sha256??null,...(carry?{reconciliationSha256:carry.sha256}:{})});
  const stale=!!latest&&latest.scheduleSha256!==scheduleSha256;
  const editable=!blockedReason&&(stale||latest?.state!=='in_review')&&ctx.grants.includes(permissions.prepare);
  const openWork=lines.some(l=>l.remainingCents!=='0'||l.previousStoredCents!=='0');
  const available=blockedReason||!lines.length?0n:releaseLimit(BigInt(effective?.retainage?.totalHeldCents??'0'),openWork);
  return {contractId,basisSha256,reconciliationSha256:carry?.sha256??null,scheduleRevision,scheduleSha256,scheduleThroughDate:schedule?.throughDate??null,revision:latest?.revision??0,latest,effective,lines,blockedReason,
    canPrepare:editable&&openWork,releaseLimitCents:String(available),canPrepareRelease:editable&&available>0n,
    canSubmit:!blockedReason&&!stale&&latest?.state==='draft'&&ctx.grants.includes(permissions.submit),
    canReview:!blockedReason&&!stale&&latest?.state==='in_review'&&latest.preparedBy!==ctx.subject&&latest.actor!==ctx.subject&&ctx.grants.includes(permissions.accept),
    financialEffect:'none'};
}
export function getProgress(pool:Pool,ctx:RequestContext,id:string){
  return withScope(pool,ctx,async c=>view(c,await access(c,ctx),id),'repeatable-read');
}
export function progressHistory(pool:Pool,ctx:RequestContext,id:string,before:number|null,limit:number){
  return withScope(pool,ctx,async c=>{
    await current(c,await access(c,ctx),id);
    const rows=(await c.query('SELECT * FROM roof_ops.commercial_progress_event WHERE contract_id=$1 AND ($2::int IS NULL OR revision<$2) ORDER BY revision DESC LIMIT $3',[id,before,limit+1])).rows;
    const items=rows.slice(0,limit).map(r=>eventFrom(r,id));
    return {items,nextBeforeRevision:rows.length>limit?items.at(-1)!.revision:null};
  },'repeatable-read');
}

function valueLine(base:V,line:V){
  if(!line||typeof line!=='object'||Array.isArray(line)||line.key!==base.key)return invalid('Supply the reviewed work item in schedule order');
  const legacy=Object.hasOwn(line,'currentCents');
  if(legacy&&base.previousStoredCents!=='0')return invalid('Use the stored-material fields to classify work on this line');
  exact(line,legacy?['key','currentCents']:['key','newWorkCents','newStoredCents','storedInstalledCents','storageEvidence',...(Object.hasOwn(line,'installationReference')?['installationReference']:[])]);
  const newWorkCents=legacy?line.currentCents:line.newWorkCents;
  const newStoredCents=legacy?'0':line.newStoredCents,storedInstalledCents=legacy?'0':line.storedInstalledCents;
  if(!cents(newWorkCents)||!cents(newStoredCents)||!cents(storedInstalledCents))return invalid('Work and material amounts must be nonnegative whole cents');
  const transferred=BigInt(storedInstalledCents),current=BigInt(newWorkCents)+BigInt(newStoredCents);
  if(transferred>BigInt(base.previousStoredCents))return invalid('Installation exceeds the previously accepted stored balance');
  if(current>BigInt(base.remainingCents))return invalid('New work and newly stored materials exceed the remaining line value');
  let storageEvidence=null;
  if(newStoredCents!=='0'){
    exact(line.storageEvidence,['reference','location']);
    storageEvidence={reference:estimateText(line.storageEvidence.reference,200,true),location:estimateText(line.storageEvidence.location,200,true)};
  }else if(!legacy&&line.storageEvidence!==null)return invalid('Storage evidence requires newly stored materials');
  const installationReference=transferred?estimateText(line.installationReference,200,true):null;
  if(!transferred&&line.installationReference!=null)return invalid('Installation evidence requires a transfer from storage');
  const toDate=BigInt(base.previousCents)+current;
  const stored=BigInt(base.previousStoredCents)+BigInt(newStoredCents)-transferred;
  return {...base,newWorkCents,newStoredCents,storedInstalledCents,storageEvidence,installationReference,
    currentCents:String(current),toDateCents:String(toDate),remainingCents:String(BigInt(base.scheduledCents)-toDate),
    storedCents:String(stored),installedCents:String(toDate-stored)} as V;
}

function valuation(state:Awaited<ReturnType<typeof view>>,input:V){
  if(!date(input.throughDate)||input.throughDate<state.scheduleThroughDate||(state.effective&&input.throughDate<=state.effective.throughDate))return invalid('Use a valid through date on or after the schedule and later than the last accepted application');
  const release=Object.hasOwn(input,'retainageRelease');
  if(!release&&(!Array.isArray(input.lines)||input.lines.length!==state.lines.length))return invalid('Supply each scheduled work item once, in order');
  const lines=state.lines.map((base,i)=>valueLine(base,release?
    {key:base.key,newWorkCents:'0',newStoredCents:'0',storedInstalledCents:'0',storageEvidence:null}:input.lines[i]));
  const amountKeys=['scheduledCents','previousCents','currentCents','toDateCents','remainingCents','previousStoredCents','previousInstalledCents','newWorkCents','newStoredCents','storedInstalledCents','storedCents','installedCents'];
  const totals=Object.fromEntries(amountKeys.map(k=>[k,String(lines.reduce((sum,l)=>sum+BigInt(l[k]),0n))]));
  if(!release&&totals.currentCents==='0'&&totals.storedInstalledCents==='0')return invalid('Report new work, newly stored materials or an installation from storage');
  // P7AS recorded the cumulative credit on the release evidence alone.
  const credit=state.effective?.retainage?.releasedToDateCents??state.effective?.retainageRelease?.releasedToDateCents??'0';
  const amounts=release
    ?prepareRetainageRelease(totals,state.effective!.retainage,credit,input.retainageRelease)
    :{retainage:progressRetainage(totals,state.effective?.retainage,input,credit),retainageRelease:undefined};
  return {lines,totals,...amounts,throughDate:input.throughDate,applicationNumber:(state.effective?.applicationNumber??0)+1};
}
export function saveProgress(pool:Pool,ctx:RequestContext,id:string,input:V,key:string){
  if(typeof key!=='string'||key!==key.trim()||!key||key.length>180||/[\x00-\x1f\x7f]/.test(key)||!Object.hasOwn(permissions,input?.action))return invalid('A valid action and Idempotency-Key are required');
  const action=input.action as Action;
  const release=action==='prepare'&&Object.hasOwn(input,'retainageRelease');
  const required=['action','expectedRevision','expectedSha256','basisSha256','notes',...(action==='prepare'?['throughDate',release?'retainageRelease':'lines']:[])];
  exact(input,action==='prepare'&&!release?[...required,'retainageRates','acknowledgePriorRetainage']:required,required);
  if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||!hash(input.basisSha256)||(input.expectedRevision===0?input.expectedSha256!==null:!hash(input.expectedSha256)))return invalid('Exact revision and snapshot hashes are required');
  const notes=estimateText(input.notes,1000,true),requestHash=proposalHash({id,input});
  return withScope(pool,ctx,async c=>{
    const now=await access(c,ctx,permissions[action]);
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
    const state=await view(c,now,id),prior=state.latest;
    const replay=(await c.query('SELECT * FROM roof_ops.commercial_progress_event WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
    if(replay){
      if(replay.request_sha256!==requestHash||replay.contract_id!==id)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Key already used for another application command');
      return {event:eventFrom(replay,id),replayed:true};
    }
    if(input.expectedRevision!==state.revision||input.basisSha256!==state.basisSha256||input.expectedSha256!==(prior?.sha256??null))return conflict('Refresh the accepted schedule and application before continuing');
    if((action==='accept'||action==='return')&&prior?.state==='in_review'&&(prior.preparedBy===now.subject||prior.actor===now.subject))throw new ApiError('SEPARATE_REVIEWER_REQUIRED',403,'An independent reviewer is required');
    const canPrepare=release?state.canPrepareRelease:state.canPrepare;
    if(!(action==='prepare'?canPrepare:action==='submit'?state.canSubmit:state.canReview))return conflict(state.blockedReason??'This action is unavailable for the current application');
    const data=action==='prepare'?valuation(state,input):prior!;
    const event={id:randomUUID(),contractId:id,revision:state.revision+1,applicationNumber:data.applicationNumber,action,state:states[action],actor:now.subject,preparedBy:action==='prepare'?now.subject:prior!.preparedBy,
      scheduleRevision:state.scheduleRevision,scheduleSha256:state.scheduleSha256,priorAcceptedSha256:state.effective?.sha256??null,reconciliationSha256:state.reconciliationSha256,throughDate:data.throughDate,lines:data.lines,totals:data.totals,...(data.retainage?{retainage:data.retainage}:{}),...(data.retainageRelease?{retainageRelease:data.retainageRelease}:{}),notes,createdAt:new Date().toISOString()};
    const previousSha256=prior?.sha256??null,sha256=proposalHash({previousSha256,event});
    await c.query('INSERT INTO roof_ops.commercial_progress_event(tenant_id,entity_id,contract_id,schedule_revision,schedule_sha256,revision,previous_revision,previous_sha256,id,actor,action,request_key,request_sha256,event,event_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
      [now.tenantId,now.entityId,id,state.scheduleRevision,state.scheduleSha256,event.revision,prior?.revision??null,previousSha256,event.id,now.subject,action,key,requestHash,event,sha256]);
    return {event:{...event,sha256},replayed:false};
  });
}
