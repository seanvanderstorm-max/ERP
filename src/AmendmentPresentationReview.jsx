import React,{useState} from 'react';
import {amendmentReviewCommand,amendmentStatusNames} from './lib/customer-amendments.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {PriceBreakdown} from './AmendmentPricing.jsx';

export function PresentationReviewFacts({event}){
  if(!event.review)return null;
  const r=event.review;
  return <section aria-label="Presentation review"><h6>Presentation review</h6><p><strong>{amendmentStatusNames[event.status]}</strong></p>
    <p>Reviewed pricing revision {r.reviewedRevision} · {r.note}</p><p>Prepared by {event.preparedBy} · Reviewed by {r.reviewedBy} · {new Date(r.reviewedAt).toLocaleString()}</p>
    <p>Reviewed pricing SHA-256 <code>{r.reviewedSha256}</code></p></section>;
}
export default function AmendmentPresentationReview({api,ctx,path,event,write,validEvent,onChanged,onFailure}){
  const [draft,setDraft]=useState(null),[choice,setChoice]=useState(null);
  const flow=useAmendmentAction({api,ctx,path:path+'/review',onFailure});
  function save(action){
    setChoice(action);
    flow.commit(()=>amendmentReviewCommand(draft.event,ctx.subject,action,draft.note),r=>validEvent(r?.event)&&
      r.event.amendmentId===event.amendmentId&&r.event.review?.decision===action&&r.event.review?.reviewedSha256===draft.event.sha256,
    async r=>{setDraft(null);onChanged(r.event);},async signal=>{
      const fresh=await api.request(path,{signal});
      if(!validEvent(fresh?.latest)||fresh.latest.amendmentId!==event.amendmentId)throw Error('Reopen this amendment to review the latest prices.');
      if(!signal.aborted){setDraft(null);onChanged(fresh.latest);}
    });
  }
  if(!event.pricing)return null;
  if(event.review)return <PresentationReviewFacts event={event}/>;
  if(event.status!=='draft')return null;
  return <section aria-label="Review priced amendment"><p>Awaiting independent review</p>
    {write&&event.preparedBy!==ctx.subject&&!draft&&<button type="button" className="button secondary" onClick={()=>setDraft({event,note:''})}>Review amendment for presentation</button>}
    {draft&&<fieldset disabled={flow.locked}><legend>Review pricing revision {draft.event.revision}</legend>
      <p>Prepared by {draft.event.preparedBy} · Net change {signedDollars(draft.event.pricing.totals.netChangeCents)}</p>
      <PriceBreakdown pricing={draft.event.pricing}/>
      <label>Amendment review note<input required maxLength={500} value={draft.note} onChange={e=>setDraft({...draft,note:e.target.value})}/></label>
      <button type="button" className="button primary" onClick={()=>save('approve')}>Approve for presentation</button>{' '}
      <button type="button" className="button secondary" onClick={()=>save('return')}>Return amendment for correction</button>{' '}
      <button type="button" className="text-button" onClick={()=>setDraft(null)}>Cancel presentation review</button>
    </fieldset>}
    {flow.busy&&<p role="status">Recording presentation review…</p>}{flow.error&&<p role="alert">{flow.error}</p>}
    {flow.uncertain&&<button type="button" className="button secondary" disabled={flow.busy} onClick={()=>save(choice)}>Retry exact presentation review</button>}
  </section>;
}
