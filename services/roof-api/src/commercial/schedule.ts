import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {contractBasis} from '../billing/packet.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {prepareCommercialSchedule} from './schedule-review.js';
import {eventFrom} from './progress-event.js';

type V=Record<string,any>;
const read='commercial-schedules:read';
const grants={prepare:'commercial-schedules:write',submit:'commercial-schedules:submit',accept:'commercial-schedules:review',return:'commercial-schedules:review'};
type Action=keyof typeof grants;
const states={prepare:'draft',submit:'in_review',accept:'accepted',return:'returned'};
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const integrity=():never=>{throw new ApiError('SCHEDULE_INTEGRITY',503,'The retained schedule or contract evidence is inconsistent');};
const conflict=():never=>{throw new ApiError('REVISION_CONFLICT',409,'Refresh the current contract and schedule before continuing');};
const digest=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);

export async function access(c:PoolClient,ctx:RequestContext,action=read){
  if(!uuidPattern.test(ctx.subject))throw new ApiError('FORBIDDEN',403,'Current membership required');
  const member=(await c.query('SELECT grants,branch_ids FROM roof_ops.lock_processing_member($1)',[ctx.subject])).rows[0];
  if(!member)throw new ApiError('FORBIDDEN',403,'Current membership required');
  const now={...ctx,subject:ctx.subject.toLowerCase(),grants:ctx.grants.filter(g=>member.grants.includes(g)),branchIds:ctx.branchIds.map(b=>b.toLowerCase()).filter(b=>member.branch_ids.includes(b))};
  for(const g of [action,read,'contracts:read','jobs:read','deliveries:read','proposals:read','estimates:read','inspections:read','customers:read','properties:read'])requireGrant(now,g);
  return now;
}
export async function current(c:PoolClient,ctx:RequestContext,id:string){
  const source=(await c.query(`SELECT v.*,j.state job_state FROM roof_ops.contract x
    JOIN roof_ops.contract_version v ON v.contract_id=x.id AND v.number=x.revision
    JOIN roof_ops.job j ON j.id=x.job_id AND j.branch_id=x.branch_id
    WHERE x.id=$1 AND x.branch_id=ANY($2::uuid[]) AND x.state='converted' FOR SHARE OF x,j`,[id,ctx.branchIds])).rows[0];
  if(!source)throw new ApiError('NOT_FOUND',404,'Converted contract unavailable');
  const resolved=await contractBasis(c,ctx,id,source.id),r=source.snapshot,s=r.sourceSnapshot;
  const chain=(await c.query(`SELECT dv.snapshot_sha256 dsha,dv.snapshot d,pv.snapshot_sha256 psha,pv.snapshot p,
    ev.snapshot_sha256 esha,ev.snapshot e,av.snapshot_sha256 asha,av.snapshot accepted
    FROM roof_ops.delivery_version dv,roof_ops.proposal_version pv,roof_ops.estimate_version ev,roof_ops.contract_version av
    WHERE dv.id=$1 AND dv.delivery_id=$2 AND pv.id=$3 AND pv.proposal_id=$4 AND ev.id=$5 AND ev.estimate_id=$6
      AND av.contract_id=$7 AND av.number=$8 AND av.action='accept'`,
    [r.sourceVersionId,r.deliveryId,s.proposalVersionId,r.proposalId,s.estimateVersionId,r.estimateId,id,r.revision-1])).rows[0];
  if(!chain||source.action!=='convert'||chain.dsha!==r.sourceSha256||proposalHash(chain.d)!==chain.dsha||proposalHash(s.delivery)!==chain.dsha||
    proposalHash(chain.p)!==chain.psha||chain.psha!==s.proposalSha256||chain.d.sourceSha256!==chain.psha||
    proposalHash(chain.e)!==chain.esha||chain.esha!==s.estimateSha256||chain.p.sourceSha256!==chain.esha||proposalHash(s.estimate)!==chain.esha||
    proposalHash(chain.accepted)!==chain.asha||chain.accepted.handoffSha256!==r.handoffSha256||chain.accepted.sourceSha256!==r.sourceSha256||
    chain.accepted.state!=='accepted'||r.handoff.currency!=='USD')return integrity();
  const property=await c.query('SELECT id FROM roof_ops.property WHERE id=$1 AND customer_id=$2 FOR SHARE',[r.propertyId,r.customerId]);
  if(!property.rowCount)return conflict();
  const price=resolved.contractPrice;
  if(![price.netSalesCents,price.taxCents,price.totalCents].every(x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,17})$/.test(x))||
    BigInt(price.netSalesCents)+BigInt(price.taxCents)!==BigInt(price.totalCents))return integrity();
  return {basis:{contractId:id,contractVersionId:source.id,contractSnapshotSha256:source.snapshot_sha256,jobId:r.jobId,branchId:r.branchId,
    netSalesCents:price.netSalesCents,totalCents:price.totalCents,currency:'USD'},active:source.job_state!=='archived'};
}
function allocation(basis:V,input:V){
  const {contractId,contractVersionId,contractSnapshotSha256,jobId,branchId}=basis;
  const declaredContractCents=input.contractAmountBasis==='net_sales'?basis.netSalesCents:basis.totalCents;
  try{
    return prepareCommercialSchedule({source:{contractId,contractVersionId,contractSnapshotSha256,jobId,branchId},declaredContractCents,
      contractAmountBasis:input.contractAmountBasis,throughDate:input.throughDate,lines:input.lines}).candidate.schedule;
  }catch{return invalid('Use a valid date, a price basis and 1 to 100 unique positive lines totaling the selected contract amount');}
}
export function decoded(row:V,basis:V){
  const e=row.event;
  if(!e||e.revision!==row.revision||e.id!==row.id||e.actor!==row.actor||e.basisSha256!==proposalHash(basis)||
    row.contract_version_id!==basis.contractVersionId||e.action!==row.action||!Object.hasOwn(states,e.action)||states[e.action as Action]!==e.state||
    proposalHash({previousSha256:row.previous_sha256,event:e})!==row.event_sha256)return integrity();
  return {...e,sha256:row.event_sha256} as V;
}
async function view(c:PoolClient,ctx:RequestContext,id:string){
  const {basis,active}=await current(c,ctx,id);
  const rows=(await c.query(`(SELECT * FROM roof_ops.commercial_schedule_event WHERE contract_id=$1 ORDER BY revision DESC LIMIT 1)
    UNION ALL (SELECT * FROM roof_ops.commercial_schedule_event WHERE contract_id=$1 AND action='accept' ORDER BY revision DESC LIMIT 1)`,[id])).rows;
  const events=rows.map(row=>decoded(row,basis)),latest=events.sort((a,b)=>b.revision-a.revision)[0]??null,effective=events.find(e=>e.action==='accept')??null;
  const progress=(await c.query("SELECT * FROM roof_ops.commercial_progress_event WHERE contract_id=$1 AND action='accept' ORDER BY revision DESC LIMIT 1",[id])).rows[0];
  const acceptedProgress=progress?eventFrom(progress,id):null;
  // Storage can move to different items, but switching price basis would make its reconciliation unavailable.
  const hasStorage=(acceptedProgress?.totals.storedCents??'0')!=='0';
  const acceptanceBlockedReason=hasStorage&&latest&&effective&&latest.contractAmountBasis!==effective.contractAmountBasis
    ?'Use the same contract amount basis to carry accepted installed work and stored materials into a revised schedule.':null;
  return {basis,basisSha256:proposalHash(basis),revision:latest?.revision??0,latest,effective,financialEffect:'none',acceptanceBlockedReason,
    canPrepare:active&&ctx.grants.includes(grants.prepare)&&latest?.state!=='in_review',
    canSubmit:active&&ctx.grants.includes(grants.submit)&&latest?.state==='draft',
    canReview:active&&ctx.grants.includes(grants.accept)&&latest?.state==='in_review'&&latest.preparedBy!==ctx.subject&&latest.actor!==ctx.subject};
}
export function getSchedule(pool:Pool,ctx:RequestContext,id:string){
  return withScope(pool,ctx,async c=>view(c,await access(c,ctx),id));
}
export function scheduleHistory(pool:Pool,ctx:RequestContext,id:string,before:number|null,limit:number){
  return withScope(pool,ctx,async c=>{
    const {basis}=await current(c,await access(c,ctx),id);
    const rows=(await c.query('SELECT * FROM roof_ops.commercial_schedule_event WHERE contract_id=$1 AND ($2::int IS NULL OR revision<$2) ORDER BY revision DESC LIMIT $3',[id,before,limit+1])).rows;
    const items=rows.slice(0,limit).map(row=>decoded(row,basis));
    return {items,nextBeforeRevision:rows.length>limit?items.at(-1)!.revision:null};
  });
}
export function saveSchedule(pool:Pool,ctx:RequestContext,id:string,input:V,key:string){
  if(typeof key!=='string'||!key.trim()||key!==key.trim()||key.length>180||/[\x00-\x1f\x7f]/.test(key)||!Object.hasOwn(grants,input?.action))return invalid('A valid action and Idempotency-Key are required');
  const action=input.action as Action;
  exact(input,['action','expectedRevision','expectedSha256','basisSha256','notes',...(action==='prepare'?['throughDate','contractAmountBasis','lines']:[])]);
  if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||!digest(input.basisSha256)||(input.expectedRevision===0?input.expectedSha256!==null:!digest(input.expectedSha256)))return invalid('An exact revision, source and schedule digest are required');
  const notes=estimateText(input.notes,1000,true),requestHash=proposalHash({id,input});
  return withScope(pool,ctx,async c=>{
    const now=await access(c,ctx,grants[action]);
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
    const state=await view(c,now,id),prior=state.latest;
    const replay=(await c.query('SELECT * FROM roof_ops.commercial_schedule_event WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
    if(replay){
      if(replay.request_sha256!==requestHash||replay.contract_id!==id)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Key already used for another schedule command');
      return {event:decoded(replay,state.basis),replayed:true};
    }
    if(state.revision!==input.expectedRevision||state.basisSha256!==input.basisSha256||(prior?.sha256??null)!==input.expectedSha256)return conflict();
    if(action==='accept'&&state.acceptanceBlockedReason)throw new ApiError('STORED_MATERIAL_BALANCE',409,state.acceptanceBlockedReason);
    if((action==='accept'||action==='return')&&prior?.state==='in_review'&&(now.subject===prior.preparedBy||now.subject===prior.actor))throw new ApiError('SEPARATE_REVIEWER_REQUIRED',403,'Review requires a different user from the preparer and submitter');
    if(!(action==='prepare'?state.canPrepare:action==='submit'?state.canSubmit:state.canReview))return conflict();
    const data=action==='prepare'?allocation(state.basis,input):prior!;
    const event={id:randomUUID(),revision:state.revision+1,action,state:states[action],actor:now.subject,preparedBy:action==='prepare'?now.subject:prior!.preparedBy,
      throughDate:data.throughDate,contractAmountBasis:data.contractAmountBasis,lines:data.lines,scheduledTotalCents:action==='prepare'?data.declaredContractCents:prior!.scheduledTotalCents,
      basisSha256:state.basisSha256,notes,createdAt:new Date().toISOString()};
    const sha256=proposalHash({previousSha256:prior?.sha256??null,event});
    await c.query(`INSERT INTO roof_ops.commercial_schedule_event(tenant_id,entity_id,contract_id,contract_version_id,revision,previous_revision,previous_sha256,id,actor,action,request_key,request_sha256,event,event_sha256)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [ctx.tenantId,ctx.entityId,id,state.basis.contractVersionId,event.revision,prior?.revision??null,prior?.sha256??null,event.id,now.subject,action,key,requestHash,event,sha256]);
    return {event:{...event,sha256},replayed:false};
  });
}
