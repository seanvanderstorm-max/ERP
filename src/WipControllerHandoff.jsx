import React,{useState} from 'react';
import {verifyControllerHandoff} from './lib/verify-wip-controller-handoff.mjs';
import verifierUrl from './lib/verify-wip-controller-handoff.mjs?url&no-inline';
import {controllerHandoffPath,readHandoffDownload,validHandoffReceipt,validHandoffReceipts} from './lib/wip-controller-handoff.mjs';
import {closeAmounts} from './lib/wip-cutoff-close.mjs';
import {digest} from './lib/collection-applications.mjs';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

const sourceNames={close:'Accepted cutoff close',position:'Contract position',billing:'Gross billing reconciliation',price:'Signed price',forecast:'Cost forecast',measurement:'Earned work measurement',acceptances:'Customer acceptance',control:'External control',rollforward:'Period rollforward',retainage:'Retainage treatment',openItems:'Open reconciling item'};
function Figures({values,aggregate}){
  const labels=aggregate?{...closeAmounts,controlledPositionCents:'Position covered by accepted external controls'}:closeAmounts;
  return <dl>{Object.entries(labels).map(([k,label])=><React.Fragment key={k}><dt>{label}</dt><dd>{values[k]===null?'No accepted control':signedDollars(values[k])}</dd></React.Fragment>)}</dl>;
}
function PackFacts({pack}){
  const c=pack.coverage;
  return <section aria-label="Controller handoff preview"><h3>Controller handoff preview</h3><p>{pack.scope.cutoff} · USD · {c.includedFrozenCount} independently closed {c.includedFrozenCount===1?'job':'jobs'}</p>
    <p>{c.knownWithoutAcceptedCloseCount} accessible {c.knownWithoutAcceptedCloseCount===1?'job has':'jobs have'} cutoff activity awaiting an accepted close.</p>
    {c.restrictedSourceScope&&<p>The preview covers job sources available with your current access.</p>}
    <p>{pack.totals.controlCount} with accepted external controls · {pack.totals.uncontrolledCount} without accepted controls · {pack.totals.openItemCount} open reconciling items</p>
    <Figures values={pack.totals} aggregate/><p>Pack SHA-256 <code>{pack.sha256}</code></p>
    {pack.workpapers.map(w=><details key={w.job.id}><summary>{w.job.number} · {w.job.name}</summary><Figures values={w.figures}/>
      <p>Frozen by {w.close.actor} · {w.close.createdAt} · {w.close.reason}</p>
      {w.control&&<p>External control · {w.control.control.sourceSystem} · {w.control.control.accountReference} · {w.control.control.reportReference}</p>}
      {w.openItems.map(i=><p key={i.id}>Open difference {signedDollars(i.differenceCents)} · {i.owner} · Due {i.dueDate} · {i.evidenceRequest}</p>)}
      <details><summary>Preserved source editions</summary>{Object.entries(sourceNames).map(([k,l])=>{
        const records=Array.isArray(w[k])?w[k]:w[k]?[w[k]]:[];
        return records.map((e,index)=><details key={k+e.id}><summary>{l} · Edition {e.revision}</summary><p>{e.actor} · {e.createdAt}</p>
          <p>SHA-256 <code>{e.sha256}</code></p><p>Source record <code>{Array.isArray(w.sourcePaths[k])?w.sourcePaths[k][index]:w.sourcePaths[k]}</code></p>
          <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(e,null,2)}</pre></details>);
      })}</details></details>)}</section>;
}
function LocalVerifier(){
  const [file,setFile]=useState(null),[expected,setExpected]=useState(''),[result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  function reset(){setError('');setResult(null);}
  async function check(e){e.preventDefault();if(busy)return;reset();setBusy(true);
    try{const expectedSha=expected.trim().toLowerCase();if(expectedSha&&!digest(expectedSha))throw Error('Enter the 64-character SHA-256 from the authenticated receipt.');
      const decoded=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()),pack=JSON.parse(decoded);setResult(await verifyControllerHandoff(pack,expectedSha||undefined));}
    catch(err){setError('Verification failed. '+err.message);}finally{setBusy(false);}}
  return <section aria-label="Independent handoff verification"><h3>Independent handoff verification</h3><p>Choose a downloaded JSON file to check its source editions and recompute its totals in this browser. Enter the receipt checksum to confirm the package identity.</p>
    <form className="protected-form" onSubmit={check}><fieldset disabled={busy}><label>Handoff JSON file<input type="file" required accept=".json,application/json" onChange={e=>{setFile(e.target.files?.[0]??null);reset();}}/></label>
      <label>Expected receipt SHA-256<input value={expected} onChange={e=>{setExpected(e.target.value);reset();}} spellCheck={false}/></label></fieldset>
      <button className="button secondary" disabled={!file||busy}>Verify downloaded handoff</button></form>
    {error&&<p role="alert">{error}</p>}{result&&<section aria-label="Verified handoff totals"><h4>Handoff verified</h4>
      <p>{result.receiptMatched?'Receipt checksum matched.':'Internal checks passed. No receipt checksum was supplied.'}</p>
      <p>Cutoff {result.cutoff} · Branch {result.branchId} · {result.jobCount} jobs · {result.controlCount} accepted controls · {result.openItemCount} open items</p>
      <Figures values={result.totals} aggregate/><p>Verified SHA-256 <code>{result.sha256}</code></p></section>}
    <a href={verifierUrl} download="verify-roofus-wip.mjs">Download offline verifier</a>
    <p>To check a saved file with Node.js, run <code>node verify-roofus-wip.mjs PACK.json [RECEIPT_SHA256]</code>.</p></section>;
}
function HandoffReport({api,ctx,branch,cutoff,onFailure}){
  const root=controllerHandoffPath(branch),op=useAmendmentAction({api,ctx,path:root+'/reviews',onFailure});
  const [report,setReport]=useState(null),[reason,setReason]=useState(''),[issued,setIssued]=useState(null),[page,setPage]=useState(null),[downloaded,setDownloaded]=useState(null);
  const canList=ctx.grants.includes('finance:export');
  async function preview(signal){const v=await api.request(root+'?'+new URLSearchParams({cutoff}),{signal,timeoutMs:180000});
    if(typeof v.canExport!=='boolean'||v.financialEffect!=='none')throw Error('The controller handoff permissions or scope could not be verified.');
    const checked=await verifyControllerHandoff(v.pack);
    if(checked.cutoff!==cutoff||checked.branchId!==branch||v.canExport&&(!canList||!checked.jobCount))throw Error('The controller handoff differs from the selected branch or cutoff.');
    if(!signal.aborted){setReport(v);setReason('');setIssued(null);setDownloaded(null);}}
  async function receipts(signal,append=false){const after=append?page.nextAfterId:null,q=new URLSearchParams({cutoff,limit:'25'});if(after)q.set('afterId',after);
    const v=await api.request(root+'/reviews?'+q,{signal});if(!validHandoffReceipts(v,branch,cutoff,after))throw Error('The dated controller review receipts could not be verified.');
    if(!signal.aborted)setPage({items:[...(append?page.items:[]),...v.items],nextAfterId:v.nextAfterId});}
  function issue(evt){evt.preventDefault();op.commit(()=>{const note=reason.trim();if(!report.canExport||!note)throw Error('Enter the controller handoff review reason.');
      return {cutoff,packSha256:report.pack.sha256,reason:note};},(v,c)=>validHandoffReceipt(v.receipt,branch,cutoff)&&v.receipt.packSha256===c.packSha256&&v.receipt.reason===c.reason,
      async(v,s)=>{if(!s.aborted){setIssued(v.receipt);setDownloaded(null);setReason('');}if(page)await receipts(s);},preview);}
  async function download(s,r){const response=await api.request(r.downloadPath,{signal:s,rawResponse:true,timeoutMs:180000}),file=await readHandoffDownload(response,r);
    if(!sameReviewScope(ctx,await api.session({signal:s})))throw Object.assign(Error('Reopen the controller handoff after the permission change.'),{status:403});if(s.aborted)return;
    const url=URL.createObjectURL(file),link=document.createElement('a');try{link.href=url;link.download='roofus-controller-handoff-'+cutoff+'-'+r.id+'.json';document.body.appendChild(link);link.click();}
    finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}setDownloaded(r.id);}
  function receipt(r){return <article key={r.id} aria-label={'Handoff receipt '+r.id}><h4>Handoff receipt {r.id}</h4><p>{r.actor} · {r.createdAt}</p><p style={{whiteSpace:'pre-wrap'}}>{r.reason}</p>
    <p>Receipt pack SHA-256 <code>{r.packSha256}</code></p><p>File SHA-256 <code>{r.byteSha256}</code> · {r.byteLength} bytes</p>
    <button className="button secondary" type="button" disabled={op.locked} onClick={()=>op.run(s=>download(s,r))}>Download reviewed handoff</button>{downloaded===r.id&&<p role="status">Downloaded and verified against this receipt.</p>}</article>;}
  return <><button className="button primary" type="button" disabled={op.locked} onClick={()=>op.run(preview)}>Preview controller handoff</button>
    {op.error&&<p role="alert">{op.error}</p>}{report&&<><PackFacts pack={report.pack}/>{report.canExport&&<form className="protected-form" onSubmit={issue}>
      <label>Handoff review reason<textarea required maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label><button className="button primary" disabled={op.busy}>Issue controller handoff receipt</button></form>}</>}
    {issued&&receipt(issued)}{canList&&<section aria-label="Handoff receipt history"><h3>Handoff receipt history</h3><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>receipts(s))}>Open handoff receipts</button>
      {page&&!page.items.length&&<p>No review receipts for this branch and cutoff.</p>}{page?.items.filter(r=>r.id!==issued?.id).map(receipt)}{page?.nextAfterId&&<button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>receipts(s,true))}>Load more handoff receipts</button>}</section>}</>;
}
export default function WipControllerHandoff({api,ctx,scope,onFailure,onBack}){
  const [branch,setBranch]=useState(ctx.branchIds[0]?.toLowerCase()??''),[cutoff,setCutoff]=useState(promiseDay);
  return <section className="card padded" aria-label="Controller handoff"><div className="section-head"><h2>Controller handoff</h2><button type="button" className="button secondary" onClick={onBack}>Back to jobs</button></div>
    <div className="protected-form"><label>Handoff branch<select aria-label="Handoff branch" value={branch} onChange={e=>setBranch(e.target.value)}>{ctx.branchIds.map(id=><option key={id} value={id.toLowerCase()}>{scope.branches.find(b=>b.id.toLowerCase()===id.toLowerCase())?.name??id}</option>)}</select></label>
      <label>Handoff cutoff<input type="date" required max={promiseDay()} value={cutoff} onChange={e=>setCutoff(e.target.value)}/></label></div>
    {branch&&cutoff&&cutoff<=promiseDay()&&<HandoffReport key={branch+cutoff} {...{api,ctx,branch,cutoff,onFailure}}/>}<LocalVerifier/></section>;
}
