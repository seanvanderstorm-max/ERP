import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requireGrant} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {withScope} from '../db/scope.js';
import {financeMember} from '../finance/service.js';
import {exact} from '../estimates/calculation.js';
import {id,type V} from '../claims/amendment-base.js';
import {proposalHash} from '../proposals/presentation.js';
import {latestStart,recordStart} from './journal.js';
import {startBranch} from './service.js';
import type {ScannerQualification} from '../documents/service.js';

export const pilotAuthorizationItems=[
  'pilot_scope',
  'accounting_authority',
  'operating_policies',
  'scanner_qualification'
] as const;
export type PilotAuthorizationChecklist=Record<typeof pilotAuthorizationItems[number],{approved:boolean;evidenceRef:string}>;
const kind='pilot_company_data_authorization';
export const PILOT_AUTHORIZATION_TTL_MS=30*24*60*60*1000;
const approvalPolicy='company-pilot-review-30d-v1';
const validScannerIdentity=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);

function validChecklist(value:unknown):value is PilotAuthorizationChecklist{
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const record=value as Record<string,unknown>,keys=Object.keys(record).sort();
  if(keys.length!==pilotAuthorizationItems.length||![...pilotAuthorizationItems].sort().every(k=>keys.includes(k)))return false;
  return pilotAuthorizationItems.every(k=>{
    const item=record[k];if(!item||typeof item!=='object'||Array.isArray(item))return false;
    const row=item as Record<string,unknown>;
    return Object.keys(row).sort().join(',')==='approved,evidenceRef'&&typeof row.approved==='boolean'&&
      typeof row.evidenceRef==='string'&&row.evidenceRef.length<=240&&row.evidenceRef.trim()===row.evidenceRef&&
      (!row.evidenceRef||/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(row.evidenceRef)&&!row.evidenceRef.includes('//'))&&
      (!row.approved||row.evidenceRef.length>0);
  });
}
function complete(value:unknown):value is PilotAuthorizationChecklist{
  return validChecklist(value)&&pilotAuthorizationItems.every(k=>value[k].approved&&value[k].evidenceRef.length>0);
}
function note(value:unknown){
  if(typeof value!=='string'||!value.trim()||value.length>1000||value.trim()!==value||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))
    throw new ApiError('INVALID_REQUEST',400,'A concise company authorization note is required');
  return value;
}
function revision(value:unknown){if(!Number.isSafeInteger(value)||Number(value)<0)throw new ApiError('INVALID_REQUEST',400,'Current authorization revision required');return Number(value);}
async function authorizationMember(c:PoolClient,ctx:RequestContext,branchId:string,grant:string){
  const {now}=await startBranch(c,ctx,branchId);
  const full=await financeMember(c,now,grant,false);
  requireGrant(full,'finance:entity');
  requireGrant(full,grant,branchId);
  return full;
}
async function membershipBinding(c:PoolClient,ctx:Pick<RequestContext,'tenantId'|'entityId'>,branchId:string,memberId:string,grant:string,lock=false){
  if(lock)await c.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))',['roofus:identity-membership:'+memberId]);
  const row=(await c.query(`SELECT issuer,provider_subject,branch_ids,grants,membership_revision
    FROM roof_ops.identity_member WHERE id=$1 AND tenant_id=$2 AND entity_id=$3 AND disabled_at IS NULL`,
    [memberId,ctx.tenantId,ctx.entityId])).rows[0];
  if(!row||!row.branch_ids.includes(branchId)||!row.grants.includes('finance:entity')||!row.grants.includes(grant))return null;
  return proposalHash({memberId,issuer:row.issuer,providerSubject:row.provider_subject,tenantId:ctx.tenantId,entityId:ctx.entityId,
    branchIds:[...row.branch_ids].sort(),grants:[...row.grants].sort(),membershipRevision:String(row.membership_revision)});
}
async function isAuthorized(c:PoolClient,ctx:Pick<RequestContext,'tenantId'|'entityId'>,branchId:string,event:V|null,scanner:ScannerQualification,lock=false,nowMs=Date.now()){
  const approvedAt=event?Date.parse(String(event.at)):NaN,expiresAt=approvedAt+PILOT_AUTHORIZATION_TTL_MS;
  if(!event||event.facts.status!=='approved'||event.facts.companyDataUseAuthorized!==true||!complete(event.facts.checklist)||
    event.facts.authorizationPolicy!==approvalPolicy||!Number.isFinite(approvedAt)||nowMs>=expiresAt||
    event.facts.scannerStatus!=='available'||scanner.status!=='available'||!validScannerIdentity(scanner.identity)||
    event.facts.scannerIdentitySha256!==scanner.identity)return false;
  const proof=event.facts.membershipBindings;
  if(!proof||proof.preparer?.memberId!==event.facts.preparedBy||proof.reviewer?.memberId!==event.actor)return false;
  const preparer=await membershipBinding(c,ctx,branchId,event.facts.preparedBy,'finance:write',lock);
  const reviewer=await membershipBinding(c,ctx,branchId,event.actor,'finance:review',lock);
  return !!preparer&&!!reviewer&&proof.preparer.bindingSha256===preparer&&proof.reviewer.bindingSha256===reviewer;
}
export async function pilotAuthorizationSummary(pool:Pool,ctx:RequestContext,branchId:string,scanner:ScannerQualification,nowMs=Date.now()){
  return withScope(pool,ctx,async c=>{
    const now=await authorizationMember(c,ctx,branchId,'finance:read');
    const event=await latestStart(c,branchId,kind),authorized=await isAuthorized(c,now,branchId,event,scanner,false,nowMs);
    const approved=event?.facts.status==='approved'&&event.facts.companyDataUseAuthorized===true;
    const approvedAt=event?Date.parse(String(event.at)):NaN;
    const authorizationExpiresAt=approved&&Number.isFinite(approvedAt)?new Date(approvedAt+PILOT_AUTHORIZATION_TTL_MS).toISOString():null;
    const authorizationExpired=approved&&(!authorizationExpiresAt||nowMs>=Date.parse(authorizationExpiresAt));
    return {branchId,status:authorized?'approved':event?.facts.status??'blocked',authorized,
      scannerStatus:scanner.status,scannerRuntimeVerified:scanner.status==='available'&&validScannerIdentity(scanner.identity),
      realEngineQualificationRequired:true,
      scannerIdentitySha256:scanner.identity,authorizationExpiresAt,authorizationExpired,items:[...pilotAuthorizationItems],event};
  },true);
}

