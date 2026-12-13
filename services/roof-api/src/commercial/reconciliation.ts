import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {access,current,decoded as scheduleEvent} from './schedule.js';
import {progressSources} from './progress-source.js';

type V=Record<string,any>;
type Source={key:string;description:string;acceptedCents:string;storedCents:string;installedCents:string};
type Target={key:string;description:string;scheduledCents:string};
type Mapping={fromKey:string;toKey:string;amountCents:string;storedCents?:string};
const rights={prepare:'commercial-schedules:write',submit:'commercial-schedules:submit',accept:'commercial-schedules:review',return:'commercial-schedules:review'};
type Action=keyof typeof rights;
const states={prepare:'draft',submit:'in_review',accept:'accepted',return:'returned'} as const;
const fail=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const corrupt=():never=>{throw new ApiError('RECONCILIATION_INTEGRITY',503,'Retained work reconciliation could not be verified');};
const conflict=():never=>{throw new ApiError('REVISION_CONFLICT',409,'Refresh the schedule, prior work and reconciliation before continuing');};
const hash=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const cents=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9]\d{0,17})$/.test(v);

function allocate(source:Source[],target:Target[],mappings:unknown){
  if(!Array.isArray(mappings)||!mappings.length||mappings.length>source.length*target.length)return fail('Map each accepted amount to the revised schedule');
  const balances=(lines:{key:string}[])=>new Map(lines.map(l=>[l.key,{gross:0n,stored:0n}]));
  const sent=balances(source),received=balances(target),seen=new Set<string>();
  for(const m of mappings){
    exact(m,['fromKey','toKey','amountCents','storedCents'],['fromKey','toKey','amountCents']);
    const from=sent.get(m.fromKey),to=received.get(m.toKey);
    const storage=Object.hasOwn(m,'storedCents')?m.storedCents:'0';
    if(!from||!to||!cents(m.amountCents)||m.amountCents==='0'||!cents(storage))return fail('Choose existing work items and enter valid installed and stored amounts for each transfer');
    const gross=BigInt(m.amountCents),stored=BigInt(storage);
    if(stored>gross)return fail('The stored portion cannot exceed the total transferred between two work items');
    const pair=JSON.stringify([m.fromKey,m.toKey]);
    if(seen.has(pair))return fail('Combine transfers between the same two work items');
    seen.add(pair);
    from.gross+=gross;from.stored+=stored;
    to.gross+=gross;to.stored+=stored;
  }
  for(const l of source){
    const amounts=sent.get(l.key)!;
    // Reconciliations recorded before storage was supported contained installed value only.
    if(amounts.gross!==BigInt(l.acceptedCents)||amounts.stored!==BigInt(l.storedCents??'0'))return fail('Distribute the exact installed and stored balances of each original work item');
  }
  return target.map(l=>{
    const amounts=received.get(l.key)!;
    if(amounts.gross>BigInt(l.scheduledCents))return fail('Transferred work and storage exceed a revised work item’s scheduled value');
    return {...l,toDateCents:String(amounts.gross),storedCents:String(amounts.stored),installedCents:String(amounts.gross-amounts.stored)};
  });
}

function decode(r:V,id:string){
  const e=r.event;
  if(!e||e.id!==r.id||e.contractId!==id||e.action!==r.action||e.revision!==r.revision||e.actor!==r.actor||
    !Object.hasOwn(states,e.action)||states[e.action as Action]!==e.state||e.targetScheduleSha256!==r.target_schedule_sha256||
    e.sourceScheduleSha256!==r.source_schedule_sha256||e.priorProgressSha256!==r.progress_sha256||
    e.sourceScheduleRevision!==r.source_schedule_revision||e.targetScheduleRevision!==r.target_schedule_revision||
    e.priorProgressRevision!==r.progress_revision||proposalHash({previousSha256:r.previous_sha256,event:e})!==r.event_sha256)return corrupt();
  return {...e,sha256:r.event_sha256} as V;
}
async function accepted(c:PoolClient,id:string,progress:V){
  const r=(await c.query("SELECT * FROM roof_ops.commercial_reconciliation_event WHERE contract_id=$1 AND progress_sha256=$2 AND action='accept' ORDER BY revision DESC LIMIT 1",[id,progress.sha256])).rows[0];
  return r?decode(r,id):null;
}
function credited(e:V,progress:V){
  const lines=allocate(e.sourceLines,e.targetLines,e.mappings);
  const gross=String(lines.reduce((sum,l)=>sum+BigInt(l.toDateCents),0n));
  const stored=String(lines.reduce((sum,l)=>sum+BigInt(l.storedCents),0n));
  const installed=String(BigInt(gross)-BigInt(stored));
  if(gross!==e.totalCents||gross!==progress.totals.toDateCents||
    stored!==(e.totalStoredCents??'0')||stored!==(progress.totals.storedCents??'0')||
    installed!==(e.totalInstalledCents??e.totalCents)||installed!==(progress.totals.installedCents??progress.totals.toDateCents))return corrupt();
  return lines;
}
export async function acceptedCarry(c:PoolClient,id:string,progress:V,schedule:V|null){
  const e=await accepted(c,id,progress);
  if(!schedule||!e||e.targetScheduleSha256!==schedule.sha256)return null;
  if(proposalHash(e.targetLines)!==proposalHash(schedule.lines))return corrupt();
  return {sha256:e.sha256,lines:credited(e,progress)};
}

