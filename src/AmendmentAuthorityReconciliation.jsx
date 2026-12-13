import React,{useState} from 'react';
import {signedDollars} from './lib/progress-retainage.mjs';
import {verifyAuthorityReconciliation} from './lib/amendment-authority-reconciliation.mjs';
import {decisionStatusNames} from './lib/amendment-decisions.mjs';
import {determinationNames} from './lib/carrier-determination.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

export function ReconciliationAmounts({report}){
  const t=report.totals,h=report.handoff;
  return <><dl>
    <dt>Proposed amendment total</dt><dd>{signedDollars(t.proposedCents)}</dd>
    <dt>Carrier-approved total</dt><dd>{signedDollars(t.carrierApprovedCents)}</dd>
    <dt>Effective customer-signed total</dt><dd>{signedDollars(t.customerSignedCents)}</dd></dl>
    <section aria-label="Billing and WIP authority"><h6>Billing and WIP authority</h6>
      <dl><dt>Billing authorized change</dt><dd>{signedDollars(h.billingAuthorizedChangeCents)}</dd>
        <dt>WIP authorized change</dt><dd>{signedDollars(h.wipAuthorizedChangeCents)}</dd>
        <dt>Carrier approval outside demonstrated signed scope</dt><dd>{signedDollars(h.carrierApprovedOutsideSignedBasisCents)}</dd></dl>
      <p>The handoff uses verified customer authority effective today. Carrier dollars without a shared, itemized signed line remain separate.</p></section>
  </>;
}
export default function AmendmentAuthorityReconciliation({api,ctx,claim,path,onAmendment,onSupplement,onFailure}){
  const endpoint=path+'/authority-reconciliation',flow=useAmendmentAction({api,ctx,path:endpoint,onFailure}),[report,setReport]=useState(null);
  function open(){
    flow.run(async signal=>{
      const r=await verifyAuthorityReconciliation(await api.request(endpoint,{signal}),claim);
      if(!signal.aborted)setReport(r);
    });
  }
  return <section id={'amendment-reconciliation-'+claim.id} aria-label="Amendment authority reconciliation"><h5>Amendment authority reconciliation</h5>
    <button type="button" className="button secondary" disabled={flow.busy} onClick={open}>{report?'Refresh authority reconciliation':'Open authority reconciliation'}</button>
    {flow.busy&&<p role="status">Reconciling amendment authority…</p>}{flow.error&&<p role="alert">{flow.error}</p>}
    {report&&<><ReconciliationAmounts report={report}/>
      {report.amendments.map(a=><article key={a.amendmentId} aria-label={'Reconciled amendment '+a.title}><h6>{a.title}</h6>
        <p>Customer decision · {decisionStatusNames[a.decisionStatus]??a.decisionStatus}</p>
        <p>Proposed net change · {a.proposed?signedDollars(a.proposed.netChangeCents)+' · pricing revision '+a.proposed.revision:'No prices recorded'}</p>
        <p>Effective signed change · {a.effectiveAuthority?signedDollars(a.effectiveAuthority.netChangeCents)+' · effective '+a.effectiveAuthority.effectiveDate:'No effective signed authority'}</p>
        {a.latestAuthority&&a.latestAuthority.sha256!==a.effectiveAuthority?.sha256&&<p>Latest verified instrument · {signedDollars(a.latestAuthority.netChangeCents)} · effective {a.latestAuthority.effectiveDate}</p>}
        {a.pendingInstrument&&<p>Instrument awaiting verification · {signedDollars(a.pendingInstrument.netChangeCents)} · signed {a.pendingInstrument.signedDate}</p>}
        <button type="button" className="text-button" onClick={()=>onAmendment(a)}>Open reconciled amendment {a.title}</button></article>)}
      {report.carrierSources.map(c=>{
        const e=c.supplementEdition,d=c.determination;
        return <article key={e.id} aria-label={'Carrier source '+e.title}><h6>{e.title} · Edition {e.revision}</h6>
          {d?<><p>{c.includedInTotals?'Current carrier basis':'Earlier carrier basis'} · {determinationNames[d.decision]} · Approved {signedDollars(d.approvedCents)} of {signedDollars(d.requestedCents)}</p>
            <p>{d.determinationDate} · {d.sourceReference}</p>
            <p>{c.lineBreakdownStatus==='itemized'?'Itemized carrier decision':'Carrier decision without line allocations'} · Matched {signedDollars(c.matchedCarrierApprovalCents)} · Outside signed basis {signedDollars(c.unmatchedCarrierApprovalCents)}</p>
          </>:<p>No carrier determination for this edition.</p>}
          <p>Effective customer-signed line allocations · {signedDollars(c.customerSignedAllocationCents)}</p>
          <p>{c.amendmentIds.length?'Linked amendments · '+c.amendmentIds.map(id=>report.amendments.find(a=>a.amendmentId===id)?.title).join(', '):'No customer amendment linked to this carrier source.'}</p>
          <button type="button" className="text-button" onClick={()=>onSupplement(e.supplementId)}>Open source supplement {e.title}</button>
          <details><summary>Carrier source references</summary><p>Supplement edition {e.id} · SHA-256 <code>{e.sha256}</code></p>
            {d&&<p>Determination revision {d.revision} · Submission {d.submissionId} · SHA-256 <code>{d.sha256}</code></p>}</details></article>;
      })}
      {!report.amendments.length&&!report.carrierSources.length&&<p>No customer amendments or carrier determinations have been recorded for this claim.</p>}
      <p>Reconciliation SHA-256 <code>{report.sha256}</code></p>
    </>}
  </section>;
}
