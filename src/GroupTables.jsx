import React,{useState} from 'react';
import {human,GroupValue} from './GroupReportingFields.jsx';

export function GroupTable({title,rows,columns}){
  const [limit,more]=useState(25);
  return <div className="group-table" tabIndex="0" role="region" aria-label={title}><table aria-label={title}>
    <thead><tr>{columns.map(([key,label])=><th scope="col" key={key} data-money={/cents$/i.test(key)||undefined}>{label??human(key)}</th>)}</tr></thead>
    <tbody>{rows.slice(0,limit).map((r,i)=><tr key={r.rowKey??i}>{columns.map(([key],j)=>{
      const Tag=j===0?'th':'td';return <Tag key={key} scope={j===0?'row':undefined} data-money={/cents$/i.test(key)||undefined}>
        <GroupValue name={key} value={r[key]}/></Tag>;})}</tr>)}</tbody></table>
    {rows.length>limit&&<button type="button" className="text-button" onClick={()=>more(n=>n+50)}>Show more rows ({rows.length-limit} remaining)</button>}</div>;
}
export function currentRows(events,action,keyOf){
  const rows=new Map();for(const event of events)if(event.action===action)rows.set(keyOf(event.data),event.data);
  return Array.from(rows.values());
}
export function GroupChart({detail}){
  const rows=currentRows(detail.history,'define_group_account',r=>r.code);
  return rows.length>0&&<section><h3>Group chart of accounts</h3><GroupTable title="Group chart of accounts" rows={rows}
    columns={[['code','Group code'],['label','Account'],['classification','Classification']]}/></section>;
}
