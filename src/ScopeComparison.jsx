import React,{useEffect,useState} from 'react';
import {signedDollars} from './lib/progress-retainage.mjs';
import {validScopeComparison,mixedRoofArea,displayQuantityComparison} from './lib/scope-comparison.mjs';
import {formatSourceRate,rateDifferenceLabel} from './lib/claim-unit-rate.mjs';
import {PinnedMeasurement} from './ClaimLineMeasurement.jsx';
import {scopeStatuses} from './lib/claim-scope-inclusion.mjs';
import {scopeLineLabel} from './lib/claim-roof-location.mjs';
import {LineCashValueSource,LineDepreciationDifference,LineDepreciationSource,LineTaxDifference,LineTaxSource} from './ClaimLineFinancialFacts.jsx';
import {hasDepreciation,hasTaxFacts} from './lib/claim-line-financial-facts.mjs';
import ClaimScopeMatches from './ClaimScopeMatches.jsx';
import ClaimScopeSplits from './ClaimScopeSplits.jsx';
import {displayReviewReasons} from './lib/claim-scope-discrepancies.mjs';

const difference=value=>(BigInt(value)>0n?'+':'')+signedDollars(value);
const statusNames={matched:'Both sources',contractor_only:'Contractor only',carrier_only:'Carrier only'};

