import React,{useEffect,useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {useSingleResult} from './useSingleResult.mjs';
function Download({jobPath,api,revision}){
 const [edition,set]=useState(String(revision)),[message,report]=useState('');
 async function save(){try{const r=await api.request(jobPath+'/'+encodeURIComponent(edition)),bytes=new TextEncoder().encode(r.contents),digest=await crypto.subtle.digest('SHA-256',bytes);
 const hash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');if(hash!==r.sha256)throw Error('The downloaded packet failed its checksum.');
 const url=URL.createObjectURL(new Blob([bytes],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='RoofUs-pilot-'+r.revision+'-'+hash.slice(0,12)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);report('Verified packet edition '+r.revision+' · '+hash);
 }catch(e){report(e.message);}}
 return <><label>Sealed packet edition<input type="number" min="1" max={revision} step="1" value={edition} onChange={e=>set(e.target.value)}/></label><button type="button" disabled={!(Number(edition)>=1&&Number(edition)<=revision)} onClick={save}>Download verified pilot packet</button>{message&&<p role="status">{message}</p>}</>;
}
function Detail({api,ctx,branchId,onFailure}){
 const path='/v1/company-start/'+branchId+'/pilot-packets',state=useSingleResult(api,path,r=>{if(r.branchId!==branchId||!r.headSha256)throw Error('Pilot packet unavailable.');return [r];},onFailure),a=useAmendmentAction({api,ctx,path,onFailure}),r=state.items[0];
 const [health,set]=useState('');async function verify(){try{const s=await api.request('/health');if(s?.status!=='ok'||s?.service!=='roof-operational-api')throw Error('Release check failed.');set(s.phase?'Running release '+s.phase:'Running local build without a release label.');}catch(e){set(e.message);}}
 if(!r)return <p role="status">{state.error||'Loading pilot packet…'} {state.error&&<button onClick={state.retry}>Retry packet</button>}</p>;
 return <><p>{r.missing.length?'Awaiting independent approval · '+r.missing.join(', '):'Five business areas independently approved.'}</p><button type="button" onClick={verify}>Check running release</button>{health&&<p>{health}</p>}
 {!r.missing.length&&r.sealedHead!==r.headSha256&&<button type="button" disabled={a.busy} onClick={()=>a.commit(()=>({headSha256:r.headSha256,revision:r.revision,requestId:crypto.randomUUID()}),v=>v.facts?.headSha256===r.headSha256,state.retry,state.retry)}>Seal approved pilot packet</button>}
 {r.revision>0&&<Download key={r.revision} jobPath={path} {...{api,revision:r.revision}}/>}{a.error&&<p role="alert">{a.error}</p>}<button type="button" onClick={state.retry}>Refresh packet status</button></>;
}
export default function PilotPacket(props){const [open,set]=useState(false);return <details onToggle={e=>set(e.currentTarget.open)}><summary>Pilot acceptance packet</summary>{open&&<Detail {...props}/>}</details>;}
