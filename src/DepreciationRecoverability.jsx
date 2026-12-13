import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {validStatementPage,validDepreciationEvent} from './lib/depreciation-file.mjs';
import {authenticRecoverability,validRecoverability,reviewRecoverabilityCommand} from './lib/depreciation-recoverability.mjs';
import {same} from './lib/collection-applications.mjs';

const display=cents=>cents===null?'Unknown':signedDollars(cents);
function FilingComparison({row,filings}){
  const source=filings?.items.find(f=>f.filingId===row.filingId);
  return <><p>Packet {row.packetVersion}{source&&<> · {source.carrierReference} · Filed {source.filedDate}</>}</p>
    <p>Requested {display(row.requestedCents)} · Approved {display(row.approvedCents)} · Denied {display(row.deniedCents)} · Outstanding {display(row.outstandingCents)}</p>
    <p>Matched to receipts {display(row.matchedCents)} · Approved and unmatched {display(row.remainingApprovedCents)}</p>
    <p>Requested over maximum {display(row.requestedOverCents)}</p><p>Approved over maximum {display(row.approvedOverCents)}</p><p>Matched over maximum {display(row.matchedOverCents)}</p>
    <details><summary>Filing and receipt references</summary>
      <p>Filing revision {row.filing.revision} · <code>{row.filing.sha256}</code></p>
      {row.decisions.map(d=><p key={d.decision.id}>Decision revision {d.decision.revision} · Approved {display(d.approvedCents)} · Denied {display(d.deniedCents)} · <code>{d.decision.sha256}</code></p>)}
      {row.receiptMatches.map(m=><p key={m.match.id}>Receipt match revision {m.match.revision} · {m.sourceStatus==='externally_recorded'?'Verified external application':'Accepted RoofUs preparation'} · {display(m.amountCents)} · <code>{m.match.sha256}</code></p>)}
    </details></>;
}
function Comparison({result,filings,saved=false}){
  return <><p>Original recoverable maximum {display(result.originalMaximumCents)} · Revision {result.originalStatement.revision} · {result.originalStatement.sourceReference}</p>
    <p>Selected recoverable maximum {display(result.selectedMaximumCents)} · Revision {result.selectedStatement.revision} · {result.selectedStatement.sourceReference} · {result.selectedStatement.statementDate}</p>
    <p>Change from original {display(result.changeCents)}</p>
    <p>Distinct receipt matches across filings {display(result.distinctMatchedCents)}</p><p>Distinct matches over maximum {display(result.distinctMatchedOverCents)}</p>
    {result.current?<section aria-label={saved?'Retained filing comparison':'Current recoverability comparison'}><h5>Current filing</h5><FilingComparison row={result.current} filings={filings}/></section>:<p>No active filings at the time of comparison.</p>}
    {result.filings.filter(row=>row.filingId!==result.current?.filingId).map(row=><details key={row.filingId}><summary>Earlier filing for packet {row.packetVersion}</summary><FilingComparison row={row} filings={filings}/></details>)}</>;
}
export function RecoverabilityHistory({state,filings}){
  return state?.items.slice().reverse().map(e=><article key={e.reviewId} aria-label={'Recoverability review '+e.event.revision}><h5>Recoverability review {e.event.revision}</h5>
    <p>{e.actor} · {new Date(e.createdAt).toLocaleString()}</p><p style={{whiteSpace:'pre-wrap'}}>{e.note}</p>
    <details><summary>View retained comparison for statement {e.report.selectedStatement.revision}</summary><Comparison result={e.report} filings={filings} saved/>
      <p>Report SHA-256 <code>{e.report.sha256}</code></p></details></article>)??null;
}
export default function DepreciationRecoverability({api,ctx,claim,path,report,onFailure,reload}){
  const action=useAmendmentAction({api,ctx,path,onFailure});
  const [page,setPage]=useState(null),[selection,setSelection]=useState(''),[result,setResult]=useState(null),[note,setNote]=useState('');
  const selected=page?.items.find(s=>String(s.revision)===selection);
  async function browse(signal,more){
    const cursor=more?page?.nextBeforeRevision:null,q=new URLSearchParams({limit:'25'});if(cursor)q.set('beforeRevision',String(cursor));
    const p=await api.request(path+'/sources?'+q,{signal});
    if(!validStatementPage(p,cursor))throw Error('Refresh the statement list to verify its revisions.');
    if(!signal.aborted){setPage({...p,items:more?[...page.items,...p.items]:p.items});if(!more){setSelection('');setResult(null);setNote('');}}
  }
  async function compare(signal){
    const data=await api.request(path+'/recoverability?statementRevision='+encodeURIComponent(selection),{signal});
    if(typeof data?.canReview!=='boolean'||!validRecoverability(data.report,report.file,claim)||!same(data.report.selectedStatement,selected)||
      !await authenticRecoverability(data.report)||data.canReview&&data.report.selectedStatement.revision<=report.file.statement.revision)throw Error('The selected statement and its filing comparison could not be verified.');
    if(!signal.aborted){setResult(data);setNote('');}
  }
  function save(e){
    e.preventDefault();action.commit(()=>reviewRecoverabilityCommand(report,result,note),(resp,cmd)=>validDepreciationEvent(resp?.event,claim)&&
      resp.event.fileId===report.file.fileId&&resp.event.previousSha256===cmd.expectedSha256&&resp.event.data.note===cmd.note&&same(resp.event.data.report,result.report),
      async(_,signal)=>{await reload(signal);if(!signal.aborted){setResult(null);setNote('');}},
      async signal=>{await reload(signal);if(!signal.aborted)setResult(null);});
  }
  return <section aria-label="Revised carrier recoverability"><h4>Revised carrier recoverability</h4>
    <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>browse(s,false))}>Browse recoverability statements</button>
    {page&&<><label>Statement revision to reconcile<select aria-label="Statement revision to reconcile" disabled={action.locked} value={selection}
      onChange={e=>{setSelection(e.target.value);setResult(null);setNote('');}}><option value="">Choose a carrier statement</option>{page.items.map(s=><option key={s.id} value={String(s.revision)}>
        Revision {s.revision} · {s.sourceReference} · {s.statementDate} · {display(s.recoverableDepreciationCents)}</option>)}</select></label>
      {page.nextBeforeRevision&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>browse(s,true))}>Load earlier recoverability statements</button>}
      <button type="button" className="button secondary" disabled={action.locked||!selected} onClick={()=>action.run(compare)}>Compare recoverable maximum</button></>}
    {result&&<><Comparison result={result.report} filings={report.filings}/>
      {result.canReview&&<form className="protected-form" onSubmit={save}><label>Recoverability review note<textarea required maxLength={1000} value={note} disabled={action.locked} onChange={e=>setNote(e.target.value)}/></label>
        <button className="button primary" disabled={action.busy}>Save recoverability review</button></form>}</>}
    {action.error&&<p role="alert">{action.error}</p>}
    <RecoverabilityHistory state={report.file?.recoverabilityReviews} filings={report.filings}/>
  </section>;
}