async function view(c:PoolClient,ctx:RequestContext,id:string){
  const {basis,schedule,effective:progress,active}=await progressSources(c,ctx,id);
  const effective=progress?await accepted(c,id,progress):null;
  const latestRow=(await c.query('SELECT * FROM roof_ops.commercial_reconciliation_event WHERE contract_id=$1 ORDER BY revision DESC LIMIT 1',[id])).rows[0];
  const latest=latestRow?decode(latestRow,id):null;
  const sourceScheduleRevision=effective?.targetScheduleRevision??progress?.scheduleRevision??null;
  const sourceScheduleSha256=effective?.targetScheduleSha256??progress?.scheduleSha256??null;
  const sourceRow=progress?(await c.query("SELECT * FROM roof_ops.commercial_schedule_event WHERE contract_id=$1 AND revision=$2 AND action='accept'",[id,sourceScheduleRevision])).rows[0]:null;
  const original=sourceRow?scheduleEvent(sourceRow,basis):null;
  if(progress&&(!original||original.sha256!==sourceScheduleSha256))return corrupt();
  const balances=effective?credited(effective,progress!):progress?.lines??[];
  const sourceLines:Source[]=(original?.lines??[]).map((l:Target,i:number)=>{
    const b=balances[i];
    if(!b||b.key!==l.key||b.scheduledCents!==l.scheduledCents||!cents(b.toDateCents)||BigInt(b.toDateCents)>BigInt(l.scheduledCents))return corrupt();
    const storedCents=b.storedCents??'0',installedCents=b.installedCents??b.toDateCents;
    if(!cents(storedCents)||!cents(installedCents)||BigInt(storedCents)+BigInt(installedCents)!==BigInt(b.toDateCents))return corrupt();
    return {key:l.key,description:l.description,acceptedCents:b.toDateCents,storedCents,installedCents};
  });
  const totalCents=String(sourceLines.reduce((sum,l)=>sum+BigInt(l.acceptedCents),0n));
  const totalStoredCents=String(sourceLines.reduce((sum,l)=>sum+BigInt(l.storedCents),0n));
  const totalInstalledCents=String(BigInt(totalCents)-BigInt(totalStoredCents));
  if(progress&&(totalCents!==progress.totals.toDateCents||totalStoredCents!==(progress.totals.storedCents??'0')||
    totalInstalledCents!==(progress.totals.installedCents??progress.totals.toDateCents)))return corrupt();
  const targetLines:Target[]=schedule?.lines??[],targetScheduleRevision=schedule?.revision??null,targetScheduleSha256=schedule?.sha256??null;
  const needed=!!progress&&!!schedule&&sourceScheduleSha256!==targetScheduleSha256;
  const blockedReason=!active?'This job is archived.':needed&&original!.contractAmountBasis!==schedule!.contractAmountBasis?'Reconciliation requires the same contract amount basis on both schedules.':null;
  const priorProgressSha256=progress?.sha256??null,priorProgressRevision=progress?.revision??null,priorReconciliationSha256=effective?.sha256??null;
  const basisSha256=proposalHash({id,contractSha256:basis.contractSnapshotSha256,sourceScheduleSha256,targetScheduleSha256,priorProgressSha256,priorReconciliationSha256});
  const eligible=needed&&!blockedReason,matching=!!latest&&latest.basisSha256===basisSha256;
  return {contractId:id,basisSha256,revision:latest?.revision??0,latest,effective,needed,blockedReason,sourceLines,targetLines,totalCents,totalStoredCents,totalInstalledCents,
    sourceScheduleRevision,sourceScheduleSha256,targetScheduleRevision,targetScheduleSha256,priorProgressSha256,priorProgressRevision,priorReconciliationSha256,
    sourceAmountBasis:original?.contractAmountBasis??null,targetAmountBasis:schedule?.contractAmountBasis??null,
    canPrepare:eligible&&(!matching||latest!.state!=='in_review')&&ctx.grants.includes(rights.prepare),
    canSubmit:eligible&&matching&&latest!.state==='draft'&&ctx.grants.includes(rights.submit),
    canReview:eligible&&matching&&latest!.state==='in_review'&&latest!.preparedBy!==ctx.subject&&latest!.actor!==ctx.subject&&ctx.grants.includes(rights.accept),financialEffect:'none'};
}
export function getReconciliation(pool:Pool,ctx:RequestContext,id:string){
  return withScope(pool,ctx,async c=>view(c,await access(c,ctx),id),'repeatable-read');
}
export function reconciliationHistory(pool:Pool,ctx:RequestContext,id:string,before:number|null,limit:number){
  return withScope(pool,ctx,async c=>{
    await current(c,await access(c,ctx),id);
    const rows=(await c.query('SELECT * FROM roof_ops.commercial_reconciliation_event WHERE contract_id=$1 AND ($2::int IS NULL OR revision<$2) ORDER BY revision DESC LIMIT $3',[id,before,limit+1])).rows;
    const items=rows.slice(0,limit).map(r=>decode(r,id));return {items,nextBeforeRevision:rows.length>limit?items.at(-1)!.revision:null};
  },'repeatable-read');
}
export function saveReconciliation(pool:Pool,ctx:RequestContext,id:string,input:V,key:string){
  if(typeof key!=='string'||key!==key.trim()||!key||key.length>180||/[\x00-\x1f\x7f]/.test(key)||!Object.hasOwn(rights,input?.action))return fail('A valid action and Idempotency-Key are required');
  const action=input.action as Action;
  exact(input,['action','expectedRevision','expectedSha256','basisSha256','notes',...(action==='prepare'?['mappings']:[])]);
  if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||!hash(input.basisSha256)||(input.expectedRevision===0?input.expectedSha256!==null:!hash(input.expectedSha256)))return fail('Exact revision and snapshot hashes are required');
  const notes=estimateText(input.notes,1000,true),requestHash=proposalHash({id,input});
  return withScope(pool,ctx,async c=>{
    const now=await access(c,ctx,rights[action]);
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
    const s=await view(c,now,id),prior=s.latest;
    const replay=(await c.query('SELECT * FROM roof_ops.commercial_reconciliation_event WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
    if(replay){
      if(replay.request_sha256!==requestHash||replay.contract_id!==id)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Key already used for a different reconciliation');
      return {event:decode(replay,id),replayed:true};
    }
    if(input.expectedRevision!==s.revision||input.basisSha256!==s.basisSha256||input.expectedSha256!==(prior?.sha256??null))return conflict();
    if(['accept','return'].includes(action)&&prior?.state==='in_review'&&(now.subject===prior.preparedBy||now.subject===prior.actor))throw new ApiError('SEPARATE_REVIEWER_REQUIRED',403,'An independent reviewer is required');
    if(!(action==='prepare'?s.canPrepare:action==='submit'?s.canSubmit:s.canReview))return conflict();
    const mappings:Mapping[]=action==='prepare'?input.mappings:prior!.mappings;
    allocate(s.sourceLines,s.targetLines,mappings);
    const {basisSha256,sourceLines,targetLines,totalCents,totalStoredCents,totalInstalledCents,sourceScheduleRevision,sourceScheduleSha256,targetScheduleRevision,targetScheduleSha256,priorProgressRevision,priorProgressSha256,priorReconciliationSha256,sourceAmountBasis,targetAmountBasis}=s;
    const event={id:randomUUID(),contractId:id,revision:s.revision+1,action,state:states[action],actor:now.subject,preparedBy:action==='prepare'?now.subject:prior!.preparedBy,notes,createdAt:new Date().toISOString(),basisSha256,sourceLines,targetLines,totalCents,totalStoredCents,totalInstalledCents,sourceScheduleRevision,sourceScheduleSha256,targetScheduleRevision,targetScheduleSha256,priorProgressRevision,priorProgressSha256,priorReconciliationSha256,sourceAmountBasis,targetAmountBasis,mappings};
    const previousSha256=prior?.sha256??null,sha256=proposalHash({previousSha256,event});
    await c.query('INSERT INTO roof_ops.commercial_reconciliation_event(tenant_id,entity_id,contract_id,revision,previous_revision,previous_sha256,id,actor,action,request_key,request_sha256,event,event_sha256,source_schedule_revision,source_schedule_sha256,target_schedule_revision,target_schedule_sha256,progress_revision,progress_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)',[now.tenantId,now.entityId,id,event.revision,prior?.revision??null,previousSha256,event.id,now.subject,action,key,requestHash,event,sha256,sourceScheduleRevision,sourceScheduleSha256,targetScheduleRevision,targetScheduleSha256,priorProgressRevision,priorProgressSha256]);
    return {event:{...event,sha256},replayed:false};
  });
}
