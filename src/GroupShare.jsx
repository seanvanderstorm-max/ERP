import React from 'react';
export function ShareDestination({detail}){
  const w=detail.workbook;
  return <aside className="protected-notice" aria-label="Balance package recipient"><strong>Balance package recipient</strong>
    <p>{w.kind==='group'?'This reporting parent':'Reporting parent'} · {w.parentEntityId??w.entityId}</p>
    <p>The receiving workbook gets the certified account amounts and their source reference.</p></aside>;
}
export function SharedBalances({detail}){
  const shares=detail.history.filter(e=>e.action==='share_entity_balance');
  if(!shares.length)return null;
  return <details><summary>Authorized balance releases ({shares.length})</summary><ol>{shares.map(e=><li key={e.sha256}>
    Certified edition {e.data.certification.revision} · Released in edition {e.revision} · {e.data.reason}</li>)}</ol></details>;
}
