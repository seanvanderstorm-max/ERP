import React,{useId} from 'react';
import {GroupTable} from './GroupTables.jsx';
import {memberOptions} from './GroupMapping.jsx';
export function AccountHint({field,detail,value,onChange}){
  const list=useId();
  const entities=field.key==='peerEntityId';
  const rows=entities?memberOptions(detail).filter(r=>r.id!==detail.workbook.entityId):
    (detail.history.findLast(e=>e.action==='prepare_entity_balance')?.data.rows??[]).map(r=>({id:r.code,label:r.label}));
  return <label>{field.label}<input aria-label={field.label} list={list} required={!field.optional} value={value??''} onChange={e=>onChange(e.target.value)}/>
    <datalist id={list}>{rows.map(r=><option key={r.id} value={r.id}>{r.label}</option>)}</datalist></label>;
}
export default function GroupReciprocals({detail}){
  const rows=detail.history.filter(e=>e.action==='declare_intercompany').map(e=>{
    const withdrawn=detail.history.some(h=>h.action==='withdraw_intercompany'&&h.data.declaration.sha256===e.sha256);
    const corrected=detail.history.some(h=>h.action==='declare_intercompany'&&h.data.supersedes?.sha256===e.sha256);
    const matched=(detail.incoming??[]).some(m=>m.kind==='match_notice'&&m.payload.declaration.sha256===e.sha256);
    return {...e.data,status:withdrawn?'Withdrawn':corrected?'Superseded':matched?'Matched':'Declared'};
  });
  return rows.length>0&&<section><h3>Declared intercompany activity</h3><GroupTable title="Declared intercompany activity" rows={rows}
    columns={[['reference','Transaction'],['status','Status'],['peerEntityId','Counterparty'],['side','Side'],['date','Date'],['amountCents','Amount'],['positionCode','Balance account'],['activityCode','Service account']]}/></section>;
}
