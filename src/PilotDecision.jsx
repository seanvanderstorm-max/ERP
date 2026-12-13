import React,{useRef,useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {PacketItems} from './WeeklyExceptions.jsx';
import PilotHistoryVerifier,{checksumPilotHistory} from './PilotHistoryVerifier.jsx';
function Decision({api,ctx,onFailure,branchId,states,refresh,area,setArea}){
 const [mode,setMode]=useState(''),[note,setNote]=useState(''),[evidence,setEvidence]=useState(''),[decision,setDecision]=useState(''),s=states[area],path='/v1/company-start/'+branchId+'/pilot',op=useAmendmentAction({api,ctx,path,onFailure});
 const [history,setHistory]=useState(null),[historyBusy,setHistoryBusy]=useState(false),[historyError,setHistoryError]=useState(''),[historyRetry,setHistoryRetry]=useState(null),[historyCopied,setHistoryCopied]=useState(''),[historyCopyError,setHistoryCopyError]=useState(null),[historyExportBusy,setHistoryExportBusy]=useState(false);
 const historyRequest=useRef(0);
 const isReview=s?.facts.status==='prepared',write=ctx.grants.includes('finance:write'),review=ctx.grants.includes('finance:review')&&ctx.subject!==s?.actor;
 const preparerSubject=isReview?s?.actor:s?.facts?.preparedBy,reviewerSubject=isReview?null:s?.actor;
 const identityLabel=subject=>subject===ctx.subject?'you':subject?'a different authorized member':'identity unavailable';
 const displayScalar=value=>value===undefined||value===null||['string','number','boolean'].includes(typeof value);
 const pilotHistoryFactsRenderable=(facts,area)=>!!facts&&typeof facts==='object'&&!Array.isArray(facts)&&facts.area===area&&
  ['prepared','approved','changes_requested','deferred'].includes(facts.status)&&['company','rehearsal'].includes(facts.mode)&&
  typeof facts.evidence==='string'&&typeof facts.note==='string'&&(facts.asOf==null||typeof facts.asOf==='string')&&Array.isArray(facts.items)&&
  (facts.reviewNote==null||typeof facts.reviewNote==='string')&&(facts.preparedBy==null||typeof facts.preparedBy==='string'&&facts.preparedBy.trim().length>0)&&
  facts.items.every(item=>!!item&&typeof item==='object'&&!Array.isArray(item)&&
   ['area','id','label','action','owner','role','day','revision'].every(key=>displayScalar(item[key])));
 const reviewerAttribution=reviewerSubject===ctx.subject?'reviewed by you':`reviewed by ${identityLabel(reviewerSubject)}`;
 const attribution=isReview?`prepared by ${identityLabel(preparerSubject)}`:`prepared by ${identityLabel(preparerSubject)} · ${reviewerAttribution}`;
 async function browse(earlier=false){
  if(historyBusy)return;const before=earlier?history?.nextBeforeRevision:null;if(earlier&&(!before||!history))return;const request=++historyRequest.current;setHistoryBusy(true);setHistoryError('');setHistoryRetry(null);
  try{const query=path+'/history?area='+encodeURIComponent(area)+(before?'&beforeRevision='+encodeURIComponent(String(before)):''),page=await api.request(query),existing=before?history.items:[];
   if(Array.isArray(page?.items)&&page.items.some(e=>typeof e?.at!=='string'||!Number.isFinite(Date.parse(e.at))||new Date(e.at).toISOString()!==e.at))throw Error('Pilot history contains an invalid UTC timestamp. Refresh the current decision.');
   if(Array.isArray(page?.items)&&page.items.some(e=>typeof e?.actor!=='string'||!e.actor.trim()))throw Error('Pilot history contains an event without an attributable operator. Refresh the current decision.');
   if(Array.isArray(page?.items)&&page.items.some(e=>!pilotHistoryFactsRenderable(e?.facts,area)))throw Error('Pilot history contains decision details that cannot be displayed safely. Refresh the current decision.');
   if(before&&Array.isArray(page?.items)&&page.items.length===0)throw Error('Pilot history returned an empty continuation page. Refresh the current decision.');
   if(page?.branchId!==branchId||page?.area!==area||!Array.isArray(page.items)||page.items.length>25||
    page.nextBeforeRevision!==null&&(!Number.isSafeInteger(page.nextBeforeRevision)||page.nextBeforeRevision!==page.items.at(-1)?.revision)||
    page.items.some((e,i)=>e.kind!=='pilot_'+area||!Number.isSafeInteger(e.revision)||e.revision<1||typeof e.actor!=='string'||!e.actor.trim()||!e.facts||typeof e.facts!=='object'||!/^[a-f0-9]{64}$/.test(e.sha256)||i>0&&page.items[i-1].revision<=e.revision)||
    before&&page.items.some(e=>e.revision>=before)||existing.length&&page.items.length&&page.items[0].revision>=existing.at(-1).revision||
    !before&&s&&page.items.length&&page.items[0].sha256!==s.sha256)throw Error('The pilot history changed or could not be verified. Refresh the current decision.');
   if(request===historyRequest.current)setHistory({items:[...existing,...page.items],nextBeforeRevision:page.nextBeforeRevision});
  }catch(e){if(request===historyRequest.current){setHistoryError(e.message||'Pilot history is unavailable.');setHistoryRetry(()=>()=>browse(earlier));if(e.status===401||e.status===403)onFailure?.(e);}}
  finally{if(request===historyRequest.current)setHistoryBusy(false);}
 }
 async function copyHistoryChecksum(sha256,revision){
  try{if(!globalThis.navigator?.clipboard?.writeText)throw Error('Clipboard access is unavailable.');await globalThis.navigator.clipboard.writeText(sha256);setHistoryCopied(sha256);setHistoryCopyError(null);}
  catch{const checksum=[...document.querySelectorAll('code[data-history-checksum]')].find(node=>node.getAttribute('data-history-checksum')===sha256);if(checksum){const range=document.createRange();range.selectNodeContents(checksum);const selection=globalThis.getSelection();selection?.removeAllRanges();selection?.addRange(range);}setHistoryCopied('');setHistoryCopyError({sha256,message:`Clipboard access is unavailable. The checksum for edition ${revision} is selected; use your browser's copy command.`});}
 }
 async function downloadHistory(){
  if(!history||history.items.length===0||historyExportBusy)return;
  setHistoryExportBusy(true);setHistoryError('');
  const payload={schema:'roofus.pilot-history.v1',branchId,area,exportedAt:new Date().toISOString(),loadedCount:history.items.length,
   newestRevision:history.items[0]?.revision??null,oldestRevision:history.items.at(-1)?.revision??null,complete:history.nextBeforeRevision===null,
   nextBeforeRevision:history.nextBeforeRevision,items:history.items};
  try{
   payload.integrity={algorithm:'SHA-256',canonicalization:'roofus-canonical-json-v1',scope:'export-body',itemCount:history.items.length,sha256:await checksumPilotHistory(payload)};
   const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'})),link=document.createElement('a');
   link.href=url;link.download='roofus-'+area+'-pilot-history-'+new Date().toISOString().slice(0,10)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),0);
  }catch(error){setHistoryRetry(null);setHistoryError(error?.code==='CRYPTO_UNAVAILABLE'?'Browser SHA-256 verification is unavailable. Open RoofUs in a supported secure browser and retry. No file was downloaded.':'The pilot-history export could not be prepared. No file was downloaded.');}
  finally{setHistoryExportBusy(false);}
 }
 function submit(type){op.commit(()=>({area,revision:s?.revision??0,requestId:crypto.randomUUID(),note,action:type,...(type==='prepare'?{mode,evidence}:{decision,preparedSha256:s.sha256})}),r=>r.kind==='pilot_'+area,refresh,refresh);}
 return <><label>Business area<select aria-label="Business area" value={area} onChange={e=>{historyRequest.current++;setHistoryBusy(false);setArea(e.target.value);setNote('');setDecision('');setMode('');setEvidence('');setHistory(null);setHistoryError('');setHistoryRetry(null);setHistoryCopied('');setHistoryCopyError(null);}}>{Object.keys(states).map(a=><option key={a}>{a}</option>)}</select></label>
 {s?<><p>Decision · {s.facts.status} · {s.facts.mode} evidence · Edition {s.revision} · {attribution}</p>{s.facts.reviewNote&&<p>Reviewer rationale · {s.facts.reviewNote}</p>}<p>{s.facts.evidence} · {s.facts.asOf} · {s.facts.items.length} recorded exceptions</p><details><summary>Reviewed evidence and exceptions</summary><p>{s.facts.note}</p><PacketItems items={s.facts.items}/></details></>:<p>Awaiting the first pilot evidence.</p>}
 <button className="button secondary" type="button" disabled={historyBusy} onClick={()=>browse(false)}>{history?'Refresh pilot decision history':'View pilot decision history'}</button>{historyBusy&&<p role="status">Loading pilot decision history…</p>}{historyError&&<p role="alert">{historyError}{historyRetry&&<> <button className="button secondary" type="button" disabled={historyBusy} onClick={historyRetry}>Retry pilot decision history</button></>}</p>}
 {history&&<section aria-label="Pilot decision history"><h6>Pilot decision history</h6><p role="status">{history.items.length} decision editions loaded. {history.nextBeforeRevision?'Earlier editions are available.':'All available editions are loaded.'}</p>{history.items.length>0&&<p>Loaded editions {history.items[0].revision} through {history.items.at(-1).revision}.</p>}{history.items.length===0?<p>No pilot decisions have been recorded for this business area.</p>:<><button className="button secondary" type="button" disabled={historyBusy||historyExportBusy} onClick={downloadHistory}>{historyExportBusy?'Preparing pilot-history export…':'Download loaded pilot history'}</button><p>The JSON handoff includes offline verification data for its loaded event list.</p><p>SHA-256 manifest covers export metadata and loaded decision list.</p><PilotHistoryVerifier/>{history.items.map(e=>{const preparedBy=e.facts.preparedBy||e.actor,reviewed=e.facts.status!=='prepared';return <details key={e.sha256}><summary>Decision · {e.facts.status} · {e.facts.mode} evidence · Edition {e.revision} · prepared by {identityLabel(preparedBy)}{reviewed?' · reviewed by '+identityLabel(e.actor):''}</summary><p>Verified journal checksum · <code data-history-checksum={e.sha256}>{e.sha256}</code> <button className="button secondary" type="button" aria-label={historyCopied===e.sha256?`Checksum copied for edition ${e.revision}`:`Copy checksum for edition ${e.revision}`} onClick={()=>copyHistoryChecksum(e.sha256,e.revision)}>{historyCopied===e.sha256?'Copied':'Copy checksum'}</button></p>{historyCopyError?.sha256===e.sha256&&<p role="alert">{historyCopyError.message}</p>}{e.facts.reviewNote&&<p>Reviewer rationale · {e.facts.reviewNote}</p>}<p>History timestamp · <time dateTime={new Date(e.at).toISOString()}>{new Date(e.at).toLocaleString()}</time> · {e.facts.evidence} · {e.facts.asOf} · {e.facts.items?.length??0} recorded exceptions</p><details><summary>Reviewed evidence and exceptions</summary><p>{e.facts.note}</p><PacketItems items={e.facts.items||[]}/></details></details>;})}{history.nextBeforeRevision&&<p>Export includes only the loaded entries. Load earlier decisions first for a complete history handoff.</p>}</>}{history.nextBeforeRevision&&<button className="button secondary" type="button" disabled={historyBusy} onClick={()=>browse(true)}>Load earlier pilot decisions</button>}</section>}
 <fieldset disabled={op.locked}><label>Pilot note<textarea value={note} onChange={e=>setNote(e.target.value)}/></label>
 {write&&<><label>Evidence type<select value={mode} onChange={e=>setMode(e.target.value)}><option value="">Choose evidence type</option><option value="company">Actual company records</option><option value="rehearsal">Test rehearsal</option></select></label><label>Pilot evidence reference<input value={evidence} onChange={e=>setEvidence(e.target.value)}/></label></>}
 {isReview&&review&&<label>Independent decision<select value={decision} onChange={e=>setDecision(e.target.value)}><option value="">Choose decision</option>{['approved','changes_requested','deferred'].map(v=><option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select></label>}</fieldset>
 {write&&<button type="button" disabled={op.busy||!mode||!evidence.trim()||!note.trim()} onClick={()=>submit('prepare')}>Prepare pilot evidence</button>}
 {isReview&&review&&<button type="button" disabled={op.busy||!decision||!note.trim()} onClick={()=>submit('review')}>Record independent decision</button>}{op.error&&<p role="alert">{op.error}</p>}</>;
}
function Review(props){const [choice,setArea]=useState('');const {api,onFailure,branchId}=props,path='/v1/company-start/'+branchId+'/pilot';const state=useSingleResult(api,path,r=>{if(r.branchId!==branchId||!r.states)throw Error('Pilot status unavailable.');return [r];},onFailure),r=state.items[0];return r?<Decision {...props} area={Object.keys(r.states).includes(choice)?choice:Object.keys(r.states)[0]} setArea={setArea} states={r.states} refresh={state.retry}/>:<p role="status">{state.error||'Loading decisions…'} {state.error&&<button onClick={state.retry}>Retry decisions</button>}</p>;}
export default function PilotDecision(props){const [open,set]=useState(false);return <details onToggle={e=>set(e.currentTarget.open)}><summary>Business area pilot decisions</summary>{open&&<Review {...props}/>}</details>;}
