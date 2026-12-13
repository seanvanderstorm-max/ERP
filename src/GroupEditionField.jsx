import React from 'react';
import {human} from './GroupReportingFields.jsx';
import {GroupTable} from './GroupTables.jsx';
export function GroupEditionField({field,detail,value,onChange}){
  const candidates=detail.history.filter(e=>(field.choices??[]).includes(e.action)&&(field.key!=='approval'||e.action!=='review_group_close'||e.data.decision==='approve')&&(field.key!=='adjustment'||!detail.history.some(h=>['approve_adjustment','reject_adjustment'].includes(h.action)&&
    h.data.adjustment.sha256===e.sha256))&&(field.key!=='invitation'||(!detail.history.some(h=>h.action==='withdraw_invitation'&&h.data.invitation.sha256===e.sha256)&&
    !(detail.incoming??[]).some(m=>m.kind==='acceptance'&&m.fromEntityId===e.data.entityId)))).slice().reverse();
  const selected=candidates.find(e=>e.sha256===value?.sha256);
  return <div><label>{field.label}<select aria-label={field.label} required={!field.optional} value={selected?.sha256??''} onChange={ev=>{
    const e=candidates.find(r=>r.sha256===ev.target.value);onChange(e?{id:e.workbookId,revision:e.revision,sha256:e.sha256}:null);
  }}><option value="">Choose a saved edition</option>{candidates.map(e=><option value={e.sha256} key={e.sha256}>
    Edition {e.revision} · {e.data.label??e.data.legalName??human(e.action)}</option>)}</select></label>
    {selected&&<details><summary>Selected edition evidence</summary><p>{selected.data.reason}</p><p className="group-hash">{selected.sha256}</p>
      {Array.isArray(selected.data.rows)&&<GroupTable title="Selected account amounts" rows={selected.data.rows} columns={[
        ['code','Account code'],['label','Name'],['debitCents','Debit'],['creditCents','Credit']]}/>}</details>}</div>;
}
