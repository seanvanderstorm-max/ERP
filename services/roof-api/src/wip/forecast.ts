import {exact} from '../estimates/calculation.js';
import {registerStage,cents,note,invalid,type Derive,type Wire} from './review.js';

export const forecast:Derive=async(_c,_ctx,basis,cutoff,input)=>{
  exact(input,['method','pendingChanges','forecastCents','policyReference','eligibleCostRules','exclusions']);
  if(input.method!=='cost_to_cost'||input.pendingChanges!=='exclude')return invalid('An explicit cost-to-cost policy excluding unapproved changes is required');
  const total=cents(input.forecastCents);
  if(total==='0')return invalid('Forecast eligible cost must be positive');
  const contract=cents(basis.netSalesCents);
  return {method:'cost_to_cost',pendingChanges:'exclude',contractPriceBasis:'converted_contract_net_sales',approvedContractCents:contract,
    forecastCents:total,cutoff,policyReference:note(input.policyReference),eligibleCostRules:note(input.eligibleCostRules),
    exclusions:note(input.exclusions),forecastLoss:BigInt(total)>BigInt(contract),postingAuthorized:false};
};
export function registerWipForecast(...wire:Wire){registerStage(wire,'forecast',forecast);}
