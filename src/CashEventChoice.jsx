import React from 'react';
import {words} from './CashForecastFields.jsx';

export function eventLabel(event){
  const label=event.result?.label??event.data?.label??event.result?.weekStart??event.data?.weekStart;
  return (label?label+' · ':'')+words(event.action)+' · Edition '+event.revision;
}
export default function CashEventChoice({field,history,value,onChange}){
  const choices=history.filter(e=>(field.choices??[]).includes(e.action)).slice().reverse();
  return <label>{field.label}<select aria-label={field.label} required={!field.optional} value={value?.sha256??''} onChange={e=>{
    const record=choices.find(row=>row.sha256===e.target.value);
    onChange(record?{id:record.planId,revision:record.revision,sha256:record.sha256}:null);
  }}><option value="">{field.optional?'No earlier edition':'Choose a saved edition'}</option>
    {choices.map(record=><option key={record.sha256} value={record.sha256}>{eventLabel(record)}</option>)}</select></label>;
}
