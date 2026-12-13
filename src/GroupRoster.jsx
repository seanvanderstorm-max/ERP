import React from 'react';
export default function GroupRoster({detail}){
  const w=detail.workbook;
  if(w.kind==='source')return <p>Reporting parent · {w.parentEntityId}</p>;
  const roster=w.invitations??[];
  if(!roster.length)return null;
  const accepted=new Set((detail.incoming??[]).filter(e=>e.kind==='acceptance').map(e=>e.fromEntityId));
  return <section aria-label="Participating companies"><h3>Participating companies</h3><ul>{roster.map(r=>
    <li key={r.entityId}>{r.legalName} · 100% directly owned · {accepted.has(r.entityId)?'Accepted':'Awaiting source acceptance'}</li>)}</ul></section>;
}
