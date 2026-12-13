import React,{useRef,useState} from 'react';
import {InvoiceDetail,InvoiceEntry,EvidenceFacts,invoiceStates} from './CollectionDisputeInvoice.jsx';
import CollectionDisputeFollowup from './CollectionDisputeFollowup.jsx';
import CollectionDisputeResolution from './CollectionDisputeResolution.jsx';
import {validResolutionDetail} from './lib/collection-dispute-resolution.mjs';
import CollectionPromises from './CollectionPromises.jsx';
import {disputeReason,readDisputes,validCollectionHistory,validDispute,validDisputePage,validInvoiceItem,validInvoicePage,verifyCollectionEvidenceHistory} from './lib/collection-disputes.mjs';
import {collectionText} from './lib/mortgage-endorsements.mjs';
import {payerRoles,validPin} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

function Pages({name,next,trail,onPage,locked}){
  if(!next&&trail.length===1)return null;
  return <nav aria-label={name+' pages'}><button type="button" className="text-button" disabled={locked||trail.length===1} onClick={()=>onPage(trail.slice(0,-1))}>Previous {name}</button>
    <button type="button" className="text-button" disabled={locked||!next} onClick={()=>onPage([...trail,next])}>Next {name}</button></nav>;
}
export function DisputeDetail({api,ctx,job,path,detail,onFailure,refresh,onPromise}){
  const d=detail.dispute,action=useAmendmentAction({api,ctx,path:path+'/'+d.disputeId,onFailure});
  const [correction,setCorrection]=useState(false),[reason,setReason]=useState(''),[reference,setReference]=useState('');
  function save(e){
    e.preventDefault();action.commit(()=>({action:'void',expectedRevision:d.revision,expectedSha256:d.sha256,reason:disputeReason(reason),sourceReference:collectionText(reference,200,'the correction source')}),
      (resp,c)=>{const e=resp?.event;return validPin(e)&&e.jobId===job.id&&e.disputeId===d.disputeId&&e.action==='void'&&e.previousSha256===c.expectedSha256&&e.revision===c.expectedRevision+1&&e.data.reason===c.reason&&e.data.sourceReference===c.sourceReference;},
      (_,signal)=>refresh(signal),refresh);
  }
  return <article aria-label={'Payer dispute '+d.payer.payerName}><h4>{d.status==='voided'?'Voided dispute':d.status==='resolved'?'Resolved dispute':'Payer dispute'} · {d.invoice.invoiceReference}</h4>
    <p>{payerRoles[d.payer.payerRole]} · {d.payer.payerName} · Disputed {signedDollars(d.amountCents)} on {d.disputedDate}</p>
    <p>{d.invoice.sourceSystem} · {d.invoice.accountReference} · Invoice {d.invoice.invoiceReference} · {d.invoice.invoiceDate} · {signedDollars(d.invoice.invoiceCents)}</p>
    <p>Payer balance as of {d.invoice.balanceAsOf} · {signedDollars(d.payer.outstandingCents)}</p>
    <p style={{whiteSpace:'pre-wrap'}}>{d.reason}</p><EvidenceFacts evidence={d.evidence} {...{api,ctx,job}}/>
    <p>Opened by {d.opened.actor} · {new Date(d.opened.createdAt).toLocaleString()}</p>
    <CollectionDisputeFollowup {...{api,ctx,path,detail,onFailure,refresh}}/>
    <CollectionDisputeResolution {...{api,ctx,job,path,detail,onFailure,refresh}}/>
    {onPromise&&detail.canManage&&d.status==='open'&&<button className="text-button" type="button" onClick={()=>onPromise({sourceId:d.invoice.sourceId,reviewSha256:d.invoice.review.sha256,invoiceReference:d.invoice.invoiceReference,...d.payer,dispute:d})}>Record payment promise</button>}
    {d.voided&&<p>Voided by {d.voided.actor} · {d.voided.reason} · {d.voided.sourceReference}</p>}
    <details><summary>Dispute source and history</summary><p>Verified invoice revision {d.invoice.review.revision} · <code>{d.invoice.review.sha256}</code></p>
      <ol>{detail.events.map(e=><li key={e.id}>{e.action} · {e.actor} · {new Date(e.createdAt).toLocaleString()} · {e.data.reason}</li>)}</ol></details>
    {detail.canVoid&&!correction&&<button className="text-button" type="button" onClick={()=>setCorrection(true)}>Void mistaken dispute</button>}
    {correction&&detail.canVoid&&<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>Correct dispute opened in error</legend>
      <label>Dispute correction reason<textarea required maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      <label>Dispute correction source<input required maxLength={200} value={reference} onChange={e=>setReference(e.target.value)}/></label></fieldset>
      <button className="button secondary" disabled={action.busy}>{action.uncertain?'Retry exact dispute correction':'Confirm dispute correction'}</button>
      <button className="text-button" type="button" disabled={action.locked} onClick={()=>setCorrection(false)}>Cancel correction</button></form>}
    {action.error&&<p role="alert">{action.error}</p>}
  </article>;
}
function JobDisputes({api,ctx,job,onFailure}){
  const path='/v1/jobs/'+encodeURIComponent(job.id)+'/collection-disputes',action=useAmendmentAction({api,ctx,path,onFailure});
  const [invoices,setInvoices]=useState(null),[disputes,setDisputes]=useState(null),[iTrail,setITrail]=useState([null]),[dTrail,setDTrail]=useState([null]);
  const [source,setSource]=useState(null),[detail,setDetail]=useState(null),[create,setCreate]=useState(false);
  const [target,setTarget]=useState(null),promises=useRef(null),sequence=useRef(0);
  function onPromise(payer){setTarget({...payer,sequence:++sequence.current});requestAnimationFrame(()=>promises.current?.scrollIntoView({block:'start'}));}
  async function fetchPage(kind,trail,signal){
    const cursor=trail.at(-1),q=new URLSearchParams({limit:'25'});if(cursor)q.set('afterId',cursor);
    const data=await api.request(path+(kind==='invoices'?'/invoices':'')+'?'+q,{signal});
    if(!(kind==='invoices'?validInvoicePage:validDisputePage)(data,job,cursor))throw Error('The collection register could not be verified for this job.');
    return data;
  }
  async function getSource(id,signal){
    if(!id)return null;
    const r=await api.request(path+'/invoices/'+id,{signal});
    if(r?.item?.sourceId!==id||!validInvoiceItem(r.item,job)||!validCollectionHistory(r.events,r.item,'sourceId',job)||!await verifyCollectionEvidenceHistory(r.events))throw Error('The retained invoice balance and its evidence could not be verified.');
    return r;
  }
  async function getDetail(id,signal){
    if(!id)return null;
    const r=await api.request(path+'/'+id,{signal});
    if(r?.dispute?.disputeId!==id||typeof r.canManage!=='boolean'||typeof r.canAssignFollowup!=='boolean'||r.canAssignFollowup&&(!r.canManage||r.dispute.status!=='open')||typeof r.canVoid!=='boolean'||!validDispute(r.dispute,job)||!validResolutionDetail(r)||!validCollectionHistory(r.events,r.dispute,'disputeId',job)||!await verifyCollectionEvidenceHistory(r.events))throw Error('The selected payer dispute and its invoice evidence could not be verified.');
    return r;
  }
  async function refresh(signal,sourceId=source?.item.sourceId,disputeId=detail?.dispute.disputeId){
    const [i,d,s,v]=await Promise.all([fetchPage('invoices',iTrail,signal),fetchPage('disputes',dTrail,signal),getSource(sourceId,signal),getDetail(disputeId,signal)]);
    if(!signal.aborted){setInvoices(i);setDisputes(d);setSource(s);setDetail(v);setCreate(false);}
  }
  function turn(kind,trail){
    action.run(async signal=>{const r=await fetchPage(kind,trail,signal);if(!signal.aborted){
      if(kind==='invoices'){setInvoices(r);setITrail(trail);}else{setDisputes(r);setDTrail(trail);}
    }});
  }
  return <section className="card padded" aria-label="Collection disputes"><h3>Collection disputes</h3>
    <button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(s=>refresh(s))}>{invoices?'Refresh collection disputes':'Open collection disputes'}</button>
    {action.error&&<p role="alert">{action.error}</p>}
    {invoices&&disputes&&<><section aria-label="Invoice sources for disputes"><h4>Invoice sources for disputes</h4>
      {invoices.canRecord&&!create&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>setCreate(true)}>Record invoice balance</button>}
      {create&&<InvoiceEntry {...{api,ctx,job,path,onFailure}} onSaved={(s,id)=>refresh(s,id)} onCancel={()=>setCreate(false)}/>}
      {!invoices.items.length&&<p>No invoice balance sources on this page.</p>}
      <ul>{invoices.items.map(i=><li key={i.sourceId}>{i.record.invoiceReference} · {invoiceStates[i.status]} · {i.record.balanceAsOf} · {i.record.sourceSystem} · {signedDollars(i.record.invoiceCents)}{' '}
        <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(async signal=>{const v=await getSource(i.sourceId,signal);if(!signal.aborted){setSource(v);setCreate(false);}})}>Open invoice {i.record.invoiceReference}</button></li>)}</ul>
      <Pages name="invoice balances" locked={action.locked} next={invoices.nextAfterId} trail={iTrail} onPage={t=>turn('invoices',t)}/>
      {source&&<InvoiceDetail key={source.item.sourceId+'-'+source.item.revision} {...{api,ctx,job,path,onFailure,source,onPromise}} canOpen={disputes.canOpen} refresh={s=>refresh(s)} onOpened={(s,id)=>refresh(s,source.item.sourceId,id)}/>}
    </section><section aria-label="Disputes on this job"><h4>Disputes on this job</h4>
      {!disputes.items.length&&<p>No payer disputes on this page.</p>}
      <ul>{disputes.items.map(d=><li key={d.disputeId}>{d.invoice.invoiceReference} · {d.payer.payerName} · {signedDollars(d.amountCents)} · {d.status}{d.resolution&&<> · Still disputed {signedDollars(d.resolution.remainingCents)}</>}{d.status==='open'&&d.followups?.current&&<> · {d.followups.current.ownerName} · Due {d.followups.current.dueDate}</>}{' '}
        <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(async signal=>{const v=await getDetail(d.disputeId,signal),s=await getSource(v.dispute.invoice.sourceId,signal);if(!signal.aborted){setDetail(v);setSource(s);setCreate(false);}})}>Open dispute {d.payer.payerName}</button></li>)}</ul>
      <Pages name="payer disputes" locked={action.locked} next={disputes.nextAfterId} trail={dTrail} onPage={t=>turn('disputes',t)}/>
      {detail&&<DisputeDetail key={detail.dispute.disputeId+'-'+detail.dispute.revision} {...{api,ctx,job,path,onFailure,detail,onPromise}} refresh={s=>refresh(s)}/>}
    </section><div ref={promises}><CollectionPromises {...{api,ctx,job,onFailure,target}} clearTarget={()=>setTarget(null)} refreshJob={s=>refresh(s)}/></div></>}
  </section>;
}
export default function CollectionDisputes(props){
  if(!readDisputes(props.ctx))return null;
  return <JobDisputes key={JSON.stringify([props.job.id,props.ctx.subject,props.ctx.tenantId,props.ctx.entityId,props.ctx.branchIds,props.ctx.grants])} {...props}/>;
}
