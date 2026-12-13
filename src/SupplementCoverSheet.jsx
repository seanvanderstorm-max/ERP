import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {coverFields,defaultCoverMessage,renderPrintCover,verifyCoverSheet} from './lib/carrier-cover-sheet.mjs';

export default function SupplementCoverSheet({api,ctx,edition,decision,onFailure}){
  const path='/v1/supplements/'+encodeURIComponent(edition.supplementId)+'/package-editions/'+edition.revision+'/cover-sheet';
  const [preview,setPreview]=useState(null),[message,setMessage]=useState(defaultCoverMessage);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const active=useRef(null),printWindow=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;printWindow.current?.close();printWindow.current=null;},[api,path,decision.sha256]);
  async function run(printing){
    if(active.current)return;
    let popup;
    if(printing){
      printWindow.current?.close();
      popup=window.open('about:blank','_blank');
      if(!popup){setError('Allow the print window and try again. Your cover message is still here.');return;}
      popup.opener=null;printWindow.current=popup;
    }
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{
      const session=await api.request('/auth/session',{signal:ctrl.signal});
      if(!sameReviewScope(ctx,session?.context))throw Error('Reopen this edition in your current workspace.');
      const checked=await verifyCoverSheet(await api.request(path,{signal:ctrl.signal}),edition,decision);
      if(ctrl.signal.aborted)return;
      if(printing){
        if(!preview||checked.sha256!==preview.sha256)throw Error('The approved cover sheet changed. Refresh the preview before printing.');
        if(popup.closed)throw Error('The print window was closed. Open it again to print.');
        renderPrintCover(popup.document,checked.sheet,message);
        popup.addEventListener('afterprint',()=>popup.close(),{once:true});
        popup.focus();popup.print();
      }else setPreview(checked);
    }catch(e){
      popup?.close();
      if(!ctrl.signal.aborted){setError(e.status===409?'This edition is no longer current and approved. Open the current approved edition to print.':e.message);
        if(e.status===409||e.status===401||e.status===403)setPreview(null);
        if(e.status===401||e.status===403)onFailure?.(e);}
    }finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
  }
  return <section aria-label="Carrier cover sheet"><h5>Carrier cover sheet</h5>
    <button type="button" className="button secondary" disabled={busy} onClick={()=>run(false)}>{preview?'Refresh cover sheet':'Prepare carrier cover sheet'}</button>
    {busy&&<p role="status">Checking the approved edition…</p>}{error&&<p role="alert">{error}</p>}
    {preview&&<><dl>{coverFields(preview.sheet).map(([label,value])=><React.Fragment key={label}><dt>{label}</dt><dd>{value}</dd></React.Fragment>)}</dl>
      <label>Cover message (optional)<textarea maxLength={3000} value={message} disabled={busy} onChange={e=>setMessage(e.target.value)}/></label>
      <p>Your message applies to this copy. Choose a printer or Save as PDF in the print dialog.</p>
      <button type="button" className="button primary" disabled={busy} onClick={()=>run(true)}>Print carrier cover sheet</button>
    </>}
  </section>;
}
