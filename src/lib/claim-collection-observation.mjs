import {dollarsToCents,centsToDollars} from './supplement-format.mjs';

export const collectionCategories=[['joint_payee','Joint payee'],['mortgage_endorsement','Mortgage endorsement'],['held_funds','Held funds'],['depreciation','Depreciation'],['documentation','Documents needed'],['dispute','Dispute'],['other','Other']];
export const collectionStatuses=[['unknown','Unknown'],['action_needed','Action needed'],['waiting','Waiting'],['resolved','Reported resolved'],['not_applicable','Not applicable']];
export const collectionParties=[['not_recorded','Not recorded'],['debtor','Debtor'],['payer','Payer'],['joint_payee','Joint payee'],['mortgagee','Mortgage company'],['carrier','Insurance carrier'],['other','Other']];
export const collectionStages=[['not_recorded','Not recorded'],['check_reported_received','Check reported received'],['deposit_reported','Deposit reported'],['availability_reported','Availability reported'],['reconciliation_reported','Reconciliation reported']];
const has=(list,value)=>list.some(([key])=>key===value);
const fail=()=>{throw Error('The collection observation could not be verified. Refresh and try again.');};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const same=(a,b)=>uuid(a)&&uuid(b)&&a.toLowerCase()===b.toLowerCase();
const day=x=>typeof x==='string'&&(x===''||/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x);
const bounded=(x,n,required=false)=>typeof x==='string'&&x.length<=n&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(x)&&(!required||!!x.trim());

export function emptyCollectionObservation(){return {title:'',category:'other',status:'unknown',partyRole:'not_recorded',partyName:'',amount:'',fundsStage:'not_recorded',observedDate:'',followUpDate:'',notes:''};}
export function collectionFormFromRecord(record){const {amountCents,...data}=record.data;return {...data,amount:amountCents===null?'':centsToDollars(amountCents)};}
export function collectionFormPayload(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='amount,category,followUpDate,fundsStage,notes,observedDate,partyName,partyRole,status,title')throw Error('Review the collection observation fields.');
 const amountCents=value.amount===''?null:dollarsToCents(value.amount);
 if(amountCents!==null&&amountCents.length>15)throw Error('Amount is too large.');
 const {amount,...rest}=value,data={...rest,amountCents};
 if(!validCollectionData(data))throw Error('Review the collection observation fields.');return data;
}
export function validCollectionData(d){return !!d&&typeof d==='object'&&!Array.isArray(d)&&Object.keys(d).sort().join(',')==='amountCents,category,followUpDate,fundsStage,notes,observedDate,partyName,partyRole,status,title'&&bounded(d.title,200,true)&&has(collectionCategories,d.category)&&has(collectionStatuses,d.status)&&has(collectionParties,d.partyRole)&&bounded(d.partyName,200)&&(d.amountCents===null||typeof d.amountCents==='string'&&/^(0|[1-9]\d{0,14})$/.test(d.amountCents))&&has(collectionStages,d.fundsStage)&&day(d.observedDate)&&day(d.followUpDate)&&bounded(d.notes,4000);}
/** Validate identity, scope and pin before presenting private observation data. */
export function verifyCollectionObservation(record,claim,ctx){
 if(!record||!claim||!ctx||!same(record.tenantId,ctx.tenantId)||!same(record.entityId,ctx.entityId)||!uuid(record.id)||!same(record.claimId,claim.id)||!same(record.jobId,claim.jobId)||!same(record.branchId,claim.branchId)||!Array.isArray(ctx.branchIds)||!ctx.branchIds.some(branch=>same(branch,record.branchId))||!Number.isSafeInteger(claim.revision)||claim.revision<1||!Number.isSafeInteger(record.revision)||record.revision<1||typeof record.sourceStale!=='boolean'||!record.source||!uuid(record.source.claimVersionId)||!same(record.source.jobId,claim.jobId)||!same(record.source.branchId,claim.branchId)||!same(record.source.claimSnapshot?.id,claim.id)||!same(record.source.claimSnapshot?.jobId,claim.jobId)||!same(record.source.claimSnapshot?.branchId,claim.branchId)||!Number.isSafeInteger(record.source.claimRevision)||record.source.claimRevision<1||record.source.claimRevision>claim.revision||record.source.claimSnapshot?.revision!==record.source.claimRevision||record.sourceStale!==(record.source.claimRevision!==claim.revision)||!validCollectionData(record.data))return fail();
 return record;
}
export function collectionLabel(list,value){return list.find(([key])=>key===value)?.[1]??'Unavailable';}
