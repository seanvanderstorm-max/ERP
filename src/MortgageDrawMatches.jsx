import React,{useState} from 'react';
import {drawMatchCommand,validReleaseCandidates} from './lib/mortgage-release-matches.mjs';
import {validMortgageChange} from './lib/mortgage-case.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

const blank=()=>({releaseSha256:'',amount:'',kind:'partial',sourceReference:''});
export default function MortgageDrawMatches({api,ctx,path,claim,report,draw,reload,onFailure}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),[form,setForm]=useState(blank),[page,setPage]=useState(null),[voidForm,setVoidForm]=useState(null);
  const matches=report.drawMatches.items.filter(r=>r.drawId===draw.drawId),available=draw.availableToMatchCents??draw.remainingCents;
  async function load(signal,more=false){
    const before=more?page?.nextBeforeRevision:null,params=new URLSearchParams({limit:'25'});
    if(before)params.set('beforeRevision',before);
    const r=await api.request(path+'/release-candidates?'+params,{signal});
    if(!validReleaseCandidates(r,report.caseId,25,before))throw Error('The held-check release list could not be verified.');
    if(!signal.aborted){setPage({...r,items:more?[...page.items,...r.items]:r.items});if(!more)setForm(blank());}
  }
  function save(e,draft){
    e.preventDefault();action.commit(()=>drawMatchCommand(report,draw,draft,page?.items??[]),(r,cmd)=>{
      const ev=r?.event,d=ev?.data;if(!validMortgageChange(ev,claim,report.caseId)||ev.action!==cmd.action||ev.revision!==cmd.expectedRevision+1||ev.previousSha256!==cmd.expectedSha256)return false;
      return cmd.action==='void_draw_match'?['matchId','matchSha256','reason','sourceReference'].every(k=>cmd[k]===d[k]):
        ['drawId','kind','sourceReference','amountCents'].every(k=>cmd[k]===d[k])&&d.terms.sha256===cmd.termsSha256&&d.release.revision===cmd.releaseRevision&&d.release.sha256===cmd.releaseSha256;
    },async(_,signal)=>{setForm(blank());setVoidForm(null);setPage(null);await reload(signal);},
    async signal=>{setPage(null);setForm(blank());await reload(signal);});
  }
  const chosen=page?.items.find(r=>r.release.sha256===form.releaseSha256),paired=chosen&&matches.some(r=>r.status==='recorded'&&r.release.id===chosen.release.id);
  return <section aria-label={'Draw release matches for '+draw.drawReference}><h6>Draw release matches</h6>
    <p>Available to match {signedDollars(available)}{draw.finalMatch?' · Final match recorded':''}</p>
    {action.error&&<p role="alert">{action.error}</p>}
    {matches.map(r=><article key={r.matchId} aria-label={'Draw release match '+r.release.releaseReference}>
      <strong>{r.release.releaseReference}</strong><p>{r.kind==='final'?'Final':'Partial'} · {r.status==='recorded'?'Recorded':'Voided'} · Matched {signedDollars(r.amountCents)} · {r.sourceReference}</p>
      <details><summary>Matched release source</summary><p>{r.release.releaseDate} · Actual released amount {signedDollars(r.release.amountCents)} · {r.release.sourceReference}</p>
        <p>Check release revision {r.release.revision} · <code>{r.release.sha256}</code></p><p>Draw terms revision {r.terms.revision} · <code>{r.terms.sha256}</code></p></details>
      {r.voided&&<p>Voided by {r.voided.actor} · {r.voided.reason} · {r.voided.sourceReference}</p>}
      {report.canManageDrawMatches&&r.status==='recorded'&&!voidForm&&<button className="text-button" type="button" disabled={action.locked}
        onClick={()=>setVoidForm({matchId:r.matchId,matchSha256:r.match.sha256,reason:'',sourceReference:''})}>Void draw release match</button>}
      {voidForm?.matchId===r.matchId&&<form className="protected-form" onSubmit={e=>save(e,voidForm)}><fieldset disabled={action.locked}><legend>Void the observed release match</legend>
        <label>Match void reason<input required maxLength={500} value={voidForm.reason} onChange={e=>setVoidForm({...voidForm,reason:e.target.value})}/></label>
        <label>Match void source<input required maxLength={200} value={voidForm.sourceReference} onChange={e=>setVoidForm({...voidForm,sourceReference:e.target.value})}/></label>
      </fieldset><button disabled={action.busy} className="button primary">{action.uncertain?'Retry exact match void':'Save voided draw match'}</button>
        <button type="button" disabled={action.locked} className="text-button" onClick={()=>setVoidForm(null)}>Cancel match void</button></form>}
    </article>)}
    {!voidForm&&<button className="button secondary" type="button" disabled={action.locked} onClick={()=>action.run(s=>load(s))}>{page?'Refresh check releases':'Browse check releases'}</button>}
    {page&&!voidForm&&<>
      {page.items.length===0?<p>No releases have been reported for this check.</p>:<form className="protected-form" onSubmit={e=>save(e,form)}><fieldset disabled={action.locked}>
        <legend>Check releases for {report.currentCheck.checkReference}</legend>
        <label>Released check amount<select aria-label="Released check amount" value={form.releaseSha256} onChange={e=>setForm({...form,releaseSha256:e.target.value})}>
          <option value="">Select a reported release</option>{page.items.map(c=><option key={c.release.id} value={c.release.sha256}>
            {c.release.releaseReference} · {c.release.releaseDate} · {signedDollars(c.remainingCents)} remaining</option>)}</select></label>
        {chosen&&<p>Reported {signedDollars(chosen.release.amountCents)} · Already matched across draws {signedDollars(chosen.matchedCents)} ·
          {' '}Available release {signedDollars(chosen.remainingCents)} · {chosen.release.sourceReference}</p>}
        {paired&&<p>This release already has an active match on this draw.</p>}
        {report.canManageDrawMatches&&!draw.finalMatch&&available!=='0'&&<>
          <label>Match amount (USD)<input required inputMode="decimal" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})}/></label>
          <label>Draw match type<select aria-label="Draw match type" value={form.kind} onChange={e=>setForm({...form,kind:e.target.value})}>
            <option value="partial">Partial</option><option value="final">Final</option></select></label>
          {form.kind==='final'&&<p>A final match closes this draw to further release matches.</p>}
          <label>Draw match source<input required maxLength={200} value={form.sourceReference} onChange={e=>setForm({...form,sourceReference:e.target.value})}/></label>
        </>}
      </fieldset>{report.canManageDrawMatches&&!draw.finalMatch&&available!=='0'&&<button className="button primary" disabled={action.busy||!chosen||paired||chosen.remainingCents==='0'}>
        {action.uncertain?'Retry exact draw release match':'Save draw release match'}</button>}</form>}
      {page.nextBeforeRevision&&<button className="text-button" type="button" disabled={action.locked} onClick={()=>action.run(s=>load(s,true))}>Load earlier check releases</button>}
    </>}
  </section>;
}
