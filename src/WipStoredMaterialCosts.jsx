import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {readCost,CostEvidence} from './WipCostInventory.jsx';
import {CostClassFacts} from './WipCostClassification.jsx';
import {verifiedClass,dispositions} from './lib/wip-cost-classification.mjs';
import {costLabel} from './lib/wip-cost-inventory.mjs';
import {materialPath,movementCommand,movementNames,validMaterialDetail,validMaterialRow,validMovement} from './lib/wip-material-position.mjs';
import {policyTreatments} from './lib/wip-policy.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {same,validPin} from './lib/collection-applications.mjs';

function Position({p}){
  return <><dl><dt>Original source cost</dt><dd>{signedDollars(p.sourceCents)}</dd><dt>Still in storage</dt><dd>{signedDollars(p.storedCents)}</dd>
    <dt>Installed from storage</dt><dd>{signedDollars(p.installedFromStorageCents)}</dd><dt>Untracked source cost</dt><dd>{signedDollars(p.untrackedCents)}</dd></dl>
    {p.locations.length>0&&<ul aria-label="Material storage locations">{p.locations.map(l=><li key={l.location}>{l.location} · {signedDollars(l.storedCents)}</li>)}</ul>}</>;
}
function MovementForm({api,ctx,job,r,cutoff,mode,target,reload,close,onFailure}){
  const path=materialPath(job,cutoff)+'/'+r.key,action=useAmendmentAction({api,ctx,path,onFailure});
  const [d,setDraft]=useState({movementDate:'',location:'',amount:'',reason:'',evidence:{kind:'external_reference',reference:'',sha256:''}});
  const set=(k,v)=>setDraft(prev=>({...prev,[k]:v}));
  function submit(e){e.preventDefault();action.commit(()=>movementCommand(r,cutoff,mode,target,d),(out,c)=>{
    const v=out?.event;return validPin(v)&&v.jobId===job.id&&v.key===r.key&&v.action===c.action&&v.revision===c.expectedRevision+1&&v.previousSha256===c.expectedSha256&&v.source?.sha256===c.sourceSha256&&
      v.inventory?.sha256===c.inventorySha256&&v.movementDate===c.movementDate&&v.reason===c.reason&&same(v.evidence,c.evidence)&&(!c.targetId||v.target?.id===c.targetId&&v.target.sha256===c.targetSha256)&&
      (!c.amountCents||v.amountCents===c.amountCents);
  },async(_,s)=>{await reload(s,r.key);close();},s=>reload(s,r.key));}
  return <form className="protected-form" onSubmit={submit}><fieldset disabled={action.locked}><legend>{movementNames[mode]} · {costLabel(r.source)}</legend>
    {target&&<p>Reverse {movementNames[target.action]} {target.revision} · {target.location} · {signedDollars(target.amountCents)}</p>}
    <label>Movement date<input required type="date" min={r.history.at(-1)?.movementDate??undefined} max={cutoff} value={d.movementDate} onChange={e=>set('movementDate',e.target.value)}/></label>
    {mode==='store_material'&&<label>Storage location<input required maxLength={160} value={d.location} onChange={e=>set('location',e.target.value)}/></label>}
    {mode==='install_material'&&<label>Storage location<select required aria-label="Storage location" value={d.location} onChange={e=>set('location',e.target.value)}>
      <option value="">Choose a location holding this material</option>{r.position.locations.filter(l=>l.storedCents!=='0').map(l=><option key={l.location} value={l.location}>{l.location} · {signedDollars(l.storedCents)}</option>)}</select></label>}
    {(mode==='store_material'||mode==='install_material')&&<label>Material movement amount<input required inputMode="decimal" value={d.amount} onChange={e=>set('amount',e.target.value)}/></label>}
    <label>Material movement reason<input required maxLength={500} value={d.reason} onChange={e=>set('reason',e.target.value)}/></label>
    <SignatureEvidenceFields {...{api,ctx,job,setDraft}} draft={d} label="Material movement evidence"/></fieldset>
    {action.error&&<p role="alert">{action.error}</p>}<button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact material movement':'Save material movement'}</button>
    <button type="button" className="text-button" disabled={action.locked} onClick={close}>Cancel material movement</button></form>;
}
function MaterialDetail({api,ctx,job,cutoff,r,reload,onFailure}){
  const path=materialPath(job,cutoff)+'/'+r.key,action=useAmendmentAction({api,ctx,path,onFailure}),[form,setForm]=useState(null),[opened,setOpened]=useState(null);
  async function original(signal){const proof=await readCost(api,job,cutoff,r.source,signal);if(!signal.aborted)setOpened({proof});}
  async function classified(signal){
    const v=await api.request(r.classificationPath,{signal});if(!await verifiedClass(v?.event,job,cutoff)||!v.event.items.some(i=>same(i,r.classification)))throw Error('The stored material classification differs from the saved source.');
    if(!signal.aborted)setOpened({classified:v.event});
  }
  async function event(signal,expected){
    const out=await api.request(path+'/revisions/'+expected.revision,{signal});if(!await validMovement(out?.event,job,cutoff,r.key)||!same(out.event,expected))throw Error('The original stored material movement could not be verified.');
    if(!signal.aborted)setOpened({event:out.event});
  }
  const reversed=new Set(r.history.filter(e=>e.action==='reverse_material').map(e=>e.target.sha256));
  return <section aria-label="Material cost position"><h6>Material cost position · {costLabel(r.source)}</h6>
    <p>{r.source.vendorName} · Selected original cost {signedDollars(r.source.amountCents)} · Inventory {r.inventory.revision} · {r.policy.name}</p>
    <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(original)}>Open original material cost</button>
    {r.applicableRules.map(rule=><p key={rule.code}>{rule.code} · {policyTreatments[rule.treatment]} · {rule.wording}</p>)}
    {r.classification?<><p>Recorded cost treatment · {r.classification.disposition==='split'?'Split cost':dispositions[r.classification.disposition]}</p>
      <button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(classified)}>Open material cost classification</button></>:
      <p>No saved classification for this selected material cost.</p>}
    {r.position?<Position p={r.position}/>:<p>Additional document access is required to view the stored position.</p>}
    {r.laterMovements&&<p>Later dated material movements are on file. Open their cutoff to record a correction.</p>}
    {!r.sourceCurrent&&r.position&&<p>The selected source has changed. Reconcile its verified edition to the retained amounts before moving more material.</p>}
    {!form&&r.canRecord&&r.position&&<>{r.sourceCurrent?<>{r.position.untrackedCents!=='0'&&<button className="button secondary" type="button" onClick={()=>setForm({mode:'store_material'})}>Record material storage</button>}
      {r.position.storedCents!=='0'&&<button className="button secondary" type="button" onClick={()=>setForm({mode:'install_material'})}>Record material installation</button>}</>:
      <button className="button secondary" type="button" onClick={()=>setForm({mode:'reconcile_material_source'})}>Reconcile corrected material source</button>}</>}
    {r.history.length>0&&<ol aria-label="Material movement history">{r.history.map(e=><li key={e.id}><button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>event(s,e))}>
      Open material movement {e.revision}</button> · {movementNames[e.action]} · {e.movementDate} · {e.location} · {signedDollars(e.amountCents)} {reversed.has(e.sha256)&&'· Reversed'}
      {!form&&r.canRecord&&['store_material','install_material'].includes(e.action)&&!reversed.has(e.sha256)&&<button className="text-button" type="button" onClick={()=>setForm({mode:'reverse_material',target:e})}>
        Reverse material movement {e.revision}</button>}</li>)}</ol>}
    {form&&<MovementForm key={form.mode} {...{api,ctx,job,r,cutoff,reload,onFailure,...form}} close={()=>setForm(null)}/>}
    {action.error&&<p role="alert">{action.error}</p>}{opened?.proof&&<CostEvidence {...{api,ctx,job}} proof={opened.proof}/>}
    {opened?.classified&&<CostClassFacts {...{api,ctx,job,cutoff,onFailure}} event={opened.classified}/>}
    {opened?.event&&<section aria-label="Original material movement"><h6>Original material movement · {opened.event.revision}</h6>
      <p>{movementNames[opened.event.action]} · {opened.event.movementDate} · {opened.event.location} · {opened.event.reason} · {opened.event.actor}</p>
      {opened.event.enteredLocation&&opened.event.enteredLocation!==opened.event.location&&<p>Source location wording · {opened.event.enteredLocation}</p>}
      {opened.event.target&&<p>Reverses movement {opened.event.target.revision} · <code>{opened.event.target.sha256}</code></p>}
      <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={opened.event.evidence} downloadLabel="Download material movement evidence"/>
      <Position p={opened.event.position}/><p>Source SHA-256 <code>{opened.event.source.sha256}</code></p><p>Movement SHA-256 <code>{opened.event.sha256}</code></p></section>}
  </section>;
}
export default function WipStoredMaterialCosts({api,ctx,job,cutoff,onFailure}){
  const path=materialPath(job,cutoff),action=useAmendmentAction({api,ctx,path,onFailure}),[page,setPage]=useState(null),[r,setR]=useState(null);
  async function open(signal,key){
    const v=await api.request(path+'/'+key,{signal});if(!await validMaterialDetail(v,job,cutoff,key))throw Error('The material movement chain and source position could not be verified.');
    if(!signal.aborted)setR(v);
  }
  async function list(signal){
    const v=await api.request(path,{signal});if(v?.financialEffect!=='none'||!Array.isArray(v.items)||!v.items.every(i=>validMaterialRow(i,job,cutoff))||new Set(v.items.map(i=>i.key)).size!==v.items.length)throw Error('The stored material candidates could not be verified.');
    if(!signal.aborted){setPage(v);setR(null);}
  }
  return <section aria-label="Stored material costs"><h6>Stored material costs</h6><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(list)}>{page?'Refresh stored material costs':'Open stored material costs'}</button>
    {action.error&&<p role="alert">{action.error}</p>}{page&&<>{page.items.length?<ul>{page.items.map(v=><li key={v.key}>
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>open(s,v.key))}>Track material {costLabel(v.source)}</button> · {v.source.vendorName} · {signedDollars(v.source.amountCents)}</li>)}</ul>:
      <p>No positive material costs are selected in the visible current inventory.</p>}
      {r&&<MaterialDetail key={r.key+'/'+(r.sha256??'')+'/'+r.source.sha256} {...{api,ctx,job,cutoff,r,onFailure}} reload={open}/>}</>}</section>;
}
