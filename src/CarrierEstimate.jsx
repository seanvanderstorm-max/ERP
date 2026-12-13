import {localCalendarDay} from './lib/workspace-overview.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {centsToDollars} from './lib/supplement-format.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {carrierEstimateLines,estimateUnits} from './lib/carrier-estimate-form.mjs';
import {formatSourceRate} from './lib/claim-unit-rate.mjs';
import {validEstimateLine} from './lib/claim-estimate-editions.mjs';
import EstimateEditionComparison from './EstimateEditionComparison.jsx';
import ClaimLineMeasurement,{PinnedMeasurement} from './ClaimLineMeasurement.jsx';
import {scopeLineKey,scopeLineLabel} from './lib/claim-roof-location.mjs';
import {scopeStatuses} from './lib/claim-scope-inclusion.mjs';
import {financialDraft} from './lib/claim-line-financial-facts.mjs';
import {LineCashValueFields,LineCashValueSource,LineDepreciationFields,LineDepreciationSource,LineTaxFields,LineTaxSource} from './ClaimLineFinancialFacts.jsx';
import ScopeComparison,{SourceWasteBasis} from './ScopeComparison.jsx';
import VarianceWorksheet from './VarianceWorksheet.jsx';
import {StatementFields,StatementSource} from './CarrierStatementFields.jsx';
import {statementAmounts,statementForm,validStatement} from './lib/carrier-statement-form.mjs';

const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const money=value=>typeof value==='string'&&/^(0|[1-9]\d*)$/.test(value);
const blankLine=()=>({key:crypto.randomUUID(),code:'',description:'',amount:'',quantity:'',unit:'',unitRateUsd:'',rateUnit:'',
  measuredQuantity:'',measuredUnit:'',purchaseQuantity:'',purchaseUnit:'',wasteBasis:'',sourceLocator:'',roofLocation:'',scopeStatus:'',scopeReason:'',...financialDraft({})});

function formFor(event,kind){
  if(kind===statement)return statementForm(event);
  return event?{sourceReference:event.sourceReference,estimateDate:event.estimateDate,lines:event.lines.map(l=>({
    key:crypto.randomUUID(),code:l.code,description:l.description,amount:centsToDollars(l.amountCents),
    quantity:l.quantity??'',unit:l.unit??'',unitRateUsd:l.unitRateUsd??'',rateUnit:l.rateUnit??'',
    measuredQuantity:l.measuredQuantity??'',measuredUnit:l.measuredUnit??'',
    purchaseQuantity:l.purchaseQuantity??'',purchaseUnit:l.purchaseUnit??'',wasteBasis:l.wasteBasis??'',sourceLocator:l.sourceLocator??'',
    measurementEvidence:l.measurementEvidence,scopeStatus:l.scopeStatus??'',scopeReason:l.scopeReason??'',roofLocation:l.roofLocation??'',...financialDraft(l)
  }))}:{sourceReference:'',estimateDate:localCalendarDay(),lines:[blankLine()]};
}
function matches(e,claim,kind){
  if(!e||e.claimId!==claim.id||e.jobId!==claim.jobId||e.branchId!==claim.branchId||!hash(e.sha256)||
    !Number.isSafeInteger(e.revision)||e.revision<1||typeof e.sourceReference!=='string')return false;
  if(kind===statement)return validStatement(e);
  return (kind===carrier?e.sourceKind===undefined:e.sourceKind==='contractor_scope')&&typeof e.estimateDate==='string'&&
    Array.isArray(e.lines)&&e.lines.length>0&&e.lines.length<=200&&e.lines.every(validEstimateLine)&&
    money(e.subtotalCents)&&e.lines.reduce((total,l)=>total+BigInt(l.amountCents),0n)===BigInt(e.subtotalCents);
}
function Source({event,kind,api,ctx,onFailure}){
  if(kind===statement)return <StatementSource event={event}/>;
  return <details><summary>Revision {event.revision} · {event.sourceReference} · {signedDollars(event.subtotalCents)}</summary>
    <p>{kind.date} {event.estimateDate}</p>
    <ol>{event.lines.map(l=><li key={scopeLineKey(l.code,l.roofLocation)}><strong>{scopeLineLabel(l)}</strong> · {l.description}{l.quantity!==undefined&&<> · {l.quantity} {l.unit}</>}
      {l.unitRateUsd!==undefined&&<> · Unit rate {formatSourceRate(l)}</>} · {signedDollars(l.amountCents)}<SourceWasteBasis line={l}/>
      {l.sourceLocator&&<><br/>Source locator {l.sourceLocator}</>}
      {l.scopeStatus&&<><br/>{scopeStatuses[l.scopeStatus]} · {l.scopeReason}</>}
      <LineTaxSource line={l}/>
      <LineDepreciationSource line={l}/>
      <LineCashValueSource line={l}/>
      <PinnedMeasurement pin={l.measurementEvidence} claimId={event.claimId} {...{api,ctx,onFailure}}/></li>)}</ol>
  </details>;
}