function Summary({label,source,subtotal}){
  return <p><strong>{label}</strong> · {source?
    <>{source.sourceReference} · revision {source.revision} · {source.estimateDate} · {signedDollars(subtotal)}</>:'Not entered'}</p>;
}
export function SourceWasteBasis({line}){
  return <>{line.measuredQuantity!==undefined&&<><br/>Measured {line.measuredQuantity} {line.measuredUnit}</>}
    {line.purchaseQuantity!==undefined&&<><br/>Purchase {line.purchaseQuantity} {line.purchaseUnit}</>}
    {line.wasteBasis!==undefined&&<><br/>Waste basis {line.wasteBasis}</>}</>;
}
export function SourceFacts({line,showTax,showDepreciation,cashCheck,...sourceContext}){
  return line?<>{signedDollars(line.amountCents)}<br/>{line.description}{line.quantity&&<><br/>{line.quantity} {line.unit}</>}
    {line.unitRateUsd!==undefined&&<><br/>Unit rate {formatSourceRate(line)}</>}<SourceWasteBasis line={line}/>
    {line.sourceLocator&&<><br/>Source locator {line.sourceLocator}</>}
    {line.roofLocation&&<><br/>Roof location {line.roofLocation}</>}
    {line.scopeStatus&&<><br/>{scopeStatuses[line.scopeStatus]} · {line.scopeReason}</>}
    <LineTaxSource line={line} show={showTax}/>
    <LineDepreciationSource line={line} show={showDepreciation}/>
    <LineCashValueSource line={line} check={cashCheck}/>
    <PinnedMeasurement pin={line.measurementEvidence} {...sourceContext}/></>:'No line';
}
function SourceCell(props){
  return <td><SourceFacts {...props}/></td>;
}
export default function ScopeComparison({api,ctx,claim,onFailure,generation,archived}){
  const [attempt,setAttempt]=useState(0),[result,setResult]=useState(null);
  const [convertArea,setConvertArea]=useState(false);
  const [matchChanges,setMatchChanges]=useState(0),[splitChanges,setSplitChanges]=useState(0);
  const requestKey=generation+'-'+attempt;
  useEffect(()=>{
    if(!attempt)return;
    const ctrl=new AbortController();
    async function load(){
      try{
        const report=await api.request('/v1/claims/'+encodeURIComponent(claim.id)+'/scope-comparison',{signal:ctrl.signal});
        if(!validScopeComparison(report,claim))throw Error('The scope comparison could not be verified.');
        if(!ctrl.signal.aborted)setResult({requestKey,report});
      }catch(e){
        if(ctrl.signal.aborted)return;
        setResult({requestKey,error:e.message||'The scope comparison could not be loaded.'});
        if(e.status===401||e.status===403)onFailure?.(e);
      }
    }
    load();
    return ()=>ctrl.abort();
  },[api,attempt,claim.id,claim.jobId,claim.branchId,requestKey]);
  const current=result?.requestKey===requestKey?result:null,report=current?.report,busy=attempt>0&&!current;
  const showRates=report?.lines.some(row=>row.carrier?.unitRateUsd!==undefined||row.contractor?.unitRateUsd!==undefined);
  const showTaxes=report?.lines.some(row=>hasTaxFacts(row.carrier)||hasTaxFacts(row.contractor));
  const showDepreciation=report?.lines.some(row=>hasDepreciation(row.carrier)||hasDepreciation(row.contractor));
  return <section className="card padded" aria-label="Claim scope comparison"><h3>Claim scope comparison</h3>
    <button className="button secondary" disabled={busy} onClick={()=>setAttempt(n=>n+1)}>
      {attempt?'Refresh scope comparison':'Compare carrier and contractor scope'}</button>
    {busy&&<p role="status">Loading scope comparison…</p>}{current?.error&&<p role="alert">{current.error}</p>}
    {report&&<>
      <Summary label="Carrier estimate" source={report.carrier} subtotal={report.carrierSubtotalCents}/>
      <Summary label="Contractor scope" source={report.contractor} subtotal={report.contractorSubtotalCents}/>
      {report.differenceCents===null?<p>Enter {report.carrier?'the contractor scope':report.contractor?'the carrier estimate':'a carrier estimate and a contractor scope'} to compare the line amounts.</p>:<>
        <p>Contractor scope less carrier estimate <strong>{difference(report.differenceCents)}</strong></p>
        {report.lines.some(mixedRoofArea)&&<div>
          <label><input type="checkbox" checked={convertArea} onChange={e=>setConvertArea(e.target.checked)}/> Compare roofing squares in square feet</label>
          {convertArea&&<p>1 roofing square (SQ) = 100 square feet (SF).</p>}
        </div>}
        <div className="bulk-preview-scroll"><table>
          <caption>Differences by line code (contractor less carrier)</caption>
          <thead><tr><th scope="col">Code</th><th scope="col">Source coverage</th><th scope="col">Carrier estimate</th>
            <th scope="col">Contractor scope</th><th scope="col">Amount difference</th><th scope="col">Quantity difference</th>
            {showRates&&<th scope="col">Unit rate difference</th>}{showTaxes&&<th scope="col">Tax difference</th>}
            {showDepreciation&&<th scope="col">Depreciation difference</th>}<th scope="col">Review reasons</th></tr></thead>
          <tbody>{report.lines.map(line=>{
            const sourceProps={api,ctx,onFailure,claimId:claim.id,showTax:hasTaxFacts(line.carrier)||hasTaxFacts(line.contractor),
              showDepreciation:hasDepreciation(line.carrier)||hasDepreciation(line.contractor)};
            return <tr key={line.code}><th scope="row">{scopeLineLabel(line)}</th><td>{statusNames[line.status]}</td>
            <SourceCell line={line.carrier} cashCheck={line.cashValueCheck?.carrier} {...sourceProps}/>
            <SourceCell line={line.contractor} cashCheck={line.cashValueCheck?.contractor} {...sourceProps}/><td>{difference(line.differenceCents)}</td>
            <td>{displayQuantityComparison(line,convertArea)}</td>{showRates&&<td>{rateDifferenceLabel(line)}</td>}
            {showTaxes&&<td><LineTaxDifference carrier={line.carrier} contractor={line.contractor}/></td>}
            {showDepreciation&&<td><LineDepreciationDifference carrier={line.carrier} contractor={line.contractor}/></td>}
            <td>{displayReviewReasons(line)}</td></tr>;})}</tbody>
        </table></div></>}
      <ClaimScopeMatches key={'matches-'+requestKey} externalRevision={splitChanges} {...{api,ctx,claim,archived,onFailure}} onCommitted={()=>setMatchChanges(n=>n+1)}/>
      <ClaimScopeSplits key={'splits-'+requestKey} externalRevision={matchChanges} {...{api,ctx,claim,archived,onFailure}} onCommitted={()=>setSplitChanges(n=>n+1)}/>
    </>}
  </section>;
}
