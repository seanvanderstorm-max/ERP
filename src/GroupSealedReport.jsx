import React,{useEffect,useRef,useState} from 'react';
import {GroupReviewPanel} from './GroupReviewPanel.jsx';
import {GroupValue,groupPath} from './GroupReportingFields.jsx';
import {TrialTable} from './GroupAdjustedTrial.jsx';
import {BalanceStatement} from './GroupBalanceSheet.jsx';
import {IncomeStatement} from './GroupIncomeStatement.jsx';
function Reproduce({api,event,onFailure}){
  const active=useRef(null),[busy,setBusy]=useState(false),[report,show]=useState(null),[error,setError]=useState('');
  useEffect(()=>()=>active.current?.abort(),[api,event.sha256]);
  async function load(){
    if(active.current)return;const ctl=new AbortController();active.current=ctl;setBusy(true);setError('');show(null);
    try{
      const r=await api.request(groupPath+'/'+event.workbookId+'/reconciliation/'+event.revision+'?sha256='+event.sha256,{signal:ctl.signal});
      if(r?.verified!==true||r.seal?.id!==event.workbookId||r.seal?.sha256!==event.sha256||r.seal.revision!==event.revision||
        r.evidenceSha256!==event.result.evidenceSha256||r.packet?.packetSha256!==event.result.packetSha256||
        r.approval?.sha256!==event.data.approval.sha256||r.income?.netIncomeCents!==event.result.netIncomeCents||
        r.balance?.currentEarningsCents!==r.income.netIncomeCents||!Array.isArray(r.trial?.rows)||!Array.isArray(r.traces))
        throw Error('The historical report did not match this sealed close.');
      if(!ctl.signal.aborted)show(r);
    }catch(e){if(!ctl.signal.aborted){setError(e.message);if([401,403].includes(e.status))onFailure(e);}}
    finally{if(!ctl.signal.aborted){active.current=null;setBusy(false);}}
  }
  return <><button type="button" className="button secondary" disabled={busy} onClick={load}>Reproduce sealed group close</button>
    {error&&<p role="alert">{error}</p>}{report&&<section aria-label="Reproduced group close"><p role="status">Verified original group close · Edition {event.revision}</p>
      <p>{report.trial.periodStart} to {report.trial.periodEnd} · {report.trial.currency} · {report.traces.length} accounts</p>
      <details><summary>Sealed adjusted trial balance</summary><TrialTable report={report.trial}/></details>
      <details><summary>Sealed balance sheet</summary><BalanceStatement statement={report.balance}/></details>
      <details><summary>Sealed income statement</summary><IncomeStatement statement={report.income}/></details>
      <details><summary>Sealed evidence and approvals</summary><GroupValue name="evidence" value={{prepared:report.prepared,approval:report.approval,seal:report.seal,evidenceSha256:report.evidenceSha256}}/></details>
      <details><summary>Sealed account evidence</summary>{report.traces.map(t=><details key={t.code}><summary>{t.code} · {t.label}</summary><GroupValue name="trace" value={t}/></details>)}</details>
    </section>}</>;
}
export default function GroupSealedReport({detail,api,onFailure}){
  return <GroupReviewPanel detail={detail} action="seal_group_close" title="Sealed group closes">{e=><Reproduce event={e} {...{api,onFailure}}/>}</GroupReviewPanel>;
}
