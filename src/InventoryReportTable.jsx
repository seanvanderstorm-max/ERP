import React from 'react';
import {showCents} from './lib/inventory-money.mjs';
import {TransferEvidence} from './TransferEvidence.jsx';
const format=s=>s.replace(/Cents$/,' (USD)').replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
function Cell({value,column}){
  if(column?.endsWith('Cents')&&typeof value==='string')return showCents(value);
  if(value==null)return '—';
  if(typeof value!=='object')return String(value);
  if(value.recordId&&value.revision&&value.sha256&&typeof value.action==='string'&&value.action.split('_').includes('transfer'))return <TransferEvidence source={value}/>;
  if(value.recordId&&value.revision)return <details><summary>Edition {value.revision}</summary><code>{value.recordId}</code><br/><code>{value.sha256}</code></details>;
  if(Array.isArray(value))return <ul>{value.map((v,i)=><li key={i}><Cell value={v}/></li>)}</ul>;
  return <dl>{Object.entries(value).map(([key,v])=><React.Fragment key={key}><dt>{format(key)}</dt><dd><Cell value={v} column={key}/></dd></React.Fragment>)}</dl>;
}
export default function InventoryReportTable({rows}){
  if(!rows.length)return <p>No matching records.</p>;
  const columns=[...new Set(rows.flatMap(Object.keys))];
  return <div className="stock-register-scroll"><table aria-label="Inventory report rows" className="stock-register">
    <thead><tr>{columns.map(k=><th key={k} scope="col">{format(k)}</th>)}</tr></thead>
    <tbody>{rows.map((row,index)=><tr key={row.id??row.recordId??index}>
      {columns.map(k=><td key={k}><Cell value={row[k]} column={k}/></td>)}</tr>)}</tbody>
    </table></div>;
}