export async function recordPilotAuthorization(pool:Pool,ctx:RequestContext,branchId:string,input:V,scanner:ScannerQualification){
  if(!input||typeof input!=='object'||Array.isArray(input))throw new ApiError('INVALID_REQUEST',400,'Authorization action is required');
  const action=input.action;
  if(action==='prepare')exact(input,['action','checklist','note','requestId','revision']);
  else if(action==='review')exact(input,['action','decision','note','preparedSha256','requestId','revision']);
  else throw new ApiError('INVALID_REQUEST',400,'Choose prepare or review');
  const expected=revision(input.revision),requestId=id(input.requestId),reason=note(input.note);
  return withScope(pool,ctx,async c=>{
    const actor=await authorizationMember(c,ctx,branchId,action==='prepare'?'finance:write':'finance:review');
    const latest=await latestStart(c,branchId,kind);
    if(expected!==(latest?.revision??0))throw new ApiError('REVISION_CONFLICT',409,'Refresh the current authorization before saving');
    if(action==='prepare'){
      if(!validChecklist(input.checklist))throw new ApiError('INVALID_REQUEST',400,'Enter the exact company scope, accounting authority, operating policy and separate real-engine scanner qualification checklist');
      const preparedBinding=await membershipBinding(c,actor,branchId,actor.subject,'finance:write',true);
      if(!preparedBinding)throw new ApiError('PILOT_AUTHORIZATION_MEMBERSHIP_CHANGED',409,'The preparer identity or finance assignment changed; refresh before preparing.');
      return recordStart(c,actor,branchId,kind,expected,requestId,{status:'prepared',checklist:input.checklist,
        scannerStatus:scanner.status,scannerIdentitySha256:validScannerIdentity(scanner.identity)?scanner.identity:null,
        companyDataUseAuthorized:false,preparedByBindingSha256:preparedBinding,note:reason});
    }
    if(typeof input.preparedSha256!=='string'||!/^[a-f0-9]{64}$/.test(input.preparedSha256))
      throw new ApiError('INVALID_REQUEST',400,'Select the exact prepared authorization edition');
    if(!latest||latest.facts.status!=='prepared'||latest.sha256!==input.preparedSha256)
      throw new ApiError('PILOT_AUTHORIZATION_STALE',409,'Only the latest prepared authorization can be reviewed');
    if(latest.actor===actor.subject)throw new ApiError('PILOT_AUTHORIZATION_REVIEWER_MUST_DIFFER',409,'A different authorized person must review this company-data decision');
    if(!['approved','changes_requested','deferred'].includes(String(input.decision)))
      throw new ApiError('INVALID_REQUEST',400,'Choose an authorization decision');
    let membershipBindings:V|undefined;
    if(input.decision==='approved'){
      const preparerBinding=await membershipBinding(c,actor,branchId,latest.actor,'finance:write',true);
      if(!preparerBinding||preparerBinding!==latest.facts.preparedByBindingSha256)
        throw new ApiError('PILOT_AUTHORIZATION_MEMBERSHIP_CHANGED',409,'The preparer identity or finance assignment changed; prepare the authorization again.');
      const reviewerBinding=await membershipBinding(c,actor,branchId,actor.subject,'finance:review',true);
      if(!reviewerBinding)throw new ApiError('PILOT_AUTHORIZATION_MEMBERSHIP_CHANGED',409,'The reviewer identity or finance assignment changed; refresh before approval.');
      membershipBindings={preparer:{memberId:latest.actor,bindingSha256:preparerBinding},reviewer:{memberId:actor.subject,bindingSha256:reviewerBinding}};
    }
    if(input.decision==='approved'&&!complete(latest.facts.checklist))
      throw new ApiError('PILOT_AUTHORIZATION_INCOMPLETE',409,'Complete all three business approvals and add their private evidence references');
    if(input.decision==='approved'&&(scanner.status!=='available'||latest.facts.scannerStatus!=='available'))
      throw new ApiError('PILOT_SCANNER_UNAVAILABLE',409,'A qualified document scanner must be available both when authorization is prepared and when it is approved');
    if(input.decision==='approved'&&(!validScannerIdentity(scanner.identity)||latest.facts.scannerIdentitySha256!==scanner.identity))
      throw new ApiError('PILOT_SCANNER_CHANGED',409,'The scanner qualification changed after preparation; prepare and review this authorization again with the current scanner.');
    return recordStart(c,actor,branchId,kind,expected,requestId,{status:input.decision,
      checklist:latest.facts.checklist,scannerStatus:scanner.status,
      scannerIdentitySha256:validScannerIdentity(scanner.identity)?scanner.identity:null,companyDataUseAuthorized:input.decision==='approved',
      ...(input.decision==='approved'?{authorizationPolicy:approvalPolicy}:{}),
      preparedBy:latest.actor,preparedRevision:latest.revision,preparedSha256:latest.sha256,
      preparedAt:new Date(latest.at).toISOString(),...(membershipBindings?{membershipBindings}:{}),reviewNote:reason});
  });
}

export async function requireCompanyPilotAuthorization(c:PoolClient,ctx:RequestContext,branchId:string,scanner:ScannerQualification,nowMs=Date.now()){
  const event=await latestStart(c,branchId,kind);
  if(!await isAuthorized(c,ctx,branchId,event,scanner,true,nowMs))throw new ApiError('PILOT_COMPANY_AUTHORIZATION_REQUIRED',409,
    scanner.status!=='available'||!validScannerIdentity(scanner.identity)?'Company-data pilot use is blocked until approvals are recorded and the qualified document scanner is available.':'Company-data pilot use is blocked until approvals, scanner identity, reviewer membership and finance permissions remain current.');
  return event;
}
