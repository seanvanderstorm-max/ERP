import {actualFor,fiscalMonth} from './actual-source.js';
import {allocationResults,budgetByDimension,distribution} from './actual-dimensions.js';
import {code,conflict,edition,note,rule,wording,type Rule,type V} from './model.js';
export const actions:Rule[]=[rule('P9CC',(env,d)=>{
  const period=fiscalMonth(env,d.month),account=code(d.account),actual=actualFor(env,period);
  const row=actual?.result.rows.find((r:V)=>r.code===account);
  if(!actual||!row)return conflict('Choose an account in the attached monthly actuals.');
  const support=wording(d.reference,240,'a source reference for the allocation');
  const previous=allocationResults(env,period).find(a=>a.data.account===account);
  const withdrawing=Array.isArray(d.distribution)&&!d.distribution.length&&previous?.data.distribution.length;
  const {rows,allocatedCents,unallocatedCents}=withdrawing
    ?{rows:[],allocatedCents:'0',unallocatedCents:row.amountCents}
    :distribution(env,d.distribution,BigInt(row.amountCents));
  const planned=budgetByDimension(env,period,account);
  const keys=new Map<string,V>();
  for(const dim of planned)keys.set(JSON.stringify([dim.branch,dim.department]),{...dim,actualCents:'0'});
  for(const dim of rows){const key=JSON.stringify([dim.branch,dim.department]);
    keys.set(key,{branch:dim.branch,department:dim.department,budgetCents:keys.get(key)?.budgetCents??'0',actualCents:dim.amountCents});}
  return {data:{month:period,account,distribution:rows,reference:support,reason:note(d.reason)},result:{month:period,account,
    actuals:edition(actual),companyActualCents:row.amountCents,allocations:[...keys.values()],allocatedCents,unallocatedCents,reference:support,
    supersedes:previous?edition(previous):null}};
})];
