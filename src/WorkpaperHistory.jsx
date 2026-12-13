import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {validPin} from './lib/collection-applications.mjs';

export default function WorkpaperHistory({api,ctx,path,head,label,verify,render,onFailure}){
  const action=useAmendmentAction({api,ctx,path:path+'/history',onFailure}),[page,setPage]=useState(null),[selected,setSelected]=useState(null);
  async function browse(signal,more){
    const before=more?page.nextBeforeRevision:null,q=before?'?beforeRevision='+before:'';
    const r=await api.request(path+'/history'+q,{signal});
    if(!Array.isArray(r?.items)||r.items.length>25)throw Error('Refresh the workpaper edition history.');
    let rev=before??head.revision+1,sha=more?(page.items.at(-1)?.previousSha256??null):head.sha256;
    for(const v of r.items){
      if(!validPin(v)||v.revision!==rev-1||sha&&v.sha256!==sha||!v.restricted&&!await verify(v))throw Error('A saved workpaper edition could not be verified.');
      rev=v.revision;sha=v.previousSha256??null;
    }
    if(rev>1&&r.nextBeforeRevision!==rev||rev===1&&r.nextBeforeRevision!==null)throw Error('Refresh workpaper history before continuing.');
    if(!signal.aborted)setPage({...r,items:[...(more?page.items:[]),...r.items]});
  }
  async function open(signal,item){
    const r=await api.request(path+'/revisions/'+item.revision,{signal});
    if(!await verify(r?.event)||r.event.id!==item.id||r.event.sha256!==item.sha256)throw Error('The selected workpaper edition differs from the reviewed list.');
    if(!signal.aborted)setSelected(r.event);
  }
  if(!head.revision)return null;
  return <section aria-label={label+' history'}><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>browse(s,false))}>{page?'Refresh':'View'} {label} history</button>
    {action.error&&<p role="alert">{action.error}</p>}{page&&<><ol>{page.items.map(v=><li key={v.id}>{v.restricted?'Revision '+v.revision+' · Private source access required':
      <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>open(s,v))}>Open {label} revision {v.revision}</button>}</li>)}</ol>
      {page.nextBeforeRevision&&<button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>browse(s,true))}>Load earlier {label} revisions</button>}</>}
    {selected&&<section aria-label={'Historical '+label+' edition'}>{render(selected)}</section>}
  </section>;
}
