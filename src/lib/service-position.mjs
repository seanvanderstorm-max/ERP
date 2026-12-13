import {handoffReportHash} from './claim-handoff.mjs';
import {checkTicketEvent} from './service-tickets.mjs';

export const billingFlags={unpriced:'Missing cost',unallocated:'Needs billing treatment',held:'On hold',stale:'Evidence changed',awaiting_review:'Awaiting review',awaiting_invoice:'Awaiting external invoice',awaiting_reconciliation:'Awaiting invoice reconciliation',ready_to_handoff:'Ready for handoff',handed_off:'Handed off',reconciled:'Reconciled'};
const countKeys={unpriced:'unpriced',unallocated:'unallocated',held:'held',stale:'stale',awaiting_review:'awaitingReview',awaiting_invoice:'awaitingInvoice',awaiting_reconciliation:'awaitingReconciliation',ready_to_handoff:'readyToHandoff',handed_off:'handedOff',reconciled:'reconciled'};
export const evidenceCategories={all:'All evidence',unpriced:'Missing cost',actual:'Actual costs',charge:'Customer charges',fixed_fee:'Applied to fixed fee',absorbed:'Included, warranty or goodwill',unallocated:'Costs needing treatment',invoice:'External invoices',credit:'External credits',hold:'Holds',stale:'Changed evidence',review:'Packet reviews',handoff:'Controller handoffs',reconciliation:'Invoice reconciliation',evidence:'Other evidence'};
export const positionTotals={actualCents:'Actual service cost',chargeCents:'Customer charges',absorbedCents:'Included, warranty and goodwill costs',unallocatedCents:'Cost awaiting treatment',observedInvoiceCents:'External invoices',observedCreditCents:'External credits',observedNetCents:'Net external invoices'};
export const actualCostKinds={labor_cost:'Labor',part_cost:'Parts',travel_cost:'Mileage',service_expense:'Service expenses',trade_cost:'Subcontractors'};
export const absorbedCostKinds={included_cost:'Service agreement',warranty_cost:'Warranty',goodwill_cost:'Goodwill'};
const money=s=>typeof s==='string'&&/^(?:0|-?[1-9]\d*)$/.test(s);
const hash=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
const natural=n=>Number.isSafeInteger(n)&&n>=0;
const fail=()=>{throw Error('The billing reconciliation could not be verified. Refresh and try again.');};
function validAmounts(row){
  if(!row?.totals||!Object.keys(positionTotals).every(k=>money(row.totals[k]))||
    BigInt(row.totals.observedInvoiceCents)-BigInt(row.totals.observedCreditCents)!==BigInt(row.totals.observedNetCents)||
    !row.counts||!Array.isArray(row.flags)||new Set(row.flags).size!==row.flags.length||row.flags.some(f=>!Object.hasOwn(billingFlags,f)))fail();
  for(const [flag,key] of Object.entries(countKeys)){
    if(!natural(row.counts[key])||row.flags.includes(flag)!==(row.counts[key]>0))fail();
  }
  for(const [labels,values,total] of [[actualCostKinds,row.actualByKind,row.totals.actualCents],[absorbedCostKinds,row.absorbedByKind,row.totals.absorbedCents]]){
    if(!values||Object.keys(labels).some(k=>!money(values[k]))||
      Object.keys(labels).reduce((sum,k)=>sum+BigInt(values[k]),0n)!==BigInt(total))fail();
  }
}
export async function checkPosition(row,ctx,target){
  if(!row||row.jobId!==target.jobId||row.ticketId!==target.ticketId||row.branchId!==target.branchId||
    !ctx.branchIds.includes(row.branchId)||!natural(row.sourceCount)||!natural(row.revision)||!natural(row.ticketRevision)||
    row.ticketRevision<1||row.sourceCount!==row.revision+row.ticketRevision||!hash(row.ticketSha256)||(row.revision===0?row.latestSha256!==null:!hash(row.latestSha256)))fail();
  validAmounts(row);
  const {jobId,ticketId,ticketRevision,ticketSha256,revision,latestSha256}=row;
  if(await handoffReportHash({version:1,jobId,ticketId,ticketRevision,ticketSha256,revision,latestSha256})!==row.positionSha256)fail();
  return row;
}
export function checkSources(page,position,category,cursor,limit){
  if(page?.positionSha256!==position.positionSha256||!Array.isArray(page.items)||page.items.length>limit)fail();
  let prev=cursor;
  for(const row of page.items){
    if(!uuid(row?.id)||prev&&row.id<=prev||!hash(row.sha256)||!natural(row.revision)||row.revision<1||
      !['commercial','field'].includes(row.stream)||!row.title||row.amountCents!==null&&!money(row.amountCents)||
      !Array.isArray(row.categories)||category!=='all'&&!row.categories.includes(category))fail();
    prev=row.id;
  }
  if(page.nextAfterId!==null&&(!page.items.length||page.nextAfterId!==prev))fail();
  return page;
}
export async function checkPositionEvidence(detail,source,position){
  const e=detail?.event;
  if(detail?.stream!==source.stream||e?.id!==source.id||e.revision!==source.revision||e.kind!==source.kind||
    e.sha256!==source.sha256||detail.form?.kind!==source.kind||!Array.isArray(detail.form.fields)||!detail.references||typeof detail.references!=='object')fail();
  await checkTicketEvent(e,position.jobId,position.ticketId);
  const refs=detail.form.fields.filter(f=>f.type==='event-reference'&&Object.hasOwn(e.values,f.key));
  if(refs.length!==Object.keys(detail.references).length)fail();
  for(const f of refs){
    const target=detail.references[f.key],allowed=f.referenceKinds??(f.referenceKind?[f.referenceKind]:[]);
    if(!target||!uuid(target.id)||target.id!==e.values[f.key]||allowed.length&&!allowed.includes(target.kind)||
      !target.title||!hash(target.sha256)||!natural(target.revision)||target.revision<1||
      !['commercial','field'].includes(target.stream)||target.revision>(target.stream==='field'?position.ticketRevision:position.revision))fail();
  }
  return detail;
}
