import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {editionDigest,validEditionPage,verifyEdition} from './lib/supplement-package-editions.mjs';
import SupplementEditionReview from './SupplementEditionReview.jsx';

export default function SupplementPackageEditions({api,ctx,claim,supplement,preview,write,refreshPreview,PackageView,onFailure}){
  const path='/v1/supplements/'+encodeURIComponent(supplement.id)+'/package-editions';
  const [list,setList]=useState(null),[selected,setSelected]=useState(null),[note,setNote]=useState(''),[basis,setBasis]=useState(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[conflict,setConflict]=useState(false),[uncertain,setUncertain]=useState(false);
  const active=useRef(null),pending=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;pending.current=null;},[api]);
  const current=preview?.sourceSha256,same=list?.items[0]?.sourceSha256===current;
  async function run(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{await work(ctrl.signal);}catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}}
    finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
  }
  async function load(signal,more=false){
    const before=more?list.nextBeforeRevision:null;
    const r=await api.request(path+(before?'?beforeRevision='+before:''),{signal});
    if(!validEditionPage(r,supplement,before))throw Error('The saved edition list could not be verified.');
    if(more&&(r.revision!==list.revision||r.currentSourceSha256!==list.currentSourceSha256))throw Error('A source or edition changed. Refresh the edition list.');
    if(!signal.aborted){setList({...r,items:more?[...list.items,...r.items]:r.items});if(!more)setConflict(false);}
  }
  function inspect(item){
    run(async signal=>{
      const r=await api.request(path+'/'+item.revision,{signal});
      const edition=await verifyEdition(r?.edition,claim,supplement);
      if(!editionDigest(r.currentSourceSha256)||edition.sha256!==item.sha256||edition.sourceChanged!==(edition.sourceSha256!==r.currentSourceSha256))
        throw Error('The selected edition could not be verified.');
      if(!signal.aborted)setSelected({edition,currentSource:r.currentSourceSha256,previewAtOpen:current});
    });
  }
  function save(){
    run(async signal=>{
      if(!pending.current){
        if(!current||current!==basis||conflict||same||!note.trim())throw Error('Review the current package preview and enter a preparer note.');
        const body={expectedRevision:list.revision,expectedSha256:list.items[0]?.sha256??null,sourceSha256:basis,note:note.trim()};
        pending.current={key:crypto.randomUUID(),body:JSON.stringify(body),revision:list.revision+1,source:basis};
      }
      const command=pending.current;
      let sending=false;
      try{
        const session=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Error('Reopen this supplement in your current workspace.');
        sending=true;
        const r=await api.request(path,{method:'POST',signal,headers:{'content-type':'application/json','x-csrf-token':session.csrfToken,
          'idempotency-key':command.key},body:command.body});
        const edition=await verifyEdition(r?.edition,claim,supplement);
        if(edition.revision!==command.revision||edition.sourceSha256!==command.source)throw Error('Retry the same save to verify the package edition.');
        if(signal.aborted)return;
        pending.current=null;setUncertain(false);setNote('');setBasis(null);setSelected(null);setMessage('Saved package edition '+edition.revision+'.');
      }catch(e){
        if(signal.aborted)return;
        if(e.status===409){pending.current=null;setUncertain(false);setConflict(true);throw Error('The package or edition changed. Refresh the preview and editions, then review your note.');}
        if(sending&&(!e.status||e.status>=500))setUncertain(true);else if(!uncertain)pending.current=null;
        throw e;
      }
      await load(signal);
    });
  }
  const oldDraft=basis&&basis!==current;
  return <section aria-label="Supplement package editions"><h5>Saved package editions</h5>
    <button className="button secondary" disabled={busy||uncertain} onClick={()=>run(async s=>{if(conflict)refreshPreview();await load(s);})}>
      {list?'Refresh saved editions':'Open saved editions'}</button>
    {busy&&<p role="status">Checking package editions…</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {list&&<>
      {!list.items.length?<p>No package editions have been saved.</p>:<ol>{list.items.map(item=><li key={item.sha256}>
        <strong>Edition {item.revision}</strong> · {item.note} · {new Date(item.createdAt).toLocaleString()}
        <p>{item.sourceSha256===(current??list.currentSourceSha256)?'Matches the package preview.':'Package source has changed since this edition.'}</p>
        <button disabled={busy||uncertain} className="button secondary" onClick={()=>inspect(item)}>Inspect edition {item.revision}</button></li>)}</ol>}
      {list.nextBeforeRevision&&<button className="button secondary" disabled={busy||uncertain} onClick={()=>run(s=>load(s,true))}>Load earlier editions</button>}
      {selected&&<section className="card padded" aria-label="Saved edition contents"><h5>Saved contents · Edition {selected.edition.revision}</h5>
        <p>{selected.edition.note} · Prepared by {selected.edition.actor}</p>
        <p>{selected.edition.sourceSha256===(current&&current!==selected.previewAtOpen?current:selected.currentSource)?'The saved source matches.':'Source has changed since this edition.'}</p>
        <PackageView report={selected.edition.report} capturedAt={selected.edition.createdAt} sourceSha256={selected.edition.sourceSha256}
          edition={selected.edition} {...{api,ctx,onFailure}}/>
        <SupplementEditionReview key={selected.edition.sha256} {...{api,ctx,write,onFailure}} edition={selected.edition} source={current} lossDate={claim.data.lossDate}/>
        <button className="text-button" disabled={busy} onClick={()=>setSelected(null)}>Close saved edition</button>
      </section>}
      {write&&<>
        {same&&!uncertain&&<p>This source is already saved as edition {list.revision}.</p>}
        {(!same||note||uncertain)&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save();}}>
          <label>Preparer note<textarea maxLength={500} required disabled={busy||uncertain||conflict||!current}
            value={note} onChange={e=>{setNote(e.target.value);if(!basis)setBasis(current);}}/></label>
          {oldDraft&&current&&!uncertain&&<><p>The package changed after this note was started.</p>
            <button className="button secondary" type="button" disabled={busy||conflict} onClick={()=>setBasis(current)}>Use current preview for this note</button></>}
          <button className="button primary" disabled={busy||!uncertain&&(!current||oldDraft||conflict||same||!note.trim())}>
            {uncertain?'Retry exact edition save':'Save package edition'}</button>
        </form>}
      </>}
    </>}
  </section>;
}
