import {currentReconciliation} from './management-evidence.js';
import {edition,note,rule,wording} from './model.js';
export const actions=[rule('P9EQ',(env,d)=>{
  const {reconciled,analysis}=currentReconciliation(env,d.reconciliation),commentary=wording(d.commentary,3000,'management commentary');
  const prior=env.history.findLast(e=>e.action==='write_management_commentary'&&e.data.reconciliation.sha256===reconciled.sha256);
  return {data:{reconciliation:edition(reconciled),commentary,reason:note(d.reason)},result:{analysis:edition(analysis),commentary,
    reconciliationSha256:reconciled.result.reconciliationSha256,supersedes:prior?edition(prior):null}};
})];
