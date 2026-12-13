import {createHash} from 'node:crypto';

/**
 * Unconnected commercial schedule PREPARATION contract. This module has no
 * route, storage, membership lookup, policy approval or accounting effects.
 * Every source and actor passed here is unverified caller input. An eventual
 * service must lock and recheck real scoped identities and retained source
 * versions within the same transaction as any persisted review decision.
 */
type Source={jobId:string;branchId:string;contractId:string;contractVersionId:string;contractSnapshotSha256:string};
type Line={key:string;description:string;scheduledCents:string};
type Schedule={source:Source;throughDate:string;contractAmountBasis:'net_sales'|'total_with_tax';declaredContractCents:string;lines:Line[]};
type Candidate={format:'roofus-sov-preparation-v1';schedule:Schedule;scheduledTotalCents:string;sourceAuthority:'caller_declared_unverified';progressAssessment:'not_evaluated';storedMaterialsAssessment:'not_evaluated';financialEffect:'none';postingAuthorized:false};
const fail=():never=>{throw Error('Commercial schedule preparation could not be verified');};
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const uuid=(v:unknown):string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)?v.toLowerCase():fail();
const sha=(v:unknown):string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)?v:fail();
const cents=(v:unknown):string=>typeof v==='string'&&/^(0|[1-9]\d{0,17})$/.test(v)?v:fail();
const text=(v:unknown,max:number):string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v)&&(v as string&{isWellFormed():boolean}).isWellFormed()?v.trim():fail();
const date=(v:unknown):string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v?v:fail();
function source(v:unknown):Source{
 if(!exact(v,['jobId','branchId','contractId','contractVersionId','contractSnapshotSha256']))return fail();
 return {jobId:uuid(v.jobId),branchId:uuid(v.branchId),contractId:uuid(v.contractId),contractVersionId:uuid(v.contractVersionId),contractSnapshotSha256:sha(v.contractSnapshotSha256)};
}

/** Normalize only bounded explicit declarations; no authority is inferred. */
export function prepareCommercialSchedule(input:unknown):{candidate:Candidate;sha256:string}{
 if(!exact(input,['source','throughDate','contractAmountBasis','declaredContractCents','lines'])||!Array.isArray(input.lines)||!input.lines.length||input.lines.length>100||typeof input.contractAmountBasis!=='string'||!['net_sales','total_with_tax'].includes(input.contractAmountBasis))return fail();
 const s=source(input.source),throughDate=date(input.throughDate),declaredContractCents=cents(input.declaredContractCents),seen=new Set<string>();
 if(BigInt(declaredContractCents)===0n)return fail();
 let total=0n;
 const lines:Line[]=input.lines.map(item=>{
  if(!exact(item,['key','description','scheduledCents']))return fail();
  const key=text(item.key,64).toUpperCase(),description=text(item.description,200),scheduledCents=cents(item.scheduledCents);
  if(!/^[A-Z0-9_.:-]+$/.test(key)||seen.has(key)||BigInt(scheduledCents)===0n)return fail();
  seen.add(key);total+=BigInt(scheduledCents);return {key,description,scheduledCents};
 });
 if(total!==BigInt(declaredContractCents))return fail();
 const schedule:Schedule={source:s,throughDate,contractAmountBasis:input.contractAmountBasis as Schedule['contractAmountBasis'],declaredContractCents,lines};
 const candidate:Candidate={format:'roofus-sov-preparation-v1',schedule,scheduledTotalCents:total.toString(),sourceAuthority:'caller_declared_unverified',progressAssessment:'not_evaluated',storedMaterialsAssessment:'not_evaluated',financialEffect:'none',postingAuthorized:false};
 return {candidate,sha256:createHash('sha256').update(JSON.stringify(candidate)).digest('hex')};
}

/**
 * Check a review *proposal* against caller-supplied values. This does not
 * authenticate either actor, fetch the contract, acquire locks, persist an
 * approval, or make a legal/financial determination. No browser-supplied
 * actor/source may be trusted by an eventual production command handler.
 */
export function checkCommercialScheduleReview(input:unknown){
 if(!exact(input,['schedule','submittedSha256','expectedSha256','preparedBy','reviewer','currentSource']))return fail();
 const preparedBy=uuid(input.preparedBy),reviewer=uuid(input.reviewer),submitted=sha(input.submittedSha256),expected=sha(input.expectedSha256);
 if(preparedBy===reviewer)return fail();
 const calculated=prepareCommercialSchedule(input.schedule),current=source(input.currentSource);
 if(submitted!==expected||submitted!==calculated.sha256||JSON.stringify(current)!==JSON.stringify(calculated.candidate.schedule.source))return fail();
 return {status:'review_proposal_only' as const,independentActorsDeclared:true,sourceAuthority:'caller_declared_unverified' as const,
  progressAssessment:'not_evaluated' as const,storedMaterialsAssessment:'not_evaluated' as const,financialEffect:'none' as const,postingAuthorized:false as const,reviewPersisted:false as const,sha256:calculated.sha256};
}
