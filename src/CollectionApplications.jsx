import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {canReadApplications,canReadJobApplications,externalRecordCommand,payerRoles,same,validExternalDetail,validExternalEvent,validExternalPage} from './lib/collection-applications.mjs';
import {collectionText} from './lib/mortgage-endorsements.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

const blank=()=>({sourceSystem:'',accountReference:'',invoiceReference:'',invoiceDate:'',invoice:'',receiptReference:'',receiptTrace:'',receiptDate:'',receipt:'',
  payerRole:'',payerName:'',applicationReference:'',applicationDate:'',applied:'',evidence:{kind:'external_reference',reference:'',sha256:''}});
const names={awaiting_review:'Awaiting independent review',verified:'Verified',returned:'Returned',voided:'Voided'};
export function ApplicationFacts({item:v}){
  return <><p>{v.sourceSystem} · {v.accountReference} · {payerRoles[v.payerRole]} · {v.payerName}</p>
    <p>Invoice {v.invoiceReference} · {v.invoiceDate} · {signedDollars(v.invoiceCents)}</p>
    <p>Receipt {v.receiptReference} · {v.receiptDate} · {signedDollars(v.receiptCents)} · Trace {v.receiptTrace}</p>
    <p>Application {v.applicationReference} · {v.applicationDate} · {signedDollars(v.appliedCents)}</p>
    {v.sourceStatus&&<p>{v.sourceStatus==='accepted_preparation'?'Accepted RoofUs accounting preparation':'Independently verified external accounting record'} · Bank clearance unverified</p>}</>;
}
function ExternalItem({api,ctx,claim,path,item,reload,onFailure}){
  const url=path+'/'+item.sourceId,action=useAmendmentAction({api,ctx,path:url,onFailure}),[reason,setReason]=useState(''),[detail,setDetail]=useState(null),[retry,setRetry]=useState(null);
  async function refresh(signal){setReason('');setRetry(null);setDetail(null);await reload(signal);}
  function save(e){
    e.preventDefault();const decision=action.uncertain?retry:e.nativeEvent.submitter?.value;
    setRetry(decision);action.commit(()=>{
      if(!(decision==='void'?item.canVoid:['return','verify'].includes(decision)&&item.canReview&&item.record.actor!==ctx.subject))throw Error('Refresh this application to review your current access.');
      return {action:decision,expectedRevision:item.revision,expectedSha256:item.sha256,reason:collectionText(reason,500,'the source review reason')};
    },(r,c)=>validExternalEvent(r?.event,claim)&&r.event.sourceId===item.sourceId&&r.event.previousSha256===c.expectedSha256&&r.event.revision===c.expectedRevision+1&&r.event.action===c.action&&r.event.data.reason===c.reason,
    async(_,signal)=>refresh(signal),refresh);
  }
  function history(){
    action.run(async signal=>{const v=await api.request(url,{signal});if(!validExternalDetail(v,claim,item.sourceId)||v.item.sha256!==item.sha256)throw Error('Refresh the register to inspect the current external application.');
      if(!signal.aborted)setDetail(v);});
  }
  return <article aria-label={'External application '+item.record.applicationReference}><h5>{item.record.applicationReference}</h5><p>{names[item.status]}</p><ApplicationFacts item={item.record}/>
    <p>Evidence · {item.record.evidence.reference??item.record.evidence.versionId} · Recorded by {item.record.actor}</p>
    {item.record.evidence.kind==='job_document'&&<SignedEvidenceSource link={item.record.evidence} jobId={claim.jobId} {...{api,ctx}} downloadLabel="Download external application evidence"/>}
    {item.review&&<p>Reviewed by {item.review.actor} · {item.review.reason}</p>}{item.voided&&<p>Voided by {item.voided.actor} · {item.voided.reason}</p>}
    {action.error&&<p role="alert">{action.error}</p>}
    {(item.canReview||item.canVoid)&&<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>{item.canReview?'Independent application review':'Correct external application'}</legend>
      <label>Application review reason<input required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label></fieldset>
      {action.uncertain?<button className="button primary" disabled={action.busy}>Retry exact application action</button>:item.canReview?<>
        <button value="verify" className="button primary" disabled={action.busy}>Verify external application</button>
        <button value="return" className="button secondary" disabled={action.busy}>Return external application</button></>:<button value="void" className="button secondary" disabled={action.busy}>Void external application</button>}
    </form>}
    <button type="button" disabled={action.locked} className="text-button" onClick={history}>View external application history</button>
    {detail&&<ol aria-label="External application history">{detail.events.map(e=><li key={e.id}>{e.action} · {e.actor} · {new Date(e.createdAt).toLocaleString()} · {e.data.reason??e.data.applicationReference}</li>)}</ol>}
  </article>;
}
function Register({api,ctx,claim,path,onFailure}){
  const action=useAmendmentAction({api,ctx,path,onFailure});
  const [page,setPage]=useState(null),[draft,setDraft]=useState(null),[trail,setTrail]=useState([null]),[saved,setSaved]=useState(null);
  const today=submissionCalendarDate(Date.now(),'America/Chicago');
  async function load(signal,pages=trail){
    const after=pages.at(-1),q=new URLSearchParams({limit:'25'});if(after)q.set('afterId',after);const r=await api.request(path+'?'+q,{signal});
    if(!validExternalPage(r,claim,after))throw Error('The external accounting application register could not be verified.');
    if(!signal.aborted){setPage(r);setTrail(pages);setDraft(null);setSaved(null);}
  }
  function save(e){
    e.preventDefault();action.commit(()=>externalRecordCommand(draft,today),(r,c)=>validExternalEvent(r?.event,claim)&&r.event.action==='record'&&
      Object.keys(c).filter(k=>k!=='action').every(k=>same(c[k],r.event.data[k])),async(r,signal)=>{
        await load(signal,[null]);const result=await api.request(path+'/'+r.event.sourceId,{signal});
        if(!validExternalDetail(result,claim,r.event.sourceId))throw Error('Refresh the register to verify the newly recorded application.');
        if(!signal.aborted)setSaved(result.item);
      },signal=>load(signal));
  }
  const fields=[['sourceSystem','Accounting source system'],['accountReference','Accounting company reference'],['invoiceReference','Invoice reference'],['invoiceDate','Invoice date','date'],['invoice','Invoice face amount','amount'],
    ['receiptReference','Receipt reference'],['receiptTrace','Receipt trace'],['receiptDate','Receipt date','date'],['receipt','Receipt face amount','amount'],['payerName','Payment source name'],
    ['applicationReference','Application reference'],['applicationDate','Application date','date'],['applied','Applied amount','amount']];
  return <section aria-label="Accounting receipt applications" className="card padded"><h3>Accounting receipt applications</h3>
    <button type="button" className="button secondary" disabled={action.locked} onClick={()=>action.run(s=>load(s,[null]))}>{page?'Refresh accounting receipt applications':'Open accounting receipt applications'}</button>
    {action.error&&<p role="alert">{action.error}</p>}
    {page&&<><p>Record an invoice application already shown in the accounting system. A second person verifies the source before collections can use it.</p>
      {page.canRecord&&!draft&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>setDraft(blank())}>Record external accounting application</button>}
      {draft&&<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>External accounting source</legend>
        {fields.map(([k,label,type])=><label key={k}>{label}<input required maxLength={type==='amount'?18:200} type={type==='date'?'date':'text'} inputMode={type==='amount'?'decimal':undefined} max={type==='date'?today:undefined}
          value={draft[k]} onChange={e=>setDraft({...draft,[k]:e.target.value})}/></label>)}
        <label>Payment source role<select aria-label="Payment source role" value={draft.payerRole} required onChange={e=>setDraft({...draft,payerRole:e.target.value})}><option value="">Select payment source</option>
          {Object.entries(payerRoles).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
        <SignatureEvidenceFields {...{api,ctx,draft,setDraft}} job={{id:claim.jobId}} label="Accounting application evidence source" requireExternalHash={false} documentLabel="Accounting evidence document" versionLabel="Accounting evidence version"/>
      </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact accounting record':'Save external application'}</button>
        <button className="text-button" type="button" disabled={action.locked} onClick={()=>setDraft(null)}>Cancel external application</button></form>}
      {!page.items.length&&<p>No external receipt applications on this page.</p>}
      {saved&&<p role="status">Recorded {saved.record.applicationReference} for independent review.</p>}
      {saved&&!page.items.some(i=>i.sourceId===saved.sourceId)&&<ExternalItem key={saved.sourceId} {...{api,ctx,claim,path,onFailure}} item={saved} reload={signal=>load(signal)}/>}
      {page.items.map(item=><ExternalItem key={item.sourceId+'-'+item.revision} {...{api,ctx,claim,path,onFailure,item}} reload={signal=>load(signal)}/>)}
      {(trail.length>1||page.nextAfterId)&&<nav aria-label="External application pages"><button type="button" disabled={action.locked||trail.length===1} className="text-button" onClick={()=>action.run(s=>load(s,trail.slice(0,-1)))}>Previous accounting applications</button>
        <button type="button" disabled={action.locked||!page.nextAfterId} className="text-button" onClick={()=>action.run(s=>load(s,[...trail,page.nextAfterId]))}>Next accounting applications</button></nav>}</>}
  </section>;
}
export default function CollectionApplications(props){
  const {job,ctx}=props,claim=props.claim??{jobId:job.id,branchId:job.branchId};
  if(!(job?canReadJobApplications(ctx):canReadApplications(ctx)))return null;
  const path='/v1/'+(job?'jobs/'+encodeURIComponent(job.id):'claims/'+encodeURIComponent(claim.id))+'/collection-applications/external';
  return <Register key={JSON.stringify([path,ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants])} {...props} {...{claim,path}}/>;
}
