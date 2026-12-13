import {applicationSource,digest,same,uid,validPin} from './collection-applications.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {validCollectionEvidence} from './mortgage-endorsements.mjs';
import {handoffByteHash,handoffReportHash} from './retained-report-hash.mjs';
import {promiseDay} from './collection-promise-as-of.mjs';

export const handoffSections={billing:'Include invoice disputes and promises',claims:'Include claim cases',cash:'Include accounting evidence',documents:'Include private document references'};
export const jobHandoffPath=job=>'/v1/jobs/'+job.id+'/collections-handoff';
export function jobHandoffGrants(ctx){
  const can=g=>ctx.grants.includes(g);
  return {billing:can('billing:read'),claims:can('claims:read'),cash:can('billing:read')&&can('cash:read'),documents:can('documents:read')};
}
export function handoffSelection(date,sections,ctx,today=promiseDay()){
  const rights=jobHandoffGrants(ctx),query={asOfDate:date};
  if(!validDueDate(date)||date>today)throw Error('Choose a cutoff date through today in the Texas office.');
  if(!sections.billing&&!sections.claims)throw Error('Include invoice collections, claim collections, or both.');
  if(sections.cash&&!sections.billing)throw Error('Include invoice collections to review accounting evidence.');
  for(const k of Object.keys(handoffSections)){
    if(sections[k]&&!rights[k])throw Error('Reopen the job to verify your current collection permissions.');
    query[k]=sections[k]?'include':'omit';
  }
  return query;
}
export function datedCasePath(row,job){
  if(row.kind==='promise')return '/v1/jobs/'+job.id+'/collection-promises/'+row.recordId;
  if(row.kind==='dispute')return '/v1/jobs/'+job.id+'/collection-disputes/'+row.recordId;
  const claim='/v1/claims/'+row.claimId;
  if(row.kind==='held_check')return claim+'/held-checks/'+row.recordId;
  if(row.kind==='depreciation')return claim+'/depreciation-file';
  return null;
}
const amount=v=>typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v);
const text=v=>typeof v==='string'&&Boolean(v.trim());
const optionalText=v=>v===null||text(v);
const fail=()=>{throw Error('The dated collections handoff could not be verified. Prepare it again.');};
function validDatedCase(v,job,r){
  if(!v||!uid(v.recordId)||!validPin(v.source)||!text(v.title)||!text(v.status)||!(v.amountCents===null||amount(v.amountCents))||
    !datedCasePath(v,job)||v.apiPath!==datedCasePath(v,job)||!Array.isArray(v.evidence))return false;
  if(['promise','dispute'].includes(v.kind)?!r.sections.billing||v.claimId!==null:!r.sections.claims||!uid(v.claimId))return false;
  if(v.kind==='held_check'&&v.mortgageCasePath!==null&&v.mortgageCasePath!==v.apiPath+'/mortgage-case')return false;
  return v.evidence.some(i=>same(i.event,v.source))&&v.evidence.every(item=>item&&validPin(item.event)&&text(item.actor)&&text(item.action)&&optionalText(item.sourceReference)&&Number.isFinite(Date.parse(item.recordedAt))&&
    promiseDay(item.recordedAt)<=r.asOfDate&&(item.evidence===null||validCollectionEvidence(item.evidence)&&(item.evidence.kind!=='job_document'||r.sections.documents)));
}
const heldFields=['grossHeldCents','availableCents','disputedCents','supersededCents','returnedHeldCents','releasedCents'];
function heldBalance(o){return o&&heldFields.every(k=>amount(o[k]))&&BigInt(o.grossHeldCents)===['availableCents','disputedCents','supersededCents','returnedHeldCents'].reduce((a,k)=>a+BigInt(o[k]),0n);}
function validHeld(o,sources,day){
  if(!heldBalance(o)||o.netObservedHeldCents!==String(BigInt(o.grossHeldCents)-BigInt(o.supersededCents))||!Array.isArray(sources))return false;
  const seen=new Set(),totals=Object.fromEntries(heldFields.map(k=>[k,0n]));
  for(const s of sources){
    if(!heldBalance(s)||!uid(s.checkId)||seen.has(s.checkId)||!uid(s.claimId)||!text(s.checkReference)||!text(s.sourceReference)||!validDueDate(s.checkDate)||s.checkDate>day||
      !amount(s.faceCents)||BigInt(s.faceCents)!==BigInt(s.grossHeldCents)+BigInt(s.releasedCents)||!validPin(s.registration)||s.registration.revision!==1||
      !validPin(s.source)||s.apiPath!=='/v1/claims/'+s.claimId+'/held-checks/'+s.checkId||!Array.isArray(s.releases)||
      !(s.stop===null||validPin(s.stop))||!(s.returned===null||validPin(s.returned))||
      !(s.replacement===null||s.stop&&uid(s.replacement.checkId)&&s.replacement.checkId!==s.checkId&&validPin(s.replacement.event)&&validPin(s.replacement.source)))return false;
    if(!s.stop&&s.disputedCents!=='0'||!s.replacement&&s.supersededCents!=='0'||(!s.returned||s.stop)&&s.returnedHeldCents!=='0'||
      (s.stop||s.returned)&&s.availableCents!=='0')return false;
    seen.add(s.checkId);let released=0n,latest=s.registration;
    for(const release of s.releases){
      if(!validPin(release)||release.revision<=latest.revision||release.checkId!==s.checkId||!text(release.releaseReference)||!text(release.sourceReference)||
        !validDueDate(release.releaseDate)||release.releaseDate<s.checkDate||release.releaseDate>day||!amount(release.amountCents)||release.amountCents==='0')return false;
      latest=release;released+=BigInt(release.amountCents);
    }
    if(released!==BigInt(s.releasedCents)||s.source.id!==latest.id||s.source.revision!==latest.revision||s.source.sha256!==latest.sha256)return false;
    for(const k of heldFields)totals[k]+=BigInt(s[k]);
  }
  return heldFields.every(k=>o[k]===String(totals[k]));
}
const cashFields=['recordedReceiptCents','nativePreparationReceiptCents','externallyAppliedToJobCents','nativeOnlyAppliedToJobCents','matchedApplicationCents'];
const normalized=s=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
function validCash(c,sections){
  if(!c||c.financialEffect!=='none'||c.bankClearanceVerified!==false||!cashFields.every(k=>amount(c[k]))||![c.receipts,c.matches,c.exceptions].every(Array.isArray))return false;
  const sums=[0n,0n,0n,0n,0n],matching=new Set();
  for(const receipt of c.receipts){
    if(!receipt||!['externally_recorded','native_preparation','needs_reconciliation'].includes(receipt.status)||!Array.isArray(receipt.applications)||!receipt.applications.length||
      !receipt.applications.every(a=>a&&applicationSource(a.source)&&[a.sourceSystem,a.accountReference,a.invoiceReference,a.applicationReference,a.receiptReference,a.receiptTrace,a.payerName,a.payerRole].every(text)&&
        validDueDate(a.applicationDate)&&validDueDate(a.receiptDate)&&amount(a.receiptCents)&&amount(a.appliedCents)))return false;
    if(receipt.status==='needs_reconciliation'){
      if(receipt.receiptCents!==null||receipt.appliedToJobCents!==null)return false;
      continue;
    }
    if(![receipt.receiptReference,receipt.receiptTrace,receipt.payerRole,receipt.payerName].every(text)||!validDueDate(receipt.receiptDate)||!amount(receipt.receiptCents)||!amount(receipt.appliedToJobCents)||
      BigInt(receipt.appliedToJobCents)>BigInt(receipt.receiptCents))return false;
    const groups=new Map();
    for(const a of receipt.applications){
      if(a.receiptCents!==receipt.receiptCents||a.receiptDate!==receipt.receiptDate||normalized(a.payerName)!==normalized(receipt.payerName)||a.payerRole!==receipt.payerRole)return false;
      const key=JSON.stringify([normalized(a.invoiceReference),normalized(a.applicationReference)]),old=groups.get(key);
      if(old&&(a.appliedCents!==old.amount||a.applicationDate!==old.day))return false;
      groups.set(key,{amount:a.appliedCents,day:a.applicationDate,external:Boolean(old?.external)||a.source.kind==='external'});
    }
    let external=0n,native=0n;
    for(const part of groups.values()){if(part.external)external+=BigInt(part.amount);else native+=BigInt(part.amount);}
    const externallyRecorded=receipt.applications.some(a=>a.source.kind==='external');
    if(receipt.status!==(externallyRecorded?'externally_recorded':'native_preparation')||String(external+native)!==receipt.appliedToJobCents)return false;
    sums[externallyRecorded?0:1]+=BigInt(receipt.receiptCents);sums[2]+=external;sums[3]+=native;
  }
  for(const m of c.matches){
    if(!m||!uid(m.targetId)||!validPin(m.event)||matching.has(m.event.id)||!amount(m.amountCents)||!applicationSource(m.source)||
      ![m.receiptReference,m.invoiceReference,m.applicationReference].every(text)||!['accepted_preparation','externally_recorded'].includes(m.sourceStatus)||
      (m.kind==='promise'?m.claimId!==null:m.kind!=='depreciation'||!sections.claims||!uid(m.claimId)))return false;
    matching.add(m.event.id);sums[4]+=BigInt(m.amountCents);
  }
  return c.exceptions.every(v=>v&&text(v.reason)&&Array.isArray(v.sourceReferences)&&v.sourceReferences.every(text))&&cashFields.every((k,i)=>c[k]===String(sums[i]));
}
export async function verifyDatedHandoff(r,job,query,ctx){
  if(!r||r.format!=='roofus-collections-handoff-v1'||r.financialEffect!=='none'||!digest(r.sha256)||r.jobId!==job.id||r.branchId!==job.branchId||
    !ctx.branchIds.some(id=>id.toLowerCase()===r.branchId)||r.asOfDate!==query.asOfDate||r.timeZone!=='America/Chicago'||r.basis!=='recorded_by_day'||!r.sections||
    !Object.keys(handoffSections).every(k=>r.sections[k]===(query[k]==='include')&&(!r.sections[k]||jobHandoffGrants(ctx)[k]))||
    !Array.isArray(r.cases)||!r.cases.every(c=>validDatedCase(c,job,r))||new Set(r.cases.map(c=>c.kind+'/'+c.recordId)).size!==r.cases.length||
    (r.sections.claims?!validHeld(r.observedFunds,r.observedFundSources,r.asOfDate):r.observedFunds!==null||r.observedFundSources!==null)||(r.sections.cash?!validCash(r.cash,r.sections):r.cash!==null))fail();
  const {sha256,...facts}=r;if(await handoffReportHash(facts)!==sha256)fail();
  return r;
}
export async function verifiedHandoffFile(response,expected){
  const id=response.headers.get('x-export-id'),hash=response.headers.get('x-content-sha256');
  if(!uid(id)||!digest(hash)||!response.headers.get('content-type')?.toLowerCase().startsWith('application/json'))fail();
  const bytes=await response.arrayBuffer();
  if(await handoffByteHash(bytes)!==hash)fail();
  const r=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!same(r,expected))fail();
  return {id,blob:new Blob([bytes],{type:'application/json'})};
}
