import React from 'react';
import {budgetViews} from './operating-budget-views.mjs';

export const budgetChoices=(history,type)=>{
  const records=new Map();
  for(const {action,data,result} of history){
    let value,label;
    if(type==='department'&&action==='define_department'||type==='account'&&action==='define_account'||type==='profile'&&action==='define_seasonality'){
      value=data.code;label=data.label;
    }else if(type==='budgetBranch'&&action==='register_branch'){
      value=data.branchId;label=result.branch?.label??result.branch?.name??data.label;
    }else if(type==='line'&&data.line&&result.line){
      value=result.line.code;label=result.line.label;
    }
    if(value)records.set(value,{value,label:label??value,action,classification:data.classification});
  }
  return [...records.values()];
};

export default function BudgetChoices({field,detail,value,change,scope,action}){
  const options=budgetChoices(detail.history,field.type).filter(r=>{
    if(field.type!=='line')return true;
    if(action==='override_month')return r.action==='enter_annual_line';
    if(action==='plan_direct_cost')return r.action==='plan_revenue_units';
    if(action==='plan_labor_burden')return r.action==='plan_headcount';
    if(action==='plan_depreciation')return r.action==='plan_capex';
    if(action==='define_overhead_pool')return r.action==='plan_recurring_overhead';
    if(action==='allocate_overhead')return detail.workbook.pools.some(pool=>pool.line===r.value);
    if(action==='spread_seasonal_line')return r.action==='enter_annual_line';
    return true;
  });
  return <label>{field.label}<select aria-label={field.label} value={value??''} required={!field.optional}
    onChange={e=>change(field.key,e.target.value)}>
    <option value="">{field.optional?'Company-wide':'Choose an entry'}</option>
    {options.filter(row=>field.type!=='line'||detail.workbook.lines.some(l=>l.code===row.value))
      .filter(row=>field.type!=='account'||!budgetViews[action]?.classes||budgetViews[action].classes.includes(row.classification))
      .map(row=>{const label=field.type==='budgetBranch'?scope?.branches?.find(x=>x.id===row.value)?.name??row.label:row.label;
      return <option value={row.value} key={row.value}>{field.type==='budgetBranch'||label===row.value?label:row.value+' · '+label}</option>;
    })}
  </select></label>;
}
