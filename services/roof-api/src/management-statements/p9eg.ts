import {proposalHash} from '../proposals/presentation.js';
import {approvedBasis,segmented} from './dimension-statements.js';
import {conflict,corrupt,edition,note,requireEvent,rule,type V} from './model.js';
export const actions=[rule('P9EG',(env,d)=>{
  const branch=requireEvent(env,d.branch,'prepare_branch_income'),department=requireEvent(env,d.department,'prepare_department_income'),
    center=requireEvent(env,d.center,'prepare_cost_center_income');
  const {approval,basis}=approvedBasis(env,branch.data.approval);
  const views:V[]=[];
  for(const [dim,e] of [['branch',branch],['department',department],['center',center]] as const){
    if(e.data.approval.sha256!==approval.sha256)return conflict('Select three statements from the same approved attribution basis.');
    const report=segmented(basis,dim);
    if(proposalHash(report)!==proposalHash(e.result.statement))return corrupt();
    const reconciled=new Map<string,bigint>();
    for(const g of report.groups)for(const r of g.accounts)reconciled.set(r.code,(reconciled.get(r.code)??0n)+BigInt(r.amountCents));
    if(basis.accounts.some((a:V)=>(reconciled.get(a.code)??0n)!==BigInt(a.amountCents)))return corrupt();
    views.push({dimension:dim,edition:edition(e),sha256:report.statementSha256});
  }
  const report={...basis,approval:edition(approval),views};
  return {data:{branch:edition(branch),department:edition(department),center:edition(center),reason:note(d.reason)},
    result:{report:{...report,statementSha256:proposalHash(report)},approval:edition(approval),tied:true}};
})];
