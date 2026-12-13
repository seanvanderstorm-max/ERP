import React,{useEffect,useRef,useState} from 'react';
import CertificateBilling from './CertificateBilling.jsx';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {centsToDollars,dollarsToCents} from './lib/supplement-format.mjs';

const usd=cents=>'$'+centsToDollars(cents);
const blank=()=>({amount:'',date:'',certifier:'',reference:'',notes:''});

export default function CommercialCertificates({record,ctx,api,onFailure}){
 const path='/v1/contracts/'+encodeURIComponent(record.id)+'/progress-certificates';
 const [list,setList]=useState(null),[detail,setDetail]=useState(null),[revision,setRevision]=useState(null);
 const [adjusting,setAdjusting]=useState(false);
 const [form,setForm]=useState(blank),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const pending=useRef(null),controller=useRef(null),locked=useRef(false);
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function run(task){
  if(locked.current)return;
  locked.current=true;setBusy(true);setError('');setMessage('');
  const ac=new AbortController();controller.current=ac;
  try{await task(ac.signal);}catch(e){if(!ac.signal.aborted){
   if(e.status===401||e.status===403){setDetail(null);setList(null);pending.current=null;onFailure?.(e);}
   setError(e.message||'Unable to load certification');
  }}finally{locked.current=false;if(!ac.signal.aborted)setBusy(false);}
 }
 async function fetchScope(signal){
  const session=await api.request('/auth/session',{signal});
  if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Object.assign(Error('Access changed. Reopen the contract.'),{status:403});
  return session.csrfToken;
 }
 function applications(more=false){run(async signal=>{
  await fetchScope(signal);
  const page=await api.request(path+(more?'?beforeRevision='+list.nextBeforeRevision:''),{signal});
  setList(more?{...page,items:[...list.items,...page.items]}:page);
  if(!more){setDetail(null);setRevision(null);pending.current=null;}
 });}
 async function load(n,signal){
  const result=await api.request(path+'/'+n,{signal});
  const draft=result.latest;
  setRevision(n);setDetail(result);setAdjusting(false);
  setForm({amount:centsToDollars(draft?.certifiedCents??result.application.eligibleCents),date:draft?.certificateDate??result.application.throughDate,
   reference:draft?.reference??'',certifier:draft?.certifier??'',adjustmentReason:draft?.state==='accepted'?'':draft?.adjustmentReason??'',notes:''});
 }
 function save(action){run(async signal=>{
  const token=await fetchScope(signal);
  if(!pending.current){
   const body={action,progressSha256:detail.application.progressSha256,expectedSha256:detail.latest?.sha256??null,notes:form.notes,
    ...(action==='prepare'?{certifiedCents:dollarsToCents(form.amount),...(detail.effective?{replacesSha256:detail.effective.sha256,adjustmentReason:form.adjustmentReason}:{}),certificateDate:form.date,certifier:form.certifier,reference:form.reference}:{})};
   pending.current={key:crypto.randomUUID(),body};
  }
  const cmd=pending.current;
  try{await api.request(path+'/'+revision,{method:'POST',signal,headers:{'content-type':'application/json','x-csrf-token':token,'idempotency-key':cmd.key},body:JSON.stringify(cmd.body)});}
  catch(e){if(e.status>=400&&e.status<500)pending.current=null;throw e;}
  pending.current=null;await load(revision,signal);setMessage('Certificate record saved.');
 });}
 const field=(key,label,type='text')=><label>{label}<input type={type} value={form[key]} required maxLength={200}
   onChange={e=>setForm({...form,[key]:e.target.value})}/></label>;
 const e=detail?.effective,last=detail?.latest;
 const editing=detail?.canPrepare&&(!e||adjusting);
 return <section aria-label="Progress certificates" className="card padded protected-form"><h3>Progress certificates</h3>
  <button type="button" className="button secondary" disabled={busy} onClick={()=>applications()}>{list?'Refresh applications for certification':'Open progress certificates'}</button>
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  {pending.current&&<button type="button" disabled={busy} onClick={()=>save(pending.current.body.action)}>Retry the same certification command</button>}
  {list&&<><label>Accepted application<select value={revision??''} disabled={busy||!!pending.current} onChange={ev=>{const n=Number(ev.target.value);if(n)run(async signal=>{await fetchScope(signal);await load(n,signal);});}}>
   <option value="">Select an accepted application</option>{list.items.map(a=><option key={a.progressRevision} value={a.progressRevision}>Application {a.applicationNumber} · {a.throughDate}</option>)}</select></label>
   {!list.items.length&&<p>No accepted progress applications.</p>}
   {list.nextBeforeRevision&&<button type="button" disabled={busy} onClick={()=>applications(true)}>More accepted applications</button>}</>}
  {detail&&<><p>Eligible on application {detail.application.applicationNumber}: {usd(detail.application.eligibleCents)}.</p>
   {e&&<p>Accepted certificate · {usd(e.certifiedCents)} · {e.certifier} · {e.reference} · {e.certificateDate}</p>}
   {last&&last.sha256!==e?.sha256&&<p>Latest certificate · {last.state} · {usd(last.certifiedCents)} · {last.certifier} · {last.reference} · {last.certificateDate} · {last.notes}</p>}
   {detail.canPrepare&&e&&!adjusting&&<button type="button" disabled={busy} onClick={()=>setAdjusting(true)}>Adjust certificate</button>}
   {last?.adjustmentReason&&<p>Adjustment evidence · {last.adjustmentReason} · Previous certified amount {usd(last.previousCertifiedCents)}</p>}
   <fieldset disabled={busy||!!pending.current}>{editing&&<>{field('amount','Certified amount (USD)')}{field('date','Certificate date','date')}{field('certifier','External certifier')}{field('reference','Certificate evidence reference')}{e&&<label>Reason for adjustment<textarea required maxLength={1000} value={form.adjustmentReason??''} onChange={ev=>setForm({...form,adjustmentReason:ev.target.value})}/></label>}</>}
    {(editing||detail.canReview||detail.canSubmit)&&<label>Certification notes<textarea required maxLength={1000} value={form.notes} onChange={ev=>setForm({...form,notes:ev.target.value})}/></label>}
    {editing&&<button type="button" disabled={(!!e&&!form.adjustmentReason?.trim())||!form.amount||!form.date||!form.certifier.trim()||!form.reference.trim()||!form.notes.trim()} onClick={()=>save('prepare')}>{e?'Save certificate adjustment':'Save certificate draft'}</button>}
    {detail.canSubmit&&<button type="button" disabled={!form.notes.trim()} onClick={()=>save('submit')}>Submit saved certificate</button>}
    {detail.canReview&&<><button type="button" disabled={!form.notes.trim()} onClick={()=>save('accept')}>Accept certificate</button><button type="button" disabled={!form.notes.trim()} onClick={()=>save('return')}>Return certificate</button></>}
   </fieldset>
   {e&&ctx.grants.includes('billing:read')&&ctx.grants.includes('finance:entity')&&<CertificateBilling key={e.sha256} path={path+'/'+revision+'/billing'} {...{api,fetchScope,onFailure}}/>}
   <details><summary>Certificate history</summary><ol>{detail.history.map(h=><li key={h.sha256}>Revision {h.revision} · {h.state} · {usd(h.certifiedCents)} · {h.notes}{h.adjustmentReason&&' · '+h.adjustmentReason}</li>)}</ol>
    {detail.nextBeforeRevision&&<button type="button" disabled={busy} onClick={()=>run(async signal=>{await fetchScope(signal);const page=await api.request(path+'/'+revision+'?beforeRevision='+detail.nextBeforeRevision,{signal});setDetail({...detail,history:[...detail.history,...page.history],nextBeforeRevision:page.nextBeforeRevision});})}>Earlier certificate revisions</button>}</details>
  </>}
 </section>;
}
