import {adjustedTrial,trialAnchor} from './report-trial.js';
import {note,noteField,type Rule} from './model.js';

export const actions:Rule[]=[{
  phase:'P9AT',action:'build_adjusted_group_trial',title:'Build the adjusted group trial balance',scope:'group',fields:[noteField],
  async execute(env,d){
    const report=await adjustedTrial(env);
    return {data:{reason:note(d.reason)},result:{report,basis:trialAnchor(env)}};
  }
}];
