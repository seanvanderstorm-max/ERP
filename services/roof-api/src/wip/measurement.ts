import {exact} from '../estimates/calculation.js';
import {illustrativeWip} from './illustrative-wip.js';
import {journalEvidence} from './journals.js';
import {registerStage,accepted,pin,cents,note,invalid,type Derive,type Wire} from './review.js';

export const measure:Derive=async(c,_ctx,basis,cutoff,input,previous)=>{
  exact(input,['source','documentedCents','excludedCents','costRegisterReference','eligibilityReason']);
  if(!['document','posted'].includes(input.source))return invalid('Choose a documented register or the posted job costs');
  const forecast=await accepted(c,basis.contractId,'forecast',cutoff);
  if(!forecast)return invalid('Accept a forecast effective on or before this measurement cutoff');
  const posted=await journalEvidence(c,basis,cutoff,'costs'),entered=cents(input.documentedCents),excluded=cents(input.excludedCents);
  if(input.source==='posted'&&entered!=='0')return invalid('Leave the documented amount at zero when using posted costs');
  const gross=BigInt(input.source==='posted'?posted.totalCents:entered);
  if(BigInt(excluded)>gross)return invalid('Excluded costs exceed the selected cumulative cost base');
  const actual=cents((gross-BigInt(excluded)).toString());
  const prior=previous?.result.cumulativeEarnedCents??'0';
  const estimate=illustrativeWip({policy:{method:'cost_to_cost',status:'approved',eligibleCostsReviewed:true,pendingChangeTreatment:'exclude',
    evidenceReference:forecast.result.policyReference.slice(0,200)},approvedContractCents:forecast.result.approvedContractCents,
    eligibleForecastCents:forecast.result.forecastCents,eligibleActualCents:actual,pendingChangeCents:'0',
    priorRecognizedCents:prior,grossBilledCents:'0',retainedIncludedInBilledCents:'0'});
  if(estimate.status==='needs_review')return invalid('Controller review required: '+estimate.reasons.join(', '));
  return {forecast:pin(forecast),previous:previous?pin(previous):null,approvedContractCents:estimate.approvedContractCents,
    forecastCents:estimate.eligibleForecastCents,source:input.source,registerReference:note(input.costRegisterReference),
    eligibilityReason:note(input.eligibilityReason),grossCostCents:gross.toString(),excludedCents:excluded,eligibleActualCents:actual,
    postedCostCents:posted.totalCents,postedEvidence:posted,selectedLessPostedCents:(gross-BigInt(posted.totalCents)).toString(),
    priorEarnedCents:prior,cumulativeEarnedCents:estimate.cumulativeEarnedCents,
    changeFromPriorCents:estimate.adjustmentFromPriorCents,postingAuthorized:false};
};
export function registerWipMeasurement(...wire:Wire){registerStage(wire,'measurement',measure);}
