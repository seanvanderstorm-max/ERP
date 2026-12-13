import React,{useCallback,useState} from 'react';
import {ReportPages,ReportSize,useRoofReport} from './RoofReportControls.jsx';
import {billingDollars} from './lib/service-billing.mjs';
import {displayMiles,isMileageField,mileageLabel} from './lib/service-mileage.mjs';
import {absorbedCostKinds,actualCostKinds,billingFlags,checkPosition,checkPositionEvidence,checkSources,evidenceCategories,positionTotals} from './lib/service-position.mjs';

function EvidenceDetail({api,ctx,onFailure,base,position,source,onBack,onPrevious,onOpen}){
  const verify=useCallback(detail=>checkPositionEvidence(detail,source,position),[source,position]);
  const {page,error,refresh}=useRoofReport(api,ctx,base+'/sources/'+encodeURIComponent(source.id)+'?expectedSha256='+source.sha256,verify,onFailure);
  return <section><button type="button" className="text-button" onClick={onBack}>Back to billing reconciliation</button>
    {onPrevious&&<button type="button" className="text-button" onClick={onPrevious}>Back to previous evidence</button>}
    {error?<p role="alert">{error} <button className="text-button" onClick={refresh}>Refresh evidence</button></p>:!page?<p role="status">Loading evidence…</p>:<>
      <h4>{page.form.title}</h4><p>{page.stream==='field'?'Field':'Billing'} entry #{page.event.revision} · {new Date(page.event.createdAt).toLocaleString()}</p>
      <dl>{page.form.fields.filter(f=>Object.hasOwn(page.event.values,f.key)).map(f=>{
        const v=page.event.values[f.key],ref=page.references[f.key];
        return <React.Fragment key={f.key}><dt>{mileageLabel(f)}</dt><dd>{ref?
          <button className="text-button" type="button" onClick={()=>onOpen(ref)}>{ref.title} · {ref.stream==='field'?'Field':'Billing'} #{ref.revision}</button>:
          f.key.endsWith('Cents')?billingDollars(v):isMileageField(f.key)?displayMiles(v):String(v)}</dd></React.Fragment>;
      })}</dl>{page.event.amountCents!==undefined&&<p>Amount · {billingDollars(page.event.amountCents)}</p>}
      {page.event.summary&&<p>{page.event.summary}</p>}
    </>}
  </section>;
}
function EvidenceList({api,ctx,onFailure,base,position,onRefresh}){
  const [category,setCategory]=useState('all'),[limit,setLimit]=useState(25),[cursors,setCursors]=useState([null]),[trail,setTrail]=useState([]);
  const source=trail.at(-1);
  const cursor=cursors.at(-1),params=new URLSearchParams({category,limit:String(limit),expectedPositionSha256:position.positionSha256});
  if(cursor)params.set('afterId',cursor);
  const verify=useCallback(page=>checkSources(page,position,category,cursor,limit),[position,category,cursor,limit]);
  const {page,error}=useRoofReport(api,ctx,source?null:base+'/sources?'+params,verify,onFailure);
  if(source)return <EvidenceDetail {...{api,ctx,onFailure,base,position,source}} onBack={()=>setTrail([])}
    onPrevious={trail.length>1?()=>setTrail(trail.slice(0,-1)):null} onOpen={ref=>setTrail([...trail,ref])}/>;
  return <section><h4>Supporting evidence</h4><div className="protected-actions">
    <label>Evidence category<select aria-label="Evidence category" value={category} onChange={e=>{setCursors([null]);setCategory(e.target.value);}}>
      {Object.entries(evidenceCategories).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
    <ReportSize label="Entries per page" value={limit} onChange={n=>{setCursors([null]);setLimit(n);}}/></div>
    {error?<p role="alert">{error} <button className="text-button" onClick={onRefresh}>Refresh reconciliation</button></p>:
      !page?<p role="status">Loading evidence…</p>:page.items.length?<div className="protected-records">{page.items.map(row=><article key={row.id}>
        <div><strong>{row.title}</strong><p>{row.stream==='field'?'Field':'Billing'} entry #{row.revision}
          {row.amountCents!==null?' · '+billingDollars(row.amountCents):''}</p>
          <p>{row.categories.map(c=>evidenceCategories[c]??c).join(' · ')}</p></div>
        <button type="button" className="button secondary" onClick={()=>setTrail([row])}>Open evidence</button></article>)}</div>:<p>No evidence matches this category.</p>}
    <ReportPages name="evidence" {...{cursors,setCursors}} next={page?.nextAfterId}/>
  </section>;
}
export default function ServiceBillingPosition({api,ctx,onFailure,jobId,ticketId,branchId}){
  const base='/v1/jobs/'+encodeURIComponent(jobId)+'/service-tickets/'+encodeURIComponent(ticketId)+'/commercial/position';
  const verify=useCallback(row=>checkPosition(row,ctx,{jobId,ticketId,branchId}),[ctx,jobId,ticketId,branchId]);
  const {page,error,refresh}=useRoofReport(api,ctx,base,verify,onFailure);
  return <section aria-label="Billing reconciliation"><div className="section-head"><h3>Billing reconciliation</h3>
    <button type="button" className="button secondary" onClick={refresh}>Refresh reconciliation</button></div>
    {error?<p role="alert">{error}</p>:!page?<p role="status">Loading billing reconciliation…</p>:<>
      <p>Ticket #{page.number} · Field revision {page.ticketRevision} · Billing revision {page.revision}</p>
      <dl>{Object.entries(positionTotals).map(([key,label])=><React.Fragment key={key}><dt>{label}</dt><dd>{billingDollars(page.totals[key])}</dd></React.Fragment>)}</dl>
      <details><summary>Cost breakdown</summary>
        <h4>Actual cost by source</h4><dl>{Object.entries(actualCostKinds).map(([k,label])=><React.Fragment key={k}><dt>{label}</dt><dd>{billingDollars(page.actualByKind[k])}</dd></React.Fragment>)}</dl>
        <h4>Cost the company covers</h4><dl>{Object.entries(absorbedCostKinds).map(([k,label])=><React.Fragment key={k}><dt>{label}</dt><dd>{billingDollars(page.absorbedByKind[k])}</dd></React.Fragment>)}</dl>
      </details>
      {page.flags.length>0&&<p>{page.flags.map(flag=>billingFlags[flag]).join(' · ')}</p>}
      {page.counts.unpriced>0&&<p>{page.counts.unpriced} field {page.counts.unpriced===1?'entry needs':'entries need'} a cost before the actual cost is complete.</p>}
      {page.counts.stale>0&&<p>Review changed evidence before using these totals for billing. Retained customer charges can reference corrected field work.</p>}
      <EvidenceList key={page.positionSha256} {...{api,ctx,onFailure,base}} position={page} onRefresh={refresh}/>
    </>}
  </section>;
}
