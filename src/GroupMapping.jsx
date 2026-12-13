import React from 'react';
import {currentRows,GroupTable} from './GroupTables.jsx';

export function memberOptions(detail){
  const owner=detail.workbook.parentEntityId??detail.workbook.entityId;
  const options=new Map([[owner,{id:owner,label:'Reporting parent'}]]);
  const accepted=new Set((detail.incoming??[]).filter(e=>e.kind==='acceptance').map(e=>e.fromEntityId));
  for(const e of detail.history)if(e.action==='invite_entity'&&accepted.has(e.data.entityId))options.set(e.data.entityId,{id:e.data.entityId,label:e.data.legalName});
  return [...options.values()];
}
export function MappingChoice({detail,field,value,onChange}){
  const entities=field.key==='entityId';
  const rows=entities?memberOptions(detail):currentRows(detail.history,'define_group_account',r=>r.code).map(r=>({id:r.code,label:r.label}));
  return <label>{field.label}<select aria-label={field.label} required={!field.optional} value={value??''} onChange={e=>onChange(e.target.value)}>
    <option value="">Choose {entities?'an entity':'a group account'}</option>{rows.map(r=><option key={r.id} value={r.id}>{r.label} · {r.id}</option>)}</select></label>;
}
export function MappingReport({detail}){
  const rows=currentRows(detail.history,'map_source_account',r=>r.entityId+':'+r.localCode);
  return rows.length>0&&<section><h3>Source account mappings</h3><GroupTable title="Source account mappings" rows={rows}
    columns={[['entityId','Source entity'],['localCode','Source code'],['groupCode','Group code']]}/></section>;
}
