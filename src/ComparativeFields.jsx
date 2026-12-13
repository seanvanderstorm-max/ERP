import React,{useId} from 'react';
import {GroupEditionField} from './GroupEditionField.jsx';
import BudgetSealedMonth from './BudgetSealedMonth.jsx';
import {dollarsToCents} from './lib/inventory-money.mjs';
import {human} from './GroupReportingFields.jsx';

export function comparativeInput(field,value){
  if(field.type==='signedCents'){
    const text=String(value).trim(),negative=text.startsWith('-');
    const absolute=BigInt(dollarsToCents(negative?text.slice(1):text));
    return String(negative?-absolute:absolute);
  }
  if(field.type==='cents')return dollarsToCents(value);
  if(field.type==='integer'){
    const text=String(value).trim();
    if(!/^-?\d+$/.test(text)||!Number.isSafeInteger(Number(text)))throw Error('Enter a whole number for '+field.label+'.');
    return Number(text);
  }
  return typeof value==='string'?value.trim():value;
}
export default function ComparativeFields({field,values,change,detail,api,onFailure}){
  const list=useId(),{key,label,type}=field,value=values[key],common={'aria-label':label,value:value??'',required:!field.optional,
    onChange:e=>change(key,e.target.value)};
  if(type==='signedCents')return ['operatingCents','investingCents','financingCents'].includes(key)&&values.treatment!=='documented_split'?null:<label>{label} (USD)<input {...common} required type="text" inputMode="decimal" placeholder="0.00"/><small>{key==='signedCapitalCents'?'Use a positive amount for contributions and a negative amount for distributions.':'Use a positive amount for a cash inflow or a negative amount for an outflow.'}</small></label>;
  if(type==='groupSeal')return <BudgetSealedMonth {...{field,api,onFailure,value}} change={v=>change(key,v)}/>;
  if(type==='edition')return <GroupEditionField {...{field,detail,value}} onChange={v=>change(key,v)}/>;
  if(type==='select')return <label>{label}<select {...common}><option value="">Choose an option</option>
    {field.choices.filter(v=>key!=='bucket'||!values.treatment||(values.treatment==='documented_split'?v==='mixed':v!=='mixed')).map(v=><option key={v} value={v}>{human(v)}</option>)}</select></label>;
  if(type==='textarea')return <label>{label}<textarea {...common} rows={3}/></label>;
  const side=key==='priorCode'?'priorClose':key==='currentCode'?'currentClose':null;
  const accounts=side?detail?.workbook[side]?.rows:detail?.workbook.accounts;
  const suggestions=(accounts??[]).filter(row=>row.code);
  if(type==='text'&&(key==='code'||/Code$/.test(key))&&suggestions.length)
    return <label>{label}<input {...common} list={list}/><datalist id={list}>{suggestions.map(row=><option key={row.code} value={row.code}>{row.label}</option>)}</datalist></label>;
  if(!['text','month','integer','cents','date'].includes(type))return <p role="alert">Refresh to load the input for {label}.</p>;
  return <label>{type==='cents'?label.replace(/ in cents$/i,' (USD)'):label}<input {...common} type={type==='integer'?'number':type==='cents'?'text':type}
    inputMode={type==='cents'?'decimal':type==='integer'?'numeric':undefined} step={type==='integer'?1:undefined} placeholder={type==='cents'?'0.00':undefined}/>
    {key==='basisPoints'&&<small>100 basis points = 1%</small>}</label>;
}
