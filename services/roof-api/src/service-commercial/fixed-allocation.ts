import type {CommercialForm} from './forms.js';
import {authorityRoot,lineProblem} from './billing-rules.js';
import {reversed,source} from './cost-math.js';

export const fixedAllocations:CommercialForm[]=[{
  kind:'fixed_cost_allocation',title:'Assign an actual cost to a fixed repair fee',
  group:'Customer billing',grant:'billing:write',requires:['billing_terms','fixed_charge'],
  fields:[
    {key:'terms',label:'Current fixed repair terms',type:'event-reference',required:true,referenceKinds:['billing_terms','billing_amend']},
    {key:'fee',label:'Fixed repair fee',type:'event-reference',required:true,referenceKind:'fixed_charge'},
    {key:'cost',label:'Ticket cost covered by the fee',type:'event-reference',required:true,
      referenceKinds:['labor_cost','part_cost','travel_cost','service_expense','trade_cost']},
    {key:'source',label:'Fixed fee allocation evidence',type:'text',required:true}
  ],
  validate(values,history){
    const terms=source(history,values.terms),fee=source(history,values.fee);
    if(reversed(history,fee.id)||authorityRoot(source(history,fee.values.terms))!==authorityRoot(terms))
      return 'Choose an active fixed fee for this authorized scope.';
    return lineProblem(values,history,'Fixed repair','0');
  },
  amount:()=>'0',
  summarize:()=>'Actual cost assigned to the fixed fee with no additional customer charge.'
}];
