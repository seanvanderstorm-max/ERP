import React,{useState} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
function Results({api,path,onFailure}){
 const page=useInventoryPage(api,path,r=>r.items,onFailure);return <section aria-label="Reviews using this edition">{page.items.map(r=><p key={r.id}>{r.kind} · {r.title} · Revision {r.revision} · {r.state}</p>)}{!page.busy&&!page.error&&!page.items.length&&<p>No accessible field, production or cost reviews reference this edition.</p>}<PageControls page={page} label="More review references"/></section>;
}
export default function EvidenceUsage({api,jobId,doc,version,onFailure}){
 const [open,set]=useState(false);return <><button type="button" aria-expanded={open} className="text-button" onClick={()=>set(v=>!v)}>Reviews using this edition</button>{open&&<Results {...{api,onFailure}} path={'/v1/jobs/'+jobId+'/documents/'+doc+'/versions/'+version+'/review-usage'}/>}</>;
}