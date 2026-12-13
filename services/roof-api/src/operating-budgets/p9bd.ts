import {bad,code,note,rule,wording,type Rule} from './model.js';
import {editable,unique} from './dimensions.js';
export const actions:Rule[]=[rule('P9BD',(env,d)=>{
  editable(env);if(!['income','cost_of_sales','expense','asset'].includes(d.classification))return bad('Choose a supported budget account classification.');
  const account={code:code(d.code),label:wording(d.label,160,'an account name'),classification:d.classification};
  unique(env.book.accounts,'code',account.code);
  return {data:{...account,reason:note(d.reason)},result:{account,set:{accounts:[...env.book.accounts,account]}}};
})];