const carrier={path:'carrier-estimate',name:'Carrier estimate',noun:'carrier estimate',enter:'Enter carrier estimate',
  revise:'Revise carrier estimate',reference:'Carrier estimate reference',date:'Carrier estimate date',save:'Save carrier estimate',
  short:'estimate',empty:'No carrier estimate has been entered for this claim.'};
const contractor={path:'contractor-scope',name:'Contractor scope',noun:'contractor scope',enter:'Enter contractor scope',
  revise:'Revise contractor scope',reference:'Contractor scope reference',date:'Contractor scope date',save:'Save contractor scope',
  short:'scope',empty:'No contractor scope has been entered for this claim.'};
const statement={path:'carrier-statement',name:'Carrier settlement statement',noun:'carrier settlement statement',enter:'Enter carrier settlement statement',
  revise:'Revise settlement statement',reference:'Statement source reference',date:'Statement date',save:'Save settlement statement',
  short:'statement',empty:'No carrier settlement statement has been entered for this claim.'};

function Panel({api,ctx,claim,onFailure,kind,archived,onSaved}){
  const [report,setReport]=useState(null),[draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [conflict,setConflict]=useState(false),[reviewed,setReviewed]=useState(false),[uncertain,setUncertain]=useState(false);
  const [history,setHistory]=useState(null);
  const active=useRef(null),pending=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;pending.current=null;},[api]);
  const path='/v1/claims/'+encodeURIComponent(claim.id)+'/'+kind.path;
  const canWrite=ctx.grants.includes('claims:write')&&!archived;
  const lineLabel=kind===carrier?'Estimate line':'Scope line';

  async function run(task){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;
    setBusy(true);setError('');
    try{await task(ctrl.signal);}catch(e){
      if(ctrl.signal.aborted)return;
      setError(e.message||('Unable to load the '+kind.noun+'.'));
      if(e.status===401||e.status===403)onFailure?.(e);
    }finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
  }
  async function refresh(signal){
    const r=await api.request(path,{signal});
    if(r?.claimId!==claim.id||r.jobId!==claim.jobId||r.branchId!==claim.branchId||!hash(r.claimSha256)||
      r.financialEffect!=='none'||!Number.isSafeInteger(r.revision)||r.revision<0||
      (r.revision===0?r.latest!==null:!matches(r.latest,claim,kind)||r.latest.revision!==r.revision))throw Error('The claim context changed. Reopen this claim.');
    if(!signal.aborted){setReport(r);setHistory(null);}
  }
  function save(event){
    event.preventDefault();
    if(conflict)return;
    run(async signal=>{
      if(!pending.current){
        const sourceReference=draft.sourceReference.trim();
        if(!sourceReference||sourceReference.length>200)throw Error('Enter the '+kind.noun+' reference.');
        const facts=kind===statement?{statementDate:draft.estimateDate,...statementAmounts(draft)}:
          {estimateDate:draft.estimateDate,lines:carrierEstimateLines(draft.lines).lines};
        const body={expectedRevision:report.revision,expectedSha256:report.latest?.sha256??null,claimSha256:report.claimSha256,
          sourceReference,...facts};
        pending.current={key:crypto.randomUUID(),body:JSON.stringify(body)};
      }
      const command=pending.current;
      let sending=false;
      try{
        const auth=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,auth?.context)||!auth.csrfToken)throw Error('Your workspace changed. Reopen this claim.');
        sending=true;
        const result=await api.request(path,{method:'POST',signal,body:command.body,headers:{
          'content-type':'application/json','x-csrf-token':auth.csrfToken,'idempotency-key':command.key}});
        if(signal.aborted)return;
        if(!matches(result?.event,claim,kind)||result.event.revision!==report.revision+1)throw Error('The save response could not be verified. Retry this save.');
        pending.current=null;setUncertain(false);setDraft(null);setHistory(null);
        setReport({...report,revision:result.event.revision,latest:result.event,claimSha256:result.event.claimSha256});
        onSaved?.();
      }catch(e){
        if(signal.aborted)return;
        if(e.status===409){
          pending.current=null;setUncertain(false);setConflict(true);setReviewed(false);
          throw Error('Another revision or claim change was saved. Load the current '+kind.noun+' to compare it with your draft.');
        }
        if(sending&&(!e.status||e.status>=500))setUncertain(true);
        else if(!uncertain)pending.current=null;
        throw e;
      }
    });
  }
  function changeLine(key,field,value){
    setDraft(d=>({...d,lines:d.lines.map(line=>line.key===key?{...line,[field]:value}:line)}));
  }
  function loadHistory(){
    run(async signal=>{
      const before=history?.nextBeforeRevision;
      const page=await api.request(path+'/history'+(before?'?beforeRevision='+before:''),{signal});
      if(!Array.isArray(page?.items)||!page.items.every(e=>matches(e,claim,kind)))throw Error('The saved versions could not be verified.');
      if(!signal.aborted)setHistory({items:[...(history?.items??[]),...page.items],nextBeforeRevision:page.nextBeforeRevision});
    });
  }
  let subtotal=null;
  if(draft&&kind!==statement)try{subtotal=carrierEstimateLines(draft.lines).subtotalCents;}catch{/* Incomplete lines may still be edited. */}
  return <section className="card padded" aria-label={kind.name}>
    <h3>{kind.name}</h3>
    {!report&&<button className="button secondary" disabled={busy} onClick={()=>run(refresh)}>Open {kind.noun}</button>}
    {busy&&<p role="status">Working on the {kind.noun}…</p>}
    {error&&<p role="alert">{error}</p>}
    {report&&<>
      {report.latest?<Source {...{kind,api,ctx,onFailure}} event={report.latest}/>:<p>{kind.empty}</p>}
      {!draft&&<div className="row-actions">
        {canWrite&&<button className="button secondary" disabled={busy} onClick={()=>{setDraft(formFor(report.latest,kind));setError('');}}>
          {report.latest?kind.revise:kind.enter}
        </button>}
        {report.latest&&!history&&<button className="button secondary" disabled={busy} onClick={loadHistory}>View {kind.short} history</button>}
      </div>}
      {history&&<section><h4>Saved {kind.short} versions</h4>{history.items.map(e=><Source key={e.sha256} {...{kind,api,ctx,onFailure}} event={e}/>)}
        {history.nextBeforeRevision&&<button className="button secondary" disabled={busy} onClick={loadHistory}>Load earlier versions</button>}</section>}
      {!draft&&kind!==statement&&report.revision>1&&<EstimateEditionComparison key={path} {...{api,ctx,claim,path,history,loadHistory,onFailure}}
        latest={report.revision} historyBusy={busy} kind={kind===carrier?'carrier_estimate':'contractor_scope'}/>}
      {draft&&<form className="protected-form" onSubmit={save}>
        <fieldset disabled={busy||uncertain||conflict}>
          <legend>{kind.name} details</legend>
          <label>{kind.reference}<input required maxLength={200} value={draft.sourceReference}
            onChange={e=>setDraft({...draft,sourceReference:e.target.value})}/></label>
          <label>{kind.date}<input required type="date" min={claim.data.lossDate} max={localCalendarDay()} value={draft.estimateDate}
            onChange={e=>setDraft({...draft,estimateDate:e.target.value})}/></label>
          {kind===statement?<StatementFields draft={draft} setDraft={setDraft}/>:<>{draft.lines.map((line,i)=><fieldset key={line.key}><legend>{lineLabel} {i+1}</legend>
            <label>Line code<input required maxLength={40} value={line.code} onChange={e=>changeLine(line.key,'code',e.target.value)}/></label>
            <label>Roof section or elevation (optional)<input aria-label={'Roof location '+(i+1)} maxLength={80} value={line.roofLocation}
              onChange={e=>changeLine(line.key,'roofLocation',e.target.value)}/></label>
            <label>Line description<input required maxLength={400} value={line.description} onChange={e=>changeLine(line.key,'description',e.target.value)}/></label>
            <label>Source locator (page or section, optional)<input aria-label={'Source locator '+(i+1)} maxLength={200} value={line.sourceLocator}
              onChange={e=>changeLine(line.key,'sourceLocator',e.target.value)}/></label>
            <ClaimLineMeasurement api={api} claimId={claim.id} ctx={ctx} index={i+1} pin={line.measurementEvidence}
              onChange={pin=>changeLine(line.key,'measurementEvidence',pin)} onFailure={onFailure}/>
            <details><summary>Scope inclusion or exclusion</summary>
              <label>Scope status<select aria-label={'Scope status '+(i+1)} value={line.scopeStatus} onChange={e=>{
                changeLine(line.key,'scopeStatus',e.target.value);if(!e.target.value)changeLine(line.key,'scopeReason','');
              }}>
                <option value="">Not stated</option>{Object.entries(scopeStatuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}
              </select></label>
              <label>Source reason<input aria-label={'Scope reason '+(i+1)} disabled={!line.scopeStatus} required={Boolean(line.scopeStatus)}
                maxLength={200} value={line.scopeReason} onChange={e=>changeLine(line.key,'scopeReason',e.target.value)}/></label>
            </details>
            <label>Quantity (optional)<input aria-label={'Quantity '+(i+1)} inputMode="decimal" maxLength={13}
              value={line.quantity} onChange={e=>changeLine(line.key,'quantity',e.target.value)}/></label>
            <label>Unit<select aria-label={'Unit '+(i+1)} value={line.unit} onChange={e=>changeLine(line.key,'unit',e.target.value)}>
              <option value="">Select a unit</option>{estimateUnits.map(([code,label])=><option key={code} value={code}>{label} ({code})</option>)}
            </select></label>
            <label>Stated unit rate (USD, optional)<input aria-label={'Unit rate '+(i+1)} inputMode="decimal"
              value={line.unitRateUsd} onChange={e=>changeLine(line.key,'unitRateUsd',e.target.value)}/></label>
            <label>Rate unit<select aria-label={'Rate unit '+(i+1)} value={line.rateUnit} onChange={e=>changeLine(line.key,'rateUnit',e.target.value)}>
              <option value="">Select a rate unit</option>{estimateUnits.map(([code,label])=><option key={code} value={code}>{label} ({code})</option>)}
            </select></label>
            <details><summary>Measured quantity and waste</summary>
              <label>Measured quantity<input aria-label={'Measured quantity '+(i+1)} inputMode="decimal" maxLength={13}
                value={line.measuredQuantity} onChange={e=>changeLine(line.key,'measuredQuantity',e.target.value)}/></label>
              <label>Measured unit<select aria-label={'Measured unit '+(i+1)} value={line.measuredUnit} onChange={e=>changeLine(line.key,'measuredUnit',e.target.value)}>
                <option value="">Select a unit</option>{estimateUnits.map(([code,label])=><option key={code} value={code}>{label} ({code})</option>)}
              </select></label>
              <label>Purchase quantity<input aria-label={'Purchase quantity '+(i+1)} inputMode="decimal" maxLength={13}
                value={line.purchaseQuantity} onChange={e=>changeLine(line.key,'purchaseQuantity',e.target.value)}/></label>
              <label>Purchase unit<select aria-label={'Purchase unit '+(i+1)} value={line.purchaseUnit} onChange={e=>changeLine(line.key,'purchaseUnit',e.target.value)}>
                <option value="">Select a unit</option>{estimateUnits.map(([code,label])=><option key={code} value={code}>{label} ({code})</option>)}
              </select></label>
              <label>Waste basis<input aria-label={'Waste basis '+(i+1)} maxLength={200} value={line.wasteBasis}
                onChange={e=>changeLine(line.key,'wasteBasis',e.target.value)}/></label>
            </details>
            <LineTaxFields line={line} index={i+1} onChange={changeLine}/>
            <LineDepreciationFields line={line} index={i+1} onChange={changeLine}/>
            <LineCashValueFields line={line} index={i+1} onChange={changeLine}/>
            <label>Line amount (USD)<input required inputMode="decimal" value={line.amount} onChange={e=>changeLine(line.key,'amount',e.target.value)}/></label>
            {draft.lines.length>1&&<button type="button" className="text-button" aria-label={'Remove '+lineLabel.toLowerCase()+' '+(i+1)}
              onClick={()=>setDraft({...draft,lines:draft.lines.filter(l=>l.key!==line.key)})}>Remove line</button>}
          </fieldset>)}
          <button type="button" className="button secondary" disabled={draft.lines.length>=200}
            onClick={()=>setDraft({...draft,lines:[...draft.lines,blankLine()]})}>Add {lineLabel.toLowerCase()}</button></>}
        </fieldset>
        {subtotal!==null&&<p>{kind===carrier?'Estimate subtotal':'Scope subtotal'} <strong>{signedDollars(subtotal)}</strong></p>}
        {conflict?<div className="row-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={()=>run(async signal=>{
            await refresh(signal);if(!signal.aborted)setReviewed(true);})}>Load current {kind.short}</button>
          {reviewed&&<button type="button" className="button secondary" disabled={busy} onClick={()=>{setConflict(false);setReviewed(false);setError('');}}>
            Keep my entries against revision {report.revision}</button>}
        </div>:<button className="button primary" disabled={busy}>{uncertain?'Retry exact '+kind.short+' save':kind.save}</button>}
        {!uncertain&&<button type="button" className="text-button" disabled={busy} onClick={()=>{setDraft(null);setConflict(false);setReviewed(false);setError('');}}>
          Discard draft</button>}
      </form>}
    </>}
  </section>;
}

function Sources(props){
  const [generation,setGeneration]=useState(0);
  const onSaved=()=>setGeneration(n=>n+1);
  return <><Panel {...props} kind={carrier} onSaved={onSaved}/><Panel {...props} kind={contractor} onSaved={onSaved}/>
    <ScopeComparison {...props} generation={generation}/><VarianceWorksheet {...props} generation={generation}/>
    <Panel {...props} kind={statement}/></>;
}
export default function CarrierEstimate({api,ctx,claim,onFailure,archived,onOpenSupplements}){
  if(!ctx.grants.includes('claims:read')||!ctx.grants.includes('jobs:read'))return null;
  const scope=JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants,claim.id]);
  return <Sources key={scope} {...{api,ctx,claim,onFailure,archived,onOpenSupplements}}/>;
}
