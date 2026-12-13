import {id,type V} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {field,history,notFound,pin,reference,table,type Definition,type Env} from './journal.js';
import {pinnedOperation,unused} from './common.js';
import {cents,proportionalSlice,stockUnits} from './stock-value-math.js';
import {decimal} from './balance.js';
import {apportioned,valuationTrail} from './stock-movement-value.js';
import {lineAccess,payableLine} from './stock-payable-source.js';
import {moneyReview} from './stock-value-position.js';

const action='allocate_inventory_supplier_credit',returns='value_supplier_stock_return',overcharge='reconcile_stock_purchase_price',closedPrice='correct_closed_inventory_cost';
async function priceRecovery(env:Env,source:V,receipt:V,claim:V,creditDay:string){
  const total=stockUnits(source.result.baseQuantity),premium=BigInt(claim.result.differenceCents);
  let issuedClaim=false,priorReturns=0n,overlappingReturns=0n,embedded=0n,day=creditDay;
  for(const e of await valuationTrail(env,receipt.recordId,source.recordId)){
    const effect=e.result.valueEffect??Object.values(e.result.valueEffects??{})[0] as V|undefined;
    if(effect&&effect.day>day)day=effect.day;
    if(e.recordId===claim.recordId)issuedClaim=true;
    if(e.operation!==returns||e.data.receipt.recordId!==source.recordId)continue;
    const take=stockUnits(e.result.baseQuantity);
    if(issuedClaim){
      overlappingReturns+=take;
      // Legacy supplier returns recorded the gross receipt basis before explicit price-credit shares existed.
      const gross=BigInt(e.result.historicalReceiptBasisCents);
      embedded+=e.result.embeddedPricePremiumCents!==undefined?BigInt(e.result.embeddedPricePremiumCents):
        proportionalSlice(gross,total,priorReturns,take)-proportionalSlice(gross-premium,total,priorReturns,take);
    }
    priorReturns+=take;
  }
  if(!issuedClaim)return conflict('Verify the original invoice price reconciliation for this source.');
  return {eligible:total-overlappingReturns,priorReturns,embedded,day};
}
export const actions:Definition[]=[{phase:'P8BH',action,title:'Allocate a supplier credit to an inventory claim',review:true,access:lineAccess,actionGrants:moneyReview,
  fields:[field('credit','Supplier credit line','payable-credit'),{...field('claim','Return or price review','operation'),referenceActions:[returns,overcharge,closedPrice]},
    field('amountCents','Credit allocation (USD)','money'),field('reference','Credit application reference','text')],
  async execute(env,d){
    const credit=await payableLine(env,d.credit,'credit'),amount=cents(d.amountCents),ref=reference(d.reference);
    const current=(await history(env.c,env.branchId,id(d.claim?.recordId))).at(-1)?.event;
    if(!current)return notFound();
    if(![returns,overcharge,closedPrice].includes(current.operation))return conflict('Choose a valued inventory return or a supplier price review.');
    const isReturn=current.operation===returns;
    const claim=await pinnedOperation(env,d.claim,current.operation,isReturn?'valued':current.operation===closedPrice?'corrected':'reconciled');
    const claimAmount=BigInt(isReturn?claim.result.returnCostCents:claim.result.differenceCents);
    const source=isReturn?await pinnedOperation(env,claim.data.receipt,'value_provisional_receipt','provisional'):
      await pinnedOperation(env,claim.data.provisional,'value_provisional_receipt','provisional');
    const receipt=(await history(env.c,env.branchId,source.data.receipt.recordId,source.data.receipt.revision)).at(-1)?.event;
    if(!receipt||receipt.sha256!==source.data.receipt.sha256||receipt.result.vendorId!==credit.vendorId||receipt.result.jobId!==credit.jobId||
       receipt.result.lineKey!==credit.purchaseLineKey||credit.date<receipt.result.effectiveDate)return conflict('The credit must match the supplier, job and purchase line of the inventory claim.');
    const origin=receipt.data.receipt,native=(await env.c.query('SELECT snapshot,snapshot_sha256 FROM roof_ops.material_receipt_version WHERE record_id=$1 AND number=$2',[origin.recordId,origin.revision])).rows[0];
    if(!native||native.snapshot_sha256!==origin.sha256||proposalHash(native.snapshot)!==origin.sha256||native.snapshot.branchId!==env.branchId||native.snapshot.issueId!==credit.issueId)
      return conflict('Select a supplier credit for the original purchase order of this receipt.');
    const key=proposalHash([credit.pin.recordId,credit.pin.allocationId,credit.pin.lineKey]),identity=proposalHash([key,ref.trim().toLowerCase()]);
    await unused(env,action,identity);
    const candidates=(await env.c.query('SELECT record_id FROM '+table+" WHERE branch_id=$1 AND (operation=$2 OR operation='terminate_prepaid_expense') AND revision=1 AND (event#>>'{result,creditKey}'=$3 OR event#>>'{result,claimId}'=$4)",
      [env.branchId,action,key,claim.recordId])).rows;
    let appliedCredit=0n,appliedClaim=0n;
    for(const r of candidates){const e=(await history(env.c,env.branchId,r.record_id)).at(-1)!.event;
      if(e.result.creditKey===key)appliedCredit+=BigInt(e.result.refundCents??e.result.amountCents);
      if(e.result.claimId===claim.recordId)appliedClaim+=BigInt(e.result.amountCents);
    }
    const available=credit.amount<0n?-credit.amount:credit.amount;
    const state=isReturn?null:await priceRecovery(env,source,receipt,claim,credit.date),unclaimed=claimAmount-appliedClaim-(state?.embedded??0n);
    if(amount<=0n||amount>available-appliedCredit||amount>unclaimed||state&&state.eligible<=0n)return conflict('The allocation must fit the unused credit and the part of this claim still available after supplier returns.');
    const allocation=state?await apportioned(env,receipt.recordId,source.stockId,source.result.baseUnit,state.day,-amount,state.eligible):null;
    const effectiveDate=state?.day??(credit.date>claim.result.valueEffect.day?credit.date:claim.result.valueEffect.day);
    return {stockId:claim.stockId,status:'allocated',data:{claim:pin(claim),credit:credit.pin,provisional:pin(source),amountCents:String(amount),reference:ref},result:{
      identity,creditKey:key,claimId:claim.recordId,amountCents:String(amount),remainingCreditCents:String(available-appliedCredit-amount),
      outstandingClaimCents:String(unclaimed-amount),vendorId:credit.vendorId,effectiveDate,creditDate:credit.date,creditPurpose:isReturn?'supplier_return':'price_overcharge',
      priceCreditCents:isReturn?'0':String(amount),...(state&&allocation?{eligibleQuantity:decimal(state.eligible),priorSupplierReturnQuantity:decimal(state.priorReturns),
        alreadyClaimedPriceCents:String(state.embedded),inventoryChangeCents:String(allocation.held),issuedCostChangeCents:String(-amount-allocation.held),
        inventoryByPool:allocation.parts,valueEffects:allocation.effects,sourceQuantities:{}}:{}),
      summary:isReturn?'Applied a supplier credit to the existing return claim.':'Reduced the source material cost by the supplier price credit and retained its allocation by stock pool.'}};
  }}];
