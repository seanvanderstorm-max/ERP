/**
 * Pure synthetic payer-attribution scenario. This does not authenticate an
 * invoice, its debtor, a receipt or a payer; it has no route, persistence,
 * cash/receivable posting, verified bank state or revenue effect.
 */
type PayerRole='carrier'|'homeowner'|'other';
type Stage='unknown'|'reported_received'|'reported_held'|'reported_deposited'|'reported_available'|'reported_reconciled';
type Receipt={receiptReference:string;payerReference:string;payerRole:PayerRole;reportedStage:Stage;reportedAmountCents:string;proposedAllocationCents:string};
type Input={debtorReference:string;invoiceReference:string;invoiceCents:string;pendingSupplementCents:string;receipts:Receipt[]};
const fail=():never=>{throw Error('The illustrative payer scenario could not be verified');};
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const ref=(v:unknown):string=>typeof v==='string'&&v.trim().length>0&&v.length<=200&&!/[\x00-\x1f\x7f]/.test(v)&&(v as string&{isWellFormed():boolean}).isWellFormed()?v:fail();
const money=(v:unknown):bigint=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v)?BigInt(v):fail();

export function illustrativePayerScenario(input:Input){
 if(!exact(input,['debtorReference','invoiceReference','invoiceCents','pendingSupplementCents','receipts'])||!Array.isArray(input.receipts)||input.receipts.length>100)return fail();
 const debtorReference=ref(input.debtorReference),invoiceReference=ref(input.invoiceReference),invoice=money(input.invoiceCents),pending=money(input.pendingSupplementCents);
 if(invoice===0n)return fail();
 const seen=new Set<string>(),blockers:string[]=[];let proposed=0n,reportedHeld=0n;
 const receipts=input.receipts.map(value=>{
  if(!exact(value,['receiptReference','payerReference','payerRole','reportedStage','reportedAmountCents','proposedAllocationCents']))return fail();
  const receiptReference=ref(value.receiptReference),payerReference=ref(value.payerReference);
  if(seen.has(receiptReference)||typeof value.payerRole!=='string'||!['carrier','homeowner','other'].includes(value.payerRole)||typeof value.reportedStage!=='string'||!['unknown','reported_received','reported_held','reported_deposited','reported_available','reported_reconciled'].includes(value.reportedStage))return fail();
  seen.add(receiptReference);const amount=money(value.reportedAmountCents),allocated=money(value.proposedAllocationCents);
  if(amount===0n||allocated>amount)return fail();
  if(value.reportedStage==='reported_held'){reportedHeld+=amount;if(allocated>0n)blockers.push('held_receipt_proposed_for_allocation');}
  if(value.reportedStage==='unknown'&&allocated>0n)blockers.push('receipt_status_not_reported');
  proposed+=allocated;
  return {receiptReference,payerReference,payerRole:value.payerRole,reportedStage:value.reportedStage,reportedAmountCents:amount.toString(),proposedAllocationCents:allocated.toString()};
 });
 if(proposed>invoice)return fail();
 return {format:'roofus-illustrative-payer-scenario-v1',authority:'caller_declared_unverified',debtorReference,invoiceReference,invoiceCents:invoice.toString(),pendingSupplementCentsNotAddedByCalculation:pending.toString(),receipts,proposedAllocationCents:proposed.toString(),remainingProposedInvoiceCents:blockers.length?null:(invoice-proposed).toString(),reportedHeldCents:reportedHeld.toString(),blockers,bankAvailability:'not_verified',receiptSettlement:'not_verified',invoiceAuthority:'not_verified',financialEffect:'none',postingAuthorized:false,revenueCreated:false};
}
