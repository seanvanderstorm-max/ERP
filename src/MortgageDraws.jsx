import React,{useState} from 'react';
import {drawTermsCommand} from './lib/mortgage-draws.mjs';
import {validMortgageChange} from './lib/mortgage-case.mjs';
import {centsToDollars} from './lib/supplement-format.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import MortgageInspections from './MortgageInspections.jsx';
import MortgageDrawMatches from './MortgageDrawMatches.jsx';

const blank=()=>({drawReference:'',lenderName:'',conditions:'',maximum:'',termsDate:'',sourceReference:''});
export function DrawAmounts({row}){
  return <p>Draw maximum {signedDollars(row.maximumCents)} · Matched releases {signedDollars(row.matchedCents)} ·
    {' '}Remaining draw amount {signedDollars(row.remainingCents)}{row.overMatchedCents!=='0'?' · Matched above revised maximum '+signedDollars(row.overMatchedCents):''}</p>;
}
function TermsFields({form,setForm,locked,today}){
  const rev=Boolean(form.drawId),update=(key,value)=>setForm(current=>({...current,[key]:value}));
  return <fieldset disabled={locked}><legend>{rev?'Revised lender terms':'Record lender draw terms'}</legend>
    {!rev&&<label>Draw reference<input required maxLength={100} value={form.drawReference} onChange={e=>update('drawReference',e.target.value)}/></label>}
    <label>{rev?'Revised lender name':'Lender name on draw terms'}<input required maxLength={200} value={form.lenderName} onChange={e=>update('lenderName',e.target.value)}/></label>
    <label>{rev?'Revised draw conditions':'Lender draw conditions'}<textarea required maxLength={2000} rows={4} value={form.conditions} onChange={e=>update('conditions',e.target.value)}/></label>
    <label>{rev?'Revised draw maximum (USD)':'Draw maximum (USD)'}<input required inputMode="decimal" value={form.maximum} onChange={e=>update('maximum',e.target.value)}/></label>
    <label>{rev?'Revised terms date':'Lender terms date'}<input type="date" max={today} value={form.termsDate} onChange={e=>update('termsDate',e.target.value)}/></label>
    <label>{rev?'Revised terms source':'Draw terms source'}<input required maxLength={200} value={form.sourceReference} onChange={e=>update('sourceReference',e.target.value)}/></label>
    {rev&&<label>Draw revision reason<input required maxLength={500} value={form.reason} onChange={e=>update('reason',e.target.value)}/></label>}
  </fieldset>;
}
export default function MortgageDraws({api,ctx,path,claim,report,reload,onFailure}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),[newTerms,setNewTerms]=useState(blank),[edit,setEdit]=useState(null);
  const today=report.documentChecklist.asOfDate;
  function save(e,form){
    e.preventDefault();action.commit(()=>drawTermsCommand(report,form),(r,cmd)=>{
      const ev=r?.event;if(!validMortgageChange(ev,claim,report.caseId)||ev.action!==cmd.action||ev.previousSha256!==cmd.expectedSha256||ev.revision!==cmd.expectedRevision+1)return false;
      const {action:kind,expectedRevision,expectedSha256,...facts}=cmd;return Object.keys(facts).every(k=>ev.data[k]===facts[k]);
    },async(_,signal)=>{setEdit(null);setNewTerms(blank());await reload(signal);},reload);
  }
  return <section aria-label="Lender draw terms"><h5>Lender draw terms</h5>
    <p>Current amount held on the check · {signedDollars(report.currentCheck.remainingCents)}. Each draw has its own documented ceiling.</p>
    {action.error&&<p role="alert">{action.error}</p>}
    {!report.draws.items.length&&<p>No draw terms have been recorded for this check.</p>}
    {report.draws.items.map(row=><article key={row.drawId} aria-label={'Lender draw '+row.drawReference}><h6>{row.drawReference}</h6>
      <p>{row.lenderName} · {row.termsDate?'Terms dated '+row.termsDate:'Terms date not stated'} · {row.sourceReference}</p>
      <p style={{whiteSpace:'pre-wrap'}}>{row.conditions}</p><DrawAmounts row={row}/>
      <details><summary>Draw terms history</summary>{row.revisions.map(r=><div key={r.event.id}><p>Revision {r.event.revision} · {r.lenderName} · {signedDollars(r.maximumCents)} · {r.sourceReference}</p>
        <p style={{whiteSpace:'pre-wrap'}}>{r.conditions}</p><p>{r.termsDate??'Terms date not stated'} · {r.actor}{r.reason?' · '+r.reason:''} · <code>{r.event.sha256}</code></p></div>)}</details>
      {report.inspections&&<MortgageInspections key={row.terms.sha256} draw={row} {...{api,ctx,path,claim,report,reload,onFailure}}/>}
      {report.drawMatches&&<MortgageDrawMatches key={row.drawId+'-'+report.sha256} draw={row} {...{api,ctx,path,claim,report,reload,onFailure}}/>}
      {report.canManageDraws&&!edit&&<button type="button" disabled={action.locked} className="text-button" onClick={()=>setEdit({drawId:row.drawId,termsSha256:row.terms.sha256,
        lenderName:row.lenderName,conditions:row.conditions,maximum:centsToDollars(row.maximumCents),termsDate:row.termsDate??'',sourceReference:'',reason:''})}>Revise draw terms</button>}
      {edit?.drawId===row.drawId&&<form className="protected-form" onSubmit={e=>save(e,edit)}><TermsFields form={edit} setForm={setEdit} locked={action.locked} today={today}/>
        <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact draw revision':'Save revised draw terms'}</button>
        <button className="text-button" type="button" disabled={action.locked} onClick={()=>setEdit(null)}>Cancel draw revision</button></form>}
    </article>)}
    {report.canManageDraws&&!edit&&<form className="protected-form" onSubmit={e=>save(e,newTerms)}><TermsFields form={newTerms} setForm={setNewTerms} locked={action.locked} today={today}/>
      <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact draw terms':'Save lender draw terms'}</button></form>}
  </section>;
}
