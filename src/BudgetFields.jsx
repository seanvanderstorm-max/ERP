import BudgetChoices from './BudgetChoices.jsx';
import BudgetWeights,{basisPoints} from './BudgetWeights.jsx';
import BudgetAllocations,{allocationValues} from './BudgetAllocations.jsx';
import {GroupEditionField} from './GroupEditionField.jsx';
import BudgetSealedMonth from './BudgetSealedMonth.jsx';
import {ActualAccount} from './BudgetActualSplit.jsx';
import BudgetForecastBasis from './BudgetForecastBasis.jsx';
import {VarianceAccount} from './BudgetExplanations.jsx';
import React from 'react';
import {dollarsToCents} from './lib/inventory-money.mjs';

export function budgetInput(field,value){
  if(['allocationWeights','actualAllocations'].includes(field.type))return allocationValues(field,value);
  if(field.type==='weights'){
    const weights=value.map(basisPoints);
    if(weights.length!==12||weights.reduce((sum,n)=>sum+n,0)!==10000)throw Error('Monthly percentages must add up to 100%.');
    return weights;
  }
  if(field.type==='cents')return dollarsToCents(value);
  if(field.type==='integer'||field.type==='signedInteger'){
    const text=String(value).trim();
    if(!/^-?\d+$/.test(text)||!Number.isSafeInteger(Number(text)))throw Error('Enter a whole number for '+field.label+'.');
    return Number(text);
  }
  return typeof value==='string'?value.trim():value;
}

export default function BudgetFields({field,values,change,detail,scope,api,onFailure,action}){
  const {key,label,type,optional}=field;
  const common={'aria-label':label,required:!optional,value:values[key]??'',onChange:e=>change(key,e.target.value)};
  if(action==='attribute_actuals'&&type==='account')return <ActualAccount {...{field,values,detail,change}}/>;
  if(action==='explain_variance'&&type==='account')return <VarianceAccount {...{field,values,detail,change}}/>;
  if(['department','account','budgetBranch','line','profile'].includes(type))return <BudgetChoices {...{field,detail,value:values[key],change,scope,action}}/>;
  if(['allocationWeights','actualAllocations'].includes(type)){
    const actual=detail.history.findLast(e=>e.action==='attach_sealed_actuals'&&e.data.month===values.month);
    const prior=detail.history.findLast(e=>e.action==='attribute_actuals'&&e.data.month===values.month&&e.data.account===values.account);
    const canWithdraw=type==='actualAllocations'&&prior?.result.actuals?.sha256===actual?.sha256&&prior?.data.distribution?.length>0;
    return <BudgetAllocations {...{field,book:detail.workbook,rows:values[key],canWithdraw,change:v=>change(key,v)}}/>;
  }
  if(type==='weights')return <BudgetWeights months={detail.workbook.months} values={values[key]} onChange={v=>change(key,v)}/>;
  if(action==='build_rolling_outlook'&&key==='scenarioComparison')return <BudgetForecastBasis {...{field,values,change,detail}}/>;
  if(type==='edition')return <GroupEditionField {...{field,detail,value:values[key]}} onChange={v=>change(key,v)}/>;
  if(type==='groupSeal')return <BudgetSealedMonth {...{field,api,onFailure,value:values[key],change:v=>change(key,v)}}/>;
  if(type==='branch')return <label>{label}<select {...common}><option value="">Choose a company branch</option>
    {(scope?.branches??[]).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>;
  if(type==='select')return <label>{label}<select {...common}><option value="">Choose an option</option>
    {field.choices.map(v=><option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select></label>;
  if(type==='quantity')return <label>{label}<input {...common} type="text" inputMode="decimal" placeholder="0.000" pattern="[0-9]+([.][0-9]{1,3})?"/>
    <small>Whole units or up to three decimal places</small></label>;
  if(key==='rateBps'||key==='changeBps')return <label>{label}<input {...common} type="number" step="1" inputMode="numeric"/>
    <small>{/^-?\d+$/.test(String(values[key]??''))?(Number(values[key])/100).toFixed(2)+'%':'100 basis points = 1%'}</small></label>;
  if(type==='textarea')return <label>{label}<textarea {...common} rows={3} maxLength={field.maxLength}/></label>;
  if(['month','text','integer','signedInteger','cents'].includes(type))return <label>{label}
    <input {...common} type={type==='month'?'month':type==='text'||type==='cents'?'text':'number'}
      inputMode={type==='cents'?'decimal':['integer','signedInteger'].includes(type)?'numeric':undefined}
      placeholder={type==='cents'?'0.00':undefined} maxLength={field.maxLength}/></label>;
  return <p role="alert">Refresh to load the input for {label}.</p>;
}
