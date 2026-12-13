import React,{useState} from 'react';
import {SignedEvidenceSource} from './AmendmentBase.jsx';
import {blankRequest,packetCommand,packetForm,validPacket,validPacketComparison,validPacketPage} from './lib/depreciation-packets.mjs';
import {canonicalReportJson} from './lib/retained-report-hash.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

const toggle=(items,key)=>items.includes(key)?items.filter(k=>k!==key):[...items,key];
const statusNames={added:'Added',removed:'Removed',changed:'Changed'};
export function PacketFacts({packet:p,api,ctx,jobId}){
  return <><h5>Version {p.version} · {p.title}</h5><p>Total requested {signedDollars(p.totalRequestedCents)} · Recoverable maximum {signedDollars(p.maximumCents)}</p>
    <p>Statement {p.statement.sourceReference} · Revision {p.statement.revision} · Prepared by {p.actor} · {new Date(p.createdAt).toLocaleString()}</p>
    {p.reason&&<p>Revision reason · {p.reason}</p>}{p.note&&<p style={{whiteSpace:'pre-wrap'}}>{p.note}</p>}
    <ol>{p.requests.map(r=><li key={r.code}>{r.code} · {r.description} · {signedDollars(r.amountCents)} · {r.evidenceItemIds.map(id=>p.evidence.find(s=>s.itemId===id).itemName).join(', ')}</li>)}</ol>
    <details><summary>Evidence retained in version {p.version}</summary>{p.evidence.map(e=><div key={e.itemId}>
      <p>{e.itemName} · {e.requirementReference} · {e.evidence.reference??e.evidence.versionId} · Evidence revision {e.completion.revision}</p>
      {api&&e.evidence.kind==='job_document'&&<SignedEvidenceSource {...{api,ctx,jobId}} link={e.evidence} downloadLabel="Download packet evidence"/>}</div>)}
      {p.pendingRequirements.length>0&&<p>Required items outside this packet · {p.pendingRequirements.map(r=>r.itemName).join(', ')}</p>}
      <p>Packet SHA-256 <code>{p.event.sha256}</code></p></details></>;
}
function PacketComparison({data:r}){
  return <section aria-label="Depreciation packet comparison"><h5>Version {r.from.version} to version {r.to.version}</h5>
    <p>Change in total requested {signedDollars(r.requestedDifferenceCents)}</p>
    {r.changedRequests.map(v=><div key={v.code}><strong>{v.code} · {statusNames[v.status]}</strong>
      {v.before&&<p>Earlier · {v.before.description} · {signedDollars(v.before.amountCents)}</p>}{v.after&&<p>Later · {v.after.description} · {signedDollars(v.after.amountCents)}</p>}</div>)}
    {r.changedEvidence.map(v=><div key={v.itemId}><strong>{(v.after??v.before).itemName} · {statusNames[v.status]}</strong>
      {v.before&&<p>Earlier proof · {v.before.evidence.reference??v.before.evidence.versionId}</p>}{v.after&&<p>Later proof · {v.after.evidence.reference??v.after.evidence.versionId}</p>}</div>)}
    {!r.changedRequests.length&&!r.changedEvidence.length&&<p>The request lines and selected evidence match.</p>}
    {(r.from.title!==r.to.title||r.from.note!==r.to.note)&&<p>Earlier title and note · {r.from.title} · {r.from.note??'None'}<br/>Later title and note · {r.to.title} · {r.to.note??'None'}</p>}
  </section>;
}
export default function DepreciationPackets({api,ctx,claim,path,report,reload,onFailure}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),base=path+'/packets',latest=report.requestPackets.latest;
  const candidates=report.completionChecklist.items.filter(i=>i.status==='completed'&&(i.completion.evidence.kind!=='job_document'||ctx.grants.includes('documents:read')));
  const [draft,setDraft]=useState(null),[page,setPage]=useState(null),[selected,setSelected]=useState(null),[diff,setDiff]=useState(null),[range,setRange]=useState({from:'',to:''});
  const set=(key,v)=>setDraft(d=>({...d,[key]:v})),changeLine=(index,field,value)=>setDraft(d=>({...d,requests:d.requests.map((r,i)=>i===index?{...r,[field]:value}:r)}));
  function selectProof(id){
    setDraft(d=>{const evidence=toggle(d.evidence,id);return {...d,evidence,requests:d.requests.map(r=>({...r,evidenceItemIds:r.evidenceItemIds.filter(i=>evidence.includes(i))}))};});
  }
  async function refresh(signal){setDraft(null);setPage(null);setSelected(null);setDiff(null);setRange({from:'',to:''});await reload(signal);}
  function save(e){
    e.preventDefault();action.commit(()=>packetCommand(report,draft,candidates),(r,cmd)=>{
      const event=r?.event;if(event?.fileId!==report.file.fileId||event.action!=='prepare_packet'||event.revision!==cmd.expectedRevision+1||event.previousSha256!==cmd.expectedSha256)return false;
      const p={...event.data,event:{id:event.id,revision:event.revision,sha256:event.sha256},actor:event.actor,createdAt:event.createdAt};
      return validPacket(p,report.file)&&p.title===cmd.title&&p.reason===cmd.reason&&p.note===cmd.note&&(p.previous?.sha256??null)===cmd.priorPacketSha256&&
        canonicalReportJson(p.requests)===canonicalReportJson(cmd.requests)&&canonicalReportJson(p.evidence.map(v=>({itemId:v.itemId,completionSha256:v.completion.sha256})))===canonicalReportJson(cmd.evidence);
    },async(_,signal)=>refresh(signal),refresh);
  }
  function browse(more){
    action.run(async signal=>{
      const before=more?page.nextBeforeVersion:null,q=new URLSearchParams({limit:'25'});if(before)q.set('beforeVersion',String(before));
      const p=await api.request(base+'?'+q,{signal});if(!validPacketPage(p,before,report.file))throw Error('The saved depreciation packet versions could not be verified.');
      if(!signal.aborted){setPage({...p,items:[...(more?page.items:[]),...p.items]});if(!more){setRange({from:'',to:''});setSelected(null);setDiff(null);}}
    });
  }
  function show(p){
    action.run(async signal=>{const r=await api.request(base+'/'+p.version,{signal});if(!validPacket(r?.packet,report.file)||canonicalReportJson(p)!==canonicalReportJson(r.packet))
      throw Error('The selected packet differs from its saved version.');if(!signal.aborted)setSelected(r.packet);});
  }
  function compare(){
    action.run(async signal=>{
      const from=page.items.find(p=>String(p.version)===range.from),to=page.items.find(p=>String(p.version)===range.to);
      const q=new URLSearchParams({fromVersion:String(from.version),toVersion:String(to.version)}),r=await api.request(base+'/compare?'+q,{signal});
      if(!validPacketComparison(r,from,to,report.file))throw Error('The changes could not be verified against these packet versions.');
      if(!signal.aborted)setDiff(r);
    });
  }
  return <section aria-label="Depreciation request packets"><h4>Depreciation request packets</h4>
    {action.error&&<p role="alert">{action.error}</p>}
    {latest&&<section aria-label="Current depreciation packet"><PacketFacts packet={latest} {...{api,ctx}} jobId={claim.jobId}/></section>}
    {report.canPreparePacket&&!draft&&<button type="button" className="button secondary" disabled={action.locked} onClick={()=>setDraft(packetForm(latest,candidates))}>{latest?'Revise depreciation packet':'Prepare depreciation packet'}</button>}
    {draft&&<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>Prepare request packet</legend>
      <label>Depreciation packet title<input required maxLength={200} value={draft.title} onChange={e=>set('title',e.target.value)}/></label>
      <label>Packet preparation note<textarea maxLength={1000} value={draft.note} onChange={e=>set('note',e.target.value)}/></label>
      {latest&&<label>Packet revision reason<input required maxLength={500} value={draft.reason} onChange={e=>set('reason',e.target.value)}/></label>}
      <fieldset><legend>Completed evidence</legend>{candidates.length?candidates.map(c=><label key={c.itemId}><input type="checkbox" checked={draft.evidence.includes(c.itemId)}
        onChange={()=>selectProof(c.itemId)}/>Include evidence {c.itemName}</label>):<p>Complete a checklist item to add supporting evidence.</p>}</fieldset>
      {draft.requests.map((r,i)=><fieldset key={i}><legend>Request line {i+1}</legend>
        {[['code','Request code',40],['description','Request description',300],['amount','Request amount',18]].map(([field,label,max])=>
          <label key={field}>{label} {i+1}<input required maxLength={max} inputMode={field==='amount'?'decimal':undefined} value={r[field]} onChange={e=>changeLine(i,field,e.target.value)}/></label>)}
        {candidates.filter(c=>draft.evidence.includes(c.itemId)).map(c=><label key={c.itemId}><input type="checkbox" checked={r.evidenceItemIds.includes(c.itemId)}
          onChange={()=>changeLine(i,'evidenceItemIds',toggle(r.evidenceItemIds,c.itemId))}/>Request {i+1} evidence {c.itemName}</label>)}
        {draft.requests.length>1&&<button type="button" className="text-button" onClick={()=>set('requests',draft.requests.filter((_,k)=>k!==i))}>Remove request line {i+1}</button>}</fieldset>)}
      <button type="button" className="text-button" disabled={draft.requests.length>=200} onClick={()=>set('requests',[...draft.requests,blankRequest()])}>Add request line</button>
    </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact packet preparation':'Save depreciation packet'}</button>
    <button type="button" className="text-button" disabled={action.locked} onClick={()=>setDraft(null)}>Cancel packet preparation</button></form>}
    {latest&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>browse(false)}>{page?'Refresh depreciation packets':'Browse depreciation packets'}</button>}
    {page&&<><ol>{page.items.map(p=><li key={p.version}>{p.title} · {signedDollars(p.totalRequestedCents)} · <button type="button" className="text-button" disabled={action.locked} onClick={()=>show(p)}>Open depreciation packet {p.version}</button></li>)}</ol>
      {page.nextBeforeVersion&&<button type="button" className="text-button" disabled={action.locked} onClick={()=>browse(true)}>Load earlier depreciation packets</button>}
      {page.items.length>1&&<><div className="protected-form">{[['from','Earlier packet version'],['to','Later packet version']].map(([key,label])=>
        <label key={key}>{label}<select aria-label={label} value={range[key]} onChange={e=>{setRange({...range,[key]:e.target.value});setDiff(null);}}><option value="">Select version</option>
          {page.items.map(p=><option key={p.version} value={String(p.version)}>Version {p.version} · {p.title}</option>)}</select></label>)}</div>
        <button type="button" className="text-button" disabled={action.locked||!range.from||!range.to||Number(range.from)>=Number(range.to)} onClick={compare}>Compare depreciation packet versions</button></>}
      {selected&&<section aria-label={'Saved depreciation packet version '+selected.version}><PacketFacts packet={selected} {...{api,ctx}} jobId={claim.jobId}/></section>}{diff&&<PacketComparison data={diff}/>}</>}
  </section>;
}
