import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {checkedCustomerEditionFile,validCustomerEdition,validCustomerEditionPage} from './lib/customer-amendment-editions.mjs';

export default function CustomerAmendmentEditions({api,ctx,path,amendment,write,onFailure}){
  const endpoint=path+'/customer-editions',flow=useAmendmentAction({api,ctx,path:endpoint,onFailure}),[list,setList]=useState(null);
  async function load(signal,more=false){
    const before=more?list.nextBeforeRevision:null;
    const page=await api.request(endpoint+(before?'?beforeRevision='+before:''),{signal});
    if(!validCustomerEditionPage(page,amendment.amendmentId,before)||before&&page.sha256!==list.sha256)
      throw Error('Refresh the customer-facing editions to review the current records.');
    if(!signal.aborted)setList({...page,items:more?[...list.items,...page.items]:page.items});
  }
  function save(){
    const approval=list.approval;
    flow.commit(()=>({expectedRevision:list.revision,expectedSha256:list.sha256,approvalRevision:approval.revision,approvalSha256:approval.sha256}),
      r=>validCustomerEdition(r?.event,amendment.amendmentId)&&r.event.approvalSha256===approval.sha256&&r.event.revision===list.revision+1,
      async(_,signal)=>load(signal),load);
  }
  function download(edition){
    flow.run(async signal=>{
      const file=await api.request(endpoint+'/'+edition.revision+'/file',{binary:true,signal});
      const checked=await checkedCustomerEditionFile(edition,file);
      if(signal.aborted)return;
      const url=URL.createObjectURL(checked),anchor=document.createElement('a');
      anchor.href=url;anchor.download=edition.filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
  }
  const already=list?.approval&&list.items.some(e=>e.approvalSha256===list.approval.sha256);
  return <section aria-label="Customer-facing amendment editions"><h5>Customer-facing amendment editions</h5>
    <button type="button" className="button secondary" disabled={flow.locked} onClick={()=>flow.run(load)}>
      {list?'Refresh customer-facing editions':'Open customer-facing editions'}</button>
    {flow.busy&&<p role="status">Checking customer-facing editions…</p>}{flow.error&&<p role="alert">{flow.error}</p>}
    {list&&<>
      {list.approval?<p>Approved amendment revision {list.approval.revision}</p>:<p>Approve the priced amendment for presentation before preparing a customer-facing edition.</p>}
      {write&&list.approval&&!already&&list.approval.sha256===amendment.sha256&&<button type="button" className="button primary" disabled={flow.busy} onClick={save}>
        {flow.uncertain?'Retry exact customer-facing edition':'Save customer-facing edition'}</button>}
      {!list.items.length&&<p>No customer-facing editions have been saved.</p>}
      {list.items.map(e=><article key={e.sha256} aria-label={'Customer-facing edition '+e.revision}><h6>Customer-facing edition {e.revision}</h6>
        <p>{e.filename} · {e.byteLength.toLocaleString()} bytes · Saved by {e.actor} · {new Date(e.createdAt).toLocaleString()}</p>
        <p>Approved amendment revision {e.approvalRevision} · Priced draft revision {e.pricedRevision}</p>
        <p>File SHA-256 <code>{e.contentSha256}</code></p>
        <details><summary>Edition source checksums</summary><p>Approval <code>{e.approvalSha256}</code> · Pricing <code>{e.pricedSha256}</code></p>
          <p>Edition record <code>{e.sha256}</code></p></details>
        <button type="button" className="button secondary" disabled={flow.locked} onClick={()=>download(e)}>Download customer-facing edition {e.revision}</button></article>)}
      {list.nextBeforeRevision&&<button type="button" className="text-button" disabled={flow.locked} onClick={()=>flow.run(signal=>load(signal,true))}>Load earlier customer-facing editions</button>}
    </>}
  </section>;
}
