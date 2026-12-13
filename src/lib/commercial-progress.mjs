// Deterministic commercial application arithmetic. This is a preparation
// primitive, not evidence of a contract, billing authority, invoice, earned
// revenue, retainage release or receipt. All inputs are explicit declarations.
const invalid=message=>{throw Error(message);};
const object=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const money=(x)=>{
 if(typeof x!=='string'||!/^(0|[1-9]\d{0,17})$/.test(x))return invalid('Amounts must be nonnegative whole-cent strings of at most 18 digits.');
 return BigInt(x);
};
const safeText=(x,max)=>typeof x==='string'&&x.trim().length>0&&x.length<=max&&!x.includes('\0')&&x.isWellFormed();
const dates=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;

/**
 * Calculate a proposed progress application from an operator-declared schedule.
 * Inputs are deliberately not linked to an approved contract in this helper;
 * callers must validate authority, prior applications, evidence and scope.
 * currentWorkCents must exclude storedInstalledCents; the latter is solely a
 * transfer of previously stored materials and is not new billing. This pure
 * helper cannot detect if the caller enters the same work in both fields.
 */
export function calculateCommercialProgress(input){
 if(!object(input,['contractReference','scheduleReference','throughDate','lines'])||!safeText(input.contractReference,200)||!safeText(input.scheduleReference,200)||!dates(input.throughDate)||!Array.isArray(input.lines)||!input.lines.length||input.lines.length>100)invalid('An explicit contract reference, schedule, valid through date and 1–100 lines are required.');
 const keys=new Set(),blockers=[],totals={scheduled:0n,previousGross:0n,currentGross:0n,cumulativeGross:0n,completedWork:0n,stored:0n,previousRetainage:0n,currentRetainage:0n};
 const lines=input.lines.map((line,index)=>{
  if(!object(line,['key','description','scheduledCents','previousWorkCents','currentWorkCents','previousStoredCents','newStoredCents','storedInstalledCents','previousRetainageCents','currentRetainageCents','storedMaterials'])||!safeText(line.key,64)||!safeText(line.description,200)||keys.has(line.key))invalid('Every schedule line requires a unique key and description.');
  keys.add(line.key);
  const scheduled=money(line.scheduledCents),previousWork=money(line.previousWorkCents),currentWork=money(line.currentWorkCents),previousStored=money(line.previousStoredCents),newStored=money(line.newStoredCents),installed=money(line.storedInstalledCents),previousRetainage=money(line.previousRetainageCents),currentRetainage=money(line.currentRetainageCents);
  if(!scheduled)invalid('Each schedule line requires a positive scheduled value.');
  if(installed>previousStored)invalid('Installed stored materials cannot exceed the previously stored balance.');
  const previousGross=previousWork+previousStored,currentGross=currentWork+newStored,cumulativeGross=previousGross+currentGross,completedWork=previousWork+currentWork+installed,stored=previousStored-installed+newStored;
  if(cumulativeGross>scheduled)invalid('Cumulative proposed work and stored materials cannot exceed the scheduled line value.');
  if(previousRetainage>previousGross||currentRetainage>currentGross)invalid('Declared retainage cannot exceed its corresponding gross amount.');
  const evidence=line.storedMaterials;
  if(!object(evidence,['eligibility','evidenceReference'])||!['none','unreviewed','declared_eligible','disputed'].includes(evidence.eligibility)||!(evidence.evidenceReference===null||safeText(evidence.evidenceReference,500)))invalid('Stored-material eligibility and evidence must be explicit.');
  if(previousStored+newStored>0n){
   if(evidence.eligibility!=='declared_eligible')blockers.push({lineKey:line.key,code:'stored_material_eligibility_unresolved'});
   if(evidence.evidenceReference===null)blockers.push({lineKey:line.key,code:'stored_material_evidence_missing'});
  }
  for(const [key,value] of Object.entries({scheduled,previousGross,currentGross,cumulativeGross,completedWork,stored,previousRetainage,currentRetainage}))totals[key]+=value;
  return {key:line.key,description:line.description,scheduledCents:scheduled.toString(),previousWorkCents:previousWork.toString(),currentWorkCents:currentWork.toString(),previousStoredCents:previousStored.toString(),newStoredCents:newStored.toString(),storedInstalledCents:installed.toString(),previousGrossCents:previousGross.toString(),currentGrossCents:currentGross.toString(),cumulativeGrossCents:cumulativeGross.toString(),completedWorkCents:completedWork.toString(),storedCents:stored.toString(),remainingCents:(scheduled-cumulativeGross).toString(),previousRetainageCents:previousRetainage.toString(),currentRetainageCents:currentRetainage.toString(),currentLessRetainageCents:(currentGross-currentRetainage).toString(),storedMaterials:{...evidence}};
 });
 return {format:'roofus-commercial-progress-preview-v1',currency:'USD',contractReference:input.contractReference,scheduleReference:input.scheduleReference,throughDate:input.throughDate,inputDefinitions:{currentWorkCents:'New work excluding storedInstalledCents; overlapping input cannot be detected by this calculation.',storedInstalledCents:'Previously stored materials transferred to completed work, not new billing.'},lines,totals:{scheduledCents:totals.scheduled.toString(),previousGrossCents:totals.previousGross.toString(),currentGrossCents:totals.currentGross.toString(),cumulativeGrossCents:totals.cumulativeGross.toString(),completedWorkCents:totals.completedWork.toString(),storedCents:totals.stored.toString(),remainingCents:(totals.scheduled-totals.cumulativeGross).toString(),previousRetainageCents:totals.previousRetainage.toString(),currentRetainageCents:totals.currentRetainage.toString(),currentLessRetainageCents:(totals.currentGross-totals.currentRetainage).toString()},blockers,storedDeclarationsComplete:blockers.length===0,authority:'operator_declared_unverified',releaseEligibility:'not_evaluated',independentReviewRequired:true,financialEffect:'none',postingAuthorized:false,invoiceCreated:false,revenueRecognized:false,cashReceived:false};
}
