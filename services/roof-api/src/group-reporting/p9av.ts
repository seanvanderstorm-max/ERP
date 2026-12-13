import {incomeStatement} from './income-statement.js';
import {currentTrial} from './report-trial.js';
import {edition,eventField,note,noteField,type Rule} from './model.js';
export const actions:Rule[]=[{
  phase:'P9AV',action:'prepare_group_income_statement',title:'Prepare the group income statement',scope:'group',
  fields:[eventField('trial','Adjusted trial balance','build_adjusted_group_trial'),noteField],
  async execute(env,d){
    const {event,report}=await currentTrial(env,d.trial);
    return {data:{trial:edition(event),reason:note(d.reason)},result:{statement:incomeStatement(report)}};
  }
}];
