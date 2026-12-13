import React from 'react';
import {GroupTable} from './GroupTables.jsx';
function percentage(bp){
  if(bp==null)return 'No prior balance';
  const n=BigInt(bp),absolute=n<0n?-n:n;
  return (n<0n?'−':'')+(absolute/100n)+'.'+String(absolute%100n).padStart(2,'0')+'%';
}
export default function VarianceComparison({event}){
  if(event.action!=='calculate_variances')return null;
  const rows=event.result.rows.map(row=>({...row,percent:percentage(row.changeBasisPoints)}));
  return <GroupTable title="Dollar and percentage change" rows={rows} columns={[
    ['code','Account'],['label','Name'],['priorCents','Prior'],['currentCents','Current'],['changeCents','Dollar change'],['percent','Percent change']]}/>;
}
