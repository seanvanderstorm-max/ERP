import React,{useEffect,useRef,useState} from 'react';
import {cashPath,words} from './CashForecastFields.jsx';
import {showCents} from './lib/inventory-money.mjs';

const weeks=count=>count===1?'1 week':count+' weeks';
const sourceRecord=item=>item?.edition??item?.source??item?.line??item?.review;

export default function CashReproduction({api,history,onFailure}){
  const reviews=history.filter(e=>e.action==='review_forecast_reconciliation').slice().reverse();
  const [selection,select]=useState(''),[state,setState]=useState({}),active=useRef(null);
  useEffect(()=>()=>active.current?.abort(),[api]);
  if(!reviews.length)return null;
  const chosen=reviews.find(e=>e.sha256===selection)??reviews[0];
  async function reproduce(){
    active.current?.abort();const abort=new AbortController();active.current=abort;setState({busy:true});
    try{
      const report=await api.request(cashPath+'/'+chosen.planId+'/reconciliation/'+chosen.revision+'?sha256='+encodeURIComponent(chosen.sha256),{signal:abort.signal});
      if(report?.verified!==true||report.review?.sha256!==chosen.sha256||report.review?.revision!==chosen.revision||
        report.packetSha256!==chosen.result.packetSha256||report.projectionSha256!==chosen.result.projectionSha256||
        !Array.isArray(report.sources)||report.sources.some(item=>!/^[a-f0-9]{64}$/.test(sourceRecord(item)?.sha256))||
        !Array.isArray(report.rows)||report.rows.length!==13||!report.counts)
        throw Error('The saved reconciliation could not be reproduced.');
      if(!abort.signal.aborted)setState({report,key:chosen.sha256});
    }catch(e){if(!abort.signal.aborted){setState({error:e.message});if([401,403].includes(e.status))onFailure(e);}}
  }
  const report=state.key===chosen.sha256?state.report:null;
  return <section><h3>Reviewed forecast evidence</h3>
    <label>Reviewed reconciliation<select value={chosen.sha256} onChange={e=>{active.current?.abort();setState({});select(e.target.value);}}>
      {reviews.map(e=><option key={e.sha256} value={e.sha256}>Edition {e.revision} · {e.createdAt.slice(0,10)}</option>)}</select></label>
    <button type="button" disabled={state.busy} className="button secondary" onClick={reproduce}>Reproduce reviewed forecast</button>
    {state.error&&<p role="alert">{state.error}</p>}
    {report&&<section aria-label="Reproduced forecast evidence"><p role="status">Verified · {words(report.disposition)} as of {report.asOfOn}</p>
      <p>{weeks(report.counts.observed)} observed · {weeks(report.dueMissingCount)} past due and missing · {weeks(report.futureCount)} not yet due · {weeks(report.counts.differences)} with differences</p>
      <div className="cash-week-scroll"><table aria-label="Reproduced weekly evidence"><thead><tr><th scope="col">Week starting</th><th scope="col">Outcome</th><th scope="col">Forecast closing</th><th scope="col">Actual closing</th></tr></thead>
        <tbody>{report.rows.map(row=><tr key={row.weekStart}><th scope="row">{row.weekStart}</th><td>{words(row.status)}</td>
          <td>{showCents(row.forecast?.endingCents??row.forecast?.closingCents??'—')}</td><td>{showCents(row.actual?.endingCents??row.actual?.closingCents??'—')}</td></tr>)}</tbody></table></div>
      <details><summary>Supporting records ({report.sources.length})</summary>
        <ul>{report.sources.map((item,index)=>{const source=sourceRecord(item);
          return <li key={item.key??index}><strong>{words(item.kind)}</strong>{item.label&&' · '+item.label}{item.weekStart&&' · '+item.weekStart}
            <dl className="cash-values"><dt>Record</dt><dd>{source.id??source.documentId??source.recordId}</dd>
              <dt>Edition</dt><dd>{source.revision??source.versionId??source.version}</dd>
              <dt>Fingerprint</dt><dd>{source.sha256}</dd>
              {item.sourceKind&&<><dt>Source type</dt><dd>{words(item.sourceKind)}</dd></>}
              {item.date&&<><dt>Cash date</dt><dd>{item.date}</dd></>}
              {item.amountCents!=null&&<><dt>{words(item.direction??'amount')}</dt><dd>{showCents(item.amountCents)}</dd></>}
              {item.openingCents!=null&&<><dt>Opening balance</dt><dd>{showCents(item.openingCents)}</dd></>}
              {item.observation&&<><dt>Original observation</dt><dd>Edition {item.observation.revision} · {item.observation.sha256}</dd></>}
              {item.forecastEditions?.length>0&&<><dt>Forecast history</dt><dd><ul>{item.forecastEditions.map(e=><li key={e.sha256}>Edition {e.revision} · {e.sha256}</li>)}</ul></dd></>}
            </dl></li>;})}</ul></details>
      <details><summary>Verification references</summary><dl className="cash-values"><dt>Reviewed packet</dt><dd>{report.packetSha256}</dd>
        <dt>Approved projection</dt><dd>{report.projectionSha256}</dd></dl></details></section>}</section>;
}
