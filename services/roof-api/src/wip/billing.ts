import {exact} from '../estimates/calculation.js';
import {journalEvidence} from './journals.js';
import {registerStage,accepted,pin,cents,note,invalid,type Derive,type Wire} from './review.js';

export const reconcile:Derive=async(c,_ctx,basis,cutoff,input)=>{
  exact(input,['source','documentedCents','includedRetainageCents','billingReference','reconciliationNotes']);
  if(!['document','posted'].includes(input.source))return invalid('Choose documented customer billings or posted contract AR billings');
  const measurement=await accepted(c,basis.contractId,'measurement',cutoff);
  if(!measurement||measurement.cutoff!==cutoff)return invalid('Accept an earned measurement for this exact billing cutoff');
  const posted=await journalEvidence(c,basis,cutoff,'billings'),declared=cents(input.documentedCents);
  if(input.source==='posted'&&declared!=='0')return invalid('Leave documented billings at zero when using posted billings');
  const billed=cents(input.source==='posted'?posted.totalCents:declared);
  const retained=cents(input.includedRetainageCents),gross=BigInt(billed);
  if(BigInt(retained)>gross)return invalid('Retainage included in billings exceeds gross billings');
  const earned=BigInt(measurement.result.cumulativeEarnedCents),difference=earned-gross;
  return {measurement:pin(measurement),forecast:measurement.result.forecast,source:input.source,reference:note(input.billingReference),
    reconciliationNotes:note(input.reconciliationNotes),postedEvidence:posted,postedBillingsCents:posted.totalCents,
    billedBeforeTaxCents:billed,retainedIncludedCents:retained,cumulativeEarnedCents:earned.toString(),
    billedLessPostedCents:(gross-BigInt(posted.totalCents)).toString(),earnedLessBilledCents:difference.toString(),
    underbilledCents:difference>0n?difference.toString():'0',overbilledCents:difference<0n?(-difference).toString():'0',
    position:difference>0n?'Underbilled':difference<0n?'Overbilled':'Balanced',
    exception:gross>BigInt(basis.netSalesCents)?'Billings exceed the converted contract price; reconcile the excess':null,postingAuthorized:false};
};
export function registerWipBilling(...wire:Wire){registerStage(wire,'billing',reconcile);}
