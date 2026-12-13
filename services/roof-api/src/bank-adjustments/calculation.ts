import {exact,estimateText as text} from '../estimates/calculation.js';
import {uuid} from '../production/calculation.js';
import {bankCents,bankDay} from '../bank-preparation/calculation.js';
import {bankItemKey} from '../bank-reviews/calculation.js';
import {balanced} from '../shadow/packet.js';
import {fail} from '../purchasing/issuance-contract.js';
import type {V} from '../material-receipts/calculation.js';

export const kinds=['policy','adjustment'];
const classifications=['bank_fee','interest','source_correction'];
const directions=['deposit','withdrawal'];
function bad(message:string):never{return fail('INVALID_BANK_ADJUSTMENT',400,message);}
const list=(value:unknown,max:number):V[]=>Array.isArray(value)&&value.length<=max?value:bad('A bounded list is required');
const noControls=(value:string)=>!/[\x00-\x1f\x7f-\x9f]/.test(value);
function boundedText(value:unknown,max:number,required=true){
 if(typeof value!=='string'||!noControls(value))bad('Control characters are not permitted');
 return text(value,max,required);
}
function canonicalText(value:unknown,max:number){
 if(typeof value!=='string'||value.length>max||!noControls(value))bad('A bounded reference without control characters is required');
 const result=(value as string).normalize('NFKC').trim().toUpperCase();
 if(!result||result.length>max||!noControls(result))bad('A bounded canonical reference is required');
 return result;
}
function code(value:unknown){const result=canonicalText(value,40);if(!/^[A-Z0-9_-]{1,40}$/.test(result))bad('Treatment codes must be canonical upper-case letters, digits, underscores or hyphens');return result;}
function reference(value:V){exact(value,['jobId','documentId','versionId']);return {jobId:uuid(value.jobId),documentId:uuid(value.documentId),versionId:uuid(value.versionId)};}
function unique(values:string[],message:string){if(new Set(values).size!==values.length)bad(message);}
function originKey(value:unknown){
 if(typeof value!=='string')bad('A canonical bank origin key is required');
 const parts=(value as string).split(':');
 if(parts.length!==3||parts[0]!=='bank')bad('A bank-side origin key is required');
 return bankItemKey(parts[1],parts[2]);
}
function treatment(value:V){
 exact(value,['code','classification','direction','offsetAccountCode','declaration']);
 if(!classifications.includes(value.classification)||!directions.includes(value.direction))bad('Declare a supported bank exception classification and bank direction');
 return {code:code(value.code),classification:value.classification,direction:value.direction,offsetAccountCode:boundedText(value.offsetAccountCode,100),declaration:boundedText(value.declaration,4000,false)};
}
function treatments(value:unknown){
 const rows=list(value,100).map(treatment);unique(rows.map(row=>row.code),'Treatment codes must be distinct after canonical normalization');return rows;
}

/** Inputs contain declarations and source identities only; amounts and journal rows are never accepted. */
export function normalizeBankAdjustment(kind:string,data:V):V{
 if(!kinds.includes(kind))bad('Supported bank adjustment kind required');
 const fields=kind==='policy'?['bankPolicyId','bankPolicyVersionId','profileId','profileVersionId','chartId','chartVersionId','periodId','periodVersionId','enabled','authority','treatments']:['policyId','policyVersionId','reviewId','reviewVersionId','itemKey','treatmentCode','accountingDate','reference','reason','acknowledgeProposedOnly'];
 exact(data,['title','documents','notes',...fields]);
 const documents=list(data.documents,30).map(reference);
 if(!documents.length)bad('Current private evidence is required');unique(documents.map(row=>row.versionId),'Private evidence must be distinct');
 const base={title:text(data.title,200,true),documents,notes:text(data.notes,4000)};
 if(kind==='policy'){
  if(typeof data.enabled!=='boolean')bad('An explicit policy enablement declaration is required');
  return {...base,...Object.fromEntries(['bankPolicyId','bankPolicyVersionId','profileId','profileVersionId','chartId','chartVersionId','periodId','periodVersionId'].map(key=>[key,uuid(data[key])])),enabled:data.enabled,authority:boundedText(data.authority,4000,false),treatments:treatments(data.treatments)};
 }
 if(typeof data.acknowledgeProposedOnly!=='boolean')bad('Explicit proposed-only acknowledgment is required');
 return {...base,policyId:uuid(data.policyId),policyVersionId:uuid(data.policyVersionId),reviewId:uuid(data.reviewId),reviewVersionId:uuid(data.reviewVersionId),itemKey:originKey(data.itemKey),treatmentCode:code(data.treatmentCode),accountingDate:bankDay(data.accountingDate),reference:canonicalText(data.reference,200),reason:boundedText(data.reason,4000),acknowledgeProposedOnly:data.acknowledgeProposedOnly};
}

