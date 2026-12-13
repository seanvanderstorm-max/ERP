import {handoffReportHash} from './retained-report-hash.mjs';
import {validAuthority,validInstrumentEvent} from './amendment-instruments.mjs';
const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const rev=v=>Number.isSafeInteger(v)&&v>0;
const cents=v=>typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v);
const signed=v=>typeof v==='string'&&/^(0|-?[1-9]\d*)$/.test(v);
const edition=e=>e&&typeof e.id==='string'&&typeof e.supplementId==='string'&&typeof e.title==='string'&&rev(e.revision)&&sha(e.sha256);
function fail(){throw Error('The claim authority reconciliation could not be verified. Refresh the report.');}
export async function verifyAuthorityReconciliation(report,claim){
  if(!report||report.claimId!==claim.id||report.jobId!==claim.jobId||report.branchId!==claim.branchId||!sha(report.sha256)||
    !Array.isArray(report.amendments)||!Array.isArray(report.carrierSources)||!report.totals||report.handoff?.financialEffect!=='none')fail();
  let proposed=0n,approved=0n,authorized=0n,unmatched=0n;
  const amendments=new Set(),editions=new Set(),currentSupplements=new Set();
  for(const a of report.amendments){
    if(typeof a.amendmentId!=='string'||amendments.has(a.amendmentId)||typeof a.title!=='string'||!sha(a.sha256)||!rev(a.revision)||!edition(a.supplementEdition)||
      ![a.effectiveAuthority,a.latestAuthority].every(v=>v===null||validAuthority(v))||a.pendingInstrument!==null&&!validInstrumentEvent(a.pendingInstrument,a))fail();
    amendments.add(a.amendmentId);
    if(a.proposed!==null){
      const p=a.proposed;
      if(!p||!rev(p.revision)||!sha(p.sha256)||!signed(p.netChangeCents)||![p.additionsCents,p.deductionsCents,p.alternatesCents].every(cents)||
        p.netChangeCents!==String(BigInt(p.additionsCents)-BigInt(p.deductionsCents)))fail();
      proposed+=BigInt(p.netChangeCents);
    }
    if(a.effectiveAuthority)authorized+=BigInt(a.effectiveAuthority.netChangeCents);
  }
  for(const c of report.carrierSources){
    if(!edition(c.supplementEdition)||editions.has(c.supplementEdition.id)||!Array.isArray(c.amendmentIds)||c.amendmentIds.some(id=>!amendments.has(id))||
      !cents(c.customerSignedAllocationCents)||typeof c.includedInTotals!=='boolean')fail();
    editions.add(c.supplementEdition.id);
    if(c.determination===null){
      if(c.lineBreakdownStatus!=='no_determination'||c.matchedCarrierApprovalCents!==null||c.unmatchedCarrierApprovalCents!==null)fail();
    }else{
      const d=c.determination;
      if(!d||!sha(d.sha256)||!rev(d.revision)||!cents(d.approvedCents)||!cents(d.requestedCents)||!cents(c.matchedCarrierApprovalCents)||
        !cents(c.unmatchedCarrierApprovalCents)||BigInt(c.matchedCarrierApprovalCents)+BigInt(c.unmatchedCarrierApprovalCents)!==BigInt(d.approvedCents)||
        !['itemized','unitemized'].includes(c.lineBreakdownStatus)||c.lineBreakdownStatus==='unitemized'&&c.matchedCarrierApprovalCents!=='0')fail();
      if(c.includedInTotals){
        if(currentSupplements.has(c.supplementEdition.supplementId))fail();
        currentSupplements.add(c.supplementEdition.supplementId);approved+=BigInt(d.approvedCents);unmatched+=BigInt(c.unmatchedCarrierApprovalCents);
      }
    }
  }
  const t=report.totals,h=report.handoff;
  if(t.proposedCents!==String(proposed)||t.carrierApprovedCents!==String(approved)||t.customerSignedCents!==String(authorized)||
    h.billingAuthorizedChangeCents!==String(authorized)||h.wipAuthorizedChangeCents!==String(authorized)||h.carrierApprovedOutsideSignedBasisCents!==String(unmatched))fail();
  const {sha256,...body}=report;if(await handoffReportHash(body)!==sha256)fail();
  return report;
}
