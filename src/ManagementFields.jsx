import React from 'react';
import ManagementAllocationRows,{allocationInput} from './ManagementAllocationRows.jsx';
import {currentManagementAllocation} from './CurrentManagementAllocation.mjs';
import ManagementChoice from './ManagementChoice.jsx';
import ManagementBudgetAttribution from './ManagementBudgetAttribution.jsx';
import ManagementWithdrawal from './ManagementWithdrawal.jsx';
import {GroupEditionField} from './GroupEditionField.jsx';
import BudgetSealedMonth from './BudgetSealedMonth.jsx';
import {dollarsToCents} from './lib/inventory-money.mjs';

export function signedCents(raw){
  const text=String(raw).trim(),negative=text.startsWith('-');
  const cents=BigInt(dollarsToCents(negative?text.slice(1):text));
  return String(negative?-cents:cents);
}
export function managementInput(field,value){
  if(['managementAllocations','managementGrossRows','managementWeights'].includes(field.type))return allocationInput(field,value,signedCents);
  if(field.type==='signedCents')return signedCents(value);
  if(field.type==='cents')return dollarsToCents(value);
  return typeof value==='string'?value.trim():value;
}
export default function ManagementFields({field,values,change,detail,scope,api,onFailure,action}){
  const {type,key,label}=field,value=values[key],common={'aria-label':label,required:!field.optional,value:value??'',onChange:e=>change(key,e.target.value)};
  if(type==='groupSeal')return <BudgetSealedMonth {...{field,api,onFailure,value}} change={v=>change(key,v)}/>;
  if(type==='managementBranch'||type==='managementDepartment')return <ManagementChoice {...{field,value}} items={(type==='managementBranch'?detail.workbook.branches:detail.workbook.departments)??[]} onChange={v=>change(key,v)}/>;
  if(type==='managementDestination')return <ManagementChoice {...{field,value}}
    items={[...(detail.workbook.centers??[]),{id:'@unassigned',label:'Unassigned balance'}].filter(c=>(c.code??c.id)!==(key==='toCenter'?values.fromCenter:values.toCenter))}
    onChange={v=>change(key,v)}/>;
  if(type==='managementAccount')return <ManagementChoice {...{field,value}} items={detail.workbook.accounts??[]} onChange={v=>change(key,v)}/>;
  if(key==='zeroActivity'&&detail.workbook.accounts?.find(a=>a.code===values.account)?.amountCents!=='0')return null;
  if(type==='managementAllocations'&&values.zeroActivity==='confirmed_no_gross_activity')return null;
  if(['managementAllocations','managementGrossRows','managementWeights'].includes(type))return <ManagementAllocationRows {...{field,value}} items={detail.workbook.centers??[]}
    account={detail.workbook.accounts?.find(a=>a.code===values.account)} current={currentManagementAllocation(detail.history,values.account)} signed={signedCents} onChange={v=>change(key,v)}/>;
  if(type==='branch')return <ManagementChoice {...{field,value}} items={scope?.branches??[]} onChange={v=>change(key,v)}/>;
  if(type==='budgetAttribution')return <ManagementBudgetAttribution {...{api,detail,field,value,onFailure}} onChange={v=>change(key,v)}/>;
  if(type==='edition'&&key==='allocation'&&action==='withdraw_management_allocation')return <ManagementWithdrawal {...{detail,field,value}} account={values.account} onChange={v=>change(key,v)}/>;
  if(type==='edition')return <GroupEditionField {...{field,detail,value}} onChange={v=>change(key,v)}/>;
  if(type==='select')return <label>{label}<select {...common}><option value="">Choose an option</option>
    {field.choices.map(option=><option key={option} value={option}>{option.replaceAll('_',' ')}</option>)}</select></label>;
  if(type==='textarea')return <label>{label}<textarea {...common} rows={3} maxLength={field.maxLength}/></label>;
  if(['text','month','signedCents','cents'].includes(type))return <label>{label}<input {...common} type={type==='month'?'month':'text'}
    inputMode={type.endsWith('Cents')||type==='cents'?'decimal':undefined} maxLength={field.maxLength}/></label>;
  return <p role="alert">Refresh the statement to load the input for {label}.</p>;
}
