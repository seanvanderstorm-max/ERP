import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {AmendmentBaseFields,blankAmendmentBase,SignedEvidenceSource} from './AmendmentBase.jsx';
import {recordBaseCommand,amendmentText} from './lib/customer-amendments.mjs';
import {authenticJobBase,jobBasePath} from './lib/wip-contract-facts.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {same,validPin} from './lib/collection-applications.mjs';

export function SignedContractFacts({base,api,ctx,cited=false}){
  return <><p>Contract {base.contractReference} · Job reference {base.convertedJobReference}</p>
    <p>{base.customerName} · Signed by {base.signer} · {base.signedDate} · Original contract price {signedDollars(base.originalAmountCents)}</p>
    <p>Revision {base.revision} · {base.status} · Recorded by {base.recordedBy}</p>
    {base.reviewNote&&<p>Reviewed by {base.actor} · {base.reviewNote}</p>}
    {base.evidenceRestricted?<p>Access to private job documents is required to inspect this signed source.</p>:
      <SignedEvidenceSource {...{api,ctx}} link={base.evidence} jobId={base.jobId} downloadLabel={cited?'Download cited signed contract':'Download signed job contract'}/>}
    <p>Signed contract SHA-256 <code>{base.sha256}</code></p></>;
}
export async function readJobBase(api,job,signal){
  const r=await api.request(jobBasePath(job),{signal});
  if(r?.job?.id!==job.id||r.job.customerId!==job.customerId||!r.job.customerName||typeof r.canRecord!=='boolean'||typeof r.canReview!=='boolean'||
    (r.base!==null&&!await authenticJobBase(r.base,job)))throw Error('The signed contract could not be verified for this job and customer.');
  return r;
}
export default function JobSignedContract({api,ctx,job,report,onChange,onFailure}){
  const path=jobBasePath(job),action=useAmendmentAction({api,ctx,path,onFailure});
  const [draft,setDraft]=useState(null),[note,setNote]=useState(''),[history,setHistory]=useState(null);
  async function reload(signal){setDraft(null);setNote('');setHistory(null);await onChange(signal);}
  function save(e,method){
    e.preventDefault();action.commit(()=>method==='record'?recordBaseCommand(report,draft):{action:method,expectedRevision:report.base.revision,expectedSha256:report.base.sha256,reviewNote:amendmentText(note,500,'the independent review note')},(r,cmd)=>{
      const v=r?.event;
      if(!validPin(v)||v.jobId!==job.id||v.customerId!==job.customerId||v.branchId!==job.branchId||v.revision!==cmd.expectedRevision+1||v.previousSha256!==cmd.expectedSha256)return false;
      return cmd.action==='record'?v.status==='recorded'&&v.actor===v.recordedBy&&['contractReference','convertedJobReference','signer','signedDate','originalAmountCents'].every(k=>v[k]===cmd[k])&&same(v.evidence,cmd.evidence):
        v.status===(cmd.action==='verify'?'verified':'returned')&&v.actor!==v.recordedBy&&v.reviewNote===cmd.reviewNote;
    },(_,signal)=>reload(signal),reload);
  }
  async function browse(signal,more){
    const before=more?history.nextBeforeRevision:null,r=await api.request(path+'/history'+(before?'?beforeRevision='+before:''),{signal});
    if(!Array.isArray(r.items)||r.items.length>25)throw Error('Refresh signed contract history.');
    let rev=before??report.base.revision+1,sha=more?history.items.at(-1).previousSha256:report.base.sha256;
    for(const v of r.items){
      if(!await authenticJobBase(v,job)||v.sha256!==sha||v.revision!==rev-1)throw Error('A signed contract revision could not be verified.');
      rev=v.revision;sha=v.previousSha256;
    }
    if(rev>1&&r.nextBeforeRevision!==rev||rev===1&&r.nextBeforeRevision!==null)throw Error('Refresh signed contract history to continue.');
    if(!signal.aborted)setHistory({...r,items:[...(more?history.items:[]),...r.items]});
  }
  return <section aria-label="Signed contract for this job"><h4>Signed contract for this job</h4>
    {report.base?<SignedContractFacts base={report.base} {...{api,ctx}}/>:<p>No signed contract has been recorded for {report.job.customerName}.</p>}
    {report.nativeConversion&&<p>A synthetic conversion is recorded for this job. Contract facts use the separately verified signed source.</p>}
    {action.error&&<p role="alert">{action.error}</p>}
    {report.canRecord&&!draft&&<button type="button" className="button secondary" disabled={action.locked} onClick={()=>setDraft({...blankAmendmentBase(),convertedJobReference:job.number})}>Record signed job contract</button>}
    {draft&&<form className="protected-form" onSubmit={e=>save(e,'record')}><AmendmentBaseFields {...{api,ctx,draft,setDraft}} job={report.job} locked={action.locked}/>
      <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact signed job contract':'Save signed job contract'}</button>
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>setDraft(null)}>Cancel signed contract entry</button></form>}
    {report.canReview&&!draft&&report.base?.status==='recorded'&&report.base.recordedBy!==ctx.subject&&<form className="protected-form" onSubmit={e=>save(e,e.nativeEvent.submitter?.value)}>
      <fieldset disabled={action.locked}><legend>Independent signed source review</legend><label>Base review note<input required maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label></fieldset>
      <button value="verify" className="button primary" disabled={action.busy}>Verify signed job contract</button><button value="return" className="button secondary" disabled={action.busy}>Return signed job contract</button></form>}
    {report.base&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>browse(s,false))}>{history?'Refresh signed contract history':'View signed contract history'}</button>}
    {history&&<><ol aria-label="Signed job contract history">{history.items.map(v=><li key={v.id}><details><summary>Signed contract revision {v.revision} · {v.status}</summary><SignedContractFacts base={v} {...{api,ctx}}/></details></li>)}</ol>
      {history.nextBeforeRevision&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>browse(s,true))}>Load earlier signed contract revisions</button>}</>}
  </section>;
}
