import React from 'react';
import {GroupValue,human} from './GroupReportingFields.jsx';
import {GroupTable} from './GroupTables.jsx';
import LazyDetails from './LazyDetails.mjs';

const label=key=>human(key).replace(/ cents$/i,'').replace(/sha256/i,'fingerprint');
export function Facts({facts}){
  const scalar=Object.entries(facts??{}).filter(([,v])=>v!=null&&typeof v!=='object');
  return scalar.length>0&&<dl className="group-facts">{scalar.map(([key,value])=><React.Fragment key={key}>
    <dt>{label(key)}</dt><dd><GroupValue name={key} value={value}/></dd></React.Fragment>)}</dl>;
}
export function Figures({name,value}){
  if(!value||typeof value!=='object')return null;
  if(Array.isArray(value)){
    if(!value.length)return <p>{label(name)} · None</p>;
    if(value.some(r=>!r||typeof r!=='object'||Array.isArray(r)))return <GroupValue name={name} value={value}/>;
    const keys=[...new Set(value.flatMap(Object.keys))].filter(k=>value.some(row=>row[k]!=null&&typeof row[k]!=='object'));
    if(!keys.length)return <GroupValue name={name} value={value}/>;
    return <GroupTable title={label(name)} rows={value} columns={keys.map(key=>[key,label(key)])}/>;
  }
  return <section aria-label={label(name)}><h4>{label(name)}</h4><Facts facts={value}/>
    {Object.entries(value).filter(([,v])=>v&&typeof v==='object').map(([key,child])=>
      key==='rows'?<Figures key={key} name="Account rows" value={child}/>:
      <LazyDetails key={key} summary={label(key)}>{()=><Figures name={key} value={child}/>}</LazyDetails>)}</section>;
}
