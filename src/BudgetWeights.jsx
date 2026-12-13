import React from 'react';

export function basisPoints(text){
  const match=/^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(String(text).trim());
  if(!match)throw Error('Use percentages with up to two decimal places.');
  return Number(match[1])*100+Number((match[2]??'').padEnd(2,'0'));
}

export default function BudgetWeights({months,values,onChange}){
  const weights=values??Array(12).fill('');
  const filled=weights.every(v=>v!==''&&/^\d{1,3}(\.\d{1,2})?$/.test(v));
  const total=filled?weights.reduce((n,v)=>n+basisPoints(v),0):null;
  return <fieldset aria-label="Monthly weights"><legend>Monthly weights</legend>
    <div className="group-fields">{months.map((month,i)=><label key={month}>{month+' (%)'}<input type="text" inputMode="decimal"
      aria-label={'Weight for '+month} required value={weights[i]} onChange={e=>onChange(weights.map((v,j)=>j===i?e.target.value:v))}/></label>)}</div>
    <p aria-live="polite">{total===null?'Enter a weight for every month, including zero.':'Total '+(total/100).toFixed(2)+'% of 100%'}</p>
  </fieldset>;
}
