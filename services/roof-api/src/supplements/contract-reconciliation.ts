import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {contractBasis} from '../billing/packet.js';
import {claimRetained} from '../claims/service.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {supplementMember,supplementRetained,supplementRow,supplementVersion} from './service.js';

type V=Record<string,any>;
const bad=():never=>{throw new ApiError('RECONCILIATION_INTEGRITY',503,'Retained reconciliation evidence is inconsistent');};
const conflict=(message:string):never=>{throw new ApiError('REVISION_CONFLICT',409,message);};
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const dispositions=['needs_contract_evidence','awaiting_carrier','requires_customer_change','no_contract_change'];
const sha=(value:unknown)=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const same=(a:unknown,b:unknown)=>proposalHash(a)===proposalHash(b);
function exact(value:unknown,fields:string[]):asserts value is V {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==fields.length||
     fields.some(f=>!Object.hasOwn(value,f)))invalid('Unexpected or missing reconciliation fields');
}
function text(value:unknown,max:number){
  if(typeof value!=='string'||!value.trim()||value.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))
    return invalid('Enter a valid reconciliation note or evidence reference');
  return value.trim();
}
function command(value:V){
  const prepare=value?.action==='prepare';
  if(!prepare&&value?.action!=='review')invalid('Choose prepare or review');
  exact(value,['action','expectedRevision','basisSha256','notes',...(prepare?['disposition','customerEvidence']:['decision'])]);
  if(!Number.isSafeInteger(value.expectedRevision)||value.expectedRevision<0||!sha(value.basisSha256))invalid('Exact revision and basis digest required');
  const base={action:value.action,expectedRevision:value.expectedRevision,basisSha256:value.basisSha256,notes:text(value.notes,1000)};
  if(!prepare){
    if(!['confirm','return'].includes(value.decision))invalid('Choose a review decision');
    return {...base,decision:value.decision} as V;
  }
  if(!dispositions.includes(value.disposition))invalid('Choose a reconciliation disposition');
  let evidence=null;
  if(value.customerEvidence!==null){
    exact(value.customerEvidence,['reference','amountCents']);
    const reference=text(value.customerEvidence.reference,200),amount=value.customerEvidence.amountCents;
    if(/[\r\n\t]/.test(reference)||typeof amount!=='string'||!/^(0|[1-9]\d{0,14})$/.test(amount))invalid('Use a single-line evidence reference and nonnegative whole cents');
    evidence={reference,amountCents:amount};
  }
  return {...base,disposition:value.disposition,customerEvidence:evidence} as V;
}

function basisOf(sv:V,cv:V,contract:V|null){
  const s=sv.snapshot,c=cv.snapshot;
  if(s.claimId!==c.id||s.jobId!==c.jobId||s.branchId!==c.branchId||
     (contract&&(contract.snapshot.jobId!==c.jobId||contract.snapshot.branchId!==c.branchId)))return bad();
  const requested=s.data.requestedCents,response=s.data.responseCents;
  return {
    supplement:{id:s.id,versionId:sv.id,revision:sv.number,sha256:sv.snapshot_sha256,title:s.data.title,
      requestedCents:requested,responseCents:response,status:s.data.status},
    claim:{id:c.id,versionId:cv.id,revision:cv.number,sha256:cv.snapshot_sha256,reference:c.data.claimReference},
    supplementClaimVersionId:s.source.claimVersionId,supplementClaimRevision:s.source.claimRevision,
    contract:contract?{id:contract.snapshot.id,versionId:contract.id,revision:contract.number,sha256:contract.snapshot_sha256,
      title:contract.snapshot.title,totalCents:contract.snapshot.handoff.contractPrice.totalCents,currency:'USD',
      sourceMode:'synthetic',legalAccepted:false}:null,
    unansweredCents:response===null?null:(BigInt(requested)-BigInt(response)).toString()
  };
}
async function currentBasis(c:PoolClient,ctx:RequestContext,id:string) {
  const {r,claim,job}=await supplementRow(c,ctx,id,'supplements:read');
  await supplementRetained(c,r);
  const sv=(await c.query('SELECT * FROM roof_ops.insurance_supplement_version WHERE record_id=$1 AND number=$2',[id,r.revision])).rows[0];
  const cv=await claimRetained(c,claim);
  const conversion=(await c.query('SELECT contract_id FROM roof_ops.contract_conversion WHERE job_id=$1',[job.id])).rows[0];
  const contract=(await c.query(`SELECT v.*,r.id AS root_id FROM roof_ops.contract r
    LEFT JOIN roof_ops.contract_version v ON v.tenant_id=r.tenant_id AND v.entity_id=r.entity_id AND v.contract_id=r.id AND v.number=r.revision
    WHERE r.job_id=$1 LIMIT 2`,[job.id])).rows;
  if(contract.length>1||!!conversion!==!!contract.length||contract.length&&(!contract[0].id||contract[0].root_id!==conversion?.contract_id))return bad();
  const v=contract[0]??null;
  if(v){
    const validated=await contractBasis(c,ctx,v.root_id,v.id);
    if(validated.job.id!==job.id||validated.job.branchId!==job.branchId||validated.customer.id!==job.customerId||
       v.action!=='convert'||v.snapshot.handoff.currency!=='USD')return bad();
  }
  return {r,job,basis:basisOf(sv,cv,v)};
}

