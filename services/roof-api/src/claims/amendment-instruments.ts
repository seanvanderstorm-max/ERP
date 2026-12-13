import type {PoolClient} from 'pg';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {packageEditionAt} from '../supplements/package-editions.js';
import {bad,conflict,corrupt,date,evidence,headPin,id,sha,verifyPrivateEvidence,wording,type V} from './amendment-base.js';
import {decisionAt} from './amendment-decisions.js';
import {customerEditionAt} from './amendment-editions.js';
import {presentationAt} from './amendment-presentations.js';
import {pinEvent} from './amendment-replacement.js';
import {priced,type Allocation,type Reservation} from './amendment-pricing.js';
import {validWorksheetKey} from './scope-location.js';
import {amendmentAt} from './customer-amendments.js';

export const instrumentTable='roof_ops.customer_amendment_instrument';
const equal=(a:unknown,b:unknown)=>proposalHash(a)===proposalHash(b);
function sourceRows(rows:unknown):Allocation[]{
  if(!Array.isArray(rows))return bad('Enter the source allocations shown on the later signed instrument.');
  const seen=new Set<string>();
  return rows.map(row=>{
    exact(row,['linkId','code','amountCents']);const linkId=id(row.linkId),key=JSON.stringify([linkId,row.code]);
    if(!validWorksheetKey(row.code)||typeof row.amountCents!=='string'||!/^[1-9]\d{0,14}$/.test(row.amountCents)||seen.has(key))
      return bad('Each selected source must appear once with a positive amount in whole cents.');
    seen.add(key);return {linkId,code:row.code,amountCents:row.amountCents};
  });
}
export function instrumentInput(p:V):V{
  const keys=['action','expectedRevision','expectedSha256'];
  if(p?.action==='record'){
    exact(p,[...keys,'priorAuthoritySha256','changeType','signerName','signedDate','effectiveDate','reason','evidence','netChangeCents','sourceAllocations']);
    if(!sha(p.priorAuthoritySha256)||!['replacement','rescission'].includes(p.changeType)||
      typeof p.netChangeCents!=='string'||!/^(0|-?[1-9]\d{0,14})$/.test(p.netChangeCents))return bad('Select the current signed authority and enter the new signed net in whole cents.');
    const sourceAllocations=sourceRows(p.sourceAllocations);
    if(p.changeType==='rescission'&&(p.netChangeCents!=='0'||sourceAllocations.length))return bad('A rescission releases the whole amendment amount and its source allocations.');
    return {action:p.action,...headPin(p),priorAuthoritySha256:p.priorAuthoritySha256,changeType:p.changeType,signerName:wording(p.signerName,200,'the named instrument signer'),
      signedDate:date(p.signedDate),effectiveDate:date(p.effectiveDate),reason:wording(p.reason,500,'the reason for the signed change'),evidence:evidence(p.evidence),netChangeCents:p.netChangeCents,sourceAllocations};
  }
  exact(p,[...keys,'reviewNote']);if(!['verify','return'].includes(p.action))return bad('Choose an independent review action.');
  return {action:p.action,...headPin(p),reviewNote:wording(p.reviewNote,500,'the independent review note')};
}
export async function originalAuthority(c:PoolClient,a:V){
  const d=await decisionAt(c,a.claimId,a.amendmentId);if(d?.decisionStatus!=='signed')return null;
  const edition=await customerEditionAt(c,a.claimId,a.amendmentId,d.edition.revision),p=await presentationAt(c,a.claimId,a.amendmentId,d.presentation.revision);
  if(!edition||!p||edition.sha256!==d.edition.sha256||p.sha256!==d.presentation.sha256)return corrupt();
  const price=await amendmentAt(c,a.claimId,a.amendmentId,edition.pricedRevision);if(!price||price.sha256!==edition.pricedSha256)return corrupt();
  const rows=new Map<string,Allocation>();
  for(const item of price.pricing.items){const row=item.sourceAllocation as Allocation|undefined;if(!row)continue;
    const key=JSON.stringify([row.linkId,row.code]);rows.set(key,{...row,amountCents:String(BigInt(rows.get(key)?.amountCents??0)+BigInt(row.amountCents))});}
  return {kind:'original_signature',...pinEvent(d),netChangeCents:price.pricing.totals.netChangeCents,sourceAllocations:[...rows.values()],
    signerName:d.signerName,signedDate:d.signedDate,effectiveDate:d.signedDate,verifiedAt:d.createdAt,timeZone:p.timeZone,
    evidence:d.evidence,originalDecision:pinEvent(d),originalEdition:d.edition};
}
export function validateReservations(edition:V,rows:Allocation[],others:Reservation[]){
  // The signed net can include deductions. Validate the separately stated positive source amounts against their original lines.
  priced(edition,{items:rows.map((a,n)=>({kind:'addition',code:'S'+n,label:a.code,amountCents:a.amountCents,sourceAllocation:a})),note:''},others);
}
export function recordedFacts(cmd:V,authority:V,pending:V|null,known:V[],actor:string,createdAt:string){
  if(pending||cmd.priorAuthoritySha256!==authority.sha256)return conflict('Review the pending signed instrument or refresh the current authority.');
  if(cmd.changeType==='rescission'&&authority.kind==='rescission')return conflict('This amendment has already been rescinded.');
  if(cmd.signedDate<authority.signedDate||cmd.signedDate>calendarDay(createdAt,authority.timeZone)||cmd.effectiveDate<authority.effectiveDate)
    return bad('Enter the actual signature date and an effective date on or after the preceding authority became effective.');
  if(known.some(a=>a.evidence.sha256===cmd.evidence.sha256))return conflict('Choose the distinct signed copy of the later instrument.');
  return {action:'record',status:'recorded',changeType:cmd.changeType,netChangeCents:cmd.netChangeCents,deltaCents:String(BigInt(cmd.netChangeCents)-BigInt(authority.netChangeCents)),
    sourceAllocations:cmd.sourceAllocations,signerName:cmd.signerName,signedDate:cmd.signedDate,effectiveDate:cmd.effectiveDate,reason:cmd.reason,evidence:cmd.evidence,
    priorAuthority:authority,originalDecision:authority.originalDecision,originalEdition:authority.originalEdition,recordedBy:actor,reviewNote:null};
}
export function reviewedFacts(cmd:V,pending:V|null,actor:string){
  if(!pending)return conflict('Select the signed instrument awaiting independent review.');
  if(pending.recordedBy===actor)throw new ApiError('SEPARATION_OF_DUTIES',403,'A different person must review the later signed instrument.');
  const {changeType,netChangeCents,deltaCents,sourceAllocations,signerName,signedDate,effectiveDate,reason,evidence,priorAuthority,originalDecision,originalEdition,recordedBy}=pending;
  return {action:cmd.action,status:cmd.action==='verify'?'verified':'returned',changeType,netChangeCents,deltaCents,sourceAllocations,signerName,signedDate,effectiveDate,reason,
    evidence,priorAuthority,originalDecision,originalEdition,recordedBy,reviewNote:cmd.reviewNote};
}
function verifiedAuthority(e:V):V{
  return {kind:e.changeType,...pinEvent(e),netChangeCents:e.netChangeCents,sourceAllocations:e.sourceAllocations,signerName:e.signerName,signedDate:e.signedDate,
    effectiveDate:e.effectiveDate,verifiedAt:e.createdAt,timeZone:e.priorAuthority.timeZone,evidence:e.evidence,originalDecision:e.originalDecision,originalEdition:e.originalEdition};
}
export async function instrumentState(c:PoolClient,a:V){
  const original=await originalAuthority(c,a),authorities:V[]=original?[original]:[],events:V[]=[],retained:V[]=[];
  const rows=(await c.query('SELECT * FROM '+instrumentTable+' WHERE claim_id=$1 AND amendment_id=$2 ORDER BY revision',[a.claimId,a.amendmentId])).rows;
  const edition=await packageEditionAt(c,a.supplementEdition.supplementId,a.supplementEdition.revision);if(!edition||edition.sha256!==a.supplementEdition.sha256)return corrupt();
  let prior:V|null=null,pending:V|null=null;const verifiedBytes=new Set<string>();
  for(const row of rows){
    const e=row.event,authority=authorities.at(-1);if(!authority||!e||proposalHash(e)!==row.event_sha256||e.id!==row.id||e.revision!==(prior?.revision??0)+1||
      e.previousSha256!==(prior?.sha256??null)||e.revision!==row.revision||e.previousSha256!==row.previous_sha256||e.actor!==row.actor||e.status!==row.status||
      e.claimId!==a.claimId||e.jobId!==a.jobId||e.branchId!==a.branchId||e.amendmentId!==a.amendmentId||e.customerId!==a.base.customerId||
      e.jobId!==row.job_id||e.branchId!==row.branch_id||e.financialEffect!=='none'||(e.evidence?.versionId??null)!==row.document_version_id||
      row.decision_revision!==authority.originalDecision.revision||row.decision_sha256!==authority.originalDecision.sha256)return corrupt();
    try{
      const expected={expectedRevision:e.revision-1,expectedSha256:e.previousSha256};
      const input=e.action==='record'?{action:e.action,...expected,priorAuthoritySha256:authority.sha256,changeType:e.changeType,signerName:e.signerName,signedDate:e.signedDate,
        effectiveDate:e.effectiveDate,reason:e.reason,evidence:e.evidence,netChangeCents:e.netChangeCents,sourceAllocations:e.sourceAllocations}:{action:e.action,...expected,reviewNote:e.reviewNote};
      const cmd=instrumentInput(input),facts=e.action==='record'?recordedFacts(cmd,authority,pending,authorities,e.actor,e.createdAt):reviewedFacts(cmd,pending,e.actor);
      if(!Object.entries(facts).every(([k,v])=>equal(e[k],v))||proposalHash({claimId:a.claimId,amendmentId:a.amendmentId,...cmd})!==row.request_sha256)return corrupt();
      if(e.action==='record')validateReservations(edition,e.sourceAllocations,[]);
    }catch{return corrupt();}
    const digest=proposalHash(e.evidence);if(!verifiedBytes.has(digest)){await verifyPrivateEvidence(c,a.jobId,e.evidence,false);verifiedBytes.add(digest);}
    const entry:V={...e,sha256:row.event_sha256};events.push(entry);retained.push({event:entry,requestKey:row.request_key,requestSha256:row.request_sha256});
    prior=entry;pending=e.status==='recorded'?entry:null;if(e.status==='verified')authorities.push(verifiedAuthority(entry));
  }
  const clock=(await c.query('SELECT transaction_timestamp() AS snapshot_time')).rows[0].snapshot_time as Date;
  const today=calendarDay(clock.toISOString(),original?.timeZone??'America/Chicago');
  const effective=authorities.filter(v=>v.effectiveDate<=today).at(-1)??null;
  const future=new Map<string,V>();for(const v of authorities)if(v.effectiveDate>today)future.set(v.effectiveDate,v);
  return {original,authorities,latestAuthority:authorities.at(-1)??null,effective,pending,events,retained,edition,
    scenarios:[...(effective?[effective.sourceAllocations]:[]),...[...future.values()].map(v=>v.sourceAllocations),...(pending?[pending.sourceAllocations]:[])] as Allocation[][]};
}
export async function instrumentPreservation(c:PoolClient,claims:string[]){
  const ids=(await c.query('SELECT DISTINCT claim_id,amendment_id FROM '+instrumentTable+' WHERE claim_id=ANY($1::uuid[]) ORDER BY amendment_id,claim_id',[claims])).rows;
  const entries:V[]=[];for(const row of ids){const a=await amendmentAt(c,row.claim_id,row.amendment_id);if(!a)return corrupt();entries.push(...(await instrumentState(c,a)).retained);}
  return entries;
}
