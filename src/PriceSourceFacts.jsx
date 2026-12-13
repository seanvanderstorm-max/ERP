import React from 'react';
import {SignedContractFacts} from './JobSignedContract.jsx';
import {SignedChangeFacts} from './WipSignedChanges.jsx';
import {SignedEvidenceSource} from './AmendmentBase.jsx';
import {authenticSignedChange,validBridgeSource} from './lib/wip-price-bridge.mjs';
import {eventPin,same} from './lib/collection-applications.mjs';
import {validBaseEvidence} from './lib/customer-amendments.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

export async function readPriceSource(api,job,row,signal){
    if(!validBridgeSource(row,job))throw Error('The signed source link could not be verified.');
    const r=await api.request(row.apiPath,{signal});
    if(row.sourceKind==='job_signed_change'){
      const e=r?.event;if(!await authenticSignedChange(e,job)||e.status!=='verified'||e.changeId!==row.changeId||!same(eventPin(e),eventPin(row))||
        e.base.sha256!==row.baseSha256||e.data.amountCents!==row.amountCents||e.data.evidence.sha256!==row.instrumentSha256||e.data.reference!==row.reference||
        e.data.signedDate!==row.signedDate||e.data.effectiveDate!==row.effectiveDate||e.createdAt!==row.verifiedAt)throw Error('The signed job change differs from the saved bridge.');
      return {event:e};
    }else{
      const v=r?.authority;if(!v||!Object.keys(row).every(k=>same(row[k],v[k]))||!validBaseEvidence(v.evidence)||v.evidence.sha256!==row.instrumentSha256||
        !v.signerName||!Array.isArray(r.history)||!r.history.length||!same(eventPin(r.history.at(-1)),eventPin(row)))throw Error('The customer amendment differs from the saved bridge.');
      return {authority:v,history:r.history};
    }
  }

export function PriceSourceFacts({api,ctx,job,selected}){
  return <section aria-label="Original price bridge source"><h6>Original price bridge source</h6>
      {selected.base&&<SignedContractFacts {...{api,ctx}} base={selected.base} cited/>}
      {selected.event&&<SignedChangeFacts {...{api,ctx,job}} event={selected.event}/>}
      {selected.authority&&<><p>{selected.authority.reference} · {selected.authority.signerName} · {signedDollars(selected.authority.amountCents)}</p>
        <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={selected.authority.evidence}/><ol>{selected.history.map(v=><li key={v.sha256}>{v.authorityKind.replaceAll('_',' ')} · {v.effectiveDate} · {signedDollars(v.amountCents)} · <code>{v.sha256}</code></li>)}</ol></>}
    </section>;
}