async function retainedBasis(c:PoolClient,supplement:V,row:V){
  const sv=(await c.query('SELECT * FROM roof_ops.insurance_supplement_version WHERE id=$1 AND record_id=$2',[row.supplement_version_id,supplement.id])).rows[0];
  const cv=(await c.query('SELECT * FROM roof_ops.insurance_claim_version WHERE id=$1 AND record_id=$2',[row.claim_version_id,supplement.claimId])).rows[0];
  const v=row.contract_version_id?(await c.query('SELECT * FROM roof_ops.contract_version WHERE id=$1',[row.contract_version_id])).rows[0]:null;
  if(!sv||!cv||cv.number!==cv.snapshot?.revision||cv.record_id!==cv.snapshot?.id||proposalHash(cv.snapshot)!==cv.snapshot_sha256||
     cv.snapshot.tenantId!==row.tenant_id||cv.snapshot.entityId!==row.entity_id||row.contract_version_id&&!v)return bad();
  await supplementVersion(c,supplement,sv);
  if(v&&(v.action!=='convert'||v.snapshot?.state!=='converted'||v.snapshot?.mode!=='synthetic'||v.snapshot?.legalAccepted!==false||
     v.snapshot?.handoff?.currency!=='USD'||v.contract_id!==v.snapshot?.id||v.number!==v.snapshot?.revision||
     proposalHash(v.snapshot)!==v.snapshot_sha256||v.snapshot.tenantId!==row.tenant_id||v.snapshot.entityId!==row.entity_id))return bad();
  return basisOf(sv,cv,v);
}

function storedCommand(event:V){
  const base={action:event.action,expectedRevision:event.revision-1,basisSha256:event.basisSha256,notes:event.notes};
  return event.action==='prepare'?{...base,disposition:event.disposition,customerEvidence:event.customerEvidence}:{...base,decision:event.decision};
}
async function checkedEvent(c:PoolClient,supplement:V,row:V,currentContractId:string|null){
  const e=row.event;
  if(row.supplement_id!==supplement.id||e?.id!==row.event_id||e.actor!==row.actor||e.revision!==row.revision||
     !['prepare','review'].includes(e.action)||e.basis?.supplement?.id!==supplement.id||
     proposalHash(e.basis)!==e.basisSha256||proposalHash({previousSha256:row.previous_sha256,event:e})!==row.event_sha256||
     proposalHash({supplementId:supplement.id,command:storedCommand(e)})!==row.request_sha256)return bad();
  if(!same(await retainedBasis(c,supplement,row),e.basis))return bad();
  if(e.basis.contract&&e.basis.contract.id!==currentContractId)
    throw new ApiError('FORBIDDEN',403,'Current access to the retained contract is required');
  if(row.revision>1){
    const previous=(await c.query('SELECT event,event_sha256,previous_sha256 FROM roof_ops.supplement_contract_reconciliation WHERE supplement_id=$1 AND revision=$2',[supplement.id,row.revision-1])).rows[0];
    if(!previous||row.previous_sha256!==previous.event_sha256||
       proposalHash({previousSha256:previous.previous_sha256,event:previous.event})!==previous.event_sha256)return bad();
    if(e.action==='review'&&(previous.event.action!=='prepare'||previous.event.actor===e.actor||
       previous.event.basisSha256!==e.basisSha256||previous.event.disposition!==e.disposition||
       !same(previous.event.customerEvidence,e.customerEvidence)))return bad();
  }else if(e.action!=='prepare'||row.previous_sha256!==null)return bad();
  return e;
}