/** Type/control authorization is separate from the independently reviewed policy's enablement. */
export function validateBankTreatments(data:V,chartData:V,bankAccountCode:string):void{
 const accounts=list(chartData.accounts,1000),bank=accounts.find(account=>account.code===bankAccountCode);
 unique(accounts.map(account=>account.code),'Chart account codes must be distinct');
 if(!bank||bank.type!=='asset'||bank.control!=='bank'||bank.active!==true||bank.postable!==true)bad('An active postable bank asset control is required');
 for(const rule of treatments(data.treatments)){
  const offset=accounts.find(account=>account.code===rule.offsetAccountCode);
  if(!offset||offset.code===bankAccountCode||offset.active!==true||offset.postable!==true||offset.control!=='none')bad('Each treatment requires a distinct active postable non-control offset account');
  const allowed=rule.classification==='source_correction'?['asset','liability']:rule.classification==='interest'&&rule.direction==='deposit'?['income']:['expense'];
  if(!allowed.includes(offset.type))bad('The offset account type must match the declared bank exception treatment');
 }
}

/** Derive a balanced proposal from one reviewed bank observation; this does not post or resolve it. */
export function bankAdjustmentCalculation(data:V,policyRules:V,item:V,disposition:V,periodData:V,reviewEndsOn:string):V{
 const normalized=normalizeBankAdjustment('adjustment',data),rules=treatments(policyRules.treatments),selected=rules.find(rule=>rule.code===normalized.treatmentCode);
 if(policyRules.enabled!==true||!selected)bad('Select an enabled policy and its exact declared treatment');
 const bankAccountCode=boundedText(policyRules.bankAccountCode,100);
 if(selected.offsetAccountCode===bankAccountCode)bad('The offset account must differ from the bank control');
 if(!item||item.side!=='bank'||item.key!==originKey(item.key)||item.key!==bankItemKey(item.importVersionId,item.lineId)||item.key!==normalized.itemKey)bad('The exact canonical reviewed bank origin is required');
 const observedOn=bankDay(item.date),postedOn=bankDay(item.postedDate),amountCents=bankCents(item.amountCents,true);
 if(observedOn!==postedOn)bad('The reviewed bank observation date must equal its retained source date');
 if(!disposition||disposition.itemKey!==item.key||disposition.classification!==selected.classification)bad('The current reviewed bank classification must match the declared treatment');
 const movement=BigInt(amountCents),direction=movement>0n?'deposit':'withdrawal';
 if(selected.direction!==direction)bad('The treatment direction must match the exact signed bank observation');
 const startsOn=bankDay(periodData.startsOn),endsOn=bankDay(periodData.endsOn),cutoff=bankDay(reviewEndsOn),day=normalized.accountingDate;
 if(periodData.requestedState!=='open'||startsOn>endsOn||day<observedOn||day>cutoff||day<startsOn||day>endsOn||day>new Date().toISOString().slice(0,10))bad('Accounting date must follow the bank observation, be within the reviewed cutoff and open policy period, and not be future dated');
 const magnitude=(movement<0n?-movement:movement).toString(),bankDebit=direction==='deposit'?magnitude:'0',bankCredit=direction==='withdrawal'?magnitude:'0';
 const rows=[{accountCode:bankAccountCode,component:'bank',debitCents:bankDebit,creditCents:bankCredit},{accountCode:selected.offsetAccountCode,component:'offset',debitCents:bankCredit,creditCents:bankDebit}];
 return {currency:'USD',stage:'proposed_unposted',bankMovementCents:amountCents,...balanced(rows),rows,treatment:selected};
}
