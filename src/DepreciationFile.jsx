import React,{useState} from 'react';
import {StatementSource} from './CarrierStatementFields.jsx';
import {signedDollars} from './lib/progress-retainage.mjs';
import {openDepreciationFile,validDepreciationEvent,validDepreciationHistory,validDepreciationReport,validStatementPage,verifyPinnedStatement} from './lib/depreciation-file.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import DepreciationDeadline from './DepreciationDeadline.jsx';
import {deadlineNames} from './lib/depreciation-deadline.mjs';
import DepreciationCompletion from './DepreciationCompletion.jsx';
import {completionNames} from './lib/depreciation-completion.mjs';
import DepreciationPackets from './DepreciationPackets.jsx';
import DepreciationPacketReview from './DepreciationPacketReview.jsx';
import DepreciationFilings from './DepreciationFilings.jsx';
import DepreciationDeficiencies from './DepreciationDeficiencies.jsx';
import {deficiencyNames} from './lib/depreciation-deficiencies.mjs';
import {replyNames} from './lib/depreciation-replies.mjs';
import DepreciationDecisions from './DepreciationDecisions.jsx';
import DepreciationReceiptMatches from './DepreciationReceiptMatches.jsx';
import DepreciationRecoverability from './DepreciationRecoverability.jsx';
import {authenticRecoverabilityHistory} from './lib/depreciation-recoverability.mjs';