async function authorize(c:PoolClient,ctx:RequestContext,grant:string){
  const now=await supplementMember(c,ctx,grant);
  for(const g of ['contracts:read','deliveries:read','proposals:read','estimates:read','inspections:read','customers:read','properties:read'])requireGrant(now,g);
  return now;
}
async function status(c:PoolClient,ctx:RequestContext,id:string){
  const {basis,r,job}=await currentBasis(c,ctx,id),basisSha256=proposalHash(basis);
  const row=(await c.query('SELECT * FROM roof_ops.supplement_contract_reconciliation WHERE supplement_id=$1 ORDER BY revision DESC LIMIT 1',[id])).rows[0];
  const latest=row?await checkedEvent(c,r,row,basis.contract?.id??null):null,revision=latest?.revision??0,stale=!!latest&&latest.basisSha256!==basisSha256;
  const writable=job.state!=='archived'&&ctx.grants.includes('supplements:write');
  return {supplement:r,row,view:{basis,basisSha256,revision,latest,stale,
    canPrepare:writable&&(!latest||stale||latest.action==='review'),
    canReview:writable&&!!latest&&!stale&&latest.action==='prepare'&&latest.actor!==ctx.subject&&ctx.grants.includes('contracts:accept'),
    financialEffect:'none'}};
}
export const readContractReconciliation=(pool:Pool,ctx:RequestContext,id:string)=>withScope(pool,ctx,async c=>{
  const now=await authorize(c,ctx,'supplements:read');return (await status(c,now,id)).view;
});
export const reconciliationHistory=(pool:Pool,ctx:RequestContext,id:string,before:number|null,limit:number)=>withScope(pool,ctx,async c=>{
  const now=await authorize(c,ctx,'supplements:read'),{r,basis}=await currentBasis(c,now,id);
  const rows=(await c.query('SELECT * FROM roof_ops.supplement_contract_reconciliation WHERE supplement_id=$1 AND ($2::int IS NULL OR revision<$2) ORDER BY revision DESC LIMIT $3',[id,before,limit+1])).rows;
  const items=[];
  for(const row of rows.slice(0,limit))items.push(await checkedEvent(c,r,row,basis.contract?.id??null));
  return {items,nextBeforeRevision:rows.length>limit?items.at(-1)!.revision:null};
});
export function writeContractReconciliation(pool:Pool,ctx:RequestContext,id:string,input:V,key:string){
  if(typeof key!=='string'||key.trim()!==key||!key.length||key.length>180||/[\x00-\x1f\x7f]/.test(key))invalid('A valid Idempotency-Key is required');
  const p=command(input),requestHash=proposalHash({supplementId:id,command:p});
  return withScope(pool,ctx,async c=>{
    const now=await authorize(c,ctx,'supplements:write');
    if(p.action==='review')requireGrant(now,'contracts:accept');
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
    const {row,supplement,view}=await status(c,now,id);
    const existing=(await c.query('SELECT * FROM roof_ops.supplement_contract_reconciliation WHERE actor=$1 AND request_key=$2',[ctx.subject,key])).rows[0];
    if(existing){
      if(existing.supplement_id!==id||existing.request_sha256!==requestHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Key already used for a different command');
      return {event:await checkedEvent(c,supplement,existing,view.basis.contract?.id??null),replayed:true};
    }
    if(view.revision!==p.expectedRevision||p.basisSha256!==view.basisSha256)conflict('Review the latest supplement, claim, contract and decision');
    if(p.action==='review'&&view.latest?.actor===ctx.subject)throw new ApiError('SEPARATE_REVIEWER_REQUIRED',403,'A different permitted reviewer must review this preparation');
    if(!(p.action==='prepare'?view.canPrepare:view.canReview))conflict('Refresh the reconciliation before continuing');
    if(p.action==='prepare'&&!view.basis.contract&&p.disposition!=='needs_contract_evidence')invalid('This job needs contract evidence before another disposition can be recorded');
    const revision=view.revision+1,previous=row?.event_sha256??null;
    const event={id:randomUUID(),revision,action:p.action,basis:view.basis,basisSha256:view.basisSha256,
      disposition:p.action==='prepare'?p.disposition:view.latest!.disposition,notes:p.notes,
      customerEvidence:p.action==='prepare'?p.customerEvidence:view.latest!.customerEvidence,
      decision:p.action==='prepare'?null:p.decision,actor:ctx.subject,createdAt:new Date().toISOString()};
    await c.query(`INSERT INTO roof_ops.supplement_contract_reconciliation
      (tenant_id,entity_id,supplement_id,revision,previous_revision,previous_sha256,event_id,actor,request_key,request_sha256,
       supplement_version_id,claim_version_id,contract_version_id,event,event_sha256)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [ctx.tenantId,ctx.entityId,id,revision,view.revision||null,previous,event.id,event.actor,key,requestHash,
       view.basis.supplement.versionId,view.basis.claim.versionId,view.basis.contract?.versionId??null,event,proposalHash({previousSha256:previous,event})]);
    return {event,replayed:false};
  });
}
