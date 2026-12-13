import {pinnedOperation,unused} from './common.js';
import {field,operation,pin,reference,type Definition} from './journal.js';
import {internalCharge,rateAccess} from './p8cf.js';
import {moneyReview} from './stock-value-position.js';
export const recovery='pair_equipment_cost_recovery';
export const actions:Definition[]=[{
  phase:'P8CG',action:recovery,title:'Pair an internal equipment charge with recovery',review:true,access:rateAccess,actionGrants:moneyReview,
  fields:[operation('charge','Job equipment charge',internalCharge,'allocated'),field('evidence','Recovery review reference','text')],
  async execute(env,d){
    const c=await pinnedOperation(env,d.charge,internalCharge,'allocated');await unused(env,recovery,c.recordId);
    const r=c.result,value=BigInt(r.internalCents);
    return {status:'paired',data:{charge:pin(c),evidence:reference(d.evidence)},
      result:{identity:c.recordId,equipmentId:r.equipmentId,jobId:r.jobId,jobNumber:r.jobNumber,effectiveDate:r.effectiveDate,
        jobChargeCents:String(value),internalRecoveryCents:String(-value),companyNetCents:'0',externalCents:'0',
        summary:'Job '+r.jobNumber+' retains the internal charge with an equal company recovery.'}};
  }
}];
