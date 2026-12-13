import React from 'react';
import RevisionTrace from './BaselineRevisionTrace.jsx';

export function duration(seconds){
  if(seconds===0)return '0 min';
  if(seconds<1)return '<1 sec';
  const format=value=>value.toLocaleString(undefined,{maximumFractionDigits:2});
  return seconds<60?format(seconds)+' sec':seconds<3600?format(seconds/60)+' min':format(seconds/3600)+' hr';
}
export default function WeeklyObservationList({api,onFailure,base,measure,items,offset,period,zone}){
  return <ol aria-label="Measured observations" start={offset+1}>{items.map(row=><li key={row.recordId+'-'+row.revision}>
    <strong>{row.purchaseOrderNumber&&row.purchaseOrderNumber+' · '}{row.label}</strong> · {row.excessSeconds>0?duration(row.excessSeconds)+' over target':'Within target'}
    <br/>Elapsed {duration(row.elapsedSeconds)} · Record {row.recordId} · Revision {row.revision}
    <RevisionTrace {...{api,onFailure,base,measure,row}} report={{day:period.day,zone,observed:period.cutoff}}/>
  </li>)}</ol>;
}
