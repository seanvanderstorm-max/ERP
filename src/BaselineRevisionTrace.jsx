import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';

function Editions({api,onFailure,url,zone}) {
  const [offset,setOffset]=useState(0);
  const state=useSingleResult(api,url+'&offset='+offset,r=>{
    if(!Array.isArray(r.editions)||typeof r.recordId!=='string')throw Error('The source revisions could not be verified.');
    return [r];
  },onFailure);
  const data=state.items[0];
  if(!data)return <p role="status">{state.error||'Loading source revisions…'} {state.error&&<button type="button" onClick={state.retry}>Retry source revisions</button>}</p>;
  return <><ol aria-label="Retained source revisions" start={offset+1}>{data.editions.map(e=><li key={e.revision}>
    Revision {e.revision} · {e.action.replaceAll('_',' ')} · {e.state.replaceAll('_',' ')} · {new Date(e.at).toLocaleString(undefined,{timeZone:zone})}
  </li>)}</ol>
    {offset>0&&<button type="button" onClick={()=>setOffset(Math.max(0,offset-25))}>Previous revisions</button>}
    {data.next!==null&&<button type="button" onClick={()=>setOffset(data.next)}>Next revisions</button>}
  </>;
}
export default function RevisionTrace({api,onFailure,base,measure,row,report}){
  const [open,setOpen]=useState(false);
  const query=new URLSearchParams({day:report.day,observed:report.observed});
  const url=base+'/'+measure.key+'/records/'+row.recordId+'/stays/'+row.revision+'?'+query;
  return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Source revisions</summary>
    {open&&<Editions key={url} {...{api,onFailure,url,zone:report.zone}}/>}</details>;
}