export function DepreciationOpening({file}){
  return <><p>Recoverable maximum {signedDollars(file.recoverableMaximumCents)}</p>
    <p>{file.statement.sourceReference} · Statement revision {file.statement.revision} · {file.statement.statementDate}</p>
    <p>Opened by {file.openedBy} · {new Date(file.openedAt).toLocaleString()}</p></>;
}
function FileDetail({api,ctx,claim,onFailure,initialReport}){
  const path='/v1/claims/'+encodeURIComponent(claim.id)+'/depreciation-file',action=useAmendmentAction({api,ctx,path,onFailure});
  const [report,setReport]=useState(initialReport??null),[page,setPage]=useState(null),[selection,setSelection]=useState(''),[source,setSource]=useState(null),[history,setHistory]=useState(null);
  async function load(signal){
    const current=await api.request(path,{signal});
    if(!validDepreciationReport(current,claim)||!await authenticRecoverabilityHistory(current.file?.recoverabilityReviews))throw Error('The depreciation file and its carrier statement could not be verified.');
    if(!signal.aborted){setReport(current);setPage(null);setSelection('');setSource(null);setHistory(null);}
  }
  async function browse(signal,more=false){
    const before=more?page.nextBeforeRevision:null,q=new URLSearchParams({limit:'25'});if(before)q.set('beforeRevision',String(before));
    const data=await api.request(path+'/sources?'+q,{signal});
    if(!validStatementPage(data,before))throw Error('Refresh the carrier statement revisions before selecting a source.');
    if(!signal.aborted){setPage({...data,items:more?[...page.items,...data.items]:data.items});if(!more)setSelection('');}
  }
  const file=report?.file,chosen=page?.items.find(s=>String(s.revision)===selection);
  function save(e){
    e.preventDefault();action.commit(()=>openDepreciationFile(report,chosen),(r,cmd)=>validDepreciationEvent(r?.event,claim)&&
      r.event.data.statement.revision===cmd.statementRevision&&r.event.data.statement.sha256===cmd.statementSha256&&r.event.data.recoverableMaximumCents===chosen.recoverableDepreciationCents,
      async(_,signal)=>load(signal),load);
  }
  function showSource(){
    action.run(async signal=>{
      const data=await api.request(path+'/statement',{signal});
      if(!await verifyPinnedStatement(data,file,claim))throw Error('The original carrier statement could not be verified against this file.');
      if(!signal.aborted)setSource(data);
    });
  }
  function showHistory(){
    action.run(async signal=>{
      const before=history?.nextBeforeRevision,tail=history?.items.at(-1);
      const data=await api.request(path+'/history'+(before?'?beforeRevision='+before:''),{signal});
      if(!validDepreciationHistory(data,claim,file.fileId,before??report.revision+1,before?tail.previousSha256:report.sha256))throw Error('Refresh the depreciation file to review its current history.');
      if(!signal.aborted)setHistory({...data,items:[...(before?history.items:[]),...data.items]});
    });
  }
  return <section className="card padded" aria-label="Depreciation collection file"><h3>Depreciation collection file</h3>
    <button type="button" className="button secondary" disabled={action.locked} onClick={()=>action.run(load)}>{report?'Refresh depreciation collection file':'Open depreciation collection file'}</button>
    {action.busy&&<p role="status">Checking depreciation evidence…</p>}{action.error&&<p role="alert">{action.error}</p>}
    {report&&!file&&<><p>{report.latestStatement?'Choose the carrier statement that supports this collection.':'Enter a carrier settlement statement to start this file.'}</p>
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>browse(s))}>{page?'Refresh carrier statement list':'Browse carrier statements'}</button>
      {page&&(page.items.length?<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>Carrier statement for this file</legend>
        <label>Carrier statement revision<select required aria-label="Carrier statement revision" value={selection} onChange={e=>setSelection(e.target.value)}>
          <option value="">Select a statement</option>{page.items.map(s=><option key={s.id} value={String(s.revision)} disabled={s.recoverableDepreciationCents===null}>
            Revision {s.revision} · {s.sourceReference} · {s.statementDate} · {s.recoverableDepreciationCents===null?'Recoverable amount not stated':signedDollars(s.recoverableDepreciationCents)}</option>)}</select></label>
        {chosen&&<p>Selected recoverable maximum {signedDollars(chosen.recoverableDepreciationCents)}</p>}
        {page.nextBeforeRevision&&<button type="button" className="text-button" onClick={()=>action.run(s=>browse(s,true))}>Load earlier carrier statements</button>}
      </fieldset>{report.canOpen&&<button className="button primary" disabled={action.busy||!chosen}>Start depreciation file</button>}</form>:<p>No statement revisions recorded.</p>)}</>}
    {file&&<><DepreciationOpening file={file}/>
      {report.filingDeadline&&<DepreciationDeadline {...{api,ctx,claim,path,report,onFailure}} reload={load}/>}
      {report.completionChecklist&&<DepreciationCompletion {...{api,ctx,claim,path,report,onFailure}} reload={load}/>}
      {report.requestPackets&&<DepreciationPackets {...{api,ctx,claim,path,report,onFailure}} reload={load}/>}
      {report.packetReview&&<DepreciationPacketReview {...{api,ctx,claim,path,report,onFailure}} reload={load}/>}
      {report.filings&&<DepreciationFilings {...{api,ctx,claim,path,report,onFailure}} reload={load}/>}
      {report.deficiencies&&<DepreciationDeficiencies {...{api,ctx,claim,path,report,onFailure}} reload={load}/>}
      {report.carrierDecisions&&<DepreciationDecisions {...{api,ctx,claim,path,report,onFailure}} reload={load}/>}
      {report.receiptMatches&&<DepreciationReceiptMatches {...{api,ctx,claim,path,report,onFailure}} reload={load}/>}
      <DepreciationRecoverability {...{api,ctx,claim,path,report,onFailure}} reload={load}/>
      {report.latestStatement?.revision>file.statement.revision&&<p>The latest carrier statement is revision {report.latestStatement.revision}. This file retains revision {file.statement.revision}.</p>}
      <button type="button" className="text-button" disabled={action.locked} onClick={showSource}>{source?'Refresh pinned carrier statement':'View pinned carrier statement'}</button>
      {source&&<section aria-label="Pinned depreciation statement"><h4>Pinned depreciation statement</h4><StatementSource event={source.statement}/>
        <p>Source SHA-256 <code>{source.statement.sha256}</code></p></section>}
      {!history&&<button type="button" className="text-button" disabled={action.locked} onClick={showHistory}>View depreciation file history</button>}
      {history&&<><ol aria-label="Depreciation file history">{history.items.map(e=><li key={e.id}>{e.action==='open'?<>File opened · {e.data.statement.sourceReference} · Revision {e.data.statement.revision} ·
        {' '}{signedDollars(e.data.recoverableMaximumCents)}</>:deadlineNames[e.action]?<>{deadlineNames[e.action]} · {e.data.deadlineDate??'Unknown'} · {e.data.noticeDate} · {e.data.sourceReference}</>:
        e.action==='prepare_packet'?<>Packet version {e.data.version} · {e.data.title} · {signedDollars(e.data.totalRequestedCents)}</>:
        e.action==='review_packet'?<>Packet version {e.data.packetVersion} · {e.data.decision==='accept'?'Accepted for filing':'Returned for correction'} · {e.data.reason}</>:
        e.action==='record_filing'?<>Filing receipt · {e.data.carrierReference} · {e.data.filedDate} · Packet version {e.data.packetVersion}</>:
        e.action==='void_filing_receipt'?<>Filing receipt voided · {e.data.reason} · {e.data.sourceReference}</>:
        deficiencyNames[e.action]?<>{deficiencyNames[e.action]} · {report.deficiencies.items.find(d=>d.deficiencyId===e.data.deficiencyId)?.itemName} · {e.data.carrierReference??e.data.reason}</>:
        replyNames[e.action]?<>{replyNames[e.action]} · {report.deficiencies.items.find(d=>d.deficiencyId===e.data.deficiencyId)?.itemName} · {e.data.deliveryReference??e.data.reason}</>:
        e.action==='record_carrier_decision'?<>Carrier decision · {e.data.carrierReference} · Approved {signedDollars(e.data.approvedCents)} · Denied {signedDollars(e.data.deniedCents)}</>:
        e.action==='void_carrier_decision'?<>Carrier decision voided · {e.data.reason} · {e.data.sourceReference}</>:
        e.action==='match_decision_receipt'?<>Matched receipt {e.data.application.receiptReference} · {signedDollars(e.data.amountCents)} · {e.data.sourceReference}</>:
        e.action==='void_decision_match'?<>Receipt match voided · {e.data.reason} · {e.data.sourceReference}</>:
        e.action==='review_recoverability'?<>Recoverability review · Statement {e.data.report.selectedStatement.revision} · {e.data.note}</>:
        <>{completionNames[e.action]} · {report.completionChecklist.items.find(i=>i.itemId===e.data.itemId)?.itemName} · {e.data.requirementReference??e.data.sourceReference??e.data.evidence?.reference??e.data.evidence?.versionId}</>} · {e.actor} · {new Date(e.createdAt).toLocaleString()}</li>)}</ol>
        {history.nextBeforeRevision&&<button type="button" className="text-button" disabled={action.locked} onClick={showHistory}>Load earlier depreciation history</button>}</>}
    </>}
  </section>;
}
export default function DepreciationFile(props){
  const {claim,ctx}=props;if(!['claim-collections:read','claims:read','jobs:read'].every(g=>ctx.grants.includes(g)))return null;
  return <FileDetail key={JSON.stringify([claim.id,ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants])} {...props}/>;
}
