/**
 * An unconnected, caller-declared retainage review aid. It authenticates no
 * source or evidence, persists nothing, and makes no accounting entries.
 * Amounts must never be treated as verified balances or release authority.
 */
const fail=():never=>{throw Error('Retainage preparation could not be verified');};
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v:unknown,max=200):string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v)&&(v as string&{isWellFormed():boolean}).isWellFormed()?v.trim():fail();
const cents=(v:unknown):string=>typeof v==='string'&&/^(0|[1-9]\d{0,17})$/.test(v)?v:fail();
const date=(v:unknown):string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v?v:fail();
const unique=(seen:Set<string>,value:string)=>{const key=value.toUpperCase();if(seen.has(key))fail();seen.add(key);};
const aging=(asOf:string,dueDate:string|null,balance:bigint)=>{
 if(balance===0n)return {bucket:'no_retained_balance' as const,daysPastDue:null};
 if(!dueDate)return {bucket:'undated' as const,daysPastDue:null};
 const days=Math.floor((Date.parse(asOf+'T00:00:00Z')-Date.parse(dueDate+'T00:00:00Z'))/86400000);
 return {bucket:days<=0?'not_past_due' as const:days<=30?'1_30_days' as const:days<=60?'31_60_days' as const:days<=90?'61_90_days' as const:'over_90_days' as const,daysPastDue:Math.max(0,days)};
};

export function prepareRetainageReview(input:unknown){
 if(!exact(input,['asOf','positions'])||!Array.isArray(input.positions)||!input.positions.length||input.positions.length>100)return fail();
 const asOf=date(input.asOf),ids=new Set<string>(),releaseIds=new Set<string>(),sourceCounts=new Map<string,{reference:string;occurrences:number}>();
 const noteSource=(reference:string)=>{const key=reference.toUpperCase(),existing=sourceCounts.get(key);if(existing)existing.occurrences++;else sourceCounts.set(key,{reference,occurrences:1});};
 let customer=0n,subcontract=0n,customerInAr=0n,customerSeparate=0n,subcontractInAp=0n,subcontractSeparate=0n;
 const positions=input.positions.map(p=>{
  if(!exact(p,['id','side','policy','sourceRef','withheldDate','dueDate','retainedCents','releases','conditions','proposedReleaseCents']))return fail();
  const id=text(p.id,100),sourceRef=text(p.sourceRef),withheldDate=date(p.withheldDate),dueDate=p.dueDate===null?null:date(p.dueDate),retainedCents=cents(p.retainedCents),proposedReleaseCents=cents(p.proposedReleaseCents);
  unique(ids,id);noteSource(sourceRef);
  if(withheldDate>asOf||dueDate!==null&&dueDate<withheldDate||BigInt(retainedCents)===0n)return fail();
  if(p.side!=='customer_receivable'&&p.side!=='subcontract_payable')return fail();
  if(typeof p.policy!=='string'||p.side==='customer_receivable'&&!['included_in_ar','separate_control'].includes(p.policy)||p.side==='subcontract_payable'&&!['included_in_ap','separate_control'].includes(p.policy))return fail();
  if(!Array.isArray(p.releases)||p.releases.length>100||!Array.isArray(p.conditions)||!p.conditions.length||p.conditions.length>20)return fail();
  let released=0n;
  const releases=p.releases.map(r=>{
   if(!exact(r,['id','date','amountCents','sourceRef']))return fail();
   const releaseId=text(r.id,100),releaseDate=date(r.date),amountCents=cents(r.amountCents),releaseSource=text(r.sourceRef);
   unique(releaseIds,releaseId);noteSource(releaseSource);
   if(releaseDate<withheldDate||releaseDate>asOf||BigInt(amountCents)===0n)return fail();
   released+=BigInt(amountCents);return {id:releaseId,date:releaseDate,amountCents,sourceRef:releaseSource};
  });
  const remaining=BigInt(retainedCents)-released;
  if(remaining<0n||BigInt(proposedReleaseCents)>remaining)return fail();
  const conditionIds=new Set<string>(),blockers:string[]=[];
  const conditions=p.conditions.map(c=>{
   if(!exact(c,['key','status','evidenceRef']))return fail();
   const key=text(c.key,100),evidenceRef=c.evidenceRef===null?null:text(c.evidenceRef);
   unique(conditionIds,key);
   if(typeof c.status!=='string'||!['met','unmet','unknown'].includes(c.status))return fail();
   if(c.status!=='met'||evidenceRef===null)blockers.push(key);
   return {key,status:c.status,evidenceRef};
  });
  if(p.side==='customer_receivable'){customer+=remaining;if(p.policy==='included_in_ar')customerInAr+=remaining;else customerSeparate+=remaining;}
  else{subcontract+=remaining;if(p.policy==='included_in_ap')subcontractInAp+=remaining;else subcontractSeparate+=remaining;}
  return {id,side:p.side,policy:p.policy,sourceRef,withheldDate,dueDate,retainedCents,releases,conditions,conditionAssessment:'currently_declared_undated_unverified' as const,declaredReleasedCents:released.toString(),declaredRemainingCents:remaining.toString(),aging:aging(asOf,dueDate,remaining),releaseProposal:{amountCents:proposedReleaseCents,status:BigInt(proposedReleaseCents)===0n?'not_proposed' as const:blockers.length?'blocked' as const:'declared_conditions_met_undated_unverified' as const,blockers}};
 });
 const duplicateSourceReferences=[...sourceCounts.values()].filter(v=>v.occurrences>1);
 return {format:'roofus-retainage-preparation-v1' as const,currency:'USD' as const,asOf,positions,totals:{customerRetainedReceivableCents:customer.toString(),subcontractRetainedPayableCents:subcontract.toString(),customerRetainedAlreadyIncludedInArCents:customerInAr.toString(),customerRetainedSeparateControlCents:customerSeparate.toString(),subcontractRetainedAlreadyIncludedInApCents:subcontractInAp.toString(),subcontractRetainedSeparateControlCents:subcontractSeparate.toString()},duplicateSourceReferences,sourceAuthority:'caller_declared_unverified' as const,financialEffect:'none' as const,postingAuthorized:false as const,releaseAuthorized:false as const};
}
