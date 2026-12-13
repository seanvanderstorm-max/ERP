import React,{useState} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
function Candidates({api,onFailure,path,exclude}){
 const page=useInventoryPage(api,path,r=>r.items,onFailure),others=page.items.filter(r=>r.id!==exclude);
 return <><ul>{others.map(r=><li key={r.id}>{r.label} · {r.detail||'Address not recorded'} · {r.status} · Record {r.id}</li>)}</ul>
 {!page.busy&&!page.error&&!others.length&&!page.next&&<p>No other matching records.</p>}
 <PageControls page={page} label="More possible matches"/></>;
}
export default function StartupDuplicates({api,onFailure,branchId,kind='supplier',suggested='',exclude=null}){
 const [term,set]=useState(suggested),[search,show]=useState('');
 return <details><summary>{kind==='supplier'?'Review similar suppliers':'Review intake duplicates'}</summary><label>Candidate search text<input value={term} onChange={e=>set(e.target.value)}/></label>
 <button type="button" disabled={term.trim().length<2} onClick={()=>show(term.trim())}>Find possible matches</button>
 {search&&<Candidates key={kind+search+branchId} {...{api,onFailure,exclude}} path={'/v1/company-start/'+branchId+'/duplicates?'+new URLSearchParams({kind,term:search})}/>}</details>;
}