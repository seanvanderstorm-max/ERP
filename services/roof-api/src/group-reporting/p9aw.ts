import {tracedAccount} from './group-lineage.js';
import {eventField,field,note,noteField,wording,type Rule} from './model.js';
export const actions:Rule[]=[{
  phase:'P9AW',action:'trace_group_account',title:'Trace a consolidated account to its sources',scope:'group',
  fields:[eventField('trial','Adjusted trial balance','build_adjusted_group_trial'),field('accountCode','Group account code','text'),noteField],
  async execute(env,d){
    const code=wording(d.accountCode,80,'a group account code'),{trial,trace}=await tracedAccount(env,d.trial,code);
    return {data:{trial,accountCode:code,reason:note(d.reason)},result:{trace}};
  }
}];
