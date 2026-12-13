import React,{useState} from 'react';
import WipSubcontractRetainageSources,{PayableFacts,readPayableEdition} from './WipSubcontractRetainageSources.jsx';
import {SignedEvidenceSource} from './AmendmentBase.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {payableComparisonPath,payableLabel,validHoldBalance,validPayableComparison,validPayableGroup} from './lib/wip-subcontract-retainage-comparison.mjs';
import {digest,same,uid} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
const nativePath=j=>'/v1/jobs/'+j.id+'/wip-workpaper/native-subcontract-retainage';
function NativeSources({api,ctx,job,cutoff,onFailure}){
  const path=payableComparisonPath(job,cutoff)+'/native-context',op=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[detail,setDetail]=useState(null);
  const valid=(v,kind)=>uid(v?.id)&&uid(v.versionId)&&digest(v.sha256)&&v.jobId===job.id&&v.date<=cutoff&&typeof v.amountCents==='string'&&/^\d+$/.test(v.amountCents)&&v.apiPath===nativePath(job)+'/'+kind+'/'+v.versionId;
  async function load(s){const v=await api.request(path,{signal:s});if(v?.financialEffect!=='none'||!['restricted','available'].includes(v.scope)||!Array.isArray(v.positions)||!v.positions.every(p=>uid(p.billId)&&validHoldBalance(p)&&
    Array.isArray(p.holds)&&p.holds.length&&p.holds.every(h=>valid(h,'bills')&&h.id===p.billId)&&Array.isArray(p.releases)&&p.releases.every(x=>valid(x,'releases')&&x.bill?.id===p.billId)&&
    p.holds.at(-1).amountCents===p.heldCents&&p.releases.reduce((n,x)=>n+BigInt(x.amountCents),0n)===BigInt(p.releasedCents)))throw Error('The RoofUs payable authorizations could not be verified.');
    if(!s.aborted){setR(v);setDetail(null);}}
  async function open(s,item,kind){
    const v=await api.request(item.apiPath,{signal:s}),e=v.source;if(!valid(e,kind)||e.id!==item.id||e.versionId!==item.versionId||e.sha256!==item.sha256)throw Error('The original payable source differs from the selected authorization.');
    if(item.amountCents!==undefined&&item.amountCents!==e.amountCents)throw Error('The approved amount differs from its retained source.');if(!s.aborted)setDetail(e);}
  return <section aria-label="RoofUs payable authorizations"><button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(load)}>Open RoofUs subcontract authorizations</button>
    {op.error&&<p role="alert">{op.error}</p>}{r&&<>{r.scope==='restricted'?<p>Payable source access is required.</p>:<><p>RoofUs authorizations are shown separately from the observed payable register. The accounting source supplies evidence of payment.</p>
      {!r.positions.length&&<p>No retained payable authorizations through this cutoff.</p>}{r.positions.map(p=><article key={p.billId} aria-label={'Subcontract authorization '+p.reference}><h6>{p.vendorName} · {p.reference}</h6>
        <p>{p.agreementReference} · Gross bill {signedDollars(p.grossBillCents)} · Held {signedDollars(p.heldCents)} · Released {signedDollars(p.releasedCents)} · Remaining {signedDollars(p.remainingHeldCents)} · Additional cost {signedDollars(p.incrementalCostCents)}</p>
        {[['bills',p.holds],['releases',p.releases]].map(([kind,rows])=><ul key={kind}>{rows.map(v=><li key={v.versionId}><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>open(s,v,kind))}>Open {kind==='bills'?'payable hold':'release authorization'} {v.reference}</button> · {v.date} · {signedDollars(v.amountCents)}</li>)}</ul>)}</article>)}</>}
      {detail&&<article aria-label="Original payable authorization"><p>{detail.vendorName} · {detail.agreementReference} · {detail.reference} · {detail.date} · {signedDollars(detail.amountCents)}</p>
        {detail.bill&&<button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>open(s,detail.bill,'bills'))}>Open original authorized bill</button>}
        {ctx.grants.includes('documents:read')&&detail.documents?.map(p=><SignedEvidenceSource key={p.versionId} {...{api,ctx}} jobId={job.id} link={{...p,kind:'job_document'}} downloadLabel="Download payable authorization evidence"/>)}
        <p>Source SHA-256 <code>{detail.sha256}</code></p></article>}</>}</section>;
}
export default function WipSubcontractRetainageComparison({api,ctx,job,cutoff,onFailure}){
  const path=payableComparisonPath(job,cutoff),op=useAmendmentAction({api,ctx,path,onFailure}),[r,setR]=useState(null),[page,setPage]=useState(null),[source,setSource]=useState(null);
  async function load(s){const v=await api.request(path,{signal:s});if(!validPayableComparison(v,job,cutoff))throw Error('The payable holds, releases and remaining balance could not be verified.');
    if(!s.aborted){setR(v);setPage(null);setSource(null);}}
  async function browse(s,after){const q=new URLSearchParams({limit:'25'});if(after)q.set('afterKey',after);const v=await api.request(path+'/sources?'+q,{signal:s});let key=after;
    if(!Array.isArray(v.items)||!v.items.every(g=>{if(!validPayableGroup(g,job,cutoff)||key&&g.key<=key)return false;key=g.key;return true;})||v.nextAfterKey!==null&&(!v.items.length||v.nextAfterKey!==key))throw Error('The original subcontract line page could not be verified.');if(!s.aborted)setPage(p=>({...v,items:[...(after?p.items:[]),...v.items]}));}
  async function open(s,v){const e=await readPayableEdition(api,job,v,s);if(e.status!=='verified'||['grossPayableCents','amountCents','kind','documentKey','lineReference','original','sourceDate','vendor','agreementReference'].some(k=>!same(e.data[k],v[k])))throw Error('The verified payable source differs from this comparison.');if(!s.aborted)setSource(e);}
  return <section aria-label="Subcontract retainage comparison"><h5>Subcontract retainage comparison</h5><button type="button" className="button secondary" disabled={op.locked} onClick={()=>op.run(load)}>{r?'Refresh subcontract retainage comparison':'Open subcontract retainage comparison'}</button>
    {op.error&&<p role="alert">{op.error}</p>}{r&&<><WipSubcontractRetainageSources {...{api,ctx,job,onFailure}}/>{r.totals?<dl>
      <dt>Gross payable</dt><dd>{signedDollars(r.totals.grossPayableCents)}</dd><dt>Retainage held</dt><dd>{signedDollars(r.totals.heldCents)}</dd><dt>Retainage released</dt><dd>{signedDollars(r.totals.releasedCents)}</dd>
      <dt>Remaining subcontract retainage</dt><dd>{signedDollars(r.totals.remainingHeldCents)}</dd><dt>Additional job cost</dt><dd>{signedDollars(r.totals.incrementalCostCents)}</dd></dl>:<p>Payable totals are unavailable until the conflicting or restricted source lines can be reconciled.</p>}
      <button className="text-button" type="button" disabled={op.locked} onClick={()=>op.run(s=>browse(s,null))}>{page?'Refresh subcontract retainage lines':'Browse subcontract retainage lines'}</button>
      {page&&<><table><caption>Subcontract payable line evidence</caption><thead><tr><th>Payable line</th><th>Type</th><th>Held or released amount</th><th>Remaining on original hold</th></tr></thead><tbody>
        {page.items.map(g=><tr key={g.key}><th scope="row">{g.reason&&<p>{g.reason}</p>}{g.reports.map(v=><div key={v.id}><button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>open(s,v))}>Open payable evidence {payableLabel(v)}</button> · {v.vendor} · {v.sourceSystem} · {v.sourceDate}</div>)}</th>
          {g.source?<><td>{g.source.kind==='hold'?'Payable hold':'Release of held funds'}</td><td>{signedDollars(g.source.amountCents)}</td><td>{g.balance?signedDollars(g.balance.remainingHeldCents):g.source.kind==='release'?'See original hold':'Balance unavailable'}</td></>:<td colSpan={3}>Conflicting source reports</td>}</tr>)}</tbody></table>
        {page.nextAfterKey&&<button type="button" className="text-button" disabled={op.locked} onClick={()=>op.run(s=>browse(s,page.nextAfterKey))}>Load more subcontract retainage lines</button>}</>}
      {source&&<PayableFacts {...{api,ctx,job,onFailure}} event={source}/>}<NativeSources {...{api,ctx,job,cutoff,onFailure}}/></>}</section>;
}
