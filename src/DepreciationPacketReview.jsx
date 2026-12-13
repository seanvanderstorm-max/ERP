import React,{useState} from 'react';
import {packetReviewCommand,readinessIssueNames,readinessNames} from './lib/depreciation-packet-review.mjs';
import {validDepreciationEvent} from './lib/depreciation-file.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

export function PacketReviewHistory({history}){
  if(!history?.items.length)return null;
  return <details><summary>Packet readiness review history</summary><ol>{history.items.map(v=><li key={v.event.id}>
    Version {v.packetVersion} · {v.decision==='accept'?'Accepted for filing':'Returned for correction'} · {v.actor} · {new Date(v.createdAt).toLocaleString()}
    <p style={{whiteSpace:'pre-wrap'}}>{v.reason}</p><p>Reviewed packet SHA-256 <code>{v.packet.sha256}</code></p>
  </li>)}</ol></details>;
}
export default function DepreciationPacketReview({api,ctx,claim,path,report,reload,onFailure}){
  const r=report.packetReview,p=report.requestPackets.latest,[reason,setReason]=useState(''),[retry,setRetry]=useState(null);
  const action=useAmendmentAction({api,ctx,path,onFailure});
  async function refresh(signal){setReason('');setRetry(null);await reload(signal);}
  function save(e){
    e.preventDefault();const decision=action.uncertain?retry:e.nativeEvent.submitter?.value;
    setRetry(decision);action.commit(()=>packetReviewCommand(report,decision,reason,ctx.subject),(result,cmd)=>{
      const v=result?.event;return validDepreciationEvent(v,claim)&&v.action==='review_packet'&&v.fileId===report.file.fileId&&v.revision===cmd.expectedRevision+1&&v.previousSha256===cmd.expectedSha256&&
        v.data.packet.sha256===cmd.packetSha256&&v.data.packetVersion===cmd.packetVersion&&v.data.reason===cmd.reason&&v.data.decision===cmd.decision&&v.actor!==p.actor;
    },async(_,signal)=>refresh(signal),refresh);
  }
  return <section aria-label="Depreciation packet readiness"><h4>Depreciation packet readiness</h4><p>{readinessNames[r.status]}</p>
    {p&&<p>Packet version {p.version} · {p.title} · Prepared by {p.actor}</p>}{action.error&&<p role="alert">{action.error}</p>}
    {r.issues.length>0&&<><h5>Current evidence issues</h5><ul>{r.issues.map(i=><li key={i.itemId}>{i.itemName} · {readinessIssueNames[i.kind]}</li>)}</ul></>}
    {r.review&&<><p>Reviewed by {r.review.actor} · {new Date(r.review.createdAt).toLocaleString()}</p><p style={{whiteSpace:'pre-wrap'}}>{r.review.reason}</p></>}
    {p?.actor===ctx.subject&&r.status==='awaiting_review'&&<p>A different collections reviewer must review this edition.</p>}
    {(r.canAccept||r.canReturn)&&<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>Review version {p.version}</legend>
      <label>Packet review reason<textarea required maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label></fieldset>
      {action.uncertain?<button type="submit" className="button primary" disabled={action.busy}>Retry exact packet review</button>:<>
        <button className="button primary" type="submit" value="accept" disabled={action.busy||!r.canAccept}>Accept depreciation packet</button>
        <button className="button secondary" type="submit" value="return" disabled={action.busy||!r.canReturn}>Return depreciation packet</button></>}
    </form>}
    <PacketReviewHistory history={report.file.packetReviews}/>
  </section>;
}
